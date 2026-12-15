// Self-built SVG-path prop assets (original, hand-authored for this project;
// no third-party icon sets). Coordinate space matches the procedural props:
// viewBox "-100 -100 200 200", origin at center, nominal 200px. A few props
// (plant leaves, umbrella tip) intentionally overshoot slightly, exactly as
// the procedural versions did.
//
// Each entry: { paths: [ { d, fill, stroke, width } ] }
//   d      SVG path data (M/L/Q/C/Z only, so any Path2D implementation works)
//   fill   theme palette key ('red','blue','yellow','green','orange',
//          'purple','pink','brown','skin','accent') or null. The renderer
//          fills only when theme.fillProps is true; otherwise outline only.
//          'skin' doubles as the paper/screen surface color (white in bw,
//          board-white in whiteboard, warm cream in color) so faces/screens
//          still occlude the background in color mode.
//   stroke draw the outline in theme.ink
//   width  stroke width in viewBox units (main outlines ~9, details 5-7)
//
// Paths are authored with gentle irregularity (off-by-a-few control points,
// slightly non-circular ellipses) to keep the hand-drawn feel; lineCap/Join
// round is set by the renderer. This module is pure data + string building:
// no Node-only APIs, safe in browsers.
//
// Dynamic props: clock (moving hands), lightbulb (pulsing rays) and coffee
// (rising steam) use these SVG bases plus a small procedural overlay in
// library.mjs (see propOverlay). Every other prop is fully SVG. The old
// fully-procedural drawing remains in library.mjs as the fallback for
// environments without Path2D.

// --- tiny path-string helpers (deterministic, slight wobble built in) ---
const r1 = (n) => Math.round(n * 10) / 10;

// Slightly irregular ellipse as 4 cubic segments. dir=-1 reverses winding
// (for holes under the nonzero fill rule, e.g. the key bow).
function ell(cx, cy, rx, ry = rx, dir = 1) {
  if (dir < 0) return revEll(cx, cy, rx, ry);
  const k = 0.552, j = Math.min(2.2, rx * 0.03);
  return [
    `M ${r1(cx - rx)} ${r1(cy + j * 0.5)}`,
    `C ${r1(cx - rx)} ${r1(cy - ry * k)} ${r1(cx - rx * k)} ${r1(cy - ry - j)} ${r1(cx + j * 0.4)} ${r1(cy - ry)}`,
    `C ${r1(cx + rx * k)} ${r1(cy - ry)} ${r1(cx + rx + j * 0.5)} ${r1(cy - ry * k)} ${r1(cx + rx)} ${r1(cy - j * 0.4)}`,
    `C ${r1(cx + rx)} ${r1(cy + ry * k)} ${r1(cx + rx * k)} ${r1(cy + ry + j * 0.6)} ${r1(cx - j * 0.3)} ${r1(cy + ry)}`,
    `C ${r1(cx - rx * k)} ${r1(cy + ry)} ${r1(cx - rx - j * 0.4)} ${r1(cy + ry * k)} ${r1(cx - rx)} ${r1(cy + j * 0.5)} Z`,
  ].join(' ');
}
// Same ellipse wound the other way (hole under the nonzero fill rule).
function revEll(cx, cy, rx, ry) {
  const k = 0.552, j = Math.min(2.2, rx * 0.03);
  return [
    `M ${r1(cx - rx)} ${r1(cy - j * 0.5)}`,
    `C ${r1(cx - rx)} ${r1(cy + ry * k)} ${r1(cx - rx * k)} ${r1(cy + ry + j)} ${r1(cx + j * 0.4)} ${r1(cy + ry)}`,
    `C ${r1(cx + rx * k)} ${r1(cy + ry)} ${r1(cx + rx + j * 0.5)} ${r1(cy + ry * k)} ${r1(cx + rx)} ${r1(cy + j * 0.4)}`,
    `C ${r1(cx + rx)} ${r1(cy - ry * k)} ${r1(cx + rx * k)} ${r1(cy - ry - j * 0.6)} ${r1(cx - j * 0.3)} ${r1(cy - ry)}`,
    `C ${r1(cx - rx * k)} ${r1(cy - ry)} ${r1(cx - rx - j * 0.4)} ${r1(cy - ry * k)} ${r1(cx - rx)} ${r1(cy - j * 0.5)} Z`,
  ].join(' ');
}
const circ = (cx, cy, r, dir = 1) => ell(cx, cy, r, r * 0.99, dir);

// Rounded rect (x,y = top-left) with slightly uneven corners.
function rrect(x, y, w, h, rad) {
  const r = Math.min(rad, w / 2, h / 2);
  return [
    `M ${r1(x + r)} ${r1(y + 0.8)}`,
    `L ${r1(x + w - r)} ${r1(y - 0.6)} Q ${r1(x + w + 0.7)} ${r1(y)} ${r1(x + w)} ${r1(y + r)}`,
    `L ${r1(x + w - 0.8)} ${r1(y + h - r)} Q ${r1(x + w)} ${r1(y + h + 0.7)} ${r1(x + w - r)} ${r1(y + h)}`,
    `L ${r1(x + r)} ${r1(y + h - 0.7)} Q ${r1(x - 0.7)} ${r1(y + h)} ${r1(x)} ${r1(y + h - r)}`,
    `L ${r1(x + 0.8)} ${r1(y + r)} Q ${r1(x)} ${r1(y - 0.7)} ${r1(x + r)} ${r1(y + 0.8)} Z`,
  ].join(' ');
}

// Clock tick marks as one compound stroke path.
function ticks() {
  const segs = [];
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const r1v = i % 3 === 0 ? 57 : 65;
    segs.push(`M ${r1(Math.cos(a) * r1v)} ${r1(Math.sin(a) * r1v)} L ${r1(Math.cos(a) * 72)} ${r1(Math.sin(a) * 72)}`);
  }
  return segs.join(' ');
}

// Calendar day dots (4x3), colors cycling like the procedural version.
function calDots() {
  const cols = ['blue', 'green', 'orange', 'purple'];
  const out = [];
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 4; col++) {
      out.push({ d: circ(-52 + col * 35, 2 + row * 34, 8), fill: cols[(row + col) % 4], stroke: true, width: 4.5 });
    }
  }
  return out;
}

const P = (d, fill, stroke = true, width = 9) => ({ d, fill, stroke, width });

export const SVG_PROPS = {
  phone: { paths: [
    P(rrect(-46, -92, 92, 184, 16), 'blue'),
    P(rrect(-34, -68, 68, 128, 6), 'skin', true, 7),
    P(circ(-18, -42, 12), 'red', true, 5),
    P(circ(18, -42, 12), 'green', true, 5),
    P(circ(-18, -2, 12), 'orange', true, 5),
    P(circ(18, -2, 12), 'purple', true, 5),
    P(circ(-18, 38, 12), 'pink', true, 5),
    P(circ(18, 38, 12), 'blue', true, 5),
    P('M -16 -80 Q 0 -82.5 16 -80', null, true, 7),
    P(circ(0, 76, 8), 'yellow', true, 6),
  ] },
  laptop: { paths: [
    P(rrect(-88, -78, 176, 118, 10), 'skin'),
    P('M -62 9 Q -45 -13 -28 -27 Q -10 -14 8 -6 Q 34 -31 57 -51', null, true, 7),
    P(circ(-28, -27, 6.5), 'orange', true, 5),
    P(circ(57, -51, 6.5), 'red', true, 5),
    P('M 0 40 L 0.8 58', null, true, 8),
    P('M -102 58 Q 0 54.5 102 58 L 88 88 Q 0 91.5 -88 88 Z', 'blue'),
    P('M -40 73 Q 0 70.5 40 73', null, true, 6),
  ] },
  book: { paths: [
    P('M 58 -84 L 77 -67 L 77 71 L 58 88 Z', 'skin', true, 8),
    P('M -62 -84 Q -2 -87.5 58 -84 L 58 88 Q -2 91.5 -62 88 Z', 'red'),
    P('M -40 -83 Q -42.5 0 -40 87', null, true, 7),
    P(rrect(-28, -52, 62, 46, 4), 'yellow', true, 7),
    P('M -24 24 Q 7 21.5 38 24', null, true, 6),
    P('M -24 48 Q 7 45.5 38 48', null, true, 6),
    P('M 28 88 L 28 48 L 40 61 L 52 48 L 52 88 Z', 'orange', true, 7),
  ] },
  box: { paths: [
    P('M -78 -30 L -38 -78 L 72 -78 L 30 -30 Z', 'orange'),
    P('M 30 -30 L 72 -78 L 72 34 L 30 82 Z', 'brown'),
    P('M -78 -30 L 30 -30 L 30 82 L -78 82 Z', 'brown'),
    P('M -24 -30 L -23 82', null, true, 7),
    P('M -38 -78 L -24 -30', null, true, 7),
    P(rrect(-64, 2, 44, 34, 3), 'skin', true, 7),
    P('M -56 14 L -28 13.5', null, true, 5),
    P('M -56 26 L -36 25.5', null, true, 5),
  ] },
  coins: { paths: [
    P(ell(-38, 68, 52, 17), 'yellow', true, 8),
    P(ell(-38, 42, 52, 17), 'yellow', true, 8),
    P(ell(-38, 16, 52, 17), 'yellow', true, 8),
    P(ell(-38, -10, 52, 17), 'yellow', true, 8),
    P(ell(58, 74, 34, 12), 'yellow', true, 8),
    P(circ(42, -18, 56), 'yellow'),
    P(circ(42, -18, 44), null, true, 6),
    // hand-drawn $ : S-curve + stem
    P('M 58 -47 Q 44 -59 30 -49 Q 20 -40 31 -31 Q 57 -20 55 -4 Q 53 12 35 12 Q 22 12 18 1', null, true, 8),
    P('M 42 -57 Q 40 -18 42 21', null, true, 8),
  ] },
  // SVG base + procedural hands overlay (second hand moves with t)
  clock: { paths: [
    P(circ(0, 0, 88), 'skin', true, 10),
    P(circ(0, 0, 76), null, true, 6),
    P(ticks(), null, true, 7),
  ] },
  // SVG base + procedural pulsing-rays overlay
  lightbulb: { paths: [
    P('M 0 -84 C 38 -86 63 -60 62 -24 C 61 4 42 22 30 38 Q 24 46 24 52 L -24 52 Q -24 44 -31 36 C -46 20 -62 2 -61 -26 C -60 -60 -36 -82 0 -84 Z', 'yellow'),
    P('M -18 44 L -18 -4 L -6 -25 L 6 -5 L 18 -26 L 18 44', null, true, 6),
    P(rrect(-24, 50, 48, 16, 4), 'blue', true, 8),
    P(rrect(-24, 68, 48, 16, 4), 'blue', true, 8),
    P('M -14 84 Q 0 98 14 84', null, true, 8),
  ] },
  // SVG base + procedural steam overlay
  coffee: { paths: [
    P('M -58 -38 L 58 -38 L 46 82 Q 0 86.5 -46 82 Z', 'red'),
    P(rrect(-64, -56, 128, 20, 8), 'brown', true, 8),
    P('M -53 6 L 53 6 L 49 44 L -49 44 Z', 'orange', true, 8),
    P('M 0 38 C -16 24 -13 10 -5 11 C -1 12 0 15 0 18 C 0 15 1 12 5 11 C 13 10 16 24 0 38 Z', 'skin', true, 5),
  ] },
  chair: { paths: [
    P('M -42 42 L -48 96', null, true, 9),
    P('M 54 42 L 62 96', null, true, 9),
    P('M -45 74 Q 6 71.5 58 74', null, true, 7),
    P(rrect(-58, -92, 26, 118, 8), 'brown'),
    P(rrect(-58, 18, 128, 24, 8), 'orange'),
    P('M -54 -52 L -36 -52.5', null, true, 6),
    P('M -54 -14 L -36 -14.5', null, true, 6),
  ] },
  door: { paths: [
    P(rrect(-62, -96, 124, 192, 6), 'brown'),
    P(rrect(-44, -78, 88, 72, 4), 'orange', true, 8),
    P(rrect(-44, 14, 88, 62, 4), 'orange', true, 8),
    P(circ(38, 2, 10), 'yellow', true, 7),
    P('M -78 96 Q 0 92.5 78 96', null, true, 8),
  ] },
  magnifier: { paths: [
    P('M 28 24 L 84 84', null, true, 16),
    P(circ(-22, -26, 68), null, true, 13),
    P('M -58 -60 Q -46 -72 -33 -79', null, true, 7),
  ] },
  battery: { paths: [
    P(rrect(-84, -44, 148, 88, 12), 'skin'),
    P(rrect(64, -20, 20, 40, 6), 'blue', true, 8),
    P(rrect(-72, -28, 26, 56, 6), 'green', true, 7),
    P(rrect(-38, -28, 26, 56, 6), 'green', true, 7),
    P(rrect(-4, -28, 26, 56, 6), 'green', true, 7),
    P(rrect(30, -28, 26, 56, 6), null, true, 5),
  ] },
  brain: { paths: [
    P('M 0 -70 C 14 -78 34 -74 42 -60 C 60 -62 76 -48 74 -32 C 90 -24 92 -2 80 10 C 92 26 84 48 66 52 C 64 70 44 80 30 70 C 20 84 -2 86 -12 74 C -28 84 -48 74 -50 58 C -70 58 -84 42 -76 26 C -92 16 -90 -8 -76 -16 C -86 -34 -74 -54 -56 -54 C -52 -72 -32 -82 -20 -70 C -14 -80 -6 -76 0 -70 Z', 'pink'),
    P('M 1 -68 Q -3.5 0 1 72', null, true, 7),
    P('M -48 -28 Q -34 -42 -20 -26', null, true, 6),
    P('M 24 4 Q 40 -8 52 10', null, true, 6),
    P('M -44 32 Q -28 18 -15 36', null, true, 6),
    P('M 18 -46 Q 36 -58 48 -40', null, true, 6),
  ] },
  heart: { paths: [
    P('M 0 79 C -58 42 -92 8 -90 -30 C -88 -62 -62 -80 -38 -77 C -18 -75 -4 -62 0 -45 C 4 -62 18 -76 38 -78 C 63 -80 89 -61 90 -29 C 91 9 57 43 0 79 Z', 'red'),
    P('M -54 -32 Q -46 -50 -32 -58', null, true, 7),
  ] },
  dumbbell: { paths: [
    P('M -88 0 Q 0 -2.5 88 0', null, true, 14),
    P(rrect(-92, -52, 26, 104, 8), 'blue'),
    P(rrect(-62, -38, 22, 76, 8), 'purple'),
    P(rrect(66, -52, 26, 104, 8), 'blue'),
    P(rrect(40, -38, 22, 76, 8), 'purple'),
  ] },
  calendar: { paths: [
    P(rrect(-78, -72, 156, 156, 10), 'skin'),
    P('M -78 -58 Q -78 -72 -63 -72 L 63 -72 Q 78 -72 78 -58 L 78 -28 L -78 -28 Z', 'red', true, 8),
    ...calDots(),
    P(circ(18, 36, 17), null, true, 6),
    P(ell(-44, -82, 11, 14), null, true, 8),
    P(ell(0, -82, 11, 14), null, true, 8),
    P(ell(44, -82, 11, 14), null, true, 8),
  ] },
  key: { paths: [
    // shaft as a filled tapered bar so it can carry the orange fill
    P('M -23 -6 L 83 66 L 73 78 L -13 6 Z', 'orange', true, 8),
    P('M 48 44 L 70 24', null, true, 11),
    P('M 72 66 L 94 46', null, true, 11),
    // bow: outer + reversed inner subpath = ring with a real hole
    P(`${circ(-48, -30, 42)} ${circ(-48, -30, 24, -1)}`, 'orange', true, 10),
  ] },
  umbrella: { paths: [
    P('M -96 6 C -94 -52 -52 -92 1 -93 C 54 -92 95 -50 96 6 Q 84 -8 72 6 Q 60 -8 48 6 Q 36 -8 24 6 Q 12 -8 0 6 Q -12 -8 -24 6 Q -36 -8 -48 6 Q -60 -8 -72 6 Q -84 -8 -96 6 Z', 'blue'),
    P('M 0 -90 Q -20 -45 -34 2', null, true, 6),
    P('M 0 -90 Q 20 -45 34 2', null, true, 6),
    P('M 0 -93 L 0.8 -108', null, true, 8),
    P('M 0 6 L 0.8 70', null, true, 9),
    P('M 0 70 C 1 88 12 95 24 92 C 37 89 42 76 34 66', null, true, 9),
  ] },
  plant: { paths: [
    P('M 0 30 Q -4 -30 -30 -64', null, true, 7),
    P('M 0 30 Q 6 -34 26 -74', null, true, 7),
    P('M 0 30 Q -2 -40 0 -80', null, true, 7),
    P('M -30 -64 Q -62 -70 -78 -96 Q -48 -98 -30 -78 Q -26 -70 -30 -64 Z', 'green', true, 7),
    P('M 26 -74 Q 44 -102 72 -104 Q 64 -76 40 -64 Q 30 -66 26 -74 Z', 'green', true, 7),
    P('M 0 -80 Q -18 -104 2 -122 Q 20 -102 8 -80 Q 3 -74 0 -80 Z', 'green', true, 7),
    P('M -14 -40 Q -48 -38 -66 -58 Q -38 -68 -18 -54 Q -12 -47 -14 -40 Z', 'green', true, 7),
    P('M 16 -44 Q 48 -52 68 -38 Q 46 -20 22 -32 Q 15 -37 16 -44 Z', 'green', true, 7),
    P('M -52 28 L 52 28 L 38 96 Q 0 100.5 -38 96 Z', 'orange'),
    P(rrect(-60, 12, 120, 22, 8), 'red', true, 8),
  ] },
  'speech-bubble': { paths: [
    P('M -58 -72 L 58 -72 Q 92 -72 92 -38 L 92 12 Q 92 46 58 46 L 8 46 L -56 94 L -36 46 L -58 46 Q -92 46 -92 12 L -92 -38 Q -92 -72 -58 -72 Z', 'skin'),
    P(circ(-40, -14, 12), 'red', true, 7),
    P(circ(0, -14, 12), 'orange', true, 7),
    P(circ(40, -14, 12), 'green', true, 7),
  ] },
  'question-mark': { paths: [
    P(circ(0, 0, 86), 'yellow'),
    P('M -26 -34 Q -24 -58 2 -58 Q 30 -56 29 -32 Q 28 -14 8 -6 Q -2 -1 -1 14', null, true, 17),
    P(circ(0, 44, 11), 'orange', true, 7),
  ] },
  checkmark: { paths: [
    P(circ(0, 0, 86), 'green'),
    P('M -44 0 L -15 38 L 51 -43', null, true, 20),
  ] },
  'arrow-sign': { paths: [
    P('M 0 -96 L 0.8 96', null, true, 13),
    P('M 0 -88 L 78 -88 L 99 -62 L 78 -36 L 0 -36 Z', 'orange'),
    P('M 0 -18 L -78 -18 L -99 8 L -78 34 L 0 34 Z', 'blue'),
    P('M 18 -62 L 62 -62.5', null, true, 6),
    P('M -62 8 L -18 7.5', null, true, 6),
    P(circ(0, -96, 11), 'red', true, 7),
    P('M -36 96 Q 0 92.5 36 96', null, true, 8),
  ] },
};
