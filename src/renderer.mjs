// Deterministic frame renderer: draw(scene, t) for a normalized storyboard.
// Same storyboard + theme + t always produces the same frame.

import { W, H, GROUND_Y, clamp, lerp, easeInOut, easeOut, sketchLine, roundRectPath, hashStr } from './drawutil.mjs';
import { drawCharacter, evalActionTrack, endPose, easeOutBack, FACE_PARAMS, blendFaceParams, PROPORTIONS, forwardKinematics, solveTwoBone } from './rig.mjs';
import { drawBackground, drawProp, drawDiagram } from './library.mjs';
import { cueAt } from './subtitles.mjs';
import { cameraAt, computeLayout, charXAt, gripLocal, gripPointAt, propPosAt } from './layout.mjs';
import { DEFAULT_RELEASE_DUR, DEFAULT_PICKUP_DUR, DEFAULT_RETRIEVE_DUR, DEFAULT_STATE_DUR, TWO_HAND_PROPS } from './storyboard.mjs';
export const TRANSITION_SEC = 0.45;

// Keep the rotor phase through cuts without colliding with a cast ID.
const spinEnd = Symbol('rotor');
export function rotationAt(spin,t) {
  const dt=Math.min(t,spin.ramp);
  const {v0,v1,ramp}=spin;
  return spin.angle + v0*dt + (v1-v0)*dt*dt/(2*ramp) + v1*Math.max(t-ramp,0);
}

// Precompute per-scene data the renderer needs repeatedly:
// action tracks in seconds, end poses for cross-scene continuity.
export function prepareScene(scene, sceneDur, prevEndPoses = {}) {
  const chars = scene.characters.map((ch) => {
    const track = ch.actions.map((a) => ({ action: a.action, at: a.at * sceneDur }));
    return { ...ch, track, prevPose: prevEndPoses[ch.id] ?? null, endPose: endPose(track, sceneDur) };
  });
  const endPoses = {};
  for (const c of chars) endPoses[c.id] = c.endPose;
  // A decorative prop must not become a second copy of the story object.
  const occupied = new Set((scene.props ?? []).map(p => p.id));
  for (const c of chars) for (const h of holdEntriesOf(c)) occupied.add(h.id);
  let spin;
  if(scene.diagram?.change==='rotate'){
    const prior=prevEndPoses[spinEnd],{reverse,spin:mode}=scene.diagram;
    const [a,b]=({start:[0,3],steady:[3,3],faster:[2,5],slower:[5,2],stop:[2,0],still:[0,0]})[mode];
    const direction=reverse?-1:1, v1=b*direction;
    const v0=mode==='still'||mode==='start'?0:prior?.speed??a*direction;
    spin={angle:prior?.angle??0,v0,v1,ramp:Math.min(1.25,sceneDur*.8)};
    endPoses[spinEnd]={angle:rotationAt(spin,sceneDur),speed:v1};
  }
  const prep = { scene, sceneDur, chars, endPoses, occupied, spin };
  if (scene.process?.type === 'pour') {
    const mid = scene.process.at + scene.process.dur / 2;
    const geo = pourGeometry(prep, mid);
    prep._pourAligned = geo && !geo.missing ? geo.aligned : false;
  }
  return prep;
}

function expressionAt(ch, frac) {
  let expr = 'neutral';
  for (const e of ch.expressions) if (frac >= e.at) expr = e.expression;
  return expr;
}

// V2: expressions morph over ~0.45s of scene time instead of popping.
// sceneDur converts the blend window to scene fractions.
function faceParamsAt(ch, frac, sceneDur) {
  const blendFrac = Math.min(0.3, 0.45 / Math.max(0.6, sceneDur));
  let cur = 'neutral', prev = 'neutral', curAt = 0;
  for (const e of ch.expressions) {
    if (frac >= e.at) { prev = cur; cur = e.expression; curAt = e.at; }
  }
  if (prev === cur || frac - curAt >= blendFrac) return FACE_PARAMS[cur];
  const f = easeInOut(clamp((frac - curAt) / blendFrac, 0, 1));
  return blendFaceParams(FACE_PARAMS[prev], FACE_PARAMS[cur], f);
}

// V2 gaze: explicit storyboard gaze track wins; otherwise look toward the
// other character when present, up-away while thinking, forward otherwise.
function gazeAt(ch, frac, prep, selfX) {
  if (ch.gaze?.length) {
    // smooth travel between gaze keyframes (0.22 of scene) so a glance
    // from page to phone reads as eye movement, not a pupil teleport
    let prev = { at: 0, x: ch.gaze[0].x ?? 0, y: ch.gaze[0].y ?? 0 };
    let cur = prev;
    for (const e of ch.gaze) {
      if (frac >= e.at) { prev = cur; cur = { at: e.at, x: e.x ?? 0, y: e.y ?? 0 }; }
    }
    if (prev === cur) return { x: cur.x, y: cur.y };
    const f = easeInOut(clamp((frac - cur.at) / 0.22, 0, 1));
    return { x: lerp(prev.x, cur.x, f), y: lerp(prev.y, cur.y, f) };
  }
  const expr = expressionAt(ch, frac);
  if (expr === 'thinking') return { x: ch.facing * 0.55, y: -0.8 };
  if (expr === 'sad' || expr === 'tired') return { x: ch.facing * 0.2, y: 0.65 };
  const other = prep.chars.find((c) => c.id !== ch.id);
  if (other) {
    const ox = charXAt(other, frac);
    return { x: clamp((ox - selfX) / 320, -1, 1), y: -0.08 };
  }
  return { x: ch.facing * 0.45, y: 0 };
}

function propPos(p, frac) {
  if (p.xTo === null && p.yTo === null) return { x: p.x, y: p.y };
  const f = easeInOut(clamp((frac - p.moveAt) / Math.max(0.01, p.moveDur), 0, 1));
  return {
    x: p.xTo !== null ? lerp(p.x, p.xTo, f) : p.x,
    y: p.yTo !== null ? lerp(p.y, p.yTo, f) : p.y,
  };
}

// Prop state variant at a scene fraction: state -> stateTo at stateAt
// (e.g. phone 'off' -> 'lit' when the message arrives).
function propStateAt(p, frac) {
  if (p.stateTo && frac >= (p.stateAt ?? 0)) return p.stateTo;
  return p.state ?? null;
}
// Animated state change: over stateDur (default DEFAULT_STATE_DUR)
// after stateAt, blend 0->1 from the old state to the new one so
// closing/opening reads as motion, not a pop. drawProp crossfades.
export function propStateInfoAt(p, frac) {
  if (!p.stateTo || frac < (p.stateAt ?? 0))
    return { state: p.state ?? null, from: null, blend: 1 };
  const dur = p.stateDur ?? DEFAULT_STATE_DUR;
  const blend = easeInOut(clamp((frac - (p.stateAt ?? 0)) / Math.max(0.01, dur), 0, 1));
  return { state: p.stateTo, from: blend < 1 ? (p.state ?? null) : null, blend };
}

function popScale(frac, appearAt, durFrac = 0.09) {
  if (frac < appearAt) return 0;
  const f = clamp((frac - appearAt) / durFrac, 0, 1);
  // overshoot pop
  return f < 0.7 ? easeOut(f / 0.7) * 1.12 : 1.12 - 0.12 * easeInOut((f - 0.7) / 0.3);
}

// IK reach envelopes: anticipation pull-back before the reach, overshoot
// ease into the target, hold, smooth release. Returns {limb:{x,y,blend}}.
function evalReach(ch, frac, root) {
  if (!ch.reach?.length) return null;
  const ik = {};
  for (const r of ch.reach) {
    let blend = 0, tx = r.x, ty = r.y;
    if (frac >= r.at - 0.1 && frac < r.at) {
      // anticipation: limb winds up toward the body before extending
      const f = easeInOut((frac - (r.at - 0.1)) / 0.1);
      blend = 0.3 * f;
      tx = lerp(r.x, root.x, 0.45); ty = lerp(r.y, root.groundY - 320 * ch.scale, 0.45);
    } else if (frac >= r.at) {
      blend = Math.min(1, easeOutBack(clamp((frac - r.at) / 0.16, 0, 1)));
      if (frac > r.until) blend *= 1 - easeInOut(clamp((frac - r.until) / 0.14, 0, 1));
    }
    if (blend > 0.01) ik[r.limb] = { x: tx, y: ty, blend };
  }
  return Object.keys(ik).length ? ik : null;
}

// Skeleton joints for a character at a scene fraction, computed with
// the exact pose/FK/IK the renderer draws (reach envelopes included;
// handshake pairing is a two-character render-time override and is not
// applied here). QA uses this so held-prop geometry is measured at the
// real palm position, not a nominal body box.

// ---------- Round 4 A: hand contact ----------
// A hold with contact:true derives everything from the prop's grip
// point (layout.PROP_GRIPS or hold.gripPoint override): the hand IK
// target IS the grip point (resting -> carry -> release), the prop
// centre is palm minus grip offset, and the body bends / shifts
// weight / steps in when the target is near the reach limit. No arm
// stretching: solveTwoBone clamps at upperArm+forearm, and QA flags
// any residual grip-to-palm error > 15px at contact.
export function contactGripOf(h, ch) {
  const scale = (h.scale ?? 0.52) * ch.scale;
  const flip = h.flip ?? (ch.facing < 0);
  return { scale, flip, local: gripLocal(h.id, h.gripPoint ?? null) };
}
function carryGrip(ch, root) {
  return { x: root.x + ch.facing * 168 * ch.scale,
           y: root.groundY - 398 * ch.scale };
}
// Grip-point target + IK blend + bend envelope for one contact hold.
export function contactTargetAt(h, ch, frac, root) {
  const { scale, flip } = contactGripOf(h, ch);
  const at = h.at ?? 0, until = h.until ?? 1;
  const carry = carryGrip(ch, root);
  const gripAt = (pt, sc = scale) => gripPointAt(h.id, pt.x, pt.y, sc, flip, h.gripPoint ?? null);
  const env = (a, b, c, d) => // trapezoid envelope a..b in, c..d out
    clamp((frac - a) / Math.max(0.01, b - a), 0, 1) *
    (1 - clamp((frac - c) / Math.max(0.01, d - c), 0, 1));
  let target = carry, blend = 0, bend = 0;
  const take = h.pickup ?? h.retrieve;
  const takeAt = h.pickup ? h.pickup.at : h.retrieve ? (h.retrieve.at ?? at) : null;
  const takeDur = h.pickup ? (h.pickup.dur ?? DEFAULT_PICKUP_DUR)
    : h.retrieve ? (h.retrieve.dur ?? DEFAULT_RETRIEVE_DUR) : 0;
  if (take && frac < takeAt + takeDur) {
    const rest = gripAt(take, (take.scale ?? h.scale ?? 0.52) * ch.scale);
    if (frac < takeAt) {
      target = rest;
      blend = easeInOut(clamp((frac - (takeAt - 0.18)) / 0.18, 0, 1));
      bend = env(takeAt - 0.18, takeAt, takeAt + takeDur, takeAt + takeDur + 0.14);
    } else {
      const f = easeInOut(clamp((frac - takeAt) / Math.max(0.01, takeDur), 0, 1));
      target = { x: lerp(rest.x, carry.x, f),
                 y: lerp(rest.y, carry.y, f) - Math.sin(f * Math.PI) * 22 };
      blend = 1;
      bend = env(takeAt - 0.18, takeAt, takeAt + takeDur, takeAt + takeDur + 0.14);
    }
  } else if (h.release && h.until != null && frac >= h.until - (h.releaseDur ?? DEFAULT_RELEASE_DUR)) {
    const rs = h.until - (h.releaseDur ?? DEFAULT_RELEASE_DUR);
    const dest = gripAt(h.release, (h.release.scale ?? h.scale ?? 0.52) * ch.scale);
    const f = easeInOut(clamp((frac - rs) / Math.max(0.01, h.releaseDur ?? DEFAULT_RELEASE_DUR), 0, 1));
    target = { x: lerp(carry.x, dest.x, f),
               y: lerp(carry.y, dest.y, f) - Math.sin(f * Math.PI) * 26 };
    blend = frac < h.until ? 1 : 1 - easeInOut(clamp((frac - h.until) / 0.14, 0, 1));
    bend = env(rs - 0.1, rs + 0.04, h.until, h.until + 0.16);
    if (frac >= h.until) target = dest;
  } else if (frac >= at && frac < until) {
    target = carry;
    blend = h.fromTransfer ? 1 : easeInOut(clamp((frac - at) / 0.14, 0, 1));
    if (h.transfer && frac >= h.transfer.at) blend = 1;
  }
  return { target, blend: clamp(blend, 0, 1), bend: clamp(bend, 0, 1) };
}

export function jointsAt(prep, ch, frac) {
  const { sceneDur } = prep;
  const t = frac * sceneDur;
  const x = charXAt(ch, frac);
  const ctxMove = { movedPx: (x - ch.x) * ch.facing, scale: ch.scale };
  const pose = evalActionTrack(ch.track, t, sceneDur, ch.prevPose, ctxMove);
  if (t > 0.09) {
    const past = evalActionTrack(ch.track, t - 0.09, sceneDur, ch.prevPose, ctxMove);
    pose.headTilt += (past.lean - pose.lean) * 0.55;
  }
  const root = { x, groundY: GROUND_Y + ch.y, scale: ch.scale, facing: ch.facing };
  // contact holds: bend + weight shift toward the grip point, step in
  // if the shoulder cannot reach (stance adjustment, capped 130px;
  // residual beyond that is a QA out-of-reach error, not arm stretch)
  let ik = evalReach(ch, frac, root);
  for (const h of holdEntriesOf(ch)) {
    if (!h.contact) continue;
    const ct = contactTargetAt(h, ch, frac, root);
    if (ct.blend <= 0.01 && ct.bend <= 0.01) continue;
    pose.lean += 0.17 * ct.bend;
    pose.spine = (pose.spine ?? 0) + 0.1 * ct.bend;
    pose.weightShift = (pose.weightShift ?? 0) + 15 * ct.bend;
    pose.hipDrop = (pose.hipDrop ?? 0) + 9 * ct.bend;
    const J0 = forwardKinematics(pose, root);
    const grip = h.grip ?? 'handR';
    const sh = grip === 'handL' ? J0.shoulderL : J0.shoulderR;
    const armLen = (PROPORTIONS.upperArm + PROPORTIONS.forearm) * ch.scale;
    const dist = Math.hypot(ct.target.x - sh.x, ct.target.y - sh.y);
    if (dist > armLen * 0.97) {
      const need = Math.min(130, dist - armLen * 0.97);
      root.x += Math.sign(ct.target.x - root.x || ch.facing) * need * ct.blend;
    }
    if (ct.blend > 0.01) {
      ik = { ...(ik ?? {}) };
      const limb = grip === 'both' ? 'handR' : grip;
      ik[limb] = { x: ct.target.x, y: ct.target.y, blend: ct.blend };
      if (grip === 'both')
        ik.handL = { x: ct.target.x - ch.facing * 26, y: ct.target.y + 8, blend: ct.blend };
    }
  }
  const J = forwardKinematics(pose, root);
  if (ik) {
    const P = PROPORTIONS, s = ch.scale, f = ch.facing;
    const apply = (rootJ, midKey, endKey, target, l1, l2, bend) => {
      if (!target || target.blend <= 0) return;
      const sol = solveTwoBone(J[rootJ], target, l1 * s, l2 * s, bend);
      const b = clamp(target.blend, 0, 1);
      J[midKey] = { x: lerp(J[midKey].x, sol.mid.x, b), y: lerp(J[midKey].y, sol.mid.y, b) };
      J[endKey] = { x: lerp(J[endKey].x, sol.end.x, b), y: lerp(J[endKey].y, sol.end.y, b) };
    };
    apply('shoulderR', 'elbowR', 'handR', ik.handR, P.upperArm, P.forearm, f);
    apply('shoulderL', 'elbowL', 'handL', ik.handL, P.upperArm, P.forearm, f);
    apply('hipR', 'kneeR', 'footR', ik.footR, P.thigh, P.shin, -f);
    apply('hipL', 'kneeL', 'footL', ik.footL, P.thigh, P.shin, -f);
  }
  return { J, pose, root, x: root.x, ik };
}

// All hold entries for a character (legacy `hold` unified into holds[]
// shape), identity = instance ?? id.
export function holdEntriesOf(ch) {
  return [
    ...(ch.hold ? [{ id: ch.hold, instance: null, at: ch.holdAt ?? 0,
      until: ch.holdUntil ?? null, grip: null, scale: ch.holdScale ?? null,
      state: ch.holdState ?? null, stateTo: ch.holdStateTo ?? null,
      stateAt: ch.holdStateAt ?? null, gripOffset: null,
      release: null, releaseDur: null, legacy: true }] : []),
    ...(ch.holds ?? []),
  ].map((h) => ({ ...h, identity: h.instance ?? h.item ?? h.id }));
}

export { DEFAULT_RELEASE_DUR, DEFAULT_PICKUP_DUR, DEFAULT_RETRIEVE_DUR };

// Held / releasing / released prop placements at a scene fraction, in
// world (design) coordinates — the single geometry source shared by
// the renderer and QA.
//   phase 'held':      attached to palm(s) + gripOffset, pop-in scale
//   phase 'releasing': last releaseDur before until; position/scale
//                      ease from palm to release {x,y,scale} with a
//                      small lift arc so it clears table edges
//   phase 'released':  frac >= until; rests at the release point with
//                      release.state (identity/size/shading continuous
//                      with the held prop — same drawProp call shape)
//   phase 'resting':   pickup item on its surface before contact
//                      (frac < pickup.at) — drawn in the scene layer
//   phase 'picking-up': contact -> palm over pickup.dur, lift arc
//   phase 'stored':    inside a container (after release.into, or
//                      before a retrieve emerges) — never drawn
//   phase 'retrieving': container mouth -> palm over retrieve.dur,
//                      scale grows back from sunk size
// A hold without release simply ends at until (legacy behavior).
export function heldPropsAt(prep, ch, frac, joints = null) {
  const { J } = joints ?? jointsAt(prep, ch, frac);
  const out = [];
  // A later pickup/retrieve of the same identity in this scene takes
  // over the single visible instance from its `at`; the earlier
  // released/stored drawing stops then (exactly one copy).
  const takeovers = prep.chars.flatMap((c) => holdEntriesOf(c))
    .filter((h) => h.pickup || h.retrieve);
  const takenOver = (h) => takeovers.some((t) => t !== h &&
    t.identity === h.identity && (t.at ?? 0) >= (h.until ?? 0) && frac >= (t.at ?? 0));
  for (const h of holdEntriesOf(ch)) {
    const at = h.at ?? 0;
    const until = h.until ?? null;
    const grip = h.grip ?? (TWO_HAND_PROPS.includes(h.id) ? 'both' : 'handR');
    const baseScale = (h.scale ?? 0.52) * ch.scale;
    if (h.retrieve && frac < at) {
      // still inside the container: tracked, not drawn
      out.push({ h, identity: h.identity, grip, phase: 'stored',
        x: h.retrieve.x, y: h.retrieve.y,
        scale: (h.retrieve.scale ?? h.scale ?? 0.52) * ch.scale * 0.32,
        state: h.retrieve.state ?? h.state ?? null, palm: null });
      continue;
    }
    if (frac >= at && (until === null || frac < until)) {
      const s = (h.fromTransfer || h.pickup || h.retrieve || h.contact) ? 1 : popScale(frac, at);
      if (s <= 0) continue;
      const anchor = grip === 'both'
        ? { x: (J.handL.x + J.handR.x) / 2, y: (J.handL.y + J.handR.y) / 2 }
        : grip === 'handL' ? J.handL : J.handR;
      const off = h.gripOffset ?? ch.holdGrip ?? {};
      // contact holds: centre = palm - gripLocal*scale (grip point
      // exactly under the palm); legacy holds keep gripOffset centre.
      const palm = h.contact
        ? { x: anchor.x - (h.flip ?? (ch.facing < 0) ? -1 : 1) *
              gripLocal(h.id, h.gripPoint ?? null).x * baseScale,
            y: anchor.y - gripLocal(h.id, h.gripPoint ?? null).y * baseScale }
        : {
            x: anchor.x + (off.dx ?? 6) * ch.facing * ch.scale,
            y: anchor.y + (off.dy ?? -4) * ch.scale,
          };
      let pos = palm, scale = baseScale * s, phase = 'held';
      if (h.pickup && frac < h.pickup.at) {
        phase = 'resting';
        pos = { x: h.pickup.x, y: h.pickup.y };
        scale = (h.pickup.scale ?? h.scale ?? 0.52) * ch.scale;
      } else if (h.pickup && frac < h.pickup.at + (h.pickup.dur ?? DEFAULT_PICKUP_DUR)) {
        const f = easeInOut(clamp((frac - h.pickup.at) /
          Math.max(0.01, h.pickup.dur ?? DEFAULT_PICKUP_DUR), 0, 1));
        phase = 'picking-up';
        pos = { x: lerp(h.pickup.x, palm.x, f),
          y: lerp(h.pickup.y, palm.y, f) - Math.sin(f * Math.PI) * 22 };
        scale = lerp((h.pickup.scale ?? h.scale ?? 0.52) * ch.scale, baseScale, f);
      } else if (h.retrieve && frac < (h.retrieve.at ?? at) + (h.retrieve.dur ?? DEFAULT_RETRIEVE_DUR)) {
        const f = easeInOut(clamp((frac - (h.retrieve.at ?? at)) /
          Math.max(0.01, h.retrieve.dur ?? DEFAULT_RETRIEVE_DUR), 0, 1));
        phase = 'retrieving';
        pos = { x: lerp(h.retrieve.x, palm.x, f),
          y: lerp(h.retrieve.y, palm.y, f) - Math.sin(f * Math.PI) * 26 };
        scale = lerp((h.retrieve.scale ?? h.scale ?? 0.52) * ch.scale * 0.32, baseScale, f);
      } else if (h.transfer && frac >= h.transfer.at) {
        // palm-to-palm transfer: ease to the receiver's palm (their
        // hold for the same identity starts at until). One copy.
        const recv = prep.chars.find((c) => c.id === h.transfer.to);
        const recvHold = recv ? holdEntriesOf(recv)
          .find((rh) => rh.identity === h.identity && rh.fromTransfer && rh.at === until) : null;
        if (recv) {
          const rj = jointsAt(prep, recv, frac).J;
          const rGrip = recvHold?.grip ??
            (TWO_HAND_PROPS.includes(h.id) ? 'both' : 'handR');
          const rAnchor = rGrip === 'both'
            ? { x: (rj.handL.x + rj.handR.x) / 2, y: (rj.handL.y + rj.handR.y) / 2 }
            : rGrip === 'handL' ? rj.handL : rj.handR;
          const offset = recvHold?.gripOffset ?? recv.holdGrip ?? {};
          const rScale = (recvHold?.scale ?? h.scale ?? 0.52) * recv.scale;
          const rx = recvHold?.contact
            ? rAnchor.x - ((recvHold.flip ?? (recv.facing < 0)) ? -1 : 1) *
                gripLocal(h.id, recvHold.gripPoint ?? null).x * rScale
            : rAnchor.x + (offset.dx ?? 6) * recv.facing * recv.scale;
          const ry = recvHold?.contact
            ? rAnchor.y - gripLocal(h.id, recvHold.gripPoint ?? null).y * rScale
            : rAnchor.y + (offset.dy ?? -4) * recv.scale;
          const f = easeInOut(clamp((frac - h.transfer.at) /
            Math.max(0.01, h.transfer.dur ?? 0.18), 0, 1));
          pos = { x: lerp(palm.x, rx, f),
            y: lerp(palm.y, ry, f) - Math.sin(f * Math.PI) * 18 };
          scale = lerp(baseScale,
            (recvHold?.scale ?? h.scale ?? 0.52) * recv.scale, f);
          phase = 'transferring';
        }
      } else if (h.release && until !== null) {
        const dur = h.releaseDur ?? DEFAULT_RELEASE_DUR;
        const start = until - dur;
        if (frac >= start) {
          const f = easeInOut(clamp((frac - start) / Math.max(0.01, dur), 0, 1));
          pos = {
            x: lerp(palm.x, h.release.x, f),
            y: lerp(palm.y, h.release.y, f) - Math.sin(f * Math.PI) * 26,
          };
          scale = lerp(baseScale, (h.release.scale ?? h.scale ?? 0.52) * ch.scale, f);
          if (h.release.into) scale *= lerp(1, 0.32, f); // sinks into container
          phase = 'releasing';
        }
      }
      const si = propStateInfoAt(h, frac);
      const takeState = phase === 'resting' || phase === 'picking-up'
        ? (h.pickup?.state ?? si.state)
        : phase === 'retrieving' ? (h.retrieve?.state ?? si.state) : si.state;
      out.push({ h, identity: h.identity, grip, phase, x: pos.x, y: pos.y,
        scale, state: takeState, stateFrom: si.from, stateBlend: si.blend, palm });
    } else if (h.release && until !== null && frac >= until && !takenOver(h)) {
      out.push({ h, identity: h.identity, grip,
        phase: h.release.into ? 'stored' : 'released',
        x: h.release.x, y: h.release.y,
        scale: (h.release.scale ?? h.scale ?? 0.52) * ch.scale,
        state: h.release.state ?? h.stateTo ?? h.state ?? null,
        palm: null });
    }
  }
  return out;
}


// ---------- Round 4 B: visible-result processes ----------
// scene.process {type:'pour'|'linkage', at, dur, ...}. Deterministic
// envelope + numeric integration, shared by renderer and QA so the
// measured result is the drawn result. Qualitative only: levels are
// 0..1 fill fractions, never displayed as numbers.
function processEnvelope(pr, frac) {
  const f = clamp((frac - pr.at) / Math.max(0.01, pr.dur), 0, 1);
  if (frac < pr.at) return 0;
  if (frac > pr.at + pr.dur) return 0;
  return easeInOut(clamp(f / 0.18, 0, 1)) * (1 - easeInOut(clamp((f - 0.82) / 0.18, 0, 1)));
}
export function processStateAt(prep, frac) {
  const pr = prep.scene.process;
  if (!pr) return null;
  const env = processEnvelope(pr, frac);
  if (pr.type === 'pour') {
    const tiltNow = (pr.tilt ?? 0.7) * env;
    // integrate flow: only while tilted past threshold; capped by
    // source contents. Alignment is geometric (pourGeometry) — when
    // misaligned the stream misses and level must not rise; the
    // renderer/QA pass aligned=false via prep._pourAligned sampled
    // at mid-process (staging is static during a pour by contract).
    const aligned = prep._pourAligned !== false;
    let flowIntegral = 0;
    const steps = 160, end = Math.min(frac, pr.at + pr.dur);
    const step = Math.max(0.01, pr.dur) / steps; // fixed grid: monotonic
    for (let i = 0; i < steps; i++) {
      const f0 = pr.at + i * step;
      if (f0 >= end) break;
      const tn = (pr.tilt ?? 0.7) * processEnvelope(pr, f0 + step / 2);
      if (tn > 0.25) flowIntegral += Math.min(step, end - f0) / Math.max(0.01, pr.dur);
    }
    const gained = aligned ? Math.min(pr.sourceLevel ?? 1, flowIntegral * 0.9) : 0;
    return { type: 'pour', env, tiltNow,
      flowing: tiltNow > 0.25 && aligned && (pr.sourceLevel ?? 1) > gained,
      level: clamp((pr.startLevel ?? 0) + gained, 0, 1),
      sourceLeft: clamp((pr.sourceLevel ?? 1) - gained, 0, 1), aligned };
  }
  // linkage: press (clamp 0->1), hold, release; wheel spin integrates
  // a speed that decays while clamped and recovers slowly after.
  const f = clamp((frac - pr.at) / Math.max(0.01, pr.dur), 0, 1);
  const clampNow = frac < pr.at ? 0
    : easeInOut(clamp(f / 0.3, 0, 1)) * (1 - easeInOut(clamp((f - 0.75) / 0.25, 0, 1)));
  let spin = 0, speed = 7; // rad/s initial, qualitative
  const steps = 240, endF = Math.max(0, frac);
  for (let i = 0; i < steps; i++) {
    const ff = endF * (i + 0.5) / steps, dt = prep.sceneDur * endF / steps;
    if (dt <= 0) break;
    const pf = clamp((ff - pr.at) / Math.max(0.01, pr.dur), 0, 1);
    const cl = ff < pr.at ? 0
      : easeInOut(clamp(pf / 0.3, 0, 1)) * (1 - easeInOut(clamp((pf - 0.75) / 0.25, 0, 1)));
    speed *= Math.exp(-(cl > 0.5 ? 2.6 : 0.05) * dt);
    if (ff > pr.at + pr.dur) speed = Math.min(7, speed + 1.2 * dt);
    spin += speed * dt;
  }
  return { type: 'linkage', env, clamp: clampNow, spin, spinSpeed: speed };
}
// Pour geometry at a frac: spout world point, stream landing x,
// receiver mouth, alignment. Source = held item or staged prop.
export function pourGeometry(prep, frac) {
  const pr = prep.scene.process;
  if (!pr || pr.type !== 'pour') return null;
  const st = processStateAt(prep, frac);
  let src = null, srcScale = 1, flip = false;
  for (const ch of prep.chars)
    for (const hp of heldPropsAt(prep, ch, frac))
      if (hp.identity === (pr.sourceItem ?? pr.source) && hp.phase !== 'stored')
        { src = hp; srcScale = hp.scale; flip = hp.h.flip ?? (ch.facing < 0); }
  if (!src) {
    const p = (prep.scene.props ?? []).find((pp) =>
      (pp.instance ?? pp.item ?? pp.id) === (pr.sourceItem ?? pr.source));
    if (p) { const pos = propPosAt(p, frac); src = { ...pos, id: p.id }; srcScale = p.scale; flip = p.flip; }
  }
  const recv = (prep.scene.props ?? []).find((pp) =>
    (pp.instance ?? pp.item ?? pp.id) === pr.receiver);
  if (!src || !recv) return { missing: true, state: st };
  const rpos = propPosAt(recv, frac);
  // spout local point per source prop (watering-can rose / cup lip)
  const spoutLocal = src.id === 'cup' ? { x: 54, y: -52 } : { x: 104, y: -38 };
  const ang = (st?.tiltNow ?? 0) * (flip ? -1 : 1);
  const lx = (flip ? -spoutLocal.x : spoutLocal.x) * srcScale;
  const ly = spoutLocal.y * srcScale;
  // centre shifts so rotation pivots on the grip point (as drawn)
  const g = gripLocal(src.id ?? 'watering-can', null);
  const gx = (flip ? -g.x : g.x) * srcScale, gy = g.y * srcScale;
  const cx = src.x + gx - (gx * Math.cos(ang) - gy * Math.sin(ang));
  const cy = src.y + gy - (gx * Math.sin(ang) + gy * Math.cos(ang));
  const spout = { x: cx + lx * Math.cos(ang) - ly * Math.sin(ang),
                  y: cy + lx * Math.sin(ang) + ly * Math.cos(ang) };
  const landingX = spout.x + (flip ? -1 : 1) * 46 * srcScale;
  const mouthHalf = 58 * (recv.scale ?? 1);
  return { spout, landingX, receiver: recv, receiverPos: rpos,
    mouthHalf, aligned: Math.abs(landingX - rpos.x) <= mouthHalf,
    state: st, srcScale, flip };
}

// Render one frame. opts: {prevCanvas} for transitions (last frame of the
// previous scene, same theme), {cues} subtitle cues for this scene.
export function renderFrame(ctx, prep, cast, t, theme, frameSeed, opts = {}) {
  let { scene } = prep;
  const { sceneDur } = prep;
  const frac = clamp(t / sceneDur, 0, 1);

  ctx.save();
  ctx.fillStyle = theme.bg;
  ctx.fillRect(0, 0, W, H);

  // ---- world layer (camera transform) ----
  // Camera framing (named shots / raw from-to / follow) and generic
  // composition fixes live in layout.mjs, shared with frame QA so both
  // measure identical geometry. Layout is computed once per frame with
  // real canvas text measurement; its dx/dy offsets keep static props
  // and diagrams inside the safe area and labels clear of characters.
  const cam = cameraAt(prep, frac);
  const layout = computeLayout(prep, frac, {
    measure: (text, size) => {
      ctx.font = `${size}px ${theme.fontDisplay}`;
      return ctx.measureText(text).width;
    },
  });
  ctx.save();
  if (opts.stage) {
    opts.stage.world(ctx,prep,theme,t);
  } else {
    ctx.translate(W / 2, H / 2);
    ctx.scale(cam.zoom, cam.zoom);
    ctx.translate(-cam.x, -cam.y);

    // parallax: far/mid background layers counter-translate against camera
    // movement so they drift slower than the stage (depth cue)
    for (const [layer, factor] of [['far', 0.28], ['mid', 0.62], ['near', 1]]) {
      ctx.save();
      ctx.translate((cam.x - 540) * (1 - factor), (cam.y - 960) * (1 - factor) * 0.55);
      drawBackground(ctx, scene.background, theme, t, frameSeed, layer, prep.occupied);
      ctx.restore();
    }
  }

  if (scene.diagram) {
    const progress = easeOut(clamp(frac / 0.72, 0, 1));
    // layout-shifted copy; _anchor (speaker head, world) aims the
    // thought-bubble trail. Original storyboard element is untouched.
    const el = {
      ...scene.diagram,
      _fraction:frac,
      x: scene.diagram.x + (layout.diagram?.dx ?? 0),
      y: scene.diagram.y + (layout.diagram?.dy ?? 0),
    };
    if (layout.bubble) el._anchor = layout.bubble.anchorWorld;
    if(prep.spin){
      el.angle=rotationAt(prep.spin,t);
      el.turning=t<prep.spin.ramp?!!(prep.spin.v0||prep.spin.v1):!!prep.spin.v1;
    }
    opts.stage?.placeDiagram?.(prep,el);
    drawDiagram(ctx, el, theme, progress, t, frameSeed);
  }

  // A support under a resting prop is already in frame at t=0.
  const supports = new Set(prep.chars.flatMap(c => holdEntriesOf(c).map(h => h.pickup?.surface)));
  function stagedProp(pi,p) {
    const s = !p.appearAt && supports.has(p.id) ? 1 : popScale(frac, p.appearAt);
    if (s <= 0) return;
    const pp = propPos(p, frac), fix = layout.props[pi], si = propStateInfoAt(p, frac);
    const top = p.contents?.findLast(o => frac >= (o.at ?? 0) && frac < o.until);
    const proc = scene.process ? processStateAt(prep, frac) : null;
    const pIdentity = p.instance ?? p.item ?? p.id;
    const dyn = {};
    if (proc?.type === 'pour' && pIdentity === scene.process.receiver) dyn.level = proc.level;
    else if (p.level !== undefined && p.level !== null) dyn.level = p.level;
    if (proc?.type === 'linkage' && pIdentity === scene.process.prop) {
      dyn.clamp = proc.clamp; dyn.spin = proc.spin;
    }
    drawProp(ctx, p.id, theme, pp.x + (fix?.dx ?? 0), pp.y + (fix?.dy ?? 0), p.scale * s, {
      flip:p.flip, t, frameSeed, seed:hashStr(p.id + p.x),
      state:si.state, stateFrom:si.from, stateBlend:si.blend,
      contents:p.contents ? top ?? null : undefined, ...dyn
    });
  }
  for (const [pi, p] of scene.props.entries()) {
    if (p.behind !== false) stagedProp(pi,p);
  }

  // V2 handshake pairing: when two characters run the handshake action in
  // the same scene, both near hands IK-pin to ONE shared contact point
  // (midpoint between them, chest height, with a shared pump bob) so the
  // palms actually meet. Contact envelope mirrors the action timing.
  const shakeChars = prep.chars.filter((c) => c.track.some((a) => a.action === 'handshake'));
  let shakeContact = null;
  if (shakeChars.length >= 2) {
    const [a, b] = shakeChars;
    const ax = charXAt(a, frac);
    const bx = charXAt(b, frac);
    const seg = a.track.find((s2) => s2.action === 'handshake');
    const segEnd = a.track[a.track.indexOf(seg) + 1]?.at ?? sceneDur;
    const p = clamp((t - seg.at) / Math.max(0.5, segEnd - seg.at), 0, 1);
    const pump = Math.sin(clamp((p - 0.25) / 0.55, 0, 1) * Math.PI * 3) *
      clamp((p - 0.25) / 0.12, 0, 1) * clamp((0.92 - p) / 0.12, 0, 1);
    const blend = Math.min(1, easeOutBack(clamp(p / 0.22, 0, 1))) *
      (p > 0.9 ? 1 - easeInOut(clamp((p - 0.9) / 0.1, 0, 1)) : 1);
    shakeContact = {
      x: (ax + bx) / 2,
      y: GROUND_Y - 355 + pump * 13,
      blend: clamp(blend, 0, 1),
      ids: new Set([a.id, b.id]),
    };
  }

  // Released props (hand-to-set-down handoff complete) rest in the
  // scene layer behind characters, at the exact release point the
  // hand carried them to — no pop, no duplicate scene prop needed.
  for (const ch of prep.chars) {
    for (const hp of heldPropsAt(prep, ch, frac)) {
      if (hp.phase !== 'released' && hp.phase !== 'resting') continue;
      drawProp(ctx, hp.h.id, theme, hp.x, hp.y, hp.scale,
        { flip: hp.h.flip ?? (ch.facing < 0), t, frameSeed, seed: hashStr(hp.h.item ?? (hp.h.id + ch.id)),
          state: hp.state, stateFrom: hp.stateFrom, stateBlend: hp.stateBlend });
    }
  }

  // characters, smaller (farther) first
  const sorted = [...prep.chars].sort((a, b) => a.scale - b.scale);
  for (const ch of sorted) {
    // shared skeleton: pose/root/IK exactly as jointsAt (contact bend,
    // step-in and grip IK included) so QA measures what renders
    const jf = jointsAt(prep, ch, frac);
    const { pose, root } = jf;
    const x = root.x;
    const look = { ...(cast[ch.id]?.look ?? {}), seedKey: ch.id };
    let ik = jf.ik;
    let grip = null;
    if (shakeContact && shakeContact.ids.has(ch.id) && shakeContact.blend > 0.01) {
      ik = { ...(ik ?? {}), handR: { x: shakeContact.x, y: shakeContact.y, blend: shakeContact.blend } };
      grip = 'handR';
    }
    // Held props: legacy single `hold` plus `holds[]` for two-prop
    // beats (book in lap + phone in hand). Geometry (palm anchor,
    // gripOffset, release blend) comes from heldPropsAt, shared
    // verbatim with QA.
    const held = heldPropsAt(prep, ch, frac).filter((hp) =>
      !['released', 'stored', 'resting'].includes(hp.phase));
    for (const hp of held) {
      if (hp.h.pickup || hp.h.retrieve || hp.h.fromTransfer ||
          popScale(frac, hp.h.at ?? 0) > 0.4)
        grip = grip && grip !== hp.grip ? 'both' : hp.grip;
    }
    if (!opts.stage?.actor(ctx, prep, ch, jf, theme, t)) drawCharacter(ctx, pose, root, expressionAt(ch, frac), look, theme, t, frameSeed, {
      ik, grip,
      faceParams: faceParamsAt(ch, frac, sceneDur),
      gaze: gazeAt(ch, frac, prep, x),
    });

    for (const hp of held) {
      const proc = scene.process?.type === 'pour' &&
        hp.identity === (scene.process.sourceItem ?? scene.process.source)
        ? processStateAt(prep, frac) : null;
      // tilt rotates about the grip point so the handle stays in palm
      let dx = hp.x, dy = hp.y;
      if (proc && proc.tiltNow) {
        const flip = hp.h.flip ?? (ch.facing < 0);
        const g = gripLocal(hp.h.id, hp.h.gripPoint ?? null);
        const gx = (flip ? -g.x : g.x) * hp.scale, gy = g.y * hp.scale;
        const ang = proc.tiltNow * (flip ? -1 : 1);
        dx = hp.x + gx - (gx * Math.cos(ang) - gy * Math.sin(ang));
        dy = hp.y + gy - (gx * Math.sin(ang) + gy * Math.cos(ang));
      }
      drawProp(ctx, hp.h.id, theme, dx, dy, hp.scale,
        { flip: hp.h.flip ?? (ch.facing < 0), t, frameSeed, seed: hashStr(hp.h.item ?? (hp.h.id + ch.id)),
          state: hp.state, stateFrom: hp.stateFrom, stateBlend: hp.stateBlend,
          rotate: proc ? proc.tiltNow : 0 });
    }
  }

  for (const [pi, p] of scene.props.entries()) {
    if (p.behind !== false) continue;
    stagedProp(pi,p);
  }

  // pour stream: follows spout position/angle, stops when tilt stops
  if (scene.process?.type === 'pour') {
    const geo = pourGeometry(prep, frac);
    if (geo && !geo.missing && geo.state?.flowing) {
      const topY = geo.receiverPos.y - 52 * (geo.receiver.scale ?? 1);
      ctx.save();
      ctx.strokeStyle = theme.palette.blue; ctx.lineCap = 'round';
      for (let i = -1; i <= 1; i++) {
        ctx.lineWidth = i === 0 ? 9 : 5;
        ctx.globalAlpha = i === 0 ? 0.9 : 0.55;
        ctx.beginPath();
        ctx.moveTo(geo.spout.x + i * 7, geo.spout.y);
        ctx.quadraticCurveTo(geo.landingX + i * 10, (geo.spout.y + topY) / 2,
          geo.landingX + i * 13, topY);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  ctx.restore(); // camera
  if (opts.stage) {
    opts.stage.overlay(ctx,scene,theme,t,opts.cues && cueAt(opts.cues,t));
    ctx.restore();
    return;
  }

  // ---- on-screen text (screen space) ----
  if (scene.text?.content) {
    const appearAt = scene.text.appearAt ?? 0.12;
    const s = popScale(frac, appearAt, 0.12);
    if (s > 0) drawOnScreenText(ctx, scene.text, theme, s, frameSeed);
  }

  // ---- transition composite ----
  if (opts.prevCanvas && scene.transition !== 'cut' && t < TRANSITION_SEC) {
    const f = easeInOut(clamp(t / TRANSITION_SEC, 0, 1));
    ctx.save();
    if (scene.transition === 'fade') {
      ctx.globalAlpha = 1 - f;
      ctx.drawImage(opts.prevCanvas, 0, 0);
    } else if (scene.transition === 'slide') {
      ctx.drawImage(opts.prevCanvas, -f * W, 0);
    } else if (scene.transition === 'erase') {
      // whiteboard erase: previous frame wiped away left->right with a
      // soft smudged edge
      const wipeX = f * (W + 260) - 130;
      ctx.beginPath();
      ctx.rect(wipeX, 0, W - wipeX, H);
      ctx.clip();
      ctx.drawImage(opts.prevCanvas, 0, 0);
      ctx.restore();
      ctx.save();
      const grad = ctx.createLinearGradient(wipeX - 130, 0, wipeX + 30, 0);
      grad.addColorStop(0, 'rgba(255,255,255,0)');
      grad.addColorStop(0.75, 'rgba(255,255,255,0.55)');
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = grad;
      ctx.fillRect(wipeX - 130, 0, 160, H);
    }
    ctx.restore();
  }

  // V2 art polish: soft vignette + warm top light (color theme only;
  // bw/whiteboard stay flat paper).
  if (theme.id === 'color') {
    const vg = ctx.createRadialGradient(W / 2, H * 0.42, H * 0.32, W / 2, H * 0.5, H * 0.78);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, 'rgba(70,45,20,0.13)');
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, W, H);
    const warm = ctx.createLinearGradient(0, 0, 0, H * 0.4);
    warm.addColorStop(0, 'rgba(255,214,150,0.10)');
    warm.addColorStop(1, 'rgba(255,214,150,0)');
    ctx.fillStyle = warm;
    ctx.fillRect(0, 0, W, H * 0.4);
  }

  // ---- subtitles (screen space, above everything) ----
  if (opts.cues) {
    const cue = cueAt(opts.cues, t);
    if (cue) drawSubtitle(ctx, cue, t, theme);
  }

  ctx.restore();
}

function drawOnScreenText(ctx, text, theme, scale, frameSeed) {
  const posY = text.position === 'center' ? 740 : text.position === 'lower' ? 1330 : 300;
  const size = (text.size ?? 118) * scale;
  ctx.save();
  ctx.translate(W / 2, posY);
  ctx.rotate(-0.018);
  ctx.font = `${size}px ${theme.fontDisplay}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = theme.id === 'color' ? theme.palette.accent : theme.ink;
  // shrink to fit
  const maxW = 940;
  const w = ctx.measureText(text.content).width;
  if (w > maxW) ctx.font = `${size * (maxW / w)}px ${theme.fontDisplay}`;
  if (text.backdrop) {
    const width = ctx.measureText(text.content).width + 44 * scale;
    ctx.save();
    ctx.fillStyle = theme.bg;
    roundRectPath(ctx, -width/2, -size*.7, width, size*1.44, 18*scale);
    ctx.fill();
    ctx.restore();
  }
  ctx.fillText(text.content, 0, 0);
  const w2 = ctx.measureText(text.content).width;
  ctx.strokeStyle = theme.id === 'whiteboard' ? theme.palette.red : theme.ink;
  ctx.lineWidth = 6;
  ctx.lineCap = 'round';
  sketchLine(ctx, -w2 / 2, size * 0.52, w2 / 2, size * 0.52, { wobble: 2.5, seed: hashStr(text.content), boil: theme.boil, frameSeed });
  ctx.restore();
}

// Caption geometry: single source of truth shared by the renderer
// (drawSubtitle) and frame QA (caption-region check), so QA measures
// the actual caption block that renders. measure(text, size) => px,
// using the subtitle font (theme.fontSub) at CAPTION_FONT_SIZE.
export const CAPTION_FONT_SIZE = 57;
export const CAPTION_CENTER = { x: 505, y: 1575 };
export const CAPTION_MAX_LINE_W = 860;
// Region the caption backdrop must stay inside: below the action safe
// area, above the Shorts bottom UI, clear of the right rail.
export const CAPTION_ZONE = { x: 40, y: 1360, w: 1000, h: 380 };

export function captionLayout(cue, measure) {
  const fontSize = CAPTION_FONT_SIZE;
  const spaceW = measure(' ', fontSize);
  const lines = [[]];
  let lineW = 0;
  for (const word of cue.words) {
    const ww = measure(word.w, fontSize);
    if (lineW + ww > CAPTION_MAX_LINE_W && lines[lines.length - 1].length) { lines.push([]); lineW = 0; }
    lines[lines.length - 1].push({ ...word, width: ww });
    lineW += ww + spaceW;
  }
  const lineH = fontSize * 1.28;
  const blockH = lines.length * lineH;
  const { x: cxCap, y: cy } = CAPTION_CENTER;
  const lineWidths = lines.map((l) =>
    l.reduce((a, w) => a + w.width, 0) + spaceW * Math.max(0, l.length - 1));
  const maxLineW = Math.max(...lineWidths, 0);
  const backdrop = {
    x: cxCap - maxLineW / 2 - 34,
    y: cy - blockH / 2 - 22,
    w: maxLineW + 68,
    h: blockH + 44,
  };
  return { lines, lineWidths, maxLineW, lineH, blockH, backdrop, fontSize, spaceW };
}

function drawSubtitle(ctx, cue, t, theme) {
  ctx.save();
  ctx.font = `${CAPTION_FONT_SIZE}px ${theme.fontSub}`;
  ctx.textBaseline = 'middle';
  const { lines, lineWidths, lineH, blockH, backdrop, spaceW } =
    captionLayout(cue, (text) => ctx.measureText(text).width);
  const { x: cxCap, y: cy } = CAPTION_CENTER;
  ctx.fillStyle = theme.subBg;
  roundRectPath(ctx, backdrop.x, backdrop.y, backdrop.w, backdrop.h, 26);
  ctx.fill();
  lines.forEach((line, li) => {
    const totalW = lineWidths[li];
    let x = cxCap - totalW / 2;
    const y = cy - blockH / 2 + lineH * (li + 0.5);
    ctx.textAlign = 'left';
    for (const word of line) {
      const active = t >= word.start && t < word.end;
      const spoken = t >= word.end;
      ctx.fillStyle = active ? (theme.id === 'bw' ? '#ffd23f' : theme.palette.yellow) : theme.subColor;
      ctx.globalAlpha = spoken || active ? 1 : 0.82;
      ctx.fillText(word.w, x, y);
      x += word.width + spaceW;
    }
  });
  ctx.restore();
}
