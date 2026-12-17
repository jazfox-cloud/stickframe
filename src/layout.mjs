// Pure composition geometry shared by the renderer and frame QA.
//
// Everything here is deterministic math over a prepared scene
// (renderer.prepareScene output) at a scene fraction: camera position,
// screen-space bounding boxes for characters / props / diagram / text,
// diagram label rects with fitted text sizes, and — when applyFixes is
// on — generic world-space correction offsets (dx, dy) the renderer adds
// so static props and diagrams stay inside the safe area and diagram
// labels are not occluded by characters. No canvas, no drawing: text
// measurement is injected as measure(text, size) => width px, with a
// rough proportional-font approximation as the default.
//
// Coordinate spaces:
//   world  — 1080x1920 design space, ground line at GROUND_Y
//   screen — same 1080x1920 frame after the virtual camera transform:
//            sx = 540 + (wx - cam.x) * zoom, sy = 960 + (wy - cam.y) * zoom
//   local  — diagram-local space (nominal 640 wide, origin center),
//            scaled by el.scale and translated to (el.x, el.y) in world
//
// The label geometry below mirrors drawDiagram in library.mjs, and the
// text-fitting helpers (fitSingle / fitWrapped) are the single source of
// truth library.mjs draws with, so QA measures what actually renders.

import { W, H, GROUND_Y, clamp, lerp, easeInOut } from './drawutil.mjs';

// Screen-space safe area insets. bottom reserves the subtitle zone
// (captions sit around y=1575) plus the Shorts bottom UI.
export const SAFE = { left: 40, right: 40, top: 70, bottom: 300 };
export const SAFE_RECT = {
  x: SAFE.left,
  y: SAFE.top,
  w: W - SAFE.left - SAFE.right,
  h: H - SAFE.top - SAFE.bottom,
};

const defaultMeasure = (text, size) => 0.48 * size * String(text).length;

// ---------- text fitting (pure; library.mjs draws with these) ----------

// Single-line fit: shrink in 4px steps to a 24px floor. If the text is
// still too wide at the floor, width reports the overflow (QA flags it)
// rather than silently ellipsizing.
export function fitSingle(measure, str, size, maxW, minSize = 24) {
  const s0 = String(str ?? '');
  let s = size;
  while (s > minSize && measure(s0, s) > maxW) s = Math.max(minSize, s - 4);
  return { size: s, lines: [s0], width: measure(s0, s), height: s * 1.1 };
}

function wrapLines(measure, str, size, maxW) {
  const words = String(str ?? '').split(/\s+/).filter(Boolean);
  const lines = [];
  let cur = '';
  for (const w of words) {
    const test = cur ? `${cur} ${w}` : w;
    if (measure(test, size) > maxW && cur) { lines.push(cur); cur = w; }
    else cur = test;
  }
  if (cur) lines.push(cur);
  return lines.length ? lines : [''];
}

// Wrapped fit: wrap, then shrink in 4px steps (re-wrapping each time)
// until the block fits both maxW and maxH, floor 24px. A single word
// wider than maxW still shrinks; if it overflows at the floor, width
// reports it so QA can flag text-overflow.
export function fitWrapped(measure, str, size, maxW, maxH, { minSize = 24, lineH = 1.15 } = {}) {
  let s = size;
  for (;;) {
    const lines = wrapLines(measure, str, s, maxW);
    const width = Math.max(...lines.map((ln) => measure(ln, s)));
    const height = lines.length * s * lineH;
    if ((width <= maxW && height <= maxH) || s <= minSize) {
      return { size: s, lines, width, height, lineH };
    }
    s = Math.max(minSize, s - 4);
  }
}

// ---------- camera (exact mirror of the renderer's framing) ----------

export function charXAt(ch, frac) {
  if (ch.xTo === null || ch.xTo === undefined) return ch.x;
  // optional move window: stand up first, then walk (xMoveAt/xMoveDur
  // as scene fractions); defaults to the whole scene
  const at = ch.xMoveAt ?? 0, dur = ch.xMoveDur ?? (1 - at);
  return lerp(ch.x, ch.xTo, easeInOut(clamp((frac - at) / Math.max(0.01, dur), 0, 1)));
}

export function propPosAt(p, frac) {
  const xTo = p.xTo ?? null;
  const yTo = p.yTo ?? null;
  if (xTo === null && yTo === null) return { x: p.x, y: p.y };
  const f = easeInOut(clamp((frac - (p.moveAt ?? 0)) / Math.max(0.01, p.moveDur ?? 0.4), 0, 1));
  return {
    x: xTo !== null ? lerp(p.x, xTo, f) : p.x,
    y: yTo !== null ? lerp(p.y, yTo, f) : p.y,
  };
}

// Named shots frame relative to the follow/first character; raw from/to
// coordinates lerp by eased frac; follow then pulls cam.x 88% toward the
// clamped character x. Behavior identical to the renderer's original
// inline computation — renderer.mjs now calls this.
// Authored focus track for prop-closeup: smooth travel between
// {at,x,y} keyframes (world design px). Null when absent.
export function focusAt(camera, frac) {
  const track = camera?.focus;
  if (!Array.isArray(track) || !track.length) return null;
  const sorted = [...track].sort((a, b) => a.at - b.at);
  if (frac <= sorted[0].at) return { x: sorted[0].x, y: sorted[0].y };
  for (let i = 1; i < sorted.length; i++) {
    if (frac <= sorted[i].at) {
      const a = sorted[i - 1], b = sorted[i];
      const f = easeInOut(clamp((frac - a.at) / Math.max(0.01, b.at - a.at), 0, 1));
      return { x: lerp(a.x, b.x, f), y: lerp(a.y, b.y, f) };
    }
  }
  const last = sorted[sorted.length - 1];
  return { x: last.x, y: last.y };
}

export function cameraAt(prep, frac) {
  const scene = prep.scene;
  let from = { x: 540, y: 960, zoom: 1, ...(scene.camera?.from ?? {}) };
  let to = { x: 540, y: 960, zoom: 1, ...(scene.camera?.to ?? scene.camera?.from ?? {}) };
  if (scene.camera?.shot) {
    const fc = prep.chars.find((c) => c.id === (scene.camera.follow ?? prep.chars[0]?.id));
    const fx = fc ? charXAt(fc, frac) : 540;
    const headY = GROUND_Y - 560 * (fc?.scale ?? 1);
    const focus = focusAt(scene.camera, frac);
    const other = prep.chars.find((c) => c.id !== fc?.id);
    const midX = other ? (fx + charXAt(other, frac)) / 2 : fx;
    const shots = {
      'wide': { x: 540, y: 980, zoom: 0.92 },
      // Round 4 C: reusable framings. prop-closeup follows an authored
      // focus track (contact point / prop centre keyframes, generic
      // {at,x,y} list) so QA and renderer share identical geometry;
      // two-medium frames both characters; wide is the cut-back.
      'prop-closeup': focus
        ? { x: clamp(focus.x, 200, 880), y: clamp(focus.y, 420, 1400), zoom: 1.55 }
        : { x: clamp(fx, 360, 720), y: headY + 235, zoom: 1.85 },
      'two-medium': { x: clamp(midX, 380, 700), y: 1010, zoom: 1.12 },
      'medium': { x: clamp(fx, 400, 680), y: 1010, zoom: 1.18 },
      'close-up': { x: clamp(fx, 360, 720), y: headY + 235, zoom: 1.85 },
      'face': { x: clamp(fx, 330, 750), y: headY + 60, zoom: 2.15 },
      'thought': { x: clamp(fx + (fc?.facing ?? 1) * 90, 380, 700), y: headY - 40, zoom: 1.55 },
    };
    const target = shots[scene.camera.shot] ?? shots.medium;
    from = scene.camera.shotFrom && shots[scene.camera.shotFrom]
      ? shots[scene.camera.shotFrom] : { ...target, zoom: target.zoom * 0.88 };
    to = target;
  }
  const cam = {
    x: lerp(from.x, to.x, easeInOut(frac)),
    y: lerp(from.y, to.y, easeInOut(frac)),
    zoom: lerp(from.zoom, to.zoom, easeInOut(frac)),
  };
  if (scene.camera?.follow) {
    const fc = prep.chars.find((c) => c.id === scene.camera.follow);
    if (fc) cam.x = lerp(cam.x, clamp(charXAt(fc, frac), 370, 710), 0.88);
  }
  return cam;
}

// ---------- prop extents ----------
// Nominal half-extents in prop-local px (props are drawn in ~200px local
// space, origin center), measured from the procedural/SVG drawings.
export const PROP_EXTENTS = {
  'phone': { hx: 46, hy: 92 },
  'laptop': { hx: 102, hy: 88 },
  'book': { hx: 76, hy: 88 },
  'box': { hx: 78, hy: 82 },
  'coins': { hx: 98, hy: 91 },
  'clock': { hx: 88, hy: 88 },
  'lightbulb': { hx: 108, hy: 112 },
  'coffee': { hx: 64, hy: 102 },
  'chair': { hx: 70, hy: 96 },
  'door': { hx: 78, hy: 96 },
  'magnifier': { hx: 90, hy: 94 },
  'battery': { hx: 92, hy: 44 },
  'brain': { hx: 88, hy: 86 },
  'heart': { hx: 105, hy: 78 },
  'dumbbell': { hx: 92, hy: 52 },
  'calendar': { hx: 78, hy: 96 },
  'key': { hx: 94, hy: 90 },
  'umbrella': { hx: 96, hy: 108 },
  'plant': { hx: 60, hy: 96 },
  'speech-bubble': { hx: 110, hy: 100 },
  'question-mark': { hx: 86, hy: 86 },
  'checkmark': { hx: 86, hy: 86 },
  'arrow-sign': { hx: 98, hy: 107 },
  'open-book': { hx: 112, hy: 84 },
  'side-table': { hx: 92, hy: 92 },
  'tote-bag': { hx: 84, hy: 96 },
  'watering-can': { hx: 104, hy: 84 },
  'cup': { hx: 62, hy: 80 },
  'brake-wheel': { hx: 96, hy: 96 },
  'vise': { hx: 96, hy: 80 },
};
const DEFAULT_EXTENT = { hx: 100, hy: 100 };

// Round 4 A: reusable grip points in prop-local px (where fingers
// actually close: key bow, mug sleeve, phone lower body, can handle,
// cup wall) plus the local bottom that must meet a support surface.
// Derived from the procedural drawings in library.mjs. Unknown props
// fall back to centre grip / extent bottom.
export const PROP_GRIPS = {
  'key': { x: -48, y: -30, bottom: 78 },
  'coffee': { x: 0, y: 25, bottom: 82 },
  'phone': { x: 0, y: 34, bottom: 92 },
  'book': { x: -40, y: 10, bottom: 88 },
  'open-book': { x: 0, y: 40, bottom: 72 },
  'laptop': { x: 0, y: 58, bottom: 88 },
  'box': { x: 0, y: 10, bottom: 82 },
  'tote-bag': { x: 0, y: -52, bottom: 96 },
  'coins': { x: 0, y: 20, bottom: 91 },
  'watering-can': { x: -52, y: -6, bottom: 74 },
  'cup': { x: 0, y: 16, bottom: 78 },
  'plant': { x: 0, y: 52, bottom: 96 },
  'umbrella': { x: 20, y: 72, bottom: 92 },
  'dumbbell': { x: 0, y: 0, bottom: 52 },
};
export function gripLocal(propId, override = null) {
  const base = PROP_GRIPS[propId] ??
    { x: 0, y: 0, bottom: (PROP_EXTENTS[propId] ?? DEFAULT_EXTENT).hy };
  return override ? { ...base, ...override } : base;
}
// World grip point of a prop centred at (x,y) drawn at scale/flip.
export function gripPointAt(propId, x, y, scale, flip = false, override = null) {
  const g = gripLocal(propId, override);
  return { x: x + (flip ? -g.x : g.x) * scale, y: y + g.y * scale };
}
export function propBottomAt(propId, y, scale, override = null) {
  return y + gripLocal(propId, override).bottom * scale;
}
// Support surfaces: local top edge a resting prop bottom must meet.
// side-table top slab spans local y -78..-54.
export const SURFACE_TOPS = { 'side-table': -78, 'chair': 18 };
export function surfaceTopY(surfaceProp, pos) {
  const top = SURFACE_TOPS[surfaceProp.id];
  if (top === undefined) return null;
  return pos.y + top * (surfaceProp.scale ?? 1);
}

// ---------- thought-bubble trail ----------
// Cloud center / radii in diagram-local coords (drawDiagram translates
// the cloud to (30,-40) and scallops an ellipse of rx 262, ry 152 by
// ~1.16/1.22). Trail circles shrink toward the speaker's head.
export const BUBBLE_CENTER_LOCAL = { x: 30, y: -40 };
export const BUBBLE_RADII_LOCAL = { rx: 304, ry: 185 };
// Pre-fix hard-coded trail (down-left regardless of speaker position).
// QA with applyFixes:false reproduces it so the defect is measurable;
// library.mjs falls back to it only when no anchor is supplied.
export const OLD_TRAIL = [[-215, 128, 34], [-272, 182, 24], [-312, 226, 15]];

// Trail circles interpolated from the bubble edge toward anchorLocal
// (speaker head in diagram-local coords), last circle stopping ~90
// local px short of the head center. Returns [{x,y,r}] x3, largest
// nearest the bubble.
export function thoughtTrail(anchorLocal) {
  const c = BUBBLE_CENTER_LOCAL;
  const dx = anchorLocal.x - c.x;
  const dy = anchorLocal.y - c.y;
  const dist = Math.hypot(dx, dy) || 1;
  const ux = dx / dist;
  const uy = dy / dist;
  const { rx, ry } = BUBBLE_RADII_LOCAL;
  const edge = 1 / Math.sqrt((ux / rx) ** 2 + (uy / ry) ** 2);
  const end = Math.max(dist - 90, edge * 0.45);
  const start = Math.min(edge + 8, end * 0.55);
  const radii = [34, 24, 15];
  return [0, 0.55, 1].map((f, i) => {
    const d = lerp(start, end, f);
    return { x: c.x + ux * d, y: c.y + uy * d, r: radii[i] };
  });
}

// ---------- diagram local geometry (mirrors library.mjs drawDiagram) ----------

function label(measure, text, kind, cx, cy, fit, boxW, boxH, align = 'center') {
  const rect = {
    x: align === 'left' ? cx : cx - fit.width / 2,
    y: cy - fit.height / 2,
    w: fit.width,
    h: fit.height,
  };
  return {
    text: String(text ?? ''), kind, align,
    fittedSize: fit.size, fittedW: fit.width, fittedH: fit.height,
    boxW, boxH, rectLocal: rect,
  };
}

function unionRects(rects) {
  const x = Math.min(...rects.map((r) => r.x));
  const y = Math.min(...rects.map((r) => r.y));
  const x2 = Math.max(...rects.map((r) => r.x + r.w));
  const y2 = Math.max(...rects.map((r) => r.y + r.h));
  return { x, y, w: x2 - x, h: y2 - y };
}

// Local-space bbox + labels for a diagram element. anchorLocal is the
// thought-bubble speaker head in local coords (null => old trail).
function diagramLocal(el, measure, anchorLocal) {
  const items = (el.items || []).slice(0, 5);
  const labels = [];
  const parts = []; // local rects contributing to the bbox
  const yOff = el.title ? 26 : 0;

  if (el.title) {
    const fit = fitSingle(measure, el.title, 58, 620);
    const lb = label(measure, el.title, 'title', 0, -252, fit, 620, 64);
    labels.push(lb);
    parts.push(lb.rectLocal);
  }
  // Everything below is drawn after ctx.translate(0, yOff) in library.
  const add = (lb) => {
    lb.rectLocal = { ...lb.rectLocal, y: lb.rectLocal.y + yOff };
    labels.push(lb);
    parts.push(lb.rectLocal);
    return lb;
  };
  const part = (x, y, w, h) => parts.push({ x, y: y + yOff, w, h });

  switch (el.type) {
    case 'sequence':
    case 'change':
      part(-308, -152, 616, 304);
      break;
    case 'bar-chart': {
      const n = Math.max(items.length, 1);
      const maxV = Math.max(...items.map((d) => Math.abs(d.value) || 0), 1);
      const baseY = 150, chartH = 320, slotW = 560 / n;
      part(-300, -200, 600, 392); // axes + gridlines
      items.forEach((d, i) => {
        const cx = -280 + slotW * (i + 0.5);
        const h = chartH * (Math.abs(d.value) / maxV);
        if (el.qualitative !== true) {
          add(label(measure, d.value, 'value', cx, baseY - h - 34,
            fitWrapped(measure, d.value, 50, slotW - 8, 64), slotW - 8, 64));
        }
        add(label(measure, d.label ?? '', 'label', cx, baseY + 42,
          fitWrapped(measure, d.label ?? '', 46, slotW - 6, 84), slotW - 6, 84));
      });
      break;
    }
    case 'donut': {
      const data = items.slice(0, 4);
      const total = data.reduce((s, d) => s + Math.abs(d.value || 0), 0) || 1;
      const cx = -140, R = 168, rIn = 92;
      part(cx - R, -R, R * 2, R * 2);
      let a0 = -Math.PI / 2;
      data.forEach((d) => {
        const frac = Math.abs(d.value || 0) / total;
        const a1 = a0 + frac * Math.PI * 2;
        if (el.qualitative !== true && frac > 0.07) {
          const mid = (a0 + a1) / 2, rr = (R + rIn) / 2;
          const txt = `${Math.round(frac * 100)}%`;
          add(label(measure, txt, 'slice', cx + Math.cos(mid) * rr, Math.sin(mid) * rr,
            fitSingle(measure, txt, 46, 90), 90, 52));
        }
        a0 = a1;
      });
      if (el.qualitative !== true || el.text) {
        add(label(measure, el.text ?? `${total}`, 'center', cx, -8,
          fitWrapped(measure, el.text ?? `${total}`, 64, 160, 110), 160, 110));
      }
      if (el.qualitative !== true && !el.text) {
        add(label(measure, 'total', 'center-sub', cx, 42,
          fitSingle(measure, 'total', 38, 160), 160, 44));
      }
      data.forEach((d, i) => {
        const ly = -((data.length - 1) * 76) / 2 + i * 76;
        part(70, ly - 22, 44, 44); // legend swatch
        // Legend text constrained inside the diagram half-width (320):
        // starts at x=132, maxW 180 => right edge <= 312.
        add(label(measure, d.label ?? '', 'legend', 132, ly,
          fitWrapped(measure, d.label ?? '', 46, 180, 64), 180, 64, 'left'));
      });
      break;
    }
    case 'balance-scale': {
      const tilt = clamp(el.tilt ?? 0, -1, 1) * 0.24;
      const labelsArr = el.labels || ['A', 'B'];
      const beamY = -138, half = 262;
      const ends = [
        [-Math.cos(tilt) * half, beamY - Math.sin(tilt) * half],
        [Math.cos(tilt) * half, beamY + Math.sin(tilt) * half],
      ];
      part(-95, -168, 190, 384); // pillar + base + top ball
      ends.forEach(([ex, ey], i) => {
        const panY = ey + 150;
        part(ex - 86, ey, 172, panY - ey + 62); // strings + pan dish
        add(label(measure, labelsArr[i] ?? '', 'label', ex, panY + 142,
          fitWrapped(measure, labelsArr[i] ?? '', 48, 230, 150), 230, 150));
      });
      break;
    }
    case 'timeline': {
      const n = Math.max(items.length, 1);
      const x0 = -285, x1 = 255;
      part(x0, -40, (x1 + 42) - x0, 80); // line + arrowhead + nodes
      items.forEach((d, i) => {
        const nx = n === 1 ? 0 : lerp(x0 + 30, x1 - 30, i / (n - 1));
        const above = i % 2 === 0;
        add(label(measure, d.label ?? '', 'label', nx, above ? -128 : 128,
          fitWrapped(measure, d.label ?? '', 46, 560 / n + 40, 110), 560 / n + 40, 110));
      });
      break;
    }
    case 'callout': {
      const R = 185;
      part(-R, -10 - R, R + 186, R * 2 + 1); // ring + magnifier handle
      add(label(measure, el.text ?? '', 'text', 0, -10,
        fitWrapped(measure, el.text ?? '', 96, R * 1.45, 260), R * 1.45, 260));
      break;
    }
    case 'thought-bubble': {
      const c = BUBBLE_CENTER_LOCAL;
      const { rx, ry } = BUBBLE_RADII_LOCAL;
      part(c.x - rx, c.y - ry, rx * 2, ry * 2);
      const trail = anchorLocal
        ? thoughtTrail(anchorLocal)
        : OLD_TRAIL.map(([x, y, r]) => ({ x, y, r }));
      for (const t of trail) part(t.x - t.r, t.y - t.r, t.r * 2, t.r * 2);
      add(label(measure, el.text ?? '', 'text', c.x, c.y,
        fitWrapped(measure, el.text ?? '', 66, 420, 220), 420, 220));
      break;
    }
    case 'arrow-flow': {
      const data = items.slice(0, 4);
      const n = Math.max(data.length, 1);
      const gap = 64;
      const boxW = (620 - gap * (n - 1)) / n;
      const boxH = 190;
      part(-310, -boxH / 2, 620, boxH);
      data.forEach((d, i) => {
        const bx = -310 + i * (boxW + gap);
        add(label(measure, d.label ?? '', 'label', bx + boxW / 2, 0,
          fitWrapped(measure, d.label ?? '', 52, boxW - 34, boxH - 34), boxW - 34, boxH - 34));
      });
      break;
    }
    case 'name-link': {
      part(81, -199, 208, 208); // feature badge + dashed ring
      part(-340, 23, 300, 124); // name tag
      part(-308, -163, 501, 210); // binding link curve + knot/sparkles (bound)
      add(label(measure, el.name ?? 'Name', 'name', -190, 107,
        fitWrapped(measure, el.name ?? 'Name', 72, 260, 70), 260, 70));
      break;
    }
    case 'attention-split': {
      const data = (items.length ? items : [
        { label: 'Their face', level: 0.92, caption: 'almost everything' },
        { label: 'Their name', level: 0.08, caption: 'almost nothing' },
      ]).slice(0, 2);
      data.forEach((d, i) => {
        const cx = i === 0 ? -165 : 165;
        const w = 230, h = 330, top = -h / 2, bot = h / 2;
        part(cx - w / 2, top, w, h);
        add(label(measure, d.label ?? '', 'label', cx, bot + 48,
          fitWrapped(measure, d.label ?? '', 52, w + 60, 60), w + 60, 60));
        if (d.caption) {
          add(label(measure, d.caption, 'caption', cx, top - 42,
            fitWrapped(measure, d.caption, 46, w + 90, 56), w + 90, 56));
        }
      });
      break;
    }
    default: {
      part(-120, -120, 240, 240);
      break;
    }
  }
  return { bboxLocal: unionRects(parts), labels, yOff };
}

// ---------- rect helpers ----------
const rectRight = (r) => r.x + r.w;
const rectBottom = (r) => r.y + r.h;
function intersectArea(a, b) {
  const w = Math.min(rectRight(a), rectRight(b)) - Math.max(a.x, b.x);
  const h = Math.min(rectBottom(a), rectBottom(b)) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}
const shiftRect = (r, dx, dy) => ({ x: r.x + dx, y: r.y + dy, w: r.w, h: r.h });

// Screen-space shift that brings rect inside SAFE_RECT (centering it on
// an axis where it is larger than the safe area — QA still flags that).
function clampShift(rect) {
  let dx = 0, dy = 0;
  if (rect.w >= SAFE_RECT.w) dx = SAFE_RECT.x + (SAFE_RECT.w - rect.w) / 2 - rect.x;
  else if (rect.x < SAFE_RECT.x) dx = SAFE_RECT.x - rect.x;
  else if (rectRight(rect) > rectRight(SAFE_RECT)) dx = rectRight(SAFE_RECT) - rectRight(rect);
  if (rect.h >= SAFE_RECT.h) dy = SAFE_RECT.y + (SAFE_RECT.h - rect.h) / 2 - rect.y;
  else if (rect.y < SAFE_RECT.y) dy = SAFE_RECT.y - rect.y;
  else if (rectBottom(rect) > rectBottom(SAFE_RECT)) dy = rectBottom(SAFE_RECT) - rectBottom(rect);
  return { dx, dy };
}

// ---------- main entry ----------

// computeLayout(prep, frac, {applyFixes=true, measure}) -> screen-space
// geometry + correction offsets. See header for the contract. Extra
// fields beyond the contract (headWorld, anchorWorld, appeared, ...)
// exist so the renderer can pass world anchors to drawDiagram.
export function computeLayout(prep, frac, opts = {}) {
  const applyFixes = opts.applyFixes ?? true;
  const measure = opts.measure ?? defaultMeasure;
  const scene = prep.scene;
  const cam = cameraAt(prep, frac);
  const toScreen = (wx, wy) => ({
    x: W / 2 + (wx - cam.x) * cam.zoom,
    y: H / 2 + (wy - cam.y) * cam.zoom,
  });
  const rectToScreen = (r) => {
    const p = toScreen(r.x, r.y);
    return { x: p.x, y: p.y, w: r.w * cam.zoom, h: r.h * cam.zoom };
  };

  // Characters: nominal 200px wide, 640 tall, head center 560 above ground.
  const chars = prep.chars.map((ch) => {
    const scale = ch.scale ?? 1;
    const x = charXAt(ch, frac);
    const groundY = GROUND_Y + (ch.y ?? 0);
    const bboxWorld = {
      x: x - 100 * scale,
      y: groundY - 640 * scale,
      w: 200 * scale,
      h: 640 * scale,
    };
    const headWorld = { x, y: groundY - 560 * scale, r: 72 * scale };
    const headScreen = toScreen(headWorld.x, headWorld.y);
    return {
      id: ch.id,
      bbox: rectToScreen(bboxWorld),
      bboxWorld,
      head: { x: headScreen.x, y: headScreen.y, r: headWorld.r * cam.zoom },
      headWorld, scale, groundY,
    };
  });

  // Props: static props are clamped into the safe area; moving props
  // (xTo/yTo set) are intentional entrances/exits and never clamped.
  const props = (scene.props ?? []).map((p, index) => {
    const scale = p.scale ?? 1;
    const pos = propPosAt(p, frac);
    const ext = PROP_EXTENTS[p.id] ?? DEFAULT_EXTENT;
    const isStatic = (p.xTo ?? null) === null && (p.yTo ?? null) === null;
    let bbox = rectToScreen({
      x: pos.x - ext.hx * scale,
      y: pos.y - ext.hy * scale,
      w: ext.hx * 2 * scale,
      h: ext.hy * 2 * scale,
    });
    let dx = 0, dy = 0;
    if (applyFixes && isStatic) {
      const s = clampShift(bbox);
      dx = s.dx / cam.zoom;
      dy = s.dy / cam.zoom;
      bbox = shiftRect(bbox, s.dx, s.dy);
    }
    return {
      id: p.id, index, bbox, static: isStatic, dx, dy,
      appeared: frac >= (p.appearAt ?? 0),
    };
  });

  // Diagram + thought-bubble anchor.
  let diagram = null;
  let bubble = null;
  const el = scene.diagram ?? null;
  if (el) {
    const scale = el.scale ?? 1;
    const anchorChar = el.type === 'thought-bubble'
      ? (chars.find((c) => c.id === el.anchor) ?? chars[0] ?? null)
      : null;
    const anchorWorld = anchorChar ? { x: anchorChar.headWorld.x, y: anchorChar.headWorld.y } : null;

    // Geometry for a given world correction (dx, dy). The thought-bubble
    // trail depends on the final element position, so it is recomputed
    // per candidate shift.
    const geometryAt = (dx, dy) => {
      const ex = el.x + dx;
      const ey = el.y + dy;
      let anchorLocal = null;
      if (anchorWorld && applyFixes) {
        // yOff is applied inside diagramLocal parts; the trail is drawn
        // in the yOff-translated space, so convert accordingly.
        const yOff = el.title ? 26 : 0;
        anchorLocal = {
          x: (anchorWorld.x - ex) / scale,
          y: (anchorWorld.y - ey) / scale - yOff,
        };
      }
      const local = diagramLocal(el, measure, anchorLocal);
      const toWorldRect = (r) => ({
        x: ex + r.x * scale, y: ey + r.y * scale, w: r.w * scale, h: r.h * scale,
      });
      return {
        bbox: rectToScreen(toWorldRect(local.bboxLocal)),
        labels: local.labels.map((lb) => ({
          text: lb.text, kind: lb.kind,
          rect: rectToScreen(toWorldRect(lb.rectLocal)),
          fittedSize: lb.fittedSize, fittedW: lb.fittedW, fittedH: lb.fittedH,
          boxW: lb.boxW, boxH: lb.boxH,
        })),
        yOff: local.yOff,
      };
    };

    let dx = 0, dy = 0;
    let geo = geometryAt(0, 0);
    if (applyFixes) {
      // (i) clamp bbox inside the safe area.
      const s0 = clampShift(geo.bbox);
      dx = s0.dx / cam.zoom;
      dy = s0.dy / cam.zoom;
      geo = geometryAt(dx, dy);

      // (ii) resolve label occlusion by characters: try shifting up,
      // then horizontally away, then down — minimal move that clears
      // every label/character overlap over 8% of the label area, with
      // the final position re-clamped inside the safe area.
      const occlusions = (g) => {
        const out = [];
        for (const lb of g.labels) {
          for (const ch of chars) {
            const area = intersectArea(lb.rect, ch.bbox);
            if (area > 0.08 * lb.rect.w * lb.rect.h) out.push({ lb, ch, area });
          }
        }
        return out;
      };
      const occ = occlusions(geo);
      if (occ.length) {
        const pad = 6; // screen px clearance
        const needUp = Math.max(...occ.map(({ lb, ch }) => rectBottom(lb.rect) - ch.bbox.y + pad));
        const needDown = Math.max(...occ.map(({ lb, ch }) => rectBottom(ch.bbox) - lb.rect.y + pad));
        const needLeft = Math.max(...occ.map(({ lb, ch }) => rectRight(lb.rect) - ch.bbox.x + pad));
        const needRight = Math.max(...occ.map(({ lb, ch }) => rectRight(ch.bbox) - lb.rect.x + pad));
        // Candidate screen shifts, preferred order: up, left, right, down,
        // then diagonals combining up with horizontal escape.
        const candidates = [
          { dx: 0, dy: -needUp },
          { dx: -needLeft, dy: 0 },
          { dx: needRight, dy: 0 },
          { dx: 0, dy: needDown },
          { dx: -needLeft, dy: -needUp },
          { dx: needRight, dy: -needUp },
        ];
        let best = null;
        candidates.forEach((cand, order) => {
          const cdx = dx + cand.dx / cam.zoom;
          const cdy = dy + cand.dy / cam.zoom;
          let g = geometryAt(cdx, cdy);
          const sc = clampShift(g.bbox);
          const fdx = cdx + sc.dx / cam.zoom;
          const fdy = cdy + sc.dy / cam.zoom;
          g = geometryAt(fdx, fdy);
          const residual = occlusions(g)
            .reduce((sum, o) => sum + o.area / (o.lb.rect.w * o.lb.rect.h), 0);
          const safeViolation = Math.abs(sc.dx) + Math.abs(sc.dy) > 0.5
            ? clampShift(g.bbox) : { dx: 0, dy: 0 };
          const safePenalty = Math.abs(safeViolation.dx) + Math.abs(safeViolation.dy);
          const move = Math.hypot(cand.dx, cand.dy);
          // Score: residual occlusion dominates, then safe violation,
          // then move distance; candidate order breaks ties (up first).
          const score = residual * 100000 + safePenalty * 10 + move + order * 0.01;
          if (!best || score < best.score) best = { score, dx: fdx, dy: fdy, geo: g };
        });
        if (best) { dx = best.dx; dy = best.dy; geo = best.geo; }
      }
    }

    diagram = { type: el.type, bbox: geo.bbox, dx, dy, labels: geo.labels };

    if (el.type === 'thought-bubble' && anchorChar) {
      const ex = el.x + dx;
      const ey = el.y + dy;
      const centerWorld = {
        x: ex + BUBBLE_CENTER_LOCAL.x * scale,
        y: ey + (BUBBLE_CENTER_LOCAL.y + geo.yOff) * scale,
      };
      let tailEndWorld;
      if (applyFixes) {
        const anchorLocal = {
          x: (anchorWorld.x - ex) / scale,
          y: (anchorWorld.y - ey) / scale - geo.yOff,
        };
        const last = thoughtTrail(anchorLocal)[2];
        tailEndWorld = {
          x: ex + last.x * scale,
          y: ey + (last.y + geo.yOff) * scale,
        };
      } else {
        const [tx, ty] = OLD_TRAIL[OLD_TRAIL.length - 1];
        tailEndWorld = { x: ex + tx * scale, y: ey + (ty + geo.yOff) * scale };
      }
      bubble = {
        center: toScreen(centerWorld.x, centerWorld.y),
        tailEnd: toScreen(tailEndWorld.x, tailEndWorld.y),
        anchor: { x: anchorChar.head.x, y: anchorChar.head.y },
        anchorId: anchorChar.id,
        anchorWorld,
      };
    }
  }

  // On-screen text (screen space, mirrors drawOnScreenText).
  let text = null;
  if (scene.text?.content && frac >= (scene.text.appearAt ?? 0.12)) {
    const posY = scene.text.position === 'center' ? 740
      : scene.text.position === 'lower' ? 1330 : 300;
    const size = scene.text.size ?? 118;
    const w = measure(scene.text.content, size);
    const fittedSize = w > 940 ? size * (940 / w) : size;
    const fittedW = Math.min(w, 940);
    text = {
      content: scene.text.content,
      rect: { x: W / 2 - fittedW / 2, y: posY - fittedSize / 2, w: fittedW, h: fittedSize },
    };
  }

  return { camera: cam, chars, props, diagram, text, bubble };
}
