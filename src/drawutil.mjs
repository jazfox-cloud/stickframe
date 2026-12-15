// Shared drawing utilities: seeded RNG + hand-drawn stroke helpers.
// All drawing happens in a 1080x1920 design space. Ground line for
// characters is GROUND_Y. Everything is deterministic given (seed, t).

export const W = 1080;
export const H = 1920;
export const GROUND_Y = 1520;

// Deterministic PRNG (mulberry32) so wobble is stable across frames/runs.
export function rng(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

// A hand-drawn line from (x1,y1) to (x2,y2): subdivided, points offset
// perpendicular by seeded noise. `boil` (0..1) adds slight per-frame jitter
// for the classic hand-drawn "line boil" feel; pass frameSeed to vary it.
export function sketchLine(ctx, x1, y1, x2, y2, opts = {}) {
  const { wobble = 3, seed = 1, segments = null, boil = 0, frameSeed = 0 } = opts;
  const dx = x2 - x1, dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  const n = segments ?? Math.max(2, Math.round(len / 60));
  const px = len ? -dy / len : 0, py = len ? dx / len : 0;
  const r = rng(seed);
  const rb = rng(seed * 7919 + frameSeed * 104729);
  ctx.beginPath();
  for (let i = 0; i <= n; i++) {
    const f = i / n;
    const edge = Math.sin(f * Math.PI); // keep endpoints anchored
    const off = (r() - 0.5) * 2 * wobble * edge + (boil ? (rb() - 0.5) * 2 * boil * edge : 0);
    const x = x1 + dx * f + px * off;
    const y = y1 + dy * f + py * off;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.stroke();
}

// Hand-drawn polyline through points.
export function sketchPath(ctx, pts, opts = {}) {
  for (let i = 0; i < pts.length - 1; i++) {
    sketchLine(ctx, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], { ...opts, seed: (opts.seed ?? 1) + i * 131 });
  }
}

// Hand-drawn circle/ellipse outline (slightly imperfect, not closed perfectly).
export function sketchCircle(ctx, cx, cy, rx, ry = rx, opts = {}) {
  const { wobble = 2.5, seed = 1, boil = 0, frameSeed = 0, start = 0, end = Math.PI * 2 } = opts;
  const r = rng(seed);
  const rb = rng(seed * 31 + frameSeed * 104729);
  const steps = 40;
  // pre-generate radial noise so boil doesn't re-roll the base shape
  const noise = Array.from({ length: steps + 1 }, () => (r() - 0.5) * 2 * wobble);
  ctx.beginPath();
  for (let i = 0; i <= steps; i++) {
    const f = i / steps;
    const a = start + (end - start) * f;
    const rr = 1 + (noise[i] + (boil ? (rb() - 0.5) * 2 * boil : 0)) / Math.max(rx, ry);
    const x = cx + Math.cos(a) * rx * rr;
    const y = cy + Math.sin(a) * ry * rr;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.stroke();
}

// Filled blob (for color fills that should look hand-colored): fills an
// ellipse-ish region; caller sets fillStyle. Slightly irregular edge.
export function fillBlob(ctx, cx, cy, rx, ry = rx, opts = {}) {
  const { seed = 1, wobble = 4 } = opts;
  const r = rng(seed);
  const steps = 36;
  ctx.beginPath();
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    const rr = 1 + ((r() - 0.5) * 2 * wobble) / Math.max(rx, ry);
    const x = cx + Math.cos(a) * rx * rr;
    const y = cy + Math.sin(a) * ry * rr;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fill();
}

// Rounded-rect path (for props/screens). Caller fills/strokes.
export function roundRectPath(ctx, x, y, w, h, rad) {
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const lerp = (a, b, f) => a + (b - a) * f;
export const easeInOut = (f) => f < 0.5 ? 2 * f * f : 1 - Math.pow(-2 * f + 2, 2) / 2;
export const easeOut = (f) => 1 - Math.pow(1 - f, 3);
export const easeIn = (f) => f * f * f;
// angle lerp taking shortest path
export function lerpAngle(a, b, f) {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * f;
}
