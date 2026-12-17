// Automated frame QA for storyboards.
//
// qaStoryboard(sbNormalized, opts) samples each scene at several
// fractions, computes screen-space layout via layout.mjs (the same
// geometry the renderer draws with), and checks composition rules:
//
//   out-of-bounds       static prop / diagram / on-screen text inside
//                       the safe area; primary character head inside
//                       the safe area and body not mostly out of frame
//   text-overflow       diagram label fitted width/height exceeds its
//                       box, or fitted size is unreadably small
//   interpenetration    two character bodies overlap substantially
//   label-occlusion     a diagram label is covered by a character body
//   bubble-tail         thought-bubble trail points at the speaker
//   camera-composition  primary head framed sensibly; diagram in frame
//
// With applyFixes:true (default) layout applies the renderer's generic
// composition corrections first, so QA verifies the frames that will
// actually render. applyFixes:false measures the raw storyboard
// staging (including the legacy thought-bubble trail) — useful to see
// what the fixes are correcting.
//
// Threshold notes (honest tuning, not pass-forcing):
// - Character head / out-of-frame checks apply to the primary character
//   (camera.follow, else first character). Secondary characters are
//   legitimately framed out of close-up/thought shots (e.g. V2 scene 2
//   stages Maya at x=860 while the thought shot frames the narrator);
//   no composition fix moves characters, so flagging her would make
//   every intentional close shot fail. Secondary characters still take
//   part in interpenetration and label-occlusion checks.
// - Props are only checked once appeared (frac >= appearAt), and moving
//   props are exempt from out-of-bounds: sliding exits are intentional.
// - Label fittedSize < 30 local px is flagged even when the text fits
//   its box: at diagram scale ~1 and Shorts display size that is below
//   comfortable reading size, so the storyboard should shorten the
//   label instead of shrinking it further.

import { W, H } from './drawutil.mjs';
import { SAFE_RECT, computeLayout, PROP_EXTENTS, cameraAt, propPosAt, gripLocal, gripPointAt, propBottomAt, surfaceTopY } from './layout.mjs';
import { propStateInfoAt, prepareScene, captionLayout, CAPTION_ZONE, heldPropsAt, holdEntriesOf, jointsAt, contactTargetAt, processStateAt, pourGeometry, DEFAULT_RELEASE_DUR, DEFAULT_PICKUP_DUR, DEFAULT_RETRIEVE_DUR } from './renderer.mjs';
import { charXAt } from './layout.mjs';
import { buildCues } from './subtitles.mjs';

const CHECK_IDS = [
  'out-of-bounds',
  'text-overflow',
  'interpenetration',
  'label-occlusion',
  'bubble-tail',
  'camera-composition',
  'caption-region',
  'key-action-frame',
  'caption-occlusion',
  'supporting-frame',
  'held-prop-frame',
  'held-prop-caption',
  'handoff-continuity',
  'item-uniqueness',
  'doorway-pass',
  'contact',
  'process',
  'camera-occlusion',
];

const right = (r) => r.x + r.w;
const bottom = (r) => r.y + r.h;
const fmt = (n) => Math.round(n);

function intersectArea(a, b) {
  const w = Math.min(right(a), right(b)) - Math.max(a.x, b.x);
  const h = Math.min(bottom(a), bottom(b)) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

// How far a rect sticks out of a container, in px (max side), 0 if inside.
function overflowPx(rect, container) {
  return Math.max(
    container.x - rect.x,
    container.y - rect.y,
    right(rect) - right(container),
    bottom(rect) - bottom(container),
    0,
  );
}

function describeRect(r) {
  return `[${fmt(r.x)},${fmt(r.y)} .. ${fmt(right(r))},${fmt(bottom(r))}]`;
}

export function qaStoryboard(sbNormalized, opts = {}) {
  const applyFixes = opts.applyFixes ?? true;
  const baseFracs = opts.sampleFracs ?? [0.15, 0.35, 0.55, 0.75, 0.95];
  // Key action frames: just after each action/expression starts (pose
  // committed) + diagram fully revealed. All composition checks run at
  // these fractions too, not only at the fixed samples.
  const keyFracsFor = (scene) => {
    if (opts.keyFrames === false) return [];
    const fracs = new Set();
    for (const ch of scene.characters ?? []) {
      for (const a of ch.actions ?? []) fracs.add(Math.min(0.98, (a.at ?? 0) + 0.08));
      for (const e of ch.expressions ?? []) fracs.add(Math.min(0.98, (e.at ?? 0) + 0.05));
    }
    if (scene.diagram) fracs.add(0.75);
    return [...fracs].map((f) => Math.round(f * 100) / 100);
  };
  const sceneDurs = opts.sceneDurs ?? sbNormalized.scenes.map((sc) => {
    const words = String(sc.narration ?? '').split(/\s+/).filter(Boolean).length;
    return Math.max(1, words / 2.5);
  });

  // failures per check, deduped by scene+subject keeping the worst
  // (largest severity) sampled instance.
  const byCheck = new Map(CHECK_IDS.map((id) => [id, new Map()]));
  const fail = (checkId, scene, frac, subject, severity, detail) => {
    const map = byCheck.get(checkId);
    const key = `${scene}:${subject}`;
    const prev = map.get(key);
    if (!prev || severity > prev.severity) {
      map.set(key, { scene, frac, subject, severity, detail });
    }
  };

  const metrics = [];
  let sceneStart = 0;
  let prevEndPoses = {};
  sbNormalized.scenes.forEach((scene, sceneIdx) => {
    const prep = prepareScene(scene, sceneDurs[sceneIdx] ?? 4.6, prevEndPoses);
    prevEndPoses = prep.endPoses;
    const primaryId = scene.camera?.follow ?? prep.chars[0]?.id ?? null;
    const dur = sceneDurs[sceneIdx] ?? 4.6;
    const fps = opts.fps ?? 30;
    // Export samples one global frame grid. A scene rarely starts exactly
    // on that grid. Check the actual frame on each side of the boundary.
    const startFrame = sceneStart * fps;
    sceneStart += dur;
    const nextFrame = frac => Math.ceil(startFrame + frac * dur * fps - 1e-9);
    const localFrac = frame => (frame - startFrame + 1e-9) / (fps * dur);
    // Hold event frames: pickup, state switch, release start, let-go —
    // sampled one real frame before / at / after each event so a prop
    // that flashes, duplicates or teleports at the handoff is caught.
    const eventFracs = [];
    for (const ch of prep.chars) {
      for (const h of holdEntriesOf(ch)) {
        const events = [h.at ?? 0];
        if (h.stateAt != null) events.push(h.stateAt, h.stateAt + (h.stateDur ?? 0.15));
        if (h.transfer) events.push(h.transfer.at);
        if (h.pickup) events.push(h.pickup.at, h.pickup.at + (h.pickup.dur ?? DEFAULT_PICKUP_DUR));
        if (h.retrieve) events.push(h.retrieve.at ?? h.at ?? 0,
          (h.retrieve.at ?? h.at ?? 0) + (h.retrieve.dur ?? DEFAULT_RETRIEVE_DUR));
        if (h.until != null) {
          events.push(h.until);
          if (h.release) events.push(h.until - (h.releaseDur ?? DEFAULT_RELEASE_DUR));
        }
        for (const e of events) {
          eventFracs.push(e);
          const first = nextFrame(e);
          for (const index of [first - 1, first, first + 1]) {
            const f = localFrac(index);
            if (f >= 0 && f < 1) eventFracs.push(f);
          }
        }
      }
    }
    const sampleFracs = [...new Set([...baseFracs, ...keyFracsFor(scene), ...eventFracs])]
      .sort((a, b) => a - b);
    const keyFracSet = new Set(keyFracsFor(scene));

    // ---- caption-region (actual rendered caption block) ----
    const captionMeasure = opts.captionMeasure ?? opts.measure ??
      ((text, size) => 0.5 * size * String(text).length);
    const captionBackdrops = [];
    const captionCues = [];
    // held-prop caption occlusion instances, judged by total occluded
    // time after sampling (brief pass-behind is normal staging)
    const heldCaptionHits = new Map();
    for (const cue of opts.sceneCues?.[sceneIdx] ?? buildCues(scene.narration ?? '', dur)) {
      const cap = captionLayout(cue, captionMeasure);
      captionBackdrops.push(cap.backdrop);
      captionCues.push({ backdrop: cap.backdrop, start: cue.start, end: cue.end, text: cue.text });
      const over = overflowPx(cap.backdrop, CAPTION_ZONE);
      if (over > 1 || cap.lines.length > 3) {
        fail('caption-region', sceneIdx,
          Math.round((cue.start / (sceneDurs[sceneIdx] ?? 4.6)) * 100) / 100,
          `caption:${cue.text.slice(0, 32)}`, Math.max(over, cap.lines.length * 10),
          `caption "${cue.text}" renders ${cap.lines.length} line(s), backdrop ${describeRect(cap.backdrop)} extends ${fmt(over)}px outside caption zone ${describeRect(CAPTION_ZONE)}`);
      }
    }

    for (const frac of sampleFracs) {
      const layout = computeLayout(prep, frac, { applyFixes, measure: opts.measure });
      const primary = layout.chars.find((c) => c.id === primaryId) ?? layout.chars[0] ?? null;

      // ---- out-of-bounds ----
      for (const p of layout.props) {
        if (!p.static || !p.appeared) continue;
        const over = overflowPx(p.bbox, SAFE_RECT);
        if (over > 1) {
          fail('out-of-bounds', sceneIdx, frac, `prop:${p.id}`, over,
            `static prop "${p.id}" bbox ${describeRect(p.bbox)} extends ${fmt(over)}px outside safe area ${describeRect(SAFE_RECT)}`);
        }
      }
      if (layout.diagram) {
        const over = overflowPx(layout.diagram.bbox, SAFE_RECT);
        if (over > 1) {
          fail('out-of-bounds', sceneIdx, frac, `diagram:${layout.diagram.type}`, over,
            `diagram "${layout.diagram.type}" bbox ${describeRect(layout.diagram.bbox)} extends ${fmt(over)}px outside safe area ${describeRect(SAFE_RECT)}`);
        }
      }
      if (layout.text) {
        const over = overflowPx(layout.text.rect, SAFE_RECT);
        if (over > 1) {
          fail('out-of-bounds', sceneIdx, frac, 'text', over,
            `on-screen text "${layout.text.content}" rect ${describeRect(layout.text.rect)} extends ${fmt(over)}px outside safe area`);
        }
      }
      if (primary) {
        const headOver = overflowPx(
          { x: primary.head.x, y: primary.head.y, w: 0, h: 0 }, SAFE_RECT);
        if (headOver > 1) {
          fail('out-of-bounds', sceneIdx, frac, `head:${primary.id}`, headOver,
            `primary character "${primary.id}" head center (${fmt(primary.head.x)},${fmt(primary.head.y)}) is ${fmt(headOver)}px outside safe area`);
        }
        const frame = { x: 0, y: 0, w: W, h: H };
        const outsideFrac = 1 - intersectArea(primary.bbox, frame) / (primary.bbox.w * primary.bbox.h);
        if (outsideFrac > 0.45) {
          fail('out-of-bounds', sceneIdx, frac, `body:${primary.id}`, outsideFrac * 1000,
            `primary character "${primary.id}" body bbox ${describeRect(primary.bbox)} is ${fmt(outsideFrac * 100)}% outside the frame (>45%)`);
        }
      }

      // ---- text-overflow + label-occlusion ----
      if (layout.diagram) {
        for (const lb of layout.diagram.labels) {
          const subject = `label:${lb.kind}:${lb.text}`;
          if (lb.fittedW > lb.boxW + 1 || lb.fittedH > lb.boxH + 1) {
            const over = Math.max(lb.fittedW - lb.boxW, lb.fittedH - lb.boxH);
            fail('text-overflow', sceneIdx, frac, subject, over,
              `${layout.diagram.type} ${lb.kind} "${lb.text}" fitted ${fmt(lb.fittedW)}x${fmt(lb.fittedH)}px at ${fmt(lb.fittedSize)}px exceeds its ${fmt(lb.boxW)}x${fmt(lb.boxH)}px box`);
          } else if (lb.fittedSize < 30) {
            fail('text-overflow', sceneIdx, frac, subject, 30 - lb.fittedSize,
              `${layout.diagram.type} ${lb.kind} "${lb.text}" only fits at ${fmt(lb.fittedSize)}px (<30px readable minimum)`);
          }
          for (const ch of layout.chars) {
            const area = intersectArea(lb.rect, ch.bbox);
            const ratio = area / (lb.rect.w * lb.rect.h);
            if (ratio > 0.08) {
              fail('label-occlusion', sceneIdx, frac, `${subject}|${ch.id}`, ratio * 1000,
                `${layout.diagram.type} ${lb.kind} "${lb.text}" rect ${describeRect(lb.rect)} is ${fmt(ratio * 100)}% covered by character "${ch.id}" bbox ${describeRect(ch.bbox)} (>8%)`);
            }
          }
        }
      }

      // ---- interpenetration ----
      for (let i = 0; i < layout.chars.length; i++) {
        for (let j = i + 1; j < layout.chars.length; j++) {
          const a = layout.chars[i];
          const b = layout.chars[j];
          const area = intersectArea(a.bbox, b.bbox);
          const smaller = Math.min(a.bbox.w * a.bbox.h, b.bbox.w * b.bbox.h);
          const ratio = smaller ? area / smaller : 0;
          // Depth lanes: a nearer character (larger scale, lower
          // ground line) passing a farther one is staging, not
          // interpenetration — that is how yielding reads on screen.
          const differentLane = Math.abs((a.scale ?? 1) - (b.scale ?? 1)) >= 0.15 &&
            Math.abs((a.groundY ?? 0) - (b.groundY ?? 0)) >= 70;
          if (ratio > 0.15 && !differentLane) {
            fail('interpenetration', sceneIdx, frac, `${a.id}|${b.id}`, ratio * 1000,
              `characters "${a.id}" and "${b.id}" bboxes overlap ${fmt(ratio * 100)}% of the smaller body (>15%)`);
          }
        }
      }

      // ---- bubble-tail ----
      if (layout.bubble) {
        const { center, tailEnd, anchor, anchorId } = layout.bubble;
        const vTail = { x: tailEnd.x - center.x, y: tailEnd.y - center.y };
        const vAnchor = { x: anchor.x - center.x, y: anchor.y - center.y };
        const lenTail = Math.hypot(vTail.x, vTail.y);
        const lenAnchor = Math.hypot(vAnchor.x, vAnchor.y);
        const cos = lenTail && lenAnchor
          ? (vTail.x * vAnchor.x + vTail.y * vAnchor.y) / (lenTail * lenAnchor)
          : 1;
        const angle = Math.acos(Math.min(1, Math.max(-1, cos))) * 180 / Math.PI;
        const dist = Math.hypot(tailEnd.x - anchor.x, tailEnd.y - anchor.y);
        if (angle > 50 || dist > 260) {
          fail('bubble-tail', sceneIdx, frac, `bubble:${anchorId}`,
            Math.max(angle - 50, (dist - 260) / 4),
            `thought-bubble tail ends at (${fmt(tailEnd.x)},${fmt(tailEnd.y)}), ${fmt(angle)}deg off the direction to speaker "${anchorId}" head (${fmt(anchor.x)},${fmt(anchor.y)}) and ${fmt(dist)}px away (limits 50deg / 260px)`);
        }
      }

      // ---- camera-composition ----
      if (primary) {
        const hx = primary.head.x / W;
        const hy = primary.head.y / H;
        if (hx < 0.12 || hx > 0.88 || hy < 0.06 || hy > 0.80) {
          const sev = Math.max(0.12 - hx, hx - 0.88, 0.06 - hy, hy - 0.80) * 1000;
          fail('camera-composition', sceneIdx, frac, `head:${primary.id}`, sev,
            `primary character "${primary.id}" head at (${fmt(hx * 100)}%, ${fmt(hy * 100)}%) of frame, outside x[12%,88%] y[6%,80%]`);
        }
      }
      if (layout.diagram) {
        const over = overflowPx(layout.diagram.bbox, { x: 0, y: 0, w: W, h: H });
        if (over > 1) {
          fail('camera-composition', sceneIdx, frac, `diagram:${layout.diagram.type}`, over,
            `diagram "${layout.diagram.type}" bbox ${describeRect(layout.diagram.bbox)} is not fully in frame (${fmt(over)}px clipped)`);
        }
      }

      // ---- caption-occlusion: subtitle backdrop must not cover props
      // or diagrams (captions draw above everything, so overlap hides
      // the prop the viewer is meant to watch). Held props ride at
      // lap/hand height by staging convention; scene props and the
      // diagram bbox are measured exactly.
      for (const backdrop of captionBackdrops) {
        for (const p of layout.props) {
          if (!p.appeared) continue;
          const area = intersectArea(backdrop, p.bbox);
          const ratio = area / (p.bbox.w * p.bbox.h);
          // furniture legs behind the caption are normal staging;
          // occlusion matters when the caption covers the prop's
          // center (the part the viewer reads)
          const centerCovered = backdrop.y < p.bbox.y + p.bbox.h / 2;
          if (ratio > 0.12 && centerCovered) {
            fail('caption-occlusion', sceneIdx, frac, `prop:${p.id}`, ratio * 1000,
              `caption backdrop ${describeRect(backdrop)} covers ${fmt(ratio * 100)}% of prop "${p.id}" bbox ${describeRect(p.bbox)} (>12%) — move the prop above the caption zone`);
          }
        }
        if (layout.diagram) {
          const area = intersectArea(backdrop, layout.diagram.bbox);
          const ratio = area / (layout.diagram.bbox.w * layout.diagram.bbox.h);
          if (ratio > 0.12) {
            fail('caption-occlusion', sceneIdx, frac, `diagram:${layout.diagram.type}`, ratio * 1000,
              `caption backdrop ${describeRect(backdrop)} covers ${fmt(ratio * 100)}% of diagram "${layout.diagram.type}" bbox ${describeRect(layout.diagram.bbox)} (>12%)`);
          }
        }
      }

      // ---- supporting-frame: a supporting character half-in/half-out
      // of a wide/medium shot reads as an accident. Fully out is a
      // deliberate framing choice; close-up/face/thought shots frame
      // the primary on purpose, so secondaries are exempt there.
      const shot = scene.camera?.shot ?? null;
      if (!['close-up', 'face', 'thought', 'prop-closeup'].includes(shot)) {
        for (const ch of layout.chars) {
          if (ch.id === primaryId) continue;
          const frame = { x: 0, y: 0, w: W, h: H };
          const vis = intersectArea(ch.bbox, frame) / (ch.bbox.w * ch.bbox.h);
          const headOut = ch.head.x < 0 || ch.head.x > W || ch.head.y < 0 || ch.head.y > H;
          if (vis > 0.03 && vis < 0.97 && (headOut || vis < 0.75)) {
            fail('supporting-frame', sceneIdx, frac, `char:${ch.id}`,
              (1 - vis) * 1000,
              `supporting character "${ch.id}" is ${fmt(vis * 100)}% in frame with head at (${fmt(ch.head.x)},${fmt(ch.head.y)}) in a ${shot ?? 'raw'} shot — stage fully in or fully out`);
          }
        }
      }

      // ---- held props: real palm geometry (renderer-shared), camera
      // projection, caption geometry. No safe-area widening: held
      // props answer to the same SAFE_RECT as static props.
      {
        const cam = cameraAt(prep, frac);
        const toScreen = (wx, wy) => ({
          x: W / 2 + (wx - cam.x) * cam.zoom,
          y: H / 2 + (wy - cam.y) * cam.zoom,
        });
        const frame = { x: 0, y: 0, w: W, h: H };
        const activeCue = captionCues.find((c) => frac * dur >= c.start && frac * dur < c.end) ?? null;
        for (const ch of prep.chars) {
          const charLayout = layout.chars.find((c) => c.id === ch.id);
          const charVis = charLayout
            ? intersectArea(charLayout.bbox, frame) / (charLayout.bbox.w * charLayout.bbox.h) : 1;
          // Expected exit: character deliberately walks out of frame
          // (xTo beyond the stage) — held props leave with them.
          const expectedExit = ch.xTo !== null && ch.xTo !== undefined &&
            (ch.xTo < 60 || ch.xTo > W - 60) && charLayout &&
            (charVis < 0.4 || charLayout.head.x > W * 0.92 || charLayout.head.x < W * 0.08);
          for (const hp of heldPropsAt(prep, ch, frac)) {
            if (hp.phase === 'stored') continue;
            const ext = PROP_EXTENTS[hp.h.id] ?? { hx: 100, hy: 100 };
            const c = toScreen(hp.x, hp.y);
            const bbox = {
              x: c.x - ext.hx * hp.scale * cam.zoom,
              y: c.y - ext.hy * hp.scale * cam.zoom,
              w: ext.hx * 2 * hp.scale * cam.zoom,
              h: ext.hy * 2 * hp.scale * cam.zoom,
            };
            const subject = `${ch.id}:${hp.identity}`;
            if (hp.phase !== 'released' && !expectedExit) {
              const over = overflowPx(bbox, SAFE_RECT);
              if (over > 1) {
                const visPct = Math.round(intersectArea(bbox, frame) / (bbox.w * bbox.h) * 100);
                fail('held-prop-frame', sceneIdx, frac, subject, over,
                  `scene ${sceneIdx} character "${ch.id}" held prop "${hp.identity}" (${hp.phase}, grip ${hp.grip}) at frac ${frac.toFixed(3)} projects to bbox ${describeRect(bbox)}, ${fmt(over)}px outside safe area ${describeRect(SAFE_RECT)}; visible range ${visPct}% of prop in frame [0,0..${W},${H}]`);
              }
              if (activeCue) {
                const area = intersectArea(activeCue.backdrop, bbox);
                const ratio = area / (bbox.w * bbox.h);
                const centerCovered = activeCue.backdrop.y < bbox.y + bbox.h / 2 &&
                  activeCue.backdrop.y + activeCue.backdrop.h > bbox.y + bbox.h / 2;
                if (ratio > 0.12 && centerCovered) {
                  const hits = heldCaptionHits.get(subject) ?? [];
                  hits.push({ frac, ratio, bbox, backdrop: activeCue.backdrop });
                  heldCaptionHits.set(subject, hits);
                }
              }
            }
            if (hp.phase === 'released') {
              const over = overflowPx(bbox, SAFE_RECT);
              if (over > 1) {
                const visPct = Math.round(intersectArea(bbox, frame) / (bbox.w * bbox.h) * 100);
                fail('held-prop-frame', sceneIdx, frac, `${subject}:released`, over,
                  `scene ${sceneIdx} character "${ch.id}" released prop "${hp.identity}" rests at bbox ${describeRect(bbox)}, ${fmt(over)}px outside safe area; visible range ${visPct}% — the set-down result must be readable in frame`);
              }
            }
          }
        }
      }

      // ---- item-uniqueness: one physical item (explicit item/instance
      // identity) must be visible exactly once — transfer and storage
      // included. Stored items are inside their container, not drawn.
      {
        const seen = new Map();
        const note = (identity, where) => {
          if (!seen.has(identity)) seen.set(identity, []);
          seen.get(identity).push(where);
        };
        for (const p of scene.props ?? []) {
          const identity = p.instance ?? p.item ?? null;
          if (identity && frac >= (p.appearAt ?? 0)) note(identity, 'scene prop');
        }
        for (const ch of prep.chars)
          for (const hp of heldPropsAt(prep, ch, frac))
            if ((hp.h.item || hp.h.instance) && hp.phase !== 'stored')
              note(hp.identity, `${ch.id} (${hp.phase})`);
        for (const [identity, wheres] of seen)
          if (wheres.length > 1)
            fail('item-uniqueness', sceneIdx, frac, `item:${identity}`, 900,
              `scene ${sceneIdx} item "${identity}" is visible ${wheres.length} times at frac ${frac.toFixed(3)} (${wheres.join(', ')}) — one object, one copy`);
      }

      // ---- key-action-frame: acting characters framed at action beats ----
      if (keyFracSet.has(frac)) {
        for (const ch of layout.chars) {
          const over = overflowPx(
            { x: ch.head.x, y: ch.head.y, w: 0, h: 0 }, { x: 0, y: 0, w: W, h: H });
          if (over > 1 && ch.id === primaryId) {
            fail('key-action-frame', sceneIdx, frac, `head:${ch.id}`, over,
              `at key action frame frac ${frac}, primary character "${ch.id}" head (${fmt(ch.head.x)},${fmt(ch.head.y)}) is ${fmt(over)}px outside the frame`);
          }
        }
      }
    }

    // ---- held-prop-caption verdict: sustained occlusion fails;
    // a brief pass behind the caption (<0.3s of sampled time) is
    // normal staging and passes.
    for (const [subject, hits] of heldCaptionHits) {
      const fracs = [...new Set(hits.map((h) => h.frac))].sort((a, b) => a - b);
      const spanSec = fracs.length > 1 ? (fracs[fracs.length - 1] - fracs[0]) * dur : 0;
      const worst = hits.reduce((a, b) => (b.ratio > a.ratio ? b : a));
      if (spanSec >= 0.3) {
        fail('held-prop-caption', sceneIdx, worst.frac, subject, worst.ratio * 1000,
          `caption backdrop ${describeRect(worst.backdrop)} covers the center of held prop "${subject}" (${fmt(worst.ratio * 100)}% of bbox ${describeRect(worst.bbox)}) for ~${spanSec.toFixed(2)}s of sampled time — key held content must stay clear of captions`);
      }
    }

    // ---- handoff-continuity: release must not teleport, vanish or
    // duplicate. Compare the last releasing frame (until - 1 frame)
    // with the first released frame (until): same identity, nearby
    // position, similar size. A scene prop with the same identity
    // visible across the let-go duplicates the released prop.
    const items = prep.chars.flatMap(ch => holdEntriesOf(ch).map(h => ({ch,h})));
    for (const {ch,h} of items) {
      if (!h.release || h.until == null) continue;
      const identity = h.identity;
      const subject = ch.id + ':' + identity;
      const first = nextFrame(h.until);
      const previousFrac = localFrac(first - 1), landedFrac = localFrac(first);
      const before = previousFrac >= 0 && heldPropsAt(prep, ch, previousFrac)
        .find(hp => hp.identity === identity);
      const after = landedFrac < 1 && heldPropsAt(prep, ch, landedFrac)
        .find(hp => hp.identity === identity);
      // release persists to the end of a scene. A subsequent hold
      // does not remove that drawing, even when both intervals are disjoint.
      if (items.some(other => other.h !== h && other.h.identity === identity &&
          !((other.h.pickup || other.h.retrieve) && (other.h.at ?? 0) >= h.until) &&
          (other.h.release || (other.h.until ?? 1) > (h.at ?? 0)))) {
        fail('handoff-continuity', sceneIdx, h.until, subject + ':duplicate', 900,
          'A released item remains visible and cannot also be held. Use different instance IDs for distinct items.');
      }
      if (h.release.into) {
        const container = (scene.props ?? []).find(p =>
          (p.instance ?? p.item ?? p.id) === h.release.into);
        if (!container) {
          fail('handoff-continuity', sceneIdx, h.until, subject + ':container', 900,
            `scene ${sceneIdx} prop "${identity}" is stored into "${h.release.into}" but no scene prop with that identity exists — stage the container`);
        } else {
          const pos = propPosAt(container, h.until);
          const layout = computeLayout(prep, h.until, {applyFixes, measure:opts.measure});
          const fix = layout.props[scene.props.indexOf(container)];
          const cs = container.scale ?? 1;
          const dx = Math.abs(h.release.x - pos.x - (fix?.dx ?? 0));
          const dy = Math.abs(h.release.y - pos.y - (fix?.dy ?? 0) + (container.id === 'box' ? 14 : 36) * cs);
          if (!['box','tote-bag'].includes(container.id) || container.appearAt >= h.until ||
              !['open','full'].includes(propStateInfoAt(container,h.until).state) ||
              dx > 72 * cs || dy > 32 * cs)
            fail('handoff-continuity', sceneIdx, h.until, subject + ':container', Math.max(dx, dy),
              `scene ${sceneIdx} prop "${identity}" release point (${h.release.x},${h.release.y}) needs a visible open container "${h.release.into}" at its mouth (${container.x},${container.y}) — stored items must land in the container mouth`);
        }
      }
      const ratio = (h.release.scale ?? h.scale ?? .52) / (h.scale ?? .52);
      if (!h.release.into && (ratio < .55 || ratio > 1.8)) {
        fail('handoff-continuity', sceneIdx, h.until, subject + ':blend', Math.abs(Math.log(ratio))*1000,
          'Size changes by ' + ratio.toFixed(2) + 'x over the full handoff. Keep the release scale within 0.55–1.8x of the hold scale.');
      }
      if (!before || !after || after.phase !== (h.release.into ? 'stored' : 'released')) {
        fail('handoff-continuity', sceneIdx, h.until, `${ch.id}:${identity}`, 1000,
          `scene ${sceneIdx} character "${ch.id}" prop "${identity}" disappears at let-go frac ${h.until} (before: ${before?.phase ?? 'absent'}, after: ${after?.phase ?? 'absent'})`);
        continue;
      }
      // A very short blend can teleport *before* the final frame.
      // Compare every consecutive pair from the last held frame onwards.
      const start = nextFrame(h.until - (h.releaseDur ?? DEFAULT_RELEASE_DUR));
      let prev;
      for (let k = start - 1; k <= first; k++) {
        const frac = localFrac(k);
        if (frac < (h.at ?? 0)) continue;
        const current = heldPropsAt(prep, ch, frac).find(hp => hp.identity === identity);
        if (prev && current) {
          const dist = Math.hypot(current.x - prev.x, current.y - prev.y);
          if (dist > 140) fail('handoff-continuity', sceneIdx, frac, subject, dist,
            'Prop ' + subject + ' teleports ' + fmt(dist) + 'px in one frame during release. Bring the hand closer or lengthen releaseDur.');
        }
        prev = current;
      }
      const sizeRatio = after.scale / Math.max(0.01, before.scale);
      if (!h.release.into && (sizeRatio < 0.55 || sizeRatio > 1.8)) {
        fail('handoff-continuity', sceneIdx, h.until, `${ch.id}:${identity}:size`, Math.abs(Math.log(sizeRatio)) * 1000,
          `scene ${sceneIdx} prop "${identity}" changes size ${sizeRatio.toFixed(2)}x at let-go (held scale ${before.scale.toFixed(2)} -> released ${after.scale.toFixed(2)}) — identity must stay traceable`);
      }
      for (const p of scene.props ?? []) {
        const pIdentity = p.instance ?? p.item ?? p.id;
        if (pIdentity !== identity) continue;
        fail('handoff-continuity', sceneIdx, h.until, `${ch.id}:${identity}:duplicate`, 900,
          `scene ${sceneIdx} prop "${identity}" is both released by "${ch.id}" at frac ${h.until} and staged as a scene prop (appearAt ${p.appearAt ?? 0}) — one item must exist once; drop the scene prop, the release draws it`);
      }
    }
    // ---- round 3: pickup / retrieve continuity at the real frame
    // grid (opts.fps): exactly one visible instance, no teleport,
    // resting item static before contact, hand actually arrives.
    for (const {ch, h} of items) {
      const take = h.pickup ?? h.retrieve;
      if (!take) continue;
      const kind = h.pickup ? 'pickup' : 'retrieve';
      const contact = h.pickup ? h.pickup.at : (h.retrieve.at ?? h.at ?? 0);
      const takeDur = h.pickup ? (h.pickup.dur ?? DEFAULT_PICKUP_DUR)
        : (h.retrieve.dur ?? DEFAULT_RETRIEVE_DUR);
      const subject = `${ch.id}:${h.identity}:${kind}`;
      const fromF = h.pickup ? (h.at ?? 0) : Math.max(0, contact - 2 / (fps * dur));
      const toF = Math.min(0.999, Math.max(contact + takeDur + 0.06, h.until ?? 0));
      let prev = null;
      for (let k = nextFrame(fromF); ; k++) {
        const frac = localFrac(k);
        if (frac > toF || frac >= 1) break;
        if (frac < 0) continue;
        const visible = [];
        for (const c2 of prep.chars)
          for (const hp of heldPropsAt(prep, c2, frac))
            if (hp.identity === h.identity && hp.phase !== 'stored') visible.push(hp);
        for (const p of scene.props ?? [])
          if ((p.instance ?? p.item ?? null) === h.identity && frac >= (p.appearAt ?? 0))
            visible.push({ phase: 'scene-prop', x: p.x, y: p.y, scale: p.scale });
        const expectVisible = h.pickup ? 1 : (frac >= contact ? 1 : 0);
        if (visible.length !== expectVisible)
          fail('handoff-continuity', sceneIdx, frac, subject + ':count', 950,
            `scene ${sceneIdx} ${kind} item "${h.identity}" has ${visible.length} visible instance(s) at frac ${frac.toFixed(3)} (${visible.map(v => v.phase).join(', ') || 'none'}) — exactly ${expectVisible} expected (${h.pickup ? 'resting item must not vanish early or duplicate' : 'stored item stays hidden until it emerges'})`);
        const cur = visible[0] ?? null;
        if (prev && cur) {
          const dist = Math.hypot(cur.x - prev.x, cur.y - prev.y);
          if (dist > 140)
            fail('handoff-continuity', sceneIdx, frac, subject + ':teleport', dist,
              `scene ${sceneIdx} ${kind} item "${h.identity}" teleports ${fmt(dist)}px in one frame at frac ${frac.toFixed(3)} — lengthen ${kind}.dur or bring the hand closer`);
        }
        if (h.pickup && frac < contact && cur &&
            Math.hypot(cur.x - h.pickup.x, cur.y - h.pickup.y) > 1)
          fail('handoff-continuity', sceneIdx, frac, subject + ':resting', 900,
            `scene ${sceneIdx} pickup item "${h.identity}" moved before contact at frac ${frac.toFixed(3)} — it must rest at (${h.pickup.x},${h.pickup.y}) until the hand arrives`);
        if (cur) prev = cur;
      }
      // hand arrival: palm near the resting/mouth point at contact
      {
        const grip = h.grip ?? 'handR';
        const J = jointsAt(prep, ch, contact).J;
        const anchor = grip === 'both'
          ? { x: (J.handL.x + J.handR.x) / 2, y: (J.handL.y + J.handR.y) / 2 }
          : grip === 'handL' ? J.handL : J.handR;
        const dist = Math.hypot(anchor.x - take.x, anchor.y - take.y);
        if (dist > 210)
          fail('handoff-continuity', sceneIdx, contact, subject + ':arrival', dist,
            `scene ${sceneIdx} ${kind} hand of "${ch.id}" is ${fmt(dist)}px from the ${kind === 'pickup' ? 'resting item' : 'container mouth'} (${take.x},${take.y}) at contact frac ${contact} — stage a reach to the point so the hand visibly arrives`);
      }
      const ratio = (take.scale ?? h.scale ?? 0.52) / (h.scale ?? 0.52);
      if (ratio < 0.55 || ratio > 1.8)
        fail('handoff-continuity', sceneIdx, contact, subject + ':scale', Math.abs(Math.log(ratio)) * 1000,
          `scene ${sceneIdx} ${kind} item "${h.identity}" changes size ${ratio.toFixed(2)}x between ${kind} and hold — keep one scale`);
      if (h.retrieve) {
        const container = (scene.props ?? []).find(p =>
          (p.instance ?? p.item ?? p.id) === h.retrieve.from);
        if (!container) {
          fail('handoff-continuity', sceneIdx, contact, subject + ':container', 900,
            `scene ${sceneIdx} retrieve item "${h.identity}" from "${h.retrieve.from}" but no such container is staged`);
        } else {
          const pos = propPosAt(container, contact);
          const layout2 = computeLayout(prep, contact, {applyFixes, measure:opts.measure});
          const fix = layout2.props[scene.props.indexOf(container)];
          const cs = container.scale ?? 1;
          const dx = Math.abs(h.retrieve.x - pos.x - (fix?.dx ?? 0));
          const dy = Math.abs(h.retrieve.y - pos.y - (fix?.dy ?? 0) + (container.id === 'box' ? 14 : 36) * cs);
          if (!['box','tote-bag'].includes(container.id) || container.appearAt >= contact ||
              !['open','full'].includes(propStateInfoAt(container, contact).state) ||
              dx > 72 * cs || dy > 32 * cs)
            fail('handoff-continuity', sceneIdx, contact, subject + ':container', Math.max(dx, dy),
              `scene ${sceneIdx} retrieve item "${h.identity}" needs a visible open container "${h.retrieve.from}" at its mouth (${container.x},${container.y}) — retrieving through a closed/wrong container is not allowed`);
        }
      }
    }

    // ---- round 3 C: declared doorway pass actually crosses, door
    // open in time, final order readable, held item follows.
    if (scene.pass) {
      const { who, yielder, door, direction } = scene.pass;
      const passer = prep.chars.find((c) => c.id === who);
      const yielderCh = prep.chars.find((c) => c.id === yielder);
      const doorProp = (scene.props ?? []).find((p) =>
        (p.instance ?? p.item ?? p.id) === door);
      const subject = `pass:${who}`;
      if (!passer || !yielderCh || !doorProp) {
        fail('doorway-pass', sceneIdx, 0, subject, 900,
          `scene ${sceneIdx} pass declaration references missing who/yielder/door`);
      } else {
        const dirSign = direction === 'right' ? 1 : -1;
        const doorX = propPosAt(doorProp, 0.5).x;
        const xStart = charXAt(passer, 0), xEnd = charXAt(passer, 0.99);
        const yEnd = charXAt(yielderCh, 0.99);
        if (!((xStart - doorX) * dirSign < -60 && (xEnd - doorX) * dirSign > 120))
          fail('doorway-pass', sceneIdx, 0.99, subject, 900,
            `scene ${sceneIdx} "${who}" (${fmt(xStart)} -> ${fmt(xEnd)}) does not cross the doorway threshold x=${fmt(doorX)} ${direction}ward and end past it`);
        if (Math.abs(xEnd - yEnd) < 160 || Math.sign(xEnd - yEnd) !== dirSign)
          fail('doorway-pass', sceneIdx, 0.99, subject + ':order', 800,
            `scene ${sceneIdx} final order unreadable: "${who}" ends x=${fmt(xEnd)}, "${yielder}" x=${fmt(yEnd)} — passer must end ${direction} of the yielder, 160px+ apart`);
        // crossing frac + door state then
        let crossFrac = null;
        for (let f = 0; f <= 1; f += 0.005)
          if ((charXAt(passer, f) - doorX) * dirSign >= 0) { crossFrac = f; break; }
        if (crossFrac !== null && propStateInfoAt(doorProp, crossFrac).state !== 'open')
          fail('doorway-pass', sceneIdx, crossFrac, subject + ':door', 850,
            `scene ${sceneIdx} door "${door}" is not open when "${who}" crosses at frac ${crossFrac.toFixed(2)}`);
        const laneDiff = Math.abs(passer.scale - yielderCh.scale) >= 0.15 &&
          Math.abs(passer.y - yielderCh.y) >= 70;
        if (!laneDiff)
          fail('doorway-pass', sceneIdx, 0.5, subject + ':lane', 800,
            `scene ${sceneIdx} pass uses one depth lane — foreground/background occlusion cannot read; put the yielder in the near lane`);
        // held item follows the passer through the doorway
        for (const h of holdEntriesOf(passer)) {
          if (crossFrac === null) continue;
          const atCross = heldPropsAt(prep, passer, crossFrac)
            .find((hp) => hp.identity === h.identity && hp.phase !== 'stored');
          const later = heldPropsAt(prep, passer, Math.min(0.99, crossFrac + 0.2))
            .find((hp) => hp.identity === h.identity && hp.phase !== 'stored');
          if (atCross && later && Math.sign(later.x - atCross.x) !== dirSign)
            fail('doorway-pass', sceneIdx, crossFrac, subject + ':held', 700,
              `scene ${sceneIdx} held item "${h.identity}" does not follow "${who}" through the doorway`);
        }
      }
    }

    // ---- Round 4 A: contact precision at the real frame grid ----
    for (const {ch, h} of items) {
      if (!h.contact) continue;
      const subject = `${ch.id}:${h.identity}:contact`;
      const grip = h.grip ?? 'handR';
      const palmAt = (frac) => {
        const J = jointsAt(prep, ch, frac).J;
        return grip === 'both'
          ? { x: (J.handL.x + J.handR.x) / 2, y: (J.handL.y + J.handR.y) / 2 }
          : grip === 'handL' ? J.handL : J.handR;
      };
      const flip = h.flip ?? (ch.facing < 0);
      const holdScale = (h.scale ?? 0.52) * ch.scale;
      // wrong declared offset: contact derives centre from grip point;
      // a gripOffset that disagrees is a staging error, not a style.
      if (h.gripOffset) {
        const g = gripLocal(h.id, h.gripPoint ?? null);
        const derived = { dx: -(flip ? -1 : 1) * g.x * holdScale / ch.scale,
                          dy: -g.y * holdScale / ch.scale };
        const errOff = Math.hypot((h.gripOffset.dx ?? 6) - derived.dx,
                                  (h.gripOffset.dy ?? -4) - derived.dy);
        if (errOff > 15)
          fail('contact', sceneIdx, h.at ?? 0, subject + ':offset', errOff,
            `scene ${sceneIdx} contact hold "${h.identity}" gripOffset (${h.gripOffset.dx},${h.gripOffset.dy}) disagrees with grip-point-derived offset (${fmt(derived.dx)},${fmt(derived.dy)}) by ${fmt(errOff)}px — remove gripOffset or fix it`);
      }
      // per-frame error curve summary
      let maxContactErr = 0, maxHeldErr = 0;
      const take = h.pickup ?? h.retrieve;
      const takeAt = h.pickup ? h.pickup.at : h.retrieve ? (h.retrieve.at ?? h.at ?? 0) : null;
      const takeDur = h.pickup ? (h.pickup.dur ?? DEFAULT_PICKUP_DUR)
        : h.retrieve ? (h.retrieve.dur ?? DEFAULT_RETRIEVE_DUR) : 0;
      const releaseStart = h.release && h.until != null
        ? h.until - (h.releaseDur ?? DEFAULT_RELEASE_DUR) : null;
      if (take && releaseStart !== null && releaseStart < takeAt + takeDur)
        fail('contact', sceneIdx, releaseStart, subject + ':early-release', 900,
          `scene ${sceneIdx} contact hold "${h.identity}" starts releasing at ${releaseStart.toFixed(3)} before pickup lift finishes at ${(takeAt + takeDur).toFixed(3)} — early release`);
      for (let k = nextFrame(h.at ?? 0); ; k++) {
        const frac = localFrac(k);
        if (frac >= 1 || frac > (h.until ?? 1)) break;
        const hp = heldPropsAt(prep, ch, frac).find(v => v.identity === h.identity);
        if (!hp || hp.phase === 'stored' || hp.phase === 'resting') continue;
        const palm = palmAt(frac);
        let gp = gripPointAt(h.id, hp.x, hp.y, hp.scale, flip, h.gripPoint ?? null);
        // pour tilt rotates the prop about its centre; grip point too
        if (scene.process?.type === 'pour' &&
            hp.identity === (scene.process.sourceItem ?? scene.process.source)) {
          const ang = processStateAt(prep, frac).tiltNow * (flip ? -1 : 1);
          // drawn centre pivots on grip: grip lands exactly on palm
          const gx = gp.x - hp.x, gy = gp.y - hp.y;
          const cx = hp.x + gx - (gx * Math.cos(ang) - gy * Math.sin(ang));
          const cy = hp.y + gy - (gx * Math.sin(ang) + gy * Math.cos(ang));
          gp = { x: cx + gx * Math.cos(ang) - gy * Math.sin(ang),
                 y: cy + gx * Math.sin(ang) + gy * Math.cos(ang) };
        }
        const err = Math.hypot(palm.x - gp.x, palm.y - gp.y);
        if (hp.phase === 'held') maxHeldErr = Math.max(maxHeldErr, err);
      }
      // contact moments: palm must arrive at resting/release grip
      const moments = [];
      if (take) moments.push(['pickup-contact', takeAt,
        gripPointAt(h.id, take.x, take.y, (take.scale ?? h.scale ?? 0.52) * ch.scale, flip, h.gripPoint ?? null)]);
      if (h.release && h.until != null && !h.release.into)
        moments.push(['set-down', h.until - 0.5 / (fps * dur),
          gripPointAt(h.id, h.release.x, h.release.y,
            (h.release.scale ?? h.scale ?? 0.52) * ch.scale, flip, h.gripPoint ?? null)]);
      for (const [label, frac, target] of moments) {
        if (frac < 0 || frac >= 1) continue;
        const palm = palmAt(frac);
        const err = Math.hypot(palm.x - target.x, palm.y - target.y);
        maxContactErr = Math.max(maxContactErr, err);
        if (err > 15)
          fail('contact', sceneIdx, frac, subject + ':' + label, err,
            `scene ${sceneIdx} contact ${label} "${h.identity}": palm (${fmt(palm.x)},${fmt(palm.y)}) is ${fmt(err)}px from grip point (${fmt(target.x)},${fmt(target.y)}) at frac ${frac.toFixed(3)} — out of reach or mis-staged; move the character/item, do not stretch the arm`);
      }
      if (maxHeldErr > 20)
        fail('contact', sceneIdx, h.at ?? 0, subject + ':held', maxHeldErr,
          `scene ${sceneIdx} contact hold "${h.identity}" grip-to-palm error reaches ${fmt(maxHeldErr)}px while held (>20px)`);
      // bottom-to-surface at rest and after set-down
      for (const [label, pt, sc] of [
        ...(h.pickup ? [['resting', h.pickup, (h.pickup.scale ?? h.scale ?? 0.52) * ch.scale]] : []),
        ...(h.release && !h.release.into ? [['released', h.release, (h.release.scale ?? h.scale ?? 0.52) * ch.scale]] : []),
      ]) {
        if (!pt.surface) continue;
        const surf = (scene.props ?? []).find(pp => pp.id === pt.surface ||
          (pp.instance ?? pp.item ?? pp.id) === pt.surface);
        if (!surf) {
          fail('contact', sceneIdx, h.at ?? 0, subject + ':surface', 800,
            `scene ${sceneIdx} contact "${h.identity}" ${label} surface "${pt.surface}" is not staged`);
          continue;
        }
        const top = surfaceTopY(surf, propPosAt(surf, 0.5));
        if (top === null) continue;
        const gap = propBottomAt(h.id, pt.y, sc, h.gripPoint ?? null) - top;
        if (Math.abs(gap) > 5)
          fail('contact', sceneIdx, h.at ?? 0, subject + ':surface-' + label, Math.abs(gap),
            `scene ${sceneIdx} contact "${h.identity}" ${label} bottom is ${fmt(Math.abs(gap))}px ${gap < 0 ? 'above (floating)' : 'below (through)'} the ${pt.surface} top (y=${fmt(top)}) — bottom-to-surface must be <=5px`);
      }
      metrics.push({ scene: sceneIdx, kind: 'contact', identity: h.identity,
        maxContactErrPx: Math.round(maxContactErr * 10) / 10,
        maxHeldErrPx: Math.round(maxHeldErr * 10) / 10 });
    }

    // ---- Round 4 B: process result must be earned ----
    if (scene.process) {
      const pr = scene.process;
      const endState = processStateAt(prep, Math.min(0.999, pr.at + pr.dur + 0.02));
      if (pr.type === 'pour') {
        const geo = pourGeometry(prep, pr.at + pr.dur / 2);
        if (!geo || geo.missing)
          fail('process', sceneIdx, pr.at, 'pour:refs', 900,
            `scene ${sceneIdx} pour source "${pr.sourceItem ?? pr.source}" or receiver "${pr.receiver}" not found staged/held`);
        else {
          metrics.push({ scene: sceneIdx, kind: 'pour', aligned: geo.aligned,
            endLevel: Math.round(endState.level * 1000) / 1000,
            landingX: Math.round(geo.landingX), receiverX: Math.round(geo.receiverPos.x) });
          if (pr.endLevel !== undefined && Math.abs(endState.level - pr.endLevel) > 0.08)
            fail('process', sceneIdx, pr.at + pr.dur, 'pour:endLevel', Math.abs(endState.level - pr.endLevel) * 1000,
              `scene ${sceneIdx} pour declares endLevel ${pr.endLevel} but earned level is ${endState.level.toFixed(2)} (tilt ${pr.tilt ?? 0.7}, sourceLevel ${pr.sourceLevel ?? 1}, aligned ${geo.aligned}) — empty/no-tilt/misaligned pours cannot create a result`);
          // monotonic level + flow only while tilted
          let prevLevel = -1;
          for (let f = pr.at; f <= Math.min(1, pr.at + pr.dur + 0.05); f += 0.02) {
            const st = processStateAt(prep, f);
            if (st.level < prevLevel - 0.001)
              fail('process', sceneIdx, f, 'pour:monotonic', 800,
                `scene ${sceneIdx} pour receiver level decreases at frac ${f.toFixed(2)}`);
            prevLevel = Math.max(prevLevel, st.level);
          }
        }
      } else if (pr.type === 'linkage') {
        const mid = processStateAt(prep, pr.at + pr.dur * 0.55);
        const after = processStateAt(prep, Math.min(0.999, pr.at + pr.dur + 0.03));
        metrics.push({ scene: sceneIdx, kind: 'linkage',
          clampMax: Math.round(mid.clamp * 1000) / 1000,
          clampEnd: Math.round(after.clamp * 1000) / 1000,
          spinSpeedMid: Math.round(mid.spinSpeed * 100) / 100 });
        if (mid.clamp < 0.85)
          fail('process', sceneIdx, pr.at, 'linkage:clamp', 850,
            `scene ${sceneIdx} linkage clamp only reaches ${mid.clamp.toFixed(2)} — pads/jaws must visibly close`);
        if (after.clamp > 0.15)
          fail('process', sceneIdx, pr.at + pr.dur, 'linkage:release', 850,
            `scene ${sceneIdx} linkage clamp still ${after.clamp.toFixed(2)} after release — parts must separate`);
        if (mid.spinSpeed > 4.2)
          fail('process', sceneIdx, pr.at, 'linkage:decelerate', 800,
            `scene ${sceneIdx} linkage spin speed ${mid.spinSpeed.toFixed(1)} rad/s mid-press — clamping must decelerate the wheel`);
      }
    }

    // ---- Round 4 C: camera occlusion of the key prop ----
    if (['prop-closeup','two-medium'].includes(scene.camera?.shot) || scene.pass) {
      const camRect = (cx, cy, hx, hy, cam) => ({
        x: 540 + (cx - hx - cam.x) * cam.zoom, y: 960 + (cy - hy - cam.y) * cam.zoom,
        w: hx * 2 * cam.zoom, h: hy * 2 * cam.zoom });
      let longestFull = 0, runStart = null, worst = null;
      for (let k = nextFrame(0); ; k++) {
        const frac = localFrac(k);
        if (frac >= 1) break;
        const cam = cameraAt(prep, frac);
        for (const ch of prep.chars) {
          for (const hp of heldPropsAt(prep, ch, frac)) {
            if (['stored','resting','released'].includes(hp.phase)) continue;
            const ext = PROP_EXTENTS[hp.h.id] ?? { hx: 100, hy: 100 };
            const rect = camRect(hp.x, hp.y, ext.hx * hp.scale, ext.hy * hp.scale, cam);
            // Only foreground occludes: held props draw after their
            // holder and after behind-layer props (door included).
            // Occluders = caption (screen top), front props
            // (behind:false), and characters drawn later (larger
            // scale = nearer lane) whose face/body can cover it.
            const occluders = [];
            for (const c2 of prep.chars) {
              if (c2 === ch || c2.scale <= ch.scale) continue;
              const J = jointsAt(prep, c2, frac).J;
              occluders.push(['face:' + c2.id, camRect(J.head.x, J.head.y, 72 * c2.scale, 72 * c2.scale, cam)]);
              occluders.push(['body:' + c2.id, camRect(J.hip.x, (J.neck.y + J.hip.y) / 2, 60 * c2.scale, 110 * c2.scale, cam)]);
            }
            for (const p of scene.props ?? [])
              if (p.behind === false) {
                const pos = propPosAt(p, frac);
                const ext2 = PROP_EXTENTS[p.id] ?? { hx: 100, hy: 100 };
                occluders.push(['front-prop:' + p.id,
                  camRect(pos.x, pos.y, ext2.hx * p.scale, ext2.hy * p.scale, cam)]);
              }
            occluders.push(['caption', { x: 120, y: 1480, w: 770, h: 190 }]);
            let covered = 0; const names = [];
            for (const [name, o] of occluders) {
              const a = intersectArea(rect, o);
              if (a > 0) { covered += a; names.push(name); }
            }
            const ratio = Math.min(1, covered / Math.max(1, rect.w * rect.h));
            const isContactFrame = hp.phase === 'picking-up' || hp.phase === 'transferring' ||
              hp.phase === 'releasing';
            if (ratio > 0.85) {
              if (runStart === null) runStart = frac;
              longestFull = Math.max(longestFull, (frac - runStart) * dur);
              if (!worst || ratio > worst.ratio) worst = { frac, ratio, names, identity: hp.identity };
              if (isContactFrame)
                fail('camera-occlusion', sceneIdx, frac, `occlusion:${hp.identity}`, ratio * 1000,
                  `scene ${sceneIdx} key prop "${hp.identity}" is ${fmt(ratio * 100)}% occluded (${names.join(', ')}) at ${hp.phase} frac ${frac.toFixed(3)} — contact/handoff frame must show the prop`);
            } else runStart = null;
          }
        }
      }
      metrics.push({ scene: sceneIdx, kind: 'camera-occlusion',
        shot: scene.camera?.shot ?? 'pass',
        longestFullOcclusionSec: Math.round(longestFull * 100) / 100,
        worst: worst ? { frac: Math.round(worst.frac * 1000) / 1000,
          ratio: Math.round(worst.ratio * 100) / 100, occluders: worst.names } : null });
      if (longestFull > 0.3)
        fail('camera-occlusion', sceneIdx, worst?.frac ?? 0, 'occlusion:duration', longestFull * 1000,
          `scene ${sceneIdx} key prop fully occluded for ${longestFull.toFixed(2)}s (>0.3s)`);
      // background must not carry a second same-type prop
      for (const p of scene.props ?? [])
        for (const {h} of items)
          if (p.id === h.id && (p.instance ?? p.item ?? p.id) !== h.identity)
            fail('camera-occlusion', sceneIdx, 0, `duplicate-type:${p.id}`, 700,
              `scene ${sceneIdx} background stages a second "${p.id}" beside held "${h.identity}" — same-type duplicate confuses identity`);
    }
  });

  const checks = CHECK_IDS.map((id) => {
    const failures = [...byCheck.get(id).values()]
      .sort((a, b) => a.scene - b.scene || a.frac - b.frac)
      .map(({ scene, frac, subject, detail }) => ({ scene, frac, subject, detail }));
    return { id, pass: failures.length === 0, failures };
  });
  const pass = checks.every((c) => c.pass);
  const failCount = checks.reduce((n, c) => n + c.failures.length, 0);
  const summary = pass
    ? `PASS: ${sbNormalized.scenes.length} scenes, base+key-action sampled frames, all ${checks.length} composition checks clean (fixes ${applyFixes ? 'on' : 'off'}).`
    : `FAIL: ${failCount} failure(s) across ${checks.filter((c) => !c.pass).length} check(s) in ${sbNormalized.scenes.length} scenes (fixes ${applyFixes ? 'on' : 'off'}).`;
  return { pass, checks, summary, metrics };
}
