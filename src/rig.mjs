// Procedural stickman rig: joint hierarchy, pose keyframes, action library,
// expressions, forward kinematics, and character drawing.
//
// Character local space: origin at ground under the character, +x = facing
// direction, y down (canvas convention). Nominal height ~560px at scale 1.
// A Pose is a flat object of joint angles (radians):
//   rootX/rootY  root offset px (rootY negative = airborne)
//   rootRot      whole-body rotation around hip (falling, lying)
//   hipDrop      crouch/sit depth px (hip lowers, knees bend to compensate
//                only if the action also sets leg angles)
//   lean         torso lean, + = forward
//   headTilt     head tilt relative to torso, + = look down/forward
//   shL/shR      shoulder angle: 0 = arm hangs down, +PI/2 = forward
//                horizontal, PI = straight up, negative = behind back
//   elL/elR      elbow bend added to shoulder angle (+ bends forearm forward)
//   hipL/hipR    hip angle: 0 = leg down, + = forward
//   kneeL/kneeR  knee bend (shin angle = hip - knee)
// L = far-side limbs (drawn first, thinner), R = near-side.

import { sketchLine, sketchCircle, clamp, lerp, lerpAngle, easeInOut, easeOut, hashStr } from './drawutil.mjs';

export const PROPORTIONS = {
  headR: 72,       // V2: larger head reads better at Shorts size + close-ups
  torso: 178,      // hip -> neck (drawn as a 2-segment curved spine)
  neckToHead: 92,  // neck -> head center
  upperArm: 112,
  forearm: 102,
  thigh: 140,      // V2: longer legs, less top-heavy puppet proportions
  shin: 136,
  hipHeight: 268,  // hip above ground when standing straight
};

export const BASE_POSE = {
  rootX: 0, rootY: 0, rootRot: 0, hipDrop: 0,
  lean: 0.03, headTilt: 0,
  spine: 0,        // V2: spine curvature, + = chest rounds forward past lean
  weightShift: 0,  // V2: lateral CoM shift px toward facing side (support leg)
  shL: -0.14, elL: 0.22, shR: 0.14, elR: 0.22,
  hipL: -0.07, kneeL: 0.05, hipR: 0.07, kneeR: 0.05,
};

function pose(partial) { return { ...BASE_POSE, ...partial }; }

// Blend two poses (angle-aware). Used for action transitions so limbs never
// teleport between actions/scenes.
export function blendPose(a, b, f) {
  const out = {};
  for (const k of Object.keys(BASE_POSE)) {
    if (k === 'rootX' || k === 'rootY' || k === 'hipDrop' || k === 'weightShift') out[k] = lerp(a[k], b[k], f);
    else out[k] = lerpAngle(a[k], b[k], f);
  }
  return out;
}

// ---------------------------------------------------------------- actions
// Each action: (t, dur) => partial pose. t = seconds since action start,
// dur = seconds the action will run (for one-shots). Loops use t directly.

const TAU = Math.PI * 2;
// easeOutBack: fast approach, slight overshoot past 1, settle. The
// overshoot is what makes transitions feel alive instead of mechanical.
export function easeOutBack(f, s = 1.35) {
  const u = f - 1;
  return 1 + (s + 1) * u * u * u + s * u * u;
}

function walkCycle(t, speed, amp, lean, armAmp, bounce, ctx = {}) {
  // Feet planting: when the character actually translates (ctx.movedPx,
  // signed px since scene start, ctx.scale), derive gait phase from
  // distance travelled so stance feet move backward at ground speed
  // instead of sliding. Falls back to time-based phase when stationary.
  let ph;
  if (ctx.movedPx !== undefined && Math.abs(ctx.movedPx) > 1) {
    const stride = 2 * (PROPORTIONS.thigh + PROPORTIONS.shin) * Math.sin(amp) * (ctx.scale ?? 1);
    ph = (ctx.movedPx / stride) * Math.PI + (ctx.phase0 ?? 0);
  } else {
    ph = t * speed * TAU;
  }
  const s = Math.sin(ph), c = Math.cos(ph);
  return {
    lean, rootY: -Math.abs(Math.cos(ph)) * bounce,
    // V2 weight transfer: CoM shifts over the stance leg each step and the
    // pelvis drops slightly on the swing side — kills the gliding-puppet feel
    weightShift: Math.sin(ph) * 13,
    spine: 0.05 + Math.cos(ph * 2) * 0.02,
    hipR: amp * s, hipL: -amp * s,
    kneeR: Math.max(0, -c) * amp * 1.5 + 0.06,
    kneeL: Math.max(0, c) * amp * 1.5 + 0.06,
    shR: -armAmp * s + 0.05, shL: armAmp * s - 0.05,
    elR: 0.45 + armAmp * 0.4 * Math.max(0, s), elL: 0.45 + armAmp * 0.4 * Math.max(0, -s),
    headTilt: -lean * 0.5,
  };
}

export const ACTIONS = {
  idle(t) {
    const b = Math.sin(t * 1.6);
    return pose({
      rootY: b * 2.5, lean: 0.03 + b * 0.012,
      weightShift: Math.sin(t * 0.45) * 9, spine: 0.02 + b * 0.015,
      shL: -0.14 + b * 0.03, shR: 0.14 - b * 0.03,
      headTilt: Math.sin(t * 0.7) * 0.05,
    });
  },
  walk(t, dur, ctx) { return pose(walkCycle(t, 1.55, 0.52, 0.10, 0.42, 7, ctx)); },
  run(t, dur, ctx) {
    const p = walkCycle(t, 2.6, 0.85, 0.34, 0.7, 16, ctx);
    p.elR = 1.15; p.elL = 1.15; // arms pumped, elbows locked bent
    p.kneeR += 0.35; p.kneeL += 0.35;
    return pose(p);
  },
  carry(t, dur, ctx) {
    const p = walkCycle(t, 1.35, 0.44, -0.06, 0, 5, ctx);
    p.shR = 0.62; p.shL = 0.55; p.elR = 0.55; p.elL = 0.62; // both hands hold box front
    p.headTilt = 0.12;
    return pose(p);
  },
  push(t, dur, ctx) {
    const p = walkCycle(t, 0.95, 0.4, 0.5, 0, 3, ctx);
    p.shR = 1.32; p.shL = 1.22; p.elR = 0.12; p.elL = 0.2;
    p.hipDrop = 26; p.headTilt = -0.25;
    return pose(p);
  },
  wave(t) {
    return pose({
      shR: 2.58, elR: 0.3 + Math.sin(t * 7) * 0.45,
      shL: -0.18, elL: 0.3, lean: 0.02,
      headTilt: -0.08, rootY: Math.abs(Math.sin(t * 3.5)) * -4,
    });
  },
  point(t) {
    const emph = Math.sin(t * 2.6) * 0.05;
    return pose({
      shR: 1.48 + emph, elR: 0.04,
      shL: -0.52, elL: 1.85, // hand on hip
      lean: 0.12, headTilt: -0.05,
    });
  },
  explain(t) {
    // presenter gestures: near hand cycles open-palm beats, far hand supports
    const beat = Math.sin(t * 2.2), beat2 = Math.sin(t * 2.2 + 1.4);
    return pose({
      shR: 0.85 + beat * 0.38, elR: 0.55 + beat2 * 0.35,
      shL: 0.35 + beat2 * 0.22, elL: 0.85 + beat * 0.25,
      lean: 0.07 + beat * 0.02, headTilt: Math.sin(t * 1.1) * 0.07 - 0.03,
      rootY: Math.sin(t * 2.2) * 2,
    });
  },
  write(t) {
    // scribbling on an imaginary board in front/above
    const scrib = Math.sin(t * 5.2) * 0.16, scrib2 = Math.cos(t * 3.7) * 0.12;
    return pose({
      shR: 1.95 + scrib2, elR: 0.5 + scrib,
      shL: -0.3, elL: 1.5, lean: 0.1, headTilt: -0.18,
    });
  },
  think(t) {
    return pose({
      shR: 0.42, elR: 2.25,            // hand to chin
      shL: 0.28, elL: 1.95,            // far arm folded under
      lean: 0.14, spine: 0.16, weightShift: 8, headTilt: 0.3 + Math.sin(t * 0.9) * 0.04,
      hipR: 0.1, hipL: -0.12, kneeL: 0.14,
    });
  },
  scratch(t) {
    return pose({
      shR: 2.9, elR: 1.9 + Math.sin(t * 9) * 0.14, // hand behind head, scratching
      shL: -0.4, elL: 1.7, lean: 0.06, spine: 0.1, weightShift: -7, headTilt: 0.2,
    });
  },
  facepalm(t) {
    const shake = Math.sin(t * 1.8) * 0.05;
    return pose({
      shR: 0.95, elR: 2.35, shL: -0.16, elL: 0.35,
      lean: 0.18, spine: 0.22, headTilt: 0.36 + shake,
    });
  },
  celebrate(t) {
    // jump cycle with anticipation crouch + landing absorb:
    // crouch (wind-up) -> airborne arms-up -> land crouch -> recover
    const cyc = (t % 0.95) / 0.95;
    let rootY = 0, hipDrop = 0, armUp = 0, tuck = 0, lean = -0.05;
    if (cyc < 0.24) {           // anticipation
      const f = easeInOut(cyc / 0.24);
      hipDrop = 52 * f; lean = 0.22 * f; armUp = -f;
    } else if (cyc < 0.66) {    // airborne
      const f = (cyc - 0.24) / 0.42;
      rootY = -Math.sin(f * Math.PI) * 98;
      armUp = easeOut(clamp(f * 2.2, 0, 1));
      tuck = Math.sin(f * Math.PI);
      lean = -0.08;
    } else if (cyc < 0.84) {    // landing absorb
      const f = easeOut((cyc - 0.66) / 0.18);
      hipDrop = 44 * f; lean = 0.18 * f; armUp = 1 - f * 1.4;
    } else {                    // recover to neutral
      const f = easeInOut((cyc - 0.84) / 0.16);
      hipDrop = 44 * (1 - f); lean = 0.18 * (1 - f); armUp = -0.4 * (1 - f);
    }
    const wave = Math.sin(t * 9) * 0.16 * Math.max(0, armUp);
    return pose({
      rootY, hipDrop, lean, headTilt: -0.2 * Math.max(0, armUp) + 0.12 * (hipDrop / 52),
      shR: lerp(0.15, 2.68, armUp) + wave, elR: 0.25,
      shL: lerp(-0.15, -2.68, armUp) - wave, elL: 0.25,
      hipR: 0.38 * tuck + (hipDrop / 52) * 0.3, kneeR: 0.75 * tuck + (hipDrop / 52) * 0.8,
      hipL: -0.32 * tuck - (hipDrop / 52) * 0.28, kneeL: 0.6 * tuck + (hipDrop / 52) * 0.75,
    });
  },
  dance(t) {
    const s = Math.sin(t * 3.6), c = Math.cos(t * 3.6);
    return pose({
      rootY: -Math.abs(c) * 22, rootX: s * 16,
      lean: s * 0.14, headTilt: -s * 0.1,
      shR: 1.9 + s * 0.9, elR: 0.5 + Math.max(0, c) * 0.7,
      shL: -1.9 + s * 0.9, elL: 0.5 + Math.max(0, -c) * 0.7,
      hipR: 0.3 * Math.max(0, s), kneeR: 0.4 * Math.max(0, s),
      hipL: -0.3 * Math.max(0, -s), kneeL: 0.4 * Math.max(0, -s),
    });
  },
  clap(t) {
    const c = Math.abs(Math.sin(t * 5.5));
    return pose({
      shR: 1.05, elR: 0.25 + c * 0.35,
      shL: 0.95, elL: 0.25 + (1 - c) * 0.35,
      lean: 0.08, headTilt: -0.06, rootY: -c * 5,
    });
  },
  shrug(t) {
    const f = easeInOut(clamp(Math.sin(t * 1.7) * 0.5 + 0.5, 0, 1));
    return pose({
      shR: lerp(0.2, 0.95, f), elR: lerp(0.3, 1.15, f),
      shL: lerp(-0.2, -0.95, f), elL: lerp(0.3, 1.15, f),
      headTilt: lerp(0, 0.16, f), lean: 0.04,
      rootY: -f * 6,
    });
  },
  surprised(t, dur) {
    // one-shot: jump back, arms fling up, then settle tense
    const p = clamp(t / 0.45, 0, 1);
    const hop = Math.sin(p * Math.PI);
    const settle = easeOut(clamp((t - 0.45) / 0.8, 0, 1));
    return pose({
      rootX: -46 * easeOut(p), rootY: -hop * 66,
      lean: lerp(-0.28, -0.06, settle),
      shR: lerp(2.6, 0.55, settle), elR: lerp(0.3, 0.9, settle),
      shL: lerp(-2.6, -0.5, settle), elL: lerp(0.3, 0.9, settle),
      hipR: 0.32, kneeR: 0.3 + hop * 0.5, hipL: -0.34, kneeL: 0.28 + hop * 0.4,
      headTilt: -0.18,
    });
  },
  fall(t, dur) {
    // one-shot: tip backward, land lying, small bounce
    const p = clamp(t / Math.max(0.7, dur * 0.35), 0, 1);
    const rot = -1.42 * (p * p * (3 - 2 * p));
    const bounce = p >= 1 ? Math.sin(clamp((t - Math.max(0.7, dur * 0.35)) / 0.5, 0, 1) * Math.PI) * 0.05 : 0;
    const flail = (1 - p) * Math.sin(t * 14) * 0.7;
    return pose({
      rootRot: rot + bounce, hipDrop: 195 * p,
      shR: 2.4 + flail, shL: -2.4 - flail, elR: 0.4, elL: 0.4,
      hipR: 0.16, kneeR: 0.22, hipL: -0.1, kneeL: 0.3,
      headTilt: 0.25 * p,
    });
  },
  sit(t) {
    return pose({
      hipDrop: 118, lean: 0.06,
      hipR: 1.38, kneeR: 1.42, hipL: 1.3, kneeL: 1.5,
      shR: 0.42, elR: 0.5, shL: 0.3, elL: 0.62, // hands rest toward lap
      headTilt: 0.05 + Math.sin(t * 1.3) * 0.02,
      rootY: Math.sin(t * 1.6) * 1.5,
    });
  },
  type(t) {
    const tap = Math.sin(t * 11), tap2 = Math.sin(t * 11 + Math.PI);
    return pose({
      lean: 0.24, headTilt: 0.3, hipDrop: 14,
      shR: 0.78 + tap * 0.045, elR: 0.72 + tap2 * 0.07,
      shL: 0.7 + tap2 * 0.045, elL: 0.8 + tap * 0.07,
      hipR: 0.08, hipL: -0.1, kneeR: 0.12, kneeL: 0.16,
    });
  },
  phone(t) {
    const scroll = Math.max(0, Math.sin(t * 2.4)) ** 3; // periodic thumb flick
    return pose({
      lean: 0.18, headTilt: 0.52,
      shR: 0.52, elR: 1.28 + scroll * 0.16,
      shL: 0.44, elL: 1.42,
      rootY: Math.sin(t * 1.4) * 2,
    });
  },
  read(t) {
    const turn = Math.max(0, Math.sin(t * 1.25)) ** 8; // occasional page turn
    return pose({
      lean: 0.12, headTilt: 0.4,
      shR: 0.58 + turn * 0.3, elR: 1.05 - turn * 0.45,
      shL: 0.5, elL: 1.15,
    });
  },
  lift(t) {
    // deadlift cycle: crouch-grip -> stand overhead -> lower
    const cyc = (t % 2.6) / 2.6;
    const f = cyc < 0.42 ? easeInOut(cyc / 0.42) : cyc < 0.62 ? 1 : 1 - easeInOut((cyc - 0.62) / 0.38);
    return pose({
      hipDrop: lerp(88, 0, f), lean: lerp(0.62, -0.04, f),
      shR: lerp(0.5, 2.72, f), shL: lerp(0.42, -2.72, f),
      elR: lerp(0.1, 0.12, f), elL: lerp(0.1, 0.12, f),
      hipR: lerp(0.55, 0.1, f), kneeR: lerp(1.15, 0.08, f),
      hipL: lerp(-0.5, -0.1, f), kneeL: lerp(1.1, 0.08, f),
      headTilt: lerp(0.1, -0.24, f),
    });
  },
  balance(t) {
    const wob = Math.sin(t * 2.3) * 0.09 + Math.sin(t * 5.1) * 0.03;
    return pose({
      rootRot: wob, lean: 0.05,
      shR: 1.55 + Math.sin(t * 2.3 + 1) * 0.3, elR: 0.15,
      shL: -1.55 + Math.cos(t * 2.3) * 0.3, elL: 0.15,
      hipR: 0.06, kneeR: 0.08,
      hipL: -0.75, kneeL: 1.5, // far leg lifted behind
      headTilt: -0.05,
    });
  },
  bow(t) {
    const f = easeInOut(clamp(Math.sin(t * 1.5) * 0.5 + 0.5, 0, 1));
    return pose({
      lean: lerp(0.04, 0.55, f), spine: lerp(0, 0.38, f), headTilt: lerp(0, 0.3, f),
      shR: lerp(0.15, -0.85, f), elR: 0.3,
      shL: lerp(-0.15, 0.55, f), elL: lerp(0.3, 1.3, f),
    });
  },
  sleep(t) {
    const nod = Math.max(0, Math.sin(t * 0.9)) ** 2;
    return pose({
      lean: 0.3 + nod * 0.16, headTilt: 0.45 + nod * 0.3,
      shR: 0.1, elR: 0.3, shL: -0.12, elL: 0.3,
      hipDrop: 16, kneeR: 0.2, kneeL: 0.24,
      rootY: Math.sin(t * 1.1) * 2,
    });
  },
  // Seated focus-task family (generic: reading / manual / recipe /
  // instructions). All share the sit base so a character can stay in
  // one chair across interruption beats without pose pops; the held
  // prop (open-book / phone) is attached by the renderer, these poses
  // only supply body language. Page-turn / thumb-scroll beats are
  // periodic so muted viewing still shows progress.
  'sit-read'(t) {
    const turn = Math.max(0, Math.sin(t * 1.05)) ** 10; // page turn beat
    const scan = Math.sin(t * 0.9) * 0.05; // eyes/head travel the lines
    return pose({
      hipDrop: 118, lean: 0.16, spine: 0.1,
      hipR: 1.38, kneeR: 1.42, hipL: 1.3, kneeL: 1.5,
      shR: 0.62 + turn * 0.34, elR: 1.02 - turn * 0.5,
      shL: 0.54, elL: 1.12,
      headTilt: 0.42 + scan, rootY: Math.sin(t * 1.6) * 1.5,
    });
  },
  'sit-phone'(t) {
    const scroll = Math.max(0, Math.sin(t * 2.6)) ** 3;
    return pose({
      hipDrop: 118, lean: 0.24, spine: 0.16,
      hipR: 1.38, kneeR: 1.42, hipL: 1.3, kneeL: 1.5,
      shR: 0.66, elR: 1.34 + scroll * 0.18,
      shL: 0.5, elL: 1.18,
      headTilt: 0.56, rootY: Math.sin(t * 1.4) * 1.5,
    });
  },
  'sit-alert'(t, dur) {
    // interruption beat: head lifts and turns toward the stimulus,
    // one hand stays on the task prop, weight shifts toward it.
    const p = clamp(t / Math.max(0.45, dur * 0.5), 0, 1);
    const f = easeOut(p);
    return pose({
      hipDrop: 118, lean: lerp(0.16, 0.05, f), spine: lerp(0.1, 0.02, f),
      hipR: 1.38, kneeR: 1.42, hipL: 1.3, kneeL: 1.5,
      shR: lerp(0.62, 0.4, f), elR: lerp(1.02, 0.85, f),
      shL: 0.54, elL: 1.12,
      headTilt: lerp(0.42, 0.08, f), weightShift: lerp(0, 14, f),
      rootY: -Math.sin(p * Math.PI) * 7,
    });
  },
  scan(t) {
    // searching a held page/list: head sweeps, near hand traces lines
    // back and forth, shoulders tense. Generic "lost my place" beat.
    const sweep = Math.sin(t * 2.7);
    return pose({
      hipDrop: 118, lean: 0.22, spine: 0.14,
      hipR: 1.38, kneeR: 1.42, hipL: 1.3, kneeL: 1.5,
      shR: 0.78 + sweep * 0.22, elR: 0.86 - sweep * 0.3,
      shL: 0.54, elL: 1.12,
      headTilt: 0.46 + Math.sin(t * 2.7 + 0.7) * 0.09,
      weightShift: sweep * 8, rootY: Math.sin(t * 5.4) * 1.6,
    });
  },
  yield(t, dur) {
    // step-aside / let-pass: weight back, open palm toward the other
    // person, slight bow of the head. Pair with xTo moving aside.
    const p = clamp(t / Math.max(0.5, dur), 0, 1);
    const f = easeOut(clamp(p / 0.35, 0, 1)) * (p > 0.85 ? 1 - easeInOut((p - 0.85) / 0.15) * 0.4 : 1);
    return pose({
      lean: lerp(0.02, -0.1, f), spine: 0.04 * f,
      weightShift: lerp(0, -20, f), hipDrop: 10 * f,
      shR: lerp(0.14, 1.05, f), elR: lerp(0.3, 0.25, f),
      shL: lerp(-0.14, -0.55, f), elL: lerp(0.3, 0.7, f),
      hipR: 0.12 * f, kneeR: 0.16 * f, hipL: -0.2 * f, kneeL: 0.2 * f,
      headTilt: lerp(0, 0.14, f),
    });
  },
  listen(t) {
    // attentive listening: lean in, head tilted, periodic small nods,
    // hands quiet. The counterpart to explain.
    const nod = Math.max(0, Math.sin(t * 2.1)) ** 6;
    return pose({
      lean: 0.16, spine: 0.08, weightShift: 10,
      shR: 0.28, elR: 1.95, shL: 0.2, elL: 1.55,
      headTilt: 0.18 + nod * 0.16,
      rootY: Math.sin(t * 1.6) * 1.6,
    });
  },
  give(t, dur) {
    // extend the holding hand toward the receiver and hold the offer;
    // the item itself eases palm-to-palm via holds[].transfer.
    const p = clamp(t / Math.max(0.5, dur), 0, 1);
    const f = easeOut(clamp(p / 0.4, 0, 1));
    return pose({
      lean: lerp(0.02, 0.18, f), weightShift: lerp(0, 16, f),
      shR: lerp(0.4, 1.25, f), elR: lerp(0.9, 0.18, f),
      shL: -0.2, elL: 0.5,
      hipR: 0.14 * f, kneeR: 0.1, hipL: -0.12 * f, kneeL: 0.12,
      headTilt: lerp(0, 0.1, f),
    });
  },
  receive(t, dur) {
    // reach out with both hands, take, draw the item in toward chest.
    const p = clamp(t / Math.max(0.5, dur), 0, 1);
    const reachF = easeOut(clamp(p / 0.45, 0, 1));
    const drawF = easeInOut(clamp((p - 0.55) / 0.45, 0, 1));
    return pose({
      lean: lerp(0.04, 0.2, reachF) - 0.12 * drawF,
      weightShift: lerp(0, 14, reachF) - 8 * drawF,
      shR: lerp(0.3, 1.2, reachF) - 0.45 * drawF,
      elR: lerp(0.6, 0.22, reachF) + 0.75 * drawF,
      shL: lerp(0.24, 1.0, reachF) - 0.4 * drawF,
      elL: lerp(0.7, 0.35, reachF) + 0.7 * drawF,
      headTilt: lerp(0.05, 0.22, reachF) - 0.1 * drawF,
    });
  },
  handshake(t, dur) {
    // V2: greeting handshake. The renderer IK-pins handR to the shared
    // contact point; this pose supplies the body language around it:
    // anticipation lean-back, step-in weight shift, pump follow-through.
    const p = clamp(t / Math.max(0.5, dur), 0, 1);
    const pump = Math.sin(clamp((p - 0.25) / 0.55, 0, 1) * Math.PI * 3) *
      clamp((p - 0.25) / 0.12, 0, 1) * clamp((0.92 - p) / 0.12, 0, 1);
    const stepIn = easeOut(clamp(p / 0.3, 0, 1));
    return pose({
      lean: lerp(-0.04, 0.14, stepIn) + pump * 0.02,
      spine: 0.05,
      weightShift: lerp(-6, 16, stepIn),
      rootY: pump * 3.5,
      shR: 0.92 + pump * 0.07, elR: 0.32,
      shL: -0.3, elL: 0.5,
      hipR: 0.16 * stepIn, kneeR: 0.1, hipL: -0.14 * stepIn, kneeL: 0.12,
      headTilt: -0.04,
    });
  },
};

export const ACTION_IDS = Object.keys(ACTIONS);

// Evaluate a character's action track at scene time t.
// track: [{action, at}] sorted by at (seconds). Blends 0.32s between actions.
// prevPose: pose at end of previous scene (for cross-scene continuity) —
// blended in over the first 0.35s when provided.
export function evalActionTrack(track, t, sceneDur, prevPose = null, ctx = {}) {
  let cur = null;
  for (let i = 0; i < track.length; i++) {
    const seg = track[i];
    const segEnd = i + 1 < track.length ? track[i + 1].at : sceneDur;
    if (t < seg.at) break;
    const fn = ACTIONS[seg.action] ?? ACTIONS.idle;
    const p = fn(t - seg.at, Math.max(0.1, segEnd - seg.at), ctx);
    if (cur === null) {
      cur = p;
    } else {
      // overshoot blend: limbs settle with a slight follow-through past
      // the target pose instead of stopping dead (easeOutBack, capped)
      const bf = clamp((t - seg.at) / 0.38, 0, 1);
      const f = Math.min(1.12, easeOutBack(bf));
      cur = bf >= 1 ? p : blendPose(cur, p, f);
    }
    if (t < segEnd) break;
    cur = p; // fully into this segment, keep for next blend base
  }
  if (cur === null) cur = ACTIONS.idle(t, sceneDur);
  if (prevPose && t < 0.35) {
    cur = blendPose(prevPose, cur, easeInOut(t / 0.35));
  }
  return cur;
}

// Pose at the very end of a track (for next scene's continuity blend).
export function endPose(track, sceneDur) {
  return evalActionTrack(track, Math.max(0, sceneDur - 1 / 30), sceneDur, null);
}

// ------------------------------------------------------------- expressions
export const EXPRESSIONS = ['neutral', 'happy', 'sad', 'surprised', 'thinking', 'worried', 'excited', 'tired', 'angry', 'love'];

// V2 parametric face: every expression is a point in a continuous parameter
// space, so expressions CROSS-FADE (brows/mouth/eyes morph) instead of
// popping, and gaze can be directed independently (look at partner, look
// up while thinking, glance at a prop).
//   browRaise -1..1, browAngle -1..1 (inner ends down = angry),
//   eyeOpen 0..1, eyeSquint 0..1, mouthCurve -1..1, mouthOpen 0..1,
//   mouthWobble 0..1 (worried), blush 0..1, hearts bool
export const FACE_PARAMS = {
  neutral:   { browRaise: 0.1, browAngle: 0, eyeOpen: 1, eyeSquint: 0, mouthCurve: 0.35, mouthOpen: 0, mouthWobble: 0, blush: 0 },
  happy:     { browRaise: 0.35, browAngle: 0.1, eyeOpen: 0.15, eyeSquint: 0.85, mouthCurve: 0.85, mouthOpen: 0.08, mouthWobble: 0, blush: 0.7 },
  sad:       { browRaise: 0.25, browAngle: -0.85, eyeOpen: 0.8, eyeSquint: 0.1, mouthCurve: -0.8, mouthOpen: 0, mouthWobble: 0, blush: 0 },
  surprised: { browRaise: 1, browAngle: 0.15, eyeOpen: 1.35, eyeSquint: 0, mouthCurve: 0, mouthOpen: 0.85, mouthWobble: 0, blush: 0 },
  thinking:  { browRaise: 0.45, browAngle: -0.35, eyeOpen: 0.85, eyeSquint: 0.45, mouthCurve: -0.05, mouthOpen: 0, mouthWobble: 0, blush: 0 },
  worried:   { browRaise: 0.55, browAngle: -0.95, eyeOpen: 1.05, eyeSquint: 0, mouthCurve: -0.35, mouthOpen: 0.1, mouthWobble: 1, blush: 0 },
  excited:   { browRaise: 0.8, browAngle: 0.2, eyeOpen: 0.2, eyeSquint: 0.9, mouthCurve: 1, mouthOpen: 0.75, mouthWobble: 0, blush: 0.9 },
  tired:     { browRaise: -0.25, browAngle: -0.2, eyeOpen: 0.35, eyeSquint: 0.3, mouthCurve: -0.15, mouthOpen: 0.4, mouthWobble: 0, blush: 0 },
  angry:     { browRaise: -0.55, browAngle: 1, eyeOpen: 0.9, eyeSquint: 0.55, mouthCurve: -0.7, mouthOpen: 0.12, mouthWobble: 0, blush: 0 },
  love:      { browRaise: 0.5, browAngle: 0.1, eyeOpen: 0.2, eyeSquint: 0.8, mouthCurve: 0.95, mouthOpen: 0.5, mouthWobble: 0, blush: 1, hearts: true },
};

export function blendFaceParams(a, b, f) {
  const out = {};
  for (const k of Object.keys(FACE_PARAMS.neutral)) out[k] = lerp(a[k] ?? 0, b[k] ?? 0, f);
  out.hearts = f < 0.5 ? a.hearts : b.hearts;
  return out;
}

// Face drawing inside head circle. (cx,cy) head center, r radius, facing +1/-1.
// opts: {params} pre-blended FACE_PARAMS, {gaze:{x,y}} -1..1 pupil offset,
// {blink} 0..1. Legacy callers may pass expression name only.
export function drawFace(ctx, cx, cy, r, expression, theme, facing = 1, blink = 0, frameSeed = 0, opts = {}) {
  const P = opts.params ?? FACE_PARAMS[expression] ?? FACE_PARAMS.neutral;
  const gaze = opts.gaze ?? { x: 0, y: 0 };
  const ink = theme.ink;
  ctx.strokeStyle = ink; ctx.fillStyle = ink;
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  const fx = cx + facing * r * 0.16;
  const eyeY = cy - r * 0.12;
  const eyeDX = r * 0.34;
  const lw = Math.max(4, theme.lineWidth * 0.42);
  ctx.lineWidth = lw;
  const dot = (x, y, rad) => { ctx.beginPath(); ctx.arc(x, y, rad, 0, TAU); ctx.fill(); };
  const line = (x1, y1, x2, y2) => sketchLine(ctx, x1, y1, x2, y2, { wobble: 1.2, seed: 777 + frameSeed, boil: theme.boil * 0.5, frameSeed });

  const open = clamp(P.eyeOpen * (1 - blink), 0, 1.4);
  // eyes
  for (const s of [-1, 1]) {
    const ex = fx + s * eyeDX;
    if (P.hearts) { drawHeart(ctx, ex, eyeY, r * 0.17, theme.palette.red); continue; }
    if (open < 0.28) {
      // closed happy arc, depth scales with squint
      const d = r * (0.05 + 0.11 * P.eyeSquint);
      ctx.beginPath();
      ctx.moveTo(ex - r * 0.15, eyeY + d * 0.4);
      ctx.quadraticCurveTo(ex, eyeY - d, ex + r * 0.15, eyeY + d * 0.4);
      ctx.stroke();
    } else {
      const pupilR = r * 0.075 * clamp(open, 0.55, 1.25);
      const gx = gaze.x * r * 0.09 + facing * r * 0.02;
      const gy = gaze.y * r * 0.07;
      if (open > 1.12) { // wide surprised eye white
        ctx.lineWidth = lw * 0.8;
        ctx.beginPath(); ctx.arc(ex, eyeY, r * 0.15, 0, TAU); ctx.stroke();
        ctx.lineWidth = lw;
      }
      dot(ex + gx, eyeY + gy, pupilR);
      if (P.eyeSquint > 0.25) { // upper lid line pressing down
        const lidY = eyeY - r * 0.13 * open + P.eyeSquint * r * 0.05;
        line(ex - r * 0.14, lidY, ex + r * 0.14, lidY + (s === facing ? -r * 0.02 : r * 0.02));
      }
    }
  }
  // brows: raise + inner-end angle, continuous
  const browBaseY = eyeY - r * 0.3 - P.browRaise * r * 0.11;
  for (const s of [-1, 1]) {
    const innerX = fx + s * (eyeDX - r * 0.15), outerX = fx + s * (eyeDX + r * 0.17);
    const innerY = browBaseY + P.browAngle * r * 0.13;
    const outerY = browBaseY - P.browAngle * r * 0.05 - Math.abs(P.browRaise) * r * 0.02;
    // slight arch via quadratic
    ctx.beginPath();
    ctx.moveTo(outerX, outerY);
    ctx.quadraticCurveTo((innerX + outerX) / 2, Math.min(innerY, outerY) - r * 0.05, innerX, innerY);
    ctx.stroke();
  }
  // nose hint (small hook toward facing) — subtle, adds face structure
  ctx.lineWidth = lw * 0.7;
  ctx.beginPath();
  ctx.moveTo(fx + facing * r * 0.1, cy + r * 0.02);
  ctx.quadraticCurveTo(fx + facing * r * 0.17, cy + r * 0.13, fx + facing * r * 0.08, cy + r * 0.17);
  ctx.stroke();
  ctx.lineWidth = lw;
  // mouth: curve + open + wobble, continuous
  const my = cy + r * 0.36, mx = fx + gaze.x * r * 0.02;
  const mw = r * (0.2 + 0.14 * Math.abs(P.mouthCurve));
  if (P.mouthWobble > 0.15) {
    ctx.beginPath();
    const amp = r * 0.05 * P.mouthWobble;
    for (let i = 0; i <= 6; i++) {
      const x = mx - mw + (i / 6) * mw * 2;
      const y = my + (i % 2 ? -amp : amp) + P.mouthCurve * -r * 0.04;
      i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
    }
    ctx.stroke();
  } else if (P.mouthOpen > 0.18) {
    const oh = r * (0.08 + 0.2 * P.mouthOpen);
    ctx.beginPath();
    ctx.ellipse(mx, my + oh * 0.25, mw * (0.55 + 0.3 * P.mouthOpen), oh, 0, 0, TAU);
    if (P.mouthCurve > 0.4) { ctx.fillStyle = theme.palette.red; ctx.fill(); ctx.fillStyle = ink; }
    else ctx.stroke();
    if (P.mouthCurve > 0.4) { // smile corners over open mouth
      ctx.beginPath();
      ctx.moveTo(mx - mw, my - r * 0.06);
      ctx.quadraticCurveTo(mx, my + oh * 0.9, mx + mw, my - r * 0.06);
      ctx.stroke();
    }
  } else {
    ctx.beginPath();
    ctx.moveTo(mx - mw, my - P.mouthCurve * r * 0.1);
    ctx.quadraticCurveTo(mx, my + P.mouthCurve * r * 0.34, mx + mw, my - P.mouthCurve * r * 0.1);
    ctx.stroke();
  }
  // blush
  if (theme.fillProps && P.blush > 0.05) {
    ctx.fillStyle = theme.palette.pink; ctx.globalAlpha = 0.55 * P.blush;
    for (const s of [-1, 1]) { ctx.beginPath(); ctx.ellipse(fx + s * r * 0.52, cy + r * 0.22, r * 0.16, r * 0.1, 0, 0, TAU); ctx.fill(); }
    ctx.globalAlpha = 1;
  }
}

export function drawHeart(ctx, cx, cy, s, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(cx, cy + s * 0.9);
  ctx.bezierCurveTo(cx - s * 1.5, cy - s * 0.1, cx - s * 0.75, cy - s * 1.15, cx, cy - s * 0.35);
  ctx.bezierCurveTo(cx + s * 0.75, cy - s * 1.15, cx + s * 1.5, cy - s * 0.1, cx, cy + s * 0.9);
  ctx.fill();
}

// ------------------------------------------------------------ FK + drawing
// Compute joint positions in design space.
// root: {x, groundY, scale, facing}
export function forwardKinematics(p, root) {
  const P = PROPORTIONS, s = root.scale, f = root.facing;
  const hip = {
    // V2: weightShift translates the whole upper body over the support leg
    x: root.x + (p.rootX + (p.weightShift ?? 0)) * s * f,
    y: root.groundY - (P.hipHeight - p.hipDrop) * s + p.rootY * s,
  };
  const rot = p.rootRot * f;
  const rotPt = (pt) => {
    if (!rot) return pt;
    const dx = pt.x - hip.x, dy = pt.y - hip.y;
    const c = Math.cos(rot), sn = Math.sin(rot);
    return { x: hip.x + dx * c - dy * sn, y: hip.y + dx * sn + dy * c };
  };
  const limb = (from, angle, len) => ({
    x: from.x + Math.sin(angle) * len * s * f,
    y: from.y + Math.cos(angle) * len * s,
  });
  // V2 curved spine: hip -> chest (lean) -> neck (lean + spine), so the
  // torso bends instead of rotating as one rigid plank.
  const spineA = p.lean + (p.spine ?? 0);
  const chest = {
    x: hip.x + Math.sin(p.lean) * P.torso * 0.52 * s * f,
    y: hip.y - Math.cos(p.lean) * P.torso * 0.52 * s,
  };
  const neck = {
    x: chest.x + Math.sin(spineA) * P.torso * 0.48 * s * f,
    y: chest.y - Math.cos(spineA) * P.torso * 0.48 * s,
  };
  const headA = spineA + p.headTilt;
  const head = {
    x: neck.x + Math.sin(headA) * P.neckToHead * s * f,
    y: neck.y - Math.cos(headA) * P.neckToHead * s,
  };
  const shoulderBase = {
    x: neck.x - Math.sin(spineA) * 16 * s * f,
    y: neck.y + Math.cos(spineA) * 16 * s,
  };
  const mkArm = (sh, el, sideOff) => {
    const shoulder = { x: shoulderBase.x + sideOff * s * f, y: shoulderBase.y };
    const elbow = limb(shoulder, sh, P.upperArm);
    const hand = limb(elbow, sh + el, P.forearm);
    return { shoulder, elbow, hand };
  };
  const mkLeg = (hipA, knee, sideOff) => {
    const hipJ = { x: hip.x + sideOff * s * f, y: hip.y };
    const kneeJ = limb(hipJ, hipA, P.thigh);
    const foot = limb(kneeJ, hipA - knee, P.shin);
    return { hip: hipJ, knee: kneeJ, foot };
  };
  const armL = mkArm(p.shL, p.elL, -7), armR = mkArm(p.shR, p.elR, 7);
  const legL = mkLeg(p.hipL, p.kneeL, -8), legR = mkLeg(p.hipR, p.kneeR, 8);
  const J = {
    hip, chest, neck, head, headR: P.headR * s,
    shoulderL: armL.shoulder, elbowL: armL.elbow, handL: armL.hand,
    shoulderR: armR.shoulder, elbowR: armR.elbow, handR: armR.hand,
    hipL: legL.hip, kneeL: legL.knee, footL: legL.foot,
    hipR: legR.hip, kneeR: legR.knee, footR: legR.foot,
  };
  for (const k of Object.keys(J)) if (k !== 'headR') J[k] = rotPt(J[k]);
  return J;
}

// Two-bone IK: given root joint a, target, segment lengths, and bend sign,
// return {mid, end} joint positions. End reaches the target exactly when in
// range, stretches toward it when out of range. bend: +1/-1 picks which
// side the elbow/knee pops to.
export function solveTwoBone(a, target, l1, l2, bend = 1) {
  const dx = target.x - a.x, dy = target.y - a.y;
  const dist = Math.hypot(dx, dy) || 0.001;
  const d = clamp(dist, Math.abs(l1 - l2) + 0.001, l1 + l2 - 0.001);
  const cosA = clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1);
  const theta = Math.atan2(dy, dx);
  const midAngle = theta + bend * Math.acos(cosA);
  const mid = { x: a.x + Math.cos(midAngle) * l1, y: a.y + Math.sin(midAngle) * l1 };
  const end = { x: a.x + (dx / dist) * Math.min(dist, l1 + l2 - 0.001), y: a.y + (dy / dist) * Math.min(dist, l1 + l2 - 0.001) };
  return { mid, end };
}

// look: {hair:'none'|'cap'|'bun'|'spiky'|'mohawk', shirt:'red'|...|null, glasses:bool}
// opts.ik: {handR|handL|footR|footL: {x, y, blend}} — IK targets in design
// space; blend 0..1 mixes FK pose limb into IK limb (reach in/out).
// Returns joints (for held-prop attachment).
export function drawCharacter(ctx, p, root, expression, look, theme, t, frameSeed, opts = {}) {
  const J = forwardKinematics(p, root);
  const s = root.scale, f = root.facing;
  // IK overrides: blend FK limb joints toward two-bone IK solution.
  // Elbows bend down/back, knees bend forward (signs in design space).
  if (opts.ik) {
    const P = PROPORTIONS;
    const apply = (rootJ, midKey, endKey, target, l1, l2, bend) => {
      if (!target || target.blend <= 0) return;
      const sol = solveTwoBone(J[rootJ], target, l1 * s, l2 * s, bend);
      const b = clamp(target.blend, 0, 1);
      J[midKey] = { x: lerp(J[midKey].x, sol.mid.x, b), y: lerp(J[midKey].y, sol.mid.y, b) };
      J[endKey] = { x: lerp(J[endKey].x, sol.end.x, b), y: lerp(J[endKey].y, sol.end.y, b) };
    };
    apply('shoulderR', 'elbowR', 'handR', opts.ik.handR, P.upperArm, P.forearm, f);
    apply('shoulderL', 'elbowL', 'handL', opts.ik.handL, P.upperArm, P.forearm, f);
    apply('hipR', 'kneeR', 'footR', opts.ik.footR, P.thigh, P.shin, -f);
    apply('hipL', 'kneeL', 'footL', opts.ik.footL, P.thigh, P.shin, -f);
  }
  const lw = theme.lineWidth * s;
  const seed = hashStr(look?.seedKey ?? 'char');
  const boil = theme.boil;
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';

  // V2 contact shadow: soft halo + darker core under the feet; shrinks and
  // lightens as the character leaves the ground (jump height cue).
  if (theme.id !== 'whiteboard') {
    const air = clamp(-p.rootY / 110, 0, 1);
    const sx = root.x + (p.rootX + (p.weightShift ?? 0) * 0.7) * s * f;
    ctx.fillStyle = theme.id === 'color' ? `rgba(60,50,30,${0.13 * (1 - air * 0.55)})` : `rgba(0,0,0,${0.09 * (1 - air * 0.5)})`;
    ctx.beginPath();
    ctx.ellipse(sx, root.groundY + 12 * s, 132 * s * (1 - air * 0.3), 21 * s, 0, 0, TAU);
    ctx.fill();
    ctx.fillStyle = theme.id === 'color' ? `rgba(60,50,30,${0.17 * (1 - air * 0.7)})` : `rgba(0,0,0,${0.12 * (1 - air * 0.65)})`;
    ctx.beginPath();
    ctx.ellipse(sx, root.groundY + 10 * s, 84 * s * (1 - air * 0.35), 13 * s, 0, 0, TAU);
    ctx.fill();
  }

  const limbLine = (a, b, width, color, sd) => {
    ctx.strokeStyle = color; ctx.lineWidth = width;
    sketchLine(ctx, a.x, a.y, b.x, b.y, { wobble: theme.wobble * s, seed: seed + sd, boil: boil * s, frameSeed });
  };
  const farColor = theme.id === 'color' ? shade(theme.ink, 0.35) : theme.ink;
  const farW = lw * 0.82;

  // far limbs
  limbLine(J.hipL, J.kneeL, farW, farColor, 11);
  limbLine(J.kneeL, J.footL, farW, farColor, 12);
  limbLine(J.shoulderL, J.elbowL, farW, farColor, 13);
  limbLine(J.elbowL, J.handL, farW, farColor, 14);
  // torso: V2 curved spine (hip -> chest -> neck); shirt is a thick colored
  // stroke following the curve, tapering toward the waist.
  if (theme.fillProps && look?.shirt && theme.palette[look.shirt]) {
    ctx.strokeStyle = theme.palette[look.shirt];
    ctx.lineCap = 'round';
    ctx.lineWidth = lw * 2.7;
    sketchLine(ctx, J.hip.x, J.hip.y, J.chest.x, J.chest.y, { wobble: theme.wobble * s, seed: seed + 20, boil: boil * s, frameSeed });
    ctx.lineWidth = lw * 3.2;
    sketchLine(ctx, J.chest.x, J.chest.y, J.neck.x, J.neck.y, { wobble: theme.wobble * s, seed: seed + 21, boil: boil * s, frameSeed });
  }
  limbLine(J.hip, J.chest, lw, theme.ink, 20);
  limbLine(J.chest, J.neck, lw, theme.ink, 25);
  // near limbs
  limbLine(J.hipR, J.kneeR, lw, theme.ink, 21);
  limbLine(J.kneeR, J.footR, lw, theme.ink, 22);
  limbLine(J.shoulderR, J.elbowR, lw, theme.ink, 23);
  limbLine(J.elbowR, J.handR, lw, theme.ink, 24);
  // V2 hands: palm + three finger ticks oriented along the forearm;
  // grip hands (opts.grip: 'handR'|'handL'|'both') curl fingers closed so
  // held props / handshake contact read as an actual grasp.
  const drawHand = (hand, elbow, grip, sd) => {
    const ang = Math.atan2(hand.y - elbow.y, hand.x - elbow.x);
    const palmR = lw * 0.62;
    ctx.fillStyle = theme.palette.skin; // opaque palm in every theme
    ctx.beginPath(); ctx.arc(hand.x, hand.y, palmR, 0, TAU); ctx.fill();
    ctx.strokeStyle = theme.ink; ctx.lineWidth = lw * 0.72;
    ctx.beginPath(); ctx.arc(hand.x, hand.y, palmR, 0, TAU); ctx.stroke();
    ctx.lineWidth = lw * 0.6;
    for (let i = -1; i <= 1; i++) {
      const fa = ang + i * (grip ? 0.95 : 0.42);
      const fl = lw * (grip ? 0.85 : 1.15);
      const x1 = hand.x + Math.cos(ang) * palmR * 0.55, y1 = hand.y + Math.sin(ang) * palmR * 0.55;
      sketchLine(ctx, x1, y1, x1 + Math.cos(fa) * fl, y1 + Math.sin(fa) * fl,
        { wobble: 1.2 * s, seed: seed + sd + i, boil: boil * s, frameSeed });
    }
    // thumb
    const ta = ang + f * (grip ? 1.5 : 1.05);
    sketchLine(ctx, hand.x, hand.y, hand.x + Math.cos(ta) * lw * 0.95, hand.y + Math.sin(ta) * lw * 0.95,
      { wobble: 1.2 * s, seed: seed + sd + 5, boil: boil * s, frameSeed });
  };
  drawHand(J.handL, J.elbowL, opts.grip === 'handL' || opts.grip === 'both', 31);
  drawHand(J.handR, J.elbowR, opts.grip === 'handR' || opts.grip === 'both', 38);
  // V2 feet: heel->toe shoe shape; toe lifts when the foot is swinging
  // (above ground), flat plant when in contact — sells foot locking.
  const drawFoot = (foot, knee, sd) => {
    const lift = clamp((root.groundY - foot.y) / 90, 0, 1);
    const toeLift = lift * 16 * s;
    const heel = { x: foot.x - 12 * s * f, y: foot.y - lift * 6 * s };
    const toe = { x: foot.x + 34 * s * f, y: foot.y - toeLift };
    ctx.strokeStyle = theme.ink; ctx.lineWidth = lw * 0.95;
    sketchLine(ctx, heel.x, heel.y, toe.x, toe.y, { wobble: 1.4 * s, seed: seed + sd, boil: boil * s, frameSeed });
    // ankle connector + toe cap
    ctx.lineWidth = lw * 0.8;
    sketchLine(ctx, foot.x, foot.y, heel.x, heel.y, { wobble: 1.2 * s, seed: seed + sd + 1, boil: boil * s, frameSeed });
    sketchLine(ctx, toe.x, toe.y, toe.x - 4 * s * f, toe.y - 9 * s, { wobble: 1.2 * s, seed: seed + sd + 2, boil: boil * s, frameSeed });
  };
  drawFoot(J.footL, J.kneeL, 45);
  drawFoot(J.footR, J.kneeR, 48);
  // head: ALWAYS opaque-filled (skin color; white in bw/whiteboard) so
  // background elements never show through the face, even when the
  // theme disables prop fills (fillProps:false).
  ctx.fillStyle = theme.palette.skin;
  ctx.beginPath(); ctx.arc(J.head.x, J.head.y, J.headR, 0, TAU); ctx.fill();
  ctx.strokeStyle = theme.ink; ctx.lineWidth = lw;
  sketchCircle(ctx, J.head.x, J.head.y, J.headR, J.headR, { wobble: theme.wobble * s, seed: seed + 40, boil: boil * s, frameSeed });

  drawHair(ctx, J, look, theme, f, s, seed, frameSeed);
  // blink: 0.12s every ~3.4s, offset per character
  const blinkPhase = ((t + (seed % 100) / 37) % 3.4);
  const blink = blinkPhase < 0.12 ? Math.sin((blinkPhase / 0.12) * Math.PI) : 0;
  drawFace(ctx, J.head.x, J.head.y, J.headR, expression, theme, f, blink, frameSeed, { params: opts.faceParams, gaze: opts.gaze });
  if (look?.glasses) {
    ctx.strokeStyle = theme.ink; ctx.lineWidth = Math.max(3.5, lw * 0.34);
    const fx = J.head.x + f * J.headR * 0.16, ey = J.head.y - J.headR * 0.12;
    for (const sd of [-1, 1]) {
      ctx.beginPath(); ctx.arc(fx + sd * J.headR * 0.34, ey, J.headR * 0.27, 0, TAU); ctx.stroke();
    }
    sketchLine(ctx, fx - J.headR * 0.07, ey, fx + J.headR * 0.07, ey, { wobble: 1, seed: seed + 50 });
  }
  return J;
}

function drawHair(ctx, J, look, theme, f, s, seed, frameSeed) {
  const hair = look?.hair ?? 'none';
  if (hair === 'none') return;
  const { x: cx, y: cy } = J.head, r = J.headR;
  ctx.lineCap = 'round';
  if (hair === 'cap') {
    ctx.fillStyle = theme.fillProps ? theme.palette.blue : theme.ink;
    ctx.beginPath();
    ctx.arc(cx, cy - r * 0.08, r * 1.02, Math.PI * 1.02, Math.PI * 1.98);
    ctx.closePath(); ctx.fill();
    // brim toward facing
    ctx.beginPath();
    ctx.ellipse(cx + f * r * 0.95, cy - r * 0.32, r * 0.55, r * 0.14, f * 0.12, 0, TAU);
    ctx.fill();
  } else if (hair === 'bun') {
    ctx.fillStyle = theme.palette.skin; // opaque bun, same occlusion rule as head
    ctx.beginPath(); ctx.arc(cx - f * r * 0.72, cy - r * 0.78, r * 0.34, 0, TAU); ctx.fill();
    ctx.strokeStyle = theme.ink; ctx.lineWidth = theme.lineWidth * s * 0.8;
    sketchCircle(ctx, cx - f * r * 0.72, cy - r * 0.78, r * 0.34, r * 0.34, { wobble: 2 * s, seed: seed + 60, boil: theme.boil * s, frameSeed });
    // hair sweep
    ctx.beginPath(); ctx.arc(cx, cy, r * 0.98, Math.PI * 1.05, Math.PI * 1.75); ctx.stroke();
  } else if (hair === 'spiky' || hair === 'mohawk') {
    ctx.strokeStyle = theme.fillProps && hair === 'mohawk' ? theme.palette.red : theme.ink;
    ctx.lineWidth = theme.lineWidth * s * 0.75;
    const n = hair === 'mohawk' ? 5 : 7;
    for (let i = 0; i < n; i++) {
      const a = Math.PI * (1.12 + (i / (n - 1)) * 0.76);
      const x1 = cx + Math.cos(a) * r * 0.95, y1 = cy + Math.sin(a) * r * 0.95;
      const len = r * (hair === 'mohawk' ? 0.55 : 0.34) * (1 - Math.abs(i / (n - 1) - 0.5) * 0.7);
      sketchLine(ctx, x1, y1, x1 + Math.cos(a) * len, y1 + Math.sin(a) * len, { wobble: 2 * s, seed: seed + 70 + i, boil: theme.boil * s, frameSeed });
    }
  }
}

// lighten a hex color toward white by f (0..1) — for far-side limbs
function shade(hex, f) {
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  const m = (v) => Math.round(v + (255 - v) * f);
  return `rgb(${m(r)},${m(g)},${m(b)})`;
}
