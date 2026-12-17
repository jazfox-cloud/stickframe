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
import { SAFE_RECT, computeLayout, PROP_EXTENTS, cameraAt, propPosAt } from './layout.mjs';
import { propStateInfoAt, prepareScene, captionLayout, CAPTION_ZONE, heldPropsAt, holdEntriesOf, DEFAULT_RELEASE_DUR } from './renderer.mjs';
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
      if (!['close-up', 'face', 'thought'].includes(shot)) {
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
  return { pass, checks, summary };
}
