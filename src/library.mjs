// Visual library: backgrounds, props, diagrams.
// All drawing uses theme colors only, so one storyboard renders in
// bw / color / whiteboard. Deterministic: seeded wobble + t-based motion.
import {
  W, H, GROUND_Y, rng, hashStr, sketchLine, sketchPath, sketchCircle,
  fillBlob, roundRectPath, clamp, lerp, easeOut,
} from './drawutil.mjs';
import { drawSequence } from './sequence.mjs';
import { SVG_PROPS } from './assets-svg.mjs';
import { fitSingle, fitWrapped, thoughtTrail, OLD_TRAIL } from './layout.mjs';

export const BACKGROUNDS = [
  'plain', 'room', 'office', 'street', 'park',
  'classroom', 'kitchen', 'space', 'gym', 'stage',
];
export const PROPS = [
  'phone', 'laptop', 'book', 'box', 'coins', 'clock', 'lightbulb', 'coffee',
  'chair', 'door', 'magnifier', 'battery', 'brain', 'heart', 'dumbbell',
  'calendar', 'key', 'umbrella', 'plant', 'speech-bubble', 'question-mark',
  'checkmark', 'arrow-sign',
  // seated focus-task family (generic props with state variants):
  'open-book', 'side-table', 'tote-bag',
  // round 4 process props (pour / linkage):
  'watering-can', 'cup', 'brake-wheel', 'vise',
];
export const DIAGRAMS = [
  'bar-chart', 'donut', 'balance-scale', 'timeline',
  'callout', 'thought-bubble', 'arrow-flow',
  // V2 visual-metaphor primitives (generic, storyboard-driven):
  'sequence',        // qualitative before/after with a persistent subject
  'change',          // qualitative motion, no measured axis
  'name-link',       // name tag binds to a distinctive feature with a drawn link
  'attention-split', // qualitative attention/energy split, no fake numbers
];

const PALETTE_KEYS = ['red', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink', 'brown'];

// ---------- small helpers ----------
function setup(ctx, theme) {
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = theme.ink;
  ctx.fillStyle = theme.ink;
  ctx.lineWidth = theme.lineWidth * 0.7;
}
// sketch opts bundle
function O(theme, seed, frameSeed = 0, wobbleScale = 1) {
  return { wobble: theme.wobble * wobbleScale, boil: theme.boil, seed, frameSeed };
}
function line(ctx, theme, x1, y1, x2, y2, seed, frameSeed = 0) {
  sketchLine(ctx, x1, y1, x2, y2, O(theme, seed, frameSeed));
}
function path(ctx, theme, pts, seed, frameSeed = 0) {
  sketchPath(ctx, pts, O(theme, seed, frameSeed));
}
function circle(ctx, theme, cx, cy, rx, ry, seed, frameSeed = 0) {
  const ws = Math.min(0.8, 0.25 + Math.min(rx, ry) / 90);
  sketchCircle(ctx, cx, cy, rx, ry, O(theme, seed, frameSeed, ws));
}
// sketchy rectangle outline (x,y = top-left)
function rect(ctx, theme, x, y, w, h, seed, frameSeed = 0) {
  path(ctx, theme, [[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]], seed, frameSeed);
}
// filled (if theme allows) + outlined rounded rect
function box(ctx, theme, x, y, w, h, rad, fillColor, seed, frameSeed = 0) {
  if (theme.fillProps && fillColor) {
    ctx.fillStyle = fillColor;
    roundRectPath(ctx, x, y, w, h, rad);
    ctx.fill();
  }
  ctx.strokeStyle = theme.ink;
  // sketchy outline on top of the clean fill
  rect(ctx, theme, x, y, w, h, seed, frameSeed);
}
// filled (if allowed) + outlined ellipse
function blob(ctx, theme, cx, cy, rx, ry, fillColor, seed, frameSeed = 0, strokeColor = null) {
  if (theme.fillProps && fillColor) {
    ctx.fillStyle = fillColor;
    fillBlob(ctx, cx, cy, rx, ry, { seed, wobble: Math.min(theme.wobble, 0.6 + Math.min(rx, ry) * 0.05) });
  }
  ctx.strokeStyle = strokeColor || theme.ink;
  circle(ctx, theme, cx, cy, rx, ry, seed + 7, frameSeed);
}
function poly(ctx, theme, pts, fillColor, seed, frameSeed = 0, strokeColor = null) {
  if (theme.fillProps && fillColor) {
    ctx.fillStyle = fillColor;
    ctx.beginPath();
    pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    ctx.fill();
  }
  ctx.strokeStyle = strokeColor || theme.ink;
  path(ctx, theme, [...pts, pts[0]], seed, frameSeed);
}
function text(ctx, theme, str, x, y, size, color, align = 'center') {
  ctx.fillStyle = color || theme.ink;
  ctx.font = `${size}px ${theme.fontDisplay}`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillText(String(str), x, y);
}
// Text fitting math lives in layout.mjs (fitSingle / fitWrapped) so QA
// measures exactly what renders; these wrappers bind it to the canvas.
// Floor is 24px local: below that a label is unreadable at Shorts size
// and QA's text-overflow check flags it instead of shrinking forever.
function measureFor(ctx, theme) {
  return (str, size) => {
    ctx.font = `${size}px ${theme.fontDisplay}`;
    return ctx.measureText(String(str)).width;
  };
}
// single-line: shrink until it fits maxW; returns size used
function fitText(ctx, theme, str, x, y, size, maxW, color, align = 'center') {
  const fit = fitSingle(measureFor(ctx, theme), str, size, maxW);
  text(ctx, theme, str, x, y, fit.size, color, align);
  return fit.size;
}
// wrapped: wrap + shrink until the block fits BOTH maxW and maxH, so
// labels cannot spill past their box vertically either. (x, y) is the
// block center, or the left edge when align='left'. Returns size used.
function fitWrappedText(ctx, theme, str, x, y, size, maxW, maxH, color, align = 'center') {
  const fit = fitWrapped(measureFor(ctx, theme), str, size, maxW, maxH);
  const s = fit.size;
  const totalH = fit.lines.length * s * fit.lineH;
  fit.lines.forEach((ln, i) => {
    text(ctx, theme, ln, x, y - totalH / 2 + s * fit.lineH * (i + 0.5), s, color, align);
  });
  return s;
}
// ground treatment per theme.groundStyle; optional fill override (road, moon…)
function ground(ctx, theme, frameSeed, fillOverride = null) {
  if (theme.groundStyle === 'band') {
    if (theme.fillProps) {
      // V2: shaded ground band (lighter at horizon, deeper in foreground)
      const g = ctx.createLinearGradient(0, GROUND_Y, 0, H);
      g.addColorStop(0, fillOverride || theme.palette.ground);
      g.addColorStop(1, 'rgba(70,55,35,0.28)');
      ctx.fillStyle = g;
      ctx.fillRect(-400, GROUND_Y, W + 800, H - GROUND_Y);
      ctx.fillStyle = fillOverride || theme.palette.ground;
      ctx.globalAlpha = 0.55;
      ctx.fillRect(-400, GROUND_Y, W + 800, 26);
      ctx.globalAlpha = 1;
    } else {
      ctx.fillStyle = fillOverride || theme.palette.ground;
      ctx.fillRect(-400, GROUND_Y, W + 800, H - GROUND_Y);
    }
  } else if (fillOverride && theme.fillProps) {
    ctx.fillStyle = fillOverride;
    ctx.fillRect(-400, GROUND_Y, W + 800, H - GROUND_Y);
  }
  ctx.strokeStyle = theme.ink;
  ctx.lineWidth = theme.lineWidth * 0.8;
  line(ctx, theme, -10, GROUND_Y, W + 10, GROUND_Y, 9001, frameSeed);
  // a few quiet ground ticks
  ctx.strokeStyle = theme.inkSoft;
  ctx.lineWidth = theme.lineWidth * 0.45;
  const r = rng(4242);
  for (let i = 0; i < 9; i++) {
    const x = 60 + r() * (W - 120);
    const y = GROUND_Y + 46 + r() * 90;
    line(ctx, theme, x, y, x + 34 + r() * 30, y, 9100 + i, frameSeed);
  }
  ctx.strokeStyle = theme.ink;
}
function cloud(ctx, theme, cx, cy, s, seed, frameSeed) {
  ctx.fillStyle = theme.fillProps ? '#ffffff' : theme.bg;
  // filled puffs first (no internal strokes), then one scalloped outline pass
  for (const [dx, dy, r] of [[-70, 14, 46], [-24, -16, 58], [34, -10, 52], [78, 16, 40]]) {
    ctx.beginPath();
    ctx.arc(cx + dx * s, cy + dy * s, r * s, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.strokeStyle = theme.inkSoft;
  ctx.lineWidth = theme.lineWidth * 0.55;
  // bottom line + top arcs
  line(ctx, theme, cx - 108 * s, cy + 38 * s, cx + 108 * s, cy + 38 * s, seed, frameSeed);
  for (const [dx, dy, r, a0, a1] of [
    [-70, 14, 46, Math.PI * 0.95, Math.PI * 1.75],
    [-24, -16, 58, Math.PI * 1.05, Math.PI * 1.95],
    [34, -10, 52, Math.PI * 1.15, Math.PI * 2.0],
    [78, 16, 40, Math.PI * 1.35, Math.PI * 2.05],
  ]) {
    sketchCircle(ctx, cx + dx * s, cy + dy * s, r * s, r * s,
      { ...O(theme, seed + dx, frameSeed, 0.7), start: a0, end: a1 });
  }
  ctx.strokeStyle = theme.ink;
}

// ---------- BACKGROUNDS ----------
// Parallax layers: layer = 'far' | 'mid' | 'near' | 'all' (default).
// The renderer calls drawBackground three times with different camera
// offsets (far moves least, near most). 'all' renders far+mid+near in
// order, pixel-identical to compositing the three layers at zero offset.
//   far : sky/backdrop fill (ONLY here, so mid/near never repaint over),
//         sun/moon/clouds/stars, distant silhouettes, wall + window glow
//   mid : main set dressing (buildings, furniture, board, counter, trees,
//         curtains)
//   near: ground band/line, road markings, rug/mat, foreground details
// Backdrop/ground fills are widened past the canvas edges (clipped in
// 'all' mode) so a shifted layer never leaves an unpainted strip.
export function drawBackground(ctx, id, theme, t = 0, frameSeed = 0, layer = 'all', occupied = null) {
  if (!['far', 'mid', 'near', 'all'].includes(layer)) {
    throw new Error(`unknown background layer "${layer}" (expected far|mid|near|all)`);
  }
  const P = theme.palette;
  const seed = hashStr(id);
  // 'all' literally runs the three layer passes, each with freshly reset
  // ctx state, so it is pixel-identical to three separate layer calls
  // (no lineWidth/alpha state can leak from one layer into the next).
  for (const L of layer === 'all' ? ['far', 'mid', 'near'] : [layer]) {
    const far = L === 'far';
    const mid = L === 'mid';
    const near = L === 'near';
    ctx.save();
    setup(ctx, theme);
    if (far) {
      ctx.fillStyle = theme.bg;
      ctx.fillRect(-400, 0, W + 800, H);
    }
    ctx.lineWidth = theme.lineWidth * 0.65;

    switch (id) {
      case 'plain': {
        // far: plain backdrop only; mid: empty
        if (near) ground(ctx, theme, frameSeed);
        break;
      }
      case 'room': {
        if (far) {
          // wall band + window with sun glow
          if (theme.fillProps) { ctx.fillStyle = P.sky; ctx.globalAlpha = 0.35; ctx.fillRect(-400, 0, W + 800, GROUND_Y); ctx.globalAlpha = 1; }
          box(ctx, theme, 70, 455, 350, 440, 10, P.sky, seed + 1, frameSeed);
          line(ctx, theme, 245, 455, 245, 895, seed + 2, frameSeed);
          line(ctx, theme, 70, 675, 420, 675, seed + 3, frameSeed);
          blob(ctx, theme, 160, 560, 48, 48, P.yellow, seed + 4, frameSeed);
        }
        if (mid) {
          // curtains over the window, picture frame, plant in corner
          poly(ctx, theme, [[70, 455], [140, 455], [115, 895], [70, 895]], P.pink, seed + 5, frameSeed);
          poly(ctx, theme, [[420, 455], [350, 455], [375, 895], [420, 895]], P.pink, seed + 6, frameSeed);
          box(ctx, theme, 660, 500, 350, 270, 8, theme.bg, seed + 7, frameSeed);
          blob(ctx, theme, 770, 590, 44, 44, P.yellow, seed + 8, frameSeed);
          path(ctx, theme, [[690, 745], [810, 625], [905, 715], [985, 645]], seed + 9, frameSeed);
          drawProp(ctx, 'plant', theme, 960, GROUND_Y - 105, 1.05, { t, frameSeed, seed: seed + 12 });
        }
        if (near) {
          // floor + rug
          ground(ctx, theme, frameSeed, P.brown);
          if (theme.fillProps) { ctx.globalAlpha = 0.55; }
          blob(ctx, theme, 540, GROUND_Y + 95, 380, 62, P.pink, seed + 10, frameSeed);
          ctx.globalAlpha = 1;
          blob(ctx, theme, 540, GROUND_Y + 95, 270, 42, P.orange, seed + 11, frameSeed);
        }
        break;
      }
      case 'office': {
        if (far) {
          if (theme.fillProps) { ctx.fillStyle = P.sky; ctx.globalAlpha = 0.28; ctx.fillRect(-400, 0, W + 800, GROUND_Y); ctx.globalAlpha = 1; }
        }
        if (mid) {
          // shelf with books, top right
          ctx.lineWidth = theme.lineWidth * 0.6;
          line(ctx, theme, 620, 665, 1020, 665, seed + 1, frameSeed);
          const bookCols = [P.red, P.blue, P.green, P.orange, P.purple, P.yellow];
          bookCols.forEach((c, i) => box(ctx, theme, 645 + i * 60, 490 + (i % 2) * 16, 50, 175 - (i % 2) * 16, 4, c, seed + 10 + i, frameSeed));
          // wall chart left
          box(ctx, theme, 70, 475, 350, 270, 8, theme.bg, seed + 2, frameSeed);
          ctx.strokeStyle = P.blue; ctx.lineWidth = theme.lineWidth * 0.7;
          path(ctx, theme, [[110, 690], [195, 600], [265, 640], [385, 525]], seed + 3, frameSeed);
          ctx.strokeStyle = theme.ink;
          // desk (left-of-center so character can stand right), monitor, chair
          box(ctx, theme, 70, 1240, 560, 34, 6, P.brown, seed + 4, frameSeed);
          line(ctx, theme, 110, 1274, 110, GROUND_Y, seed + 5, frameSeed);
          line(ctx, theme, 590, 1274, 590, GROUND_Y, seed + 6, frameSeed);
          box(ctx, theme, 165, 915, 380, 255, 12, P.sky, seed + 7, frameSeed);
          ctx.strokeStyle = P.blue;
          line(ctx, theme, 225, 1010, 420, 1010, seed + 8, frameSeed);
          line(ctx, theme, 225, 1065, 470, 1065, seed + 9, frameSeed);
          line(ctx, theme, 225, 1120, 380, 1120, seed + 20, frameSeed);
          ctx.strokeStyle = theme.ink;
          line(ctx, theme, 355, 1165, 355, 1240, seed + 21, frameSeed);
          line(ctx, theme, 285, 1240, 425, 1240, seed + 22, frameSeed);
          drawProp(ctx, 'chair', theme, 745, GROUND_Y - 150, 1.5, { t, frameSeed, seed: seed + 23 });
          if (!occupied?.has('coffee')) drawProp(ctx, 'coffee', theme, 555, 1185, 0.55, { t, frameSeed, seed: seed + 24 });
        }
        if (near) ground(ctx, theme, frameSeed);
        break;
      }
      case 'street': {
        if (far) {
          if (theme.fillProps) {
            const sky = ctx.createLinearGradient(0, 0, 0, GROUND_Y);
            // gradient derived from theme palette (color keeps its saturated
            // sky; modern/bw stay muted instead of inheriting color's blue)
            sky.addColorStop(0, theme.id === 'color' ? '#a8d8f0' : P.sky);
            sky.addColorStop(0.65, P.sky);
            sky.addColorStop(1, theme.id === 'color' ? '#e8f3e2' : theme.bg);
            ctx.fillStyle = sky; ctx.fillRect(-400, 0, W + 800, GROUND_Y);
          }
          blob(ctx, theme, 905, 520, 62, 62, P.yellow, seed + 1, frameSeed);
          cloud(ctx, theme, 250 + Math.sin(t * 0.08) * 30, 540, 0.9, seed + 2, frameSeed);
        }
        if (mid) {
          // buildings with lit windows
          const buildings = [
            [30, 760, 240, P.blue], [285, 620, 210, P.purple], [510, 820, 230, P.orange],
            [755, 680, 200, P.green], [960, 800, 150, P.pink],
          ];
          buildings.forEach(([x, top, w, c], bi) => {
            box(ctx, theme, x, top, w, GROUND_Y - top, 4, c, seed + 10 + bi, frameSeed);
            ctx.fillStyle = theme.fillProps ? P.yellow : theme.bg;
            const r = rng(seed + bi * 77);
            for (let wy = top + 55; wy < GROUND_Y - 90; wy += 105) {
              for (let wx = x + 32; wx < x + w - 45; wx += 72) {
                if (r() > 0.35) ctx.fillRect(wx, wy, 40, 56);
                ctx.strokeStyle = theme.inkSoft; ctx.lineWidth = theme.lineWidth * 0.4;
                rect(ctx, theme, wx, wy, 40, 56, seed + wx + wy, frameSeed);
              }
            }
            ctx.strokeStyle = theme.ink; ctx.lineWidth = theme.lineWidth * 0.65;
          });
        }
        if (near) {
          // road + center dashes (dash run extended by whole periods so the
          // pattern phase is unchanged) + foreground lamp post
          ground(ctx, theme, frameSeed, theme.inkSoft);
          ctx.strokeStyle = theme.fillProps ? P.yellow : theme.inkSoft;
          ctx.lineWidth = theme.lineWidth * 0.7;
          ctx.setLineDash([70, 55]);
          ctx.beginPath(); ctx.moveTo(-375, GROUND_Y + 150); ctx.lineTo(W + 375, GROUND_Y + 150); ctx.stroke();
          ctx.setLineDash([]);
          ctx.strokeStyle = theme.ink;
          ctx.lineWidth = theme.lineWidth * 0.85;
          line(ctx, theme, 95, GROUND_Y, 95, 860, seed + 40, frameSeed);
          path(ctx, theme, [[95, 860], [95, 820], [170, 820]], seed + 41, frameSeed);
          blob(ctx, theme, 188, 852, 34, 40, P.yellow, seed + 42, frameSeed);
          ctx.lineWidth = theme.lineWidth * 0.65;
        }
        break;
      }
      case 'park': {
        if (far) {
          if (theme.fillProps) {
            const sky = ctx.createLinearGradient(0, 0, 0, GROUND_Y);
            // gradient derived from theme palette (color keeps its saturated
            // sky; modern/bw stay muted instead of inheriting color's blue)
            sky.addColorStop(0, theme.id === 'color' ? '#a8d8f0' : P.sky);
            sky.addColorStop(0.65, P.sky);
            sky.addColorStop(1, theme.id === 'color' ? '#e8f3e2' : theme.bg);
            ctx.fillStyle = sky; ctx.fillRect(-400, 0, W + 800, GROUND_Y);
          }
          // sun with rays
          blob(ctx, theme, 150, 540, 66, 66, P.yellow, seed + 1, frameSeed);
          ctx.strokeStyle = P.orange; ctx.lineWidth = theme.lineWidth * 0.65;
          for (let i = 0; i < 8; i++) {
            const a = (i / 8) * Math.PI * 2 + t * 0.05;
            line(ctx, theme, 150 + Math.cos(a) * 88, 540 + Math.sin(a) * 88,
              150 + Math.cos(a) * 122, 540 + Math.sin(a) * 122, seed + 5 + i, frameSeed);
          }
          ctx.strokeStyle = theme.ink;
          cloud(ctx, theme, 620 + Math.sin(t * 0.1) * 45, 545, 1.0, seed + 20, frameSeed);
          cloud(ctx, theme, 330 + Math.sin(t * 0.07 + 2) * 35, 700, 0.7, seed + 21, frameSeed);
        }
        if (mid) {
          // trees + bench
          const tree = (x, s, sd) => {
            poly(ctx, theme, [[x - 26 * s, GROUND_Y], [x - 13 * s, GROUND_Y - 260 * s],
              [x + 13 * s, GROUND_Y - 260 * s], [x + 26 * s, GROUND_Y]], P.brown, sd, frameSeed);
            blob(ctx, theme, x, GROUND_Y - 400 * s, 150 * s, 145 * s, P.green, sd + 1, frameSeed);
            blob(ctx, theme, x - 105 * s, GROUND_Y - 320 * s, 95 * s, 90 * s, P.green, sd + 2, frameSeed);
            blob(ctx, theme, x + 105 * s, GROUND_Y - 320 * s, 95 * s, 90 * s, P.green, sd + 3, frameSeed);
            if (theme.fillProps) {
              ctx.fillStyle = P.red;
              const r = rng(sd + 9);
              for (let i = 0; i < 6; i++) {
                ctx.beginPath();
                ctx.arc(x + (r() - 0.5) * 240 * s, GROUND_Y - (300 + r() * 190) * s, 13 * s, 0, Math.PI * 2);
                ctx.fill();
              }
            }
          };
          tree(165, 1.0, seed + 30);
          tree(925, 0.82, seed + 40);
          ctx.lineWidth = theme.lineWidth * 0.65;
          box(ctx, theme, 380, GROUND_Y - 150, 320, 30, 8, P.brown, seed + 50, frameSeed);
          box(ctx, theme, 380, GROUND_Y - 265, 320, 28, 8, P.brown, seed + 51, frameSeed);
          line(ctx, theme, 405, GROUND_Y - 237, 405, GROUND_Y - 150, seed + 52, frameSeed);
          line(ctx, theme, 675, GROUND_Y - 237, 675, GROUND_Y - 150, seed + 53, frameSeed);
          line(ctx, theme, 420, GROUND_Y - 120, 420, GROUND_Y, seed + 54, frameSeed);
          line(ctx, theme, 660, GROUND_Y - 120, 660, GROUND_Y, seed + 55, frameSeed);
        }
        if (near) {
          ground(ctx, theme, frameSeed, P.ground);
          // grass tufts
          ctx.strokeStyle = theme.fillProps ? P.green : theme.inkSoft;
          ctx.lineWidth = theme.lineWidth * 0.45;
          const r = rng(seed + 60);
          for (let i = 0; i < 16; i++) {
            const x = 40 + r() * (W - 80), y = GROUND_Y + 25 + r() * 130;
            path(ctx, theme, [[x - 14, y], [x - 6, y - 34], [x, y], [x + 7, y - 40], [x + 15, y]], seed + 70 + i, frameSeed);
          }
          ctx.strokeStyle = theme.ink;
        }
        break;
      }
      case 'classroom': {
        if (far) {
          if (theme.fillProps) { ctx.fillStyle = P.yellow; ctx.globalAlpha = 0.22; ctx.fillRect(-400, 0, W + 800, GROUND_Y); ctx.globalAlpha = 1; }
        }
        if (mid) {
          // big board center-top (below title zone)
          const boardFill = theme.id === 'whiteboard' ? theme.bg : P.green;
          box(ctx, theme, 120, 450, 840, 520, 14, boardFill, seed + 1, frameSeed);
          rect(ctx, theme, 148, 478, 784, 464, seed + 2, frameSeed);
          // faint chalk/marker scribbles: title line, bullets, small chart
          const chalk = theme.fillProps ? '#ffffff' : theme.inkSoft;
          ctx.strokeStyle = chalk; ctx.lineWidth = theme.lineWidth * 0.55;
          line(ctx, theme, 230, 560, 620, 560, seed + 3, frameSeed);
          line(ctx, theme, 230, 660, 780, 660, seed + 4, frameSeed);
          line(ctx, theme, 230, 745, 700, 745, seed + 5, frameSeed);
          line(ctx, theme, 230, 830, 740, 830, seed + 6, frameSeed);
          ctx.strokeStyle = theme.ink;
          // tray + chalk
          box(ctx, theme, 300, 978, 480, 22, 8, P.brown, seed + 7, frameSeed);
          // clock top-right corner of board area
          drawProp(ctx, 'clock', theme, 945, 1115, 0.78, { t, frameSeed, seed: seed + 8 });
          // desk silhouettes bottom corners
          for (const dx of [60, 760]) {
            box(ctx, theme, dx, GROUND_Y - 130, 260, 30, 8, P.brown, seed + 10 + dx, frameSeed);
            line(ctx, theme, dx + 30, GROUND_Y - 100, dx + 30, GROUND_Y, seed + 11 + dx, frameSeed);
            line(ctx, theme, dx + 230, GROUND_Y - 100, dx + 230, GROUND_Y, seed + 12 + dx, frameSeed);
          }
        }
        if (near) ground(ctx, theme, frameSeed);
        break;
      }
      case 'kitchen': {
        if (far) {
          if (theme.fillProps) { ctx.fillStyle = P.yellow; ctx.globalAlpha = 0.25; ctx.fillRect(-400, 0, W + 800, GROUND_Y); ctx.globalAlpha = 1; }
        }
        if (mid) {
          // upper cabinets
          for (let i = 0; i < 3; i++) {
            box(ctx, theme, 70 + i * 215, 470, 195, 250, 8, P.blue, seed + 1 + i, frameSeed);
            blob(ctx, theme, 70 + i * 215 + 160, 595, 11, 11, P.yellow, seed + 5 + i, frameSeed);
          }
          // fridge right
          box(ctx, theme, 800, 560, 220, GROUND_Y - 560, 16, P.sky, seed + 10, frameSeed);
          line(ctx, theme, 800, 880, 1020, 880, seed + 11, frameSeed);
          line(ctx, theme, 845, 760, 845, 845, seed + 12, frameSeed);
          line(ctx, theme, 845, 925, 845, 1030, seed + 13, frameSeed);
          blob(ctx, theme, 945, 700, 26, 26, P.red, seed + 14, frameSeed);
          blob(ctx, theme, 895, 790, 20, 20, P.yellow, seed + 15, frameSeed);
          // counter + lower cabinets + stove
          box(ctx, theme, 50, 1180, 700, 42, 8, P.brown, seed + 20, frameSeed);
          box(ctx, theme, 70, 1222, 660, GROUND_Y - 1222, 6, P.blue, seed + 21, frameSeed);
          for (let i = 0; i < 3; i++) {
            rect(ctx, theme, 100 + i * 215, 1260, 180, 210, seed + 22 + i, frameSeed);
            line(ctx, theme, 150 + i * 215, 1295, 230 + i * 215, 1295, seed + 25 + i, frameSeed);
          }
          // pot on counter with steam
          box(ctx, theme, 415, 1060, 200, 120, 14, P.orange, seed + 30, frameSeed);
          line(ctx, theme, 398, 1060, 632, 1060, seed + 31, frameSeed);
          ctx.strokeStyle = theme.inkSoft; ctx.lineWidth = theme.lineWidth * 0.5;
          for (let i = 0; i < 3; i++) {
            const sx = 470 + i * 45, sway = Math.sin(t * 2 + i * 1.7) * 10;
            path(ctx, theme, [[sx, 1055], [sx + sway, 1005], [sx - sway, 955]], seed + 32 + i, frameSeed);
          }
          ctx.strokeStyle = theme.ink; ctx.lineWidth = theme.lineWidth * 0.65;
          if (!occupied?.has('coffee')) drawProp(ctx, 'coffee', theme, 220, 1115, 0.6, { t, frameSeed, seed: seed + 40 });
        }
        if (near) ground(ctx, theme, frameSeed);
        break;
      }
      case 'space': {
        if (far) {
          ctx.fillStyle = theme.ink;
          ctx.fillRect(-400, 0, W + 800, H);
          // stars (twinkle)
          const r = rng(seed + 1);
          for (let i = 0; i < 110; i++) {
            const x = r() * W, y = r() * GROUND_Y, s = 2 + r() * 5;
            const tw = 0.45 + 0.55 * Math.abs(Math.sin(t * (0.6 + r()) + i));
            ctx.globalAlpha = tw;
            ctx.fillStyle = theme.bg;
            ctx.beginPath(); ctx.arc(x, y, s, 0, Math.PI * 2); ctx.fill();
            if (s > 5.5) {
              ctx.strokeStyle = theme.bg; ctx.lineWidth = 2.5;
              line(ctx, theme, x - 16, y, x + 16, y, seed + i, frameSeed);
              line(ctx, theme, x, y - 16, x, y + 16, seed + 200 + i, frameSeed);
            }
          }
          ctx.globalAlpha = 1;
          // ringed planet top-left
          blob(ctx, theme, 225, 620, 120, 120, P.purple, seed + 10, frameSeed, theme.fillProps ? null : theme.bg);
          ctx.strokeStyle = theme.fillProps ? P.yellow : theme.bg;
          ctx.lineWidth = theme.lineWidth * 0.7;
          sketchCircle(ctx, 225, 640, 205, 52, { ...O(theme, seed + 11, frameSeed, 0.6), start: Math.PI * 0.08, end: Math.PI * 0.92 });
          sketchCircle(ctx, 225, 640, 205, 52, { ...O(theme, seed + 12, frameSeed, 0.6), start: Math.PI * 1.12, end: Math.PI * 1.88 });
          // small moon
          blob(ctx, theme, 900, 520, 58, 58, P.yellow, seed + 13, frameSeed, theme.fillProps ? null : theme.bg);
          blob(ctx, theme, 880, 500, 13, 13, P.orange, seed + 14, frameSeed, theme.fillProps ? null : theme.bg);
          blob(ctx, theme, 922, 548, 10, 10, P.orange, seed + 15, frameSeed, theme.fillProps ? null : theme.bg);
        }
        if (mid) {
          // rocket right, gentle bob
          const bob = Math.sin(t * 1.1) * 14;
          ctx.save();
          ctx.translate(855, 1030 + bob);
          ctx.rotate(0.35);
          ctx.strokeStyle = theme.bg; ctx.lineWidth = theme.lineWidth * 0.65;
          poly(ctx, theme, [[0, -190], [62, -60], [62, 110], [-62, 110], [-62, -60]],
            theme.fillProps ? '#ffffff' : null, seed + 20, frameSeed, theme.fillProps ? null : theme.bg);
          ctx.strokeStyle = theme.fillProps ? theme.ink : theme.bg;
          circle(ctx, theme, 0, -45, 34, 34, seed + 21, frameSeed);
          ctx.strokeStyle = theme.bg;
          if (theme.fillProps) { ctx.fillStyle = P.sky; fillBlob(ctx, 0, -45, 32, 32, { seed: seed + 21 }); }
          poly(ctx, theme, [[-62, 30], [-125, 150], [-62, 150]], P.red, seed + 22, frameSeed, theme.fillProps ? null : theme.bg);
          poly(ctx, theme, [[62, 30], [125, 150], [62, 150]], P.red, seed + 23, frameSeed, theme.fillProps ? null : theme.bg);
          // flame
          const fl = 70 + Math.sin(t * 9) * 16;
          poly(ctx, theme, [[-36, 118], [0, 118 + fl], [36, 118]], P.orange, seed + 24, frameSeed, theme.fillProps ? null : theme.bg);
          ctx.restore();
        }
        if (near) {
          // moon ground + craters
          ctx.fillStyle = theme.inkSoft;
          ctx.globalAlpha = theme.fillProps ? 0.55 : 0.4;
          ctx.fillRect(-400, GROUND_Y, W + 800, H - GROUND_Y);
          ctx.globalAlpha = 1;
          ctx.strokeStyle = theme.bg; ctx.lineWidth = theme.lineWidth * 0.8;
          line(ctx, theme, -10, GROUND_Y, W + 10, GROUND_Y, 9001, frameSeed);
          ctx.strokeStyle = theme.bg; ctx.globalAlpha = 0.6; ctx.lineWidth = theme.lineWidth * 0.45;
          for (const [cx, cy, rx] of [[180, GROUND_Y + 110, 90], [760, GROUND_Y + 80, 60], [480, GROUND_Y + 190, 120]]) {
            circle(ctx, theme, cx, cy, rx, rx * 0.28, seed + cx, frameSeed);
          }
          ctx.globalAlpha = 1;
        }
        break;
      }
      case 'gym': {
        if (far) {
          if (theme.fillProps) { ctx.fillStyle = P.blue; ctx.globalAlpha = 0.16; ctx.fillRect(-400, 0, W + 800, GROUND_Y); ctx.globalAlpha = 1; }
        }
        if (mid) {
          // wall mirror / window panel
          box(ctx, theme, 300, 470, 480, 300, 12, P.sky, seed + 1, frameSeed);
          ctx.strokeStyle = theme.fillProps ? '#ffffff' : theme.inkSoft;
          ctx.lineWidth = theme.lineWidth * 0.6;
          line(ctx, theme, 380, 730, 560, 510, seed + 2, frameSeed);
          line(ctx, theme, 500, 730, 640, 560, seed + 3, frameSeed);
          ctx.strokeStyle = theme.ink; ctx.lineWidth = theme.lineWidth * 0.65;
          // poster
          box(ctx, theme, 90, 500, 150, 200, 8, P.yellow, seed + 4, frameSeed);
          drawProp(ctx, 'dumbbell', theme, 165, 585, 0.55, { t, frameSeed, seed: seed + 5 });
          // weights rack left
          line(ctx, theme, 80, GROUND_Y, 80, GROUND_Y - 330, seed + 10, frameSeed);
          line(ctx, theme, 300, GROUND_Y, 300, GROUND_Y - 330, seed + 11, frameSeed);
          for (let lvl = 0; lvl < 3; lvl++) {
            const y = GROUND_Y - 60 - lvl * 115;
            line(ctx, theme, 65, y, 315, y, seed + 12 + lvl, frameSeed);
            drawProp(ctx, 'dumbbell', theme, 138, y - 44, 0.72 - lvl * 0.08, { t, frameSeed, seed: seed + 20 + lvl });
            drawProp(ctx, 'dumbbell', theme, 258, y - 44, 0.72 - lvl * 0.08, { t, frameSeed, seed: seed + 25 + lvl });
          }
          // kettlebell right
          blob(ctx, theme, 925, GROUND_Y - 75, 72, 72, P.red, seed + 30, frameSeed);
          ctx.lineWidth = theme.lineWidth * 0.8;
          sketchCircle(ctx, 925, GROUND_Y - 165, 52, 46, { ...O(theme, seed + 31, frameSeed), start: Math.PI, end: Math.PI * 2 });
          line(ctx, theme, 873, GROUND_Y - 165, 873, GROUND_Y - 130, seed + 32, frameSeed);
          line(ctx, theme, 977, GROUND_Y - 165, 977, GROUND_Y - 130, seed + 33, frameSeed);
        }
        if (near) {
          ground(ctx, theme, frameSeed);
          // exercise mat
          poly(ctx, theme, [[300, GROUND_Y + 30], [800, GROUND_Y + 30], [860, GROUND_Y + 130], [240, GROUND_Y + 130]],
            P.purple, seed + 6, frameSeed);
        }
        break;
      }
      case 'stage': {
        if (far) {
          if (theme.fillProps) { ctx.fillStyle = P.purple; ctx.globalAlpha = 0.18; ctx.fillRect(-400, 0, W + 800, H); ctx.globalAlpha = 1; }
          // spotlight cone (behind character)
          ctx.fillStyle = theme.fillProps ? P.yellow : theme.inkSoft;
          ctx.globalAlpha = theme.fillProps ? 0.35 : 0.16;
          ctx.beginPath();
          ctx.moveTo(540, 430); ctx.lineTo(210, GROUND_Y + 60); ctx.lineTo(870, GROUND_Y + 60);
          ctx.closePath(); ctx.fill();
          ctx.globalAlpha = 1;
        }
        if (mid) {
          // curtains both sides + valance
          const curtain = (x0, dir, sd) => {
            const pts = [[x0, 430]];
            for (let i = 0; i <= 6; i++) {
              const y = 430 + (GROUND_Y - 430) * (i / 6);
              const inset = 150 - i * 9 + Math.sin(i * 2.1) * 22;
              pts.push([x0 + dir * inset, y]);
            }
            pts.push([x0, GROUND_Y]);
            poly(ctx, theme, pts, P.red, sd, frameSeed);
            ctx.strokeStyle = theme.fillProps ? P.orange : theme.inkSoft;
            ctx.lineWidth = theme.lineWidth * 0.45;
            for (let i = 1; i <= 3; i++) {
              line(ctx, theme, x0 + dir * i * 34, 450, x0 + dir * i * 26, GROUND_Y - 30, sd + i, frameSeed);
            }
            ctx.strokeStyle = theme.ink; ctx.lineWidth = theme.lineWidth * 0.65;
            // tieback
            blob(ctx, theme, x0 + dir * 88, 1120, 20, 20, P.yellow, sd + 9, frameSeed);
          };
          curtain(0, 1, seed + 10);
          curtain(W, -1, seed + 20);
          // valance across top of stage
          const vpts = [[0, 430]];
          for (let i = 0; i <= 8; i++) vpts.push([(W / 8) * i, 515 + (i % 2 ? 50 : 0)]);
          vpts.push([W, 430]);
          poly(ctx, theme, vpts, P.red, seed + 30, frameSeed);
        }
        if (near) {
          ground(ctx, theme, frameSeed, P.brown);
          // floor boards (extended past the edges for parallax shifts)
          ctx.strokeStyle = theme.inkSoft; ctx.lineWidth = theme.lineWidth * 0.4;
          for (let i = 0; i < 4; i++) line(ctx, theme, -400, GROUND_Y + 70 + i * 75, W + 400, GROUND_Y + 70 + i * 75, seed + 40 + i, frameSeed);
          ctx.strokeStyle = theme.ink;
          // light pool
          blob(ctx, theme, 540, GROUND_Y + 55, 330, 48, P.yellow, seed + 1, frameSeed);
        }
        break;
      }
      default: {
        if (near) ground(ctx, theme, frameSeed);
      }
    }
    ctx.restore();
  }
}

// ---------- PROPS ----------
// Local space: nominal 200px, origin center. ctx is pre-transformed.
// Primary rendering is the SVG-path asset library (assets-svg.mjs) via
// Path2D; propDraw below is the original procedural drawing, kept as the
// fallback when no Path2D constructor is available (see drawProp).
function propDraw(ctx, id, theme, t, frameSeed, seed, propState = null, dyn = {}) {
  const P = theme.palette;
  const L = (x1, y1, x2, y2, s) => line(ctx, theme, x1, y1, x2, y2, seed + s, frameSeed);
  const PA = (pts, s) => path(ctx, theme, pts, seed + s, frameSeed);
  const C = (cx, cy, rx, ry, s) => circle(ctx, theme, cx, cy, rx, ry, seed + s, frameSeed);
  const B = (x, y, w, h, rad, fill, s) => box(ctx, theme, x, y, w, h, rad, fill, seed + s, frameSeed);
  const BL = (cx, cy, rx, ry, fill, s) => blob(ctx, theme, cx, cy, rx, ry, fill, seed + s, frameSeed);
  const PO = (pts, fill, s) => poly(ctx, theme, pts, fill, seed + s, frameSeed);

  switch (id) {
    case 'phone': {
      B(-46, -92, 92, 184, 16, P.blue, 1);
      B(-34, -68, 68, 128, 6, theme.fillProps ? '#ffffff' : null, 2);
      L(-16, -80, 16, -80, 3);
      BL(0, 76, 8, 8, P.yellow, 4);
      // app dots
      const cols = [P.red, P.green, P.orange, P.purple, P.pink, P.blue];
      ctx.lineWidth = 4.5;
      cols.forEach((c, i) => BL(-18 + (i % 2) * 36, -42 + Math.floor(i / 2) * 40, 12, 12, c, 10 + i));
      ctx.lineWidth = 9;
      break;
    }
    case 'laptop': {
      if (propState === 'closed') {
        // flat slab, lid shut, logo dot — clearly not in use
        PO([[-102, 30], [102, 30], [88, 62], [-88, 62]], P.blue, 1);
        B(-96, 8, 192, 26, 10, P.sky, 2);
        BL(0, 21, 9, 9, P.yellow, 3);
        break;
      }
      B(-88, -78, 176, 118, 10, P.sky, 1);
      if (propState === 'working') {
        // screen content: text lines + blinking cursor
        ctx.strokeStyle = theme.inkSoft; ctx.lineWidth = 6;
        L(-66, -52, 30, -52, 20); L(-66, -28, 52, -28, 21); L(-66, -4, 12, -4, 22);
        if (Math.sin(t * 5) > 0) { ctx.strokeStyle = P.red; L(20, -14, 20, 6, 23); }
        ctx.strokeStyle = theme.ink; ctx.lineWidth = 9;
      }
      ctx.strokeStyle = P.blue; ctx.lineWidth = 7;
      PA([[-62, 8], [-28, -28], [8, -6], [58, -52]], 2);
      ctx.strokeStyle = theme.ink; ctx.lineWidth = 9;
      L(0, 40, 0, 58, 3);
      PO([[-102, 58], [102, 58], [88, 88], [-88, 88]], P.blue, 4);
      L(-40, 73, 40, 73, 5);
      break;
    }
    case 'book': {
      PO([[-62, -84], [58, -84], [58, 88], [-62, 88]], P.red, 1);
      PO([[58, -84], [76, -68], [76, 72], [58, 88]], theme.fillProps ? '#ffffff' : null, 2);
      L(-40, -84, -40, 88, 3);
      B(-28, -52, 62, 46, 4, P.yellow, 4);
      ctx.strokeStyle = theme.fillProps ? '#ffffff' : theme.inkSoft; ctx.lineWidth = 6;
      L(-24, 24, 38, 24, 5); L(-24, 48, 38, 48, 6);
      ctx.strokeStyle = theme.ink; ctx.lineWidth = 9;
      PO([[28, 88], [28, 48], [40, 60], [52, 48], [52, 88]], P.orange, 7);
      break;
    }
    case 'box': {
      if (propState === 'open' || propState === 'full') {
        // open container: flaps up, dark mouth; full = contents mound
        PO([[-78, -6], [-112, -66], [-30, -66], [-24, -6]], P.orange, 20);
        PO([[30, -6], [24, -66], [104, -58], [72, -2]], P.orange, 21);
        PO([[-78, -14], [72, -14], [72, 82], [-78, 82]], P.brown, 1);
        ctx.fillStyle = theme.fillProps ? '#4a3421' : theme.inkSoft;
        ctx.beginPath(); ctx.ellipse(-3, -14, 72, 17, 0, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = theme.ink; ctx.lineWidth = 9;
        circle(ctx, theme, -3, -14, 72, 17, seed + 22, frameSeed);
        if (propState === 'full') {
          BL(-34, -26, 30, 20, P.yellow, 23);
          BL(8, -34, 34, 24, P.green, 24);
          BL(42, -24, 26, 18, P.pink, 25);
        }
        B(-52, 22, 52, 36, 3, theme.fillProps ? '#ffffff' : null, 6);
        break;
      }
      PO([[-78, -30], [30, -30], [30, 82], [-78, 82]], P.brown, 1);
      PO([[-78, -30], [-38, -78], [72, -78], [30, -30]], P.orange, 2);
      PO([[30, -30], [72, -78], [72, 34], [30, 82]], P.brown, 3);
      L(-24, -30, -24, 82, 4);
      L(-38, -78, -24, -30, 5);
      // shipping label
      B(-64, 2, 44, 34, 3, theme.fillProps ? '#ffffff' : null, 6);
      ctx.strokeStyle = theme.inkSoft; ctx.lineWidth = 5;
      L(-56, 14, -28, 14, 7); L(-56, 26, -36, 26, 8);
      ctx.strokeStyle = theme.ink; ctx.lineWidth = 9;
      break;
    }
    case 'coins': {
      // stack
      for (let i = 0; i < 4; i++) {
        BL(-38, 68 - i * 26, 52, 17, P.yellow, 1 + i);
      }
      // big $ coin leaning right
      BL(42, -18, 56, 56, P.yellow, 10);
      C(42, -18, 44, 44, 11);
      text(ctx, theme, '$', 42, -16, 62, theme.fillProps ? P.orange : theme.ink);
      BL(58, 74, 34, 12, P.yellow, 12);
      break;
    }
    case 'clock': {
      BL(0, 0, 88, 88, theme.fillProps ? '#ffffff' : null, 1);
      C(0, 0, 76, 76, 2);
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        const r1 = i % 3 === 0 ? 58 : 66;
        L(Math.cos(a) * r1, Math.sin(a) * r1, Math.cos(a) * 72, Math.sin(a) * 72, 10 + i);
      }
      ctx.lineWidth = 11;
      L(0, 0, -34, -30, 30); // hour ~10
      L(0, 0, 40, -44, 31); // minute ~2
      ctx.lineWidth = 9;
      ctx.strokeStyle = P.red;
      const sa = t * (Math.PI * 2 / 60) - Math.PI / 2;
      L(0, 0, Math.cos(sa) * 62, Math.sin(sa) * 62, 32);
      ctx.strokeStyle = theme.ink;
      BL(0, 0, 9, 9, P.red, 33);
      break;
    }
    case 'lightbulb': {
      const pulse = 0.75 + 0.25 * Math.sin(t * 3);
      ctx.strokeStyle = P.orange; ctx.lineWidth = 8;
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 - Math.PI / 2;
        if (Math.sin(a) > 0.75) continue; // skip bottom ray (base)
        const r1 = 78, r2 = 78 + 30 * pulse;
        L(Math.cos(a) * r1, -18 + Math.sin(a) * r1, Math.cos(a) * r2, -18 + Math.sin(a) * r2, 20 + i);
      }
      ctx.strokeStyle = theme.ink; ctx.lineWidth = 9;
      BL(0, -18, 62, 66, P.yellow, 1);
      // filament
      ctx.strokeStyle = P.orange; ctx.lineWidth = 6;
      PA([[-18, 34], [-18, -6], [-6, -26], [6, -6], [18, -26], [18, 34]], 2);
      ctx.strokeStyle = theme.ink; ctx.lineWidth = 9;
      B(-24, 44, 48, 16, 4, P.blue, 3);
      B(-24, 62, 48, 16, 4, P.blue, 4);
      PA([[-14, 78], [0, 94], [14, 78]], 5);
      break;
    }
    case 'coffee': {
      // steam
      ctx.strokeStyle = theme.inkSoft; ctx.lineWidth = 6;
      for (let i = 0; i < 2; i++) {
        const sx = -22 + i * 42, sway = Math.sin(t * 2.4 + i * 2) * 8;
        PA([[sx, -52], [sx + sway, -78], [sx - sway, -102]], 20 + i);
      }
      ctx.strokeStyle = theme.ink; ctx.lineWidth = 9;
      PO([[-58, -38], [58, -38], [46, 82], [-46, 82]], P.red, 1);
      B(-64, -56, 128, 20, 8, P.brown, 2);
      // sleeve + heart
      PO([[-53, 6], [53, 6], [49, 44], [-49, 44]], P.orange, 3);
      BL(0, 25, 12, 12, theme.fillProps ? '#ffffff' : null, 4);
      break;
    }
    case 'chair': {
      B(-58, -92, 26, 118, 8, P.brown, 1); // back upright slab
      B(-58, 18, 128, 24, 8, P.orange, 3); // seat
      L(-42, 42, -48, 96, 4);
      L(54, 42, 62, 96, 5);
      L(-45, 74, 58, 74, 6);
      // back slat grooves
      ctx.strokeStyle = theme.fillProps ? '#ffffff' : theme.inkSoft; ctx.lineWidth = 6;
      L(-54, -52, -36, -52, 7); L(-54, -14, -36, -14, 12);
      ctx.strokeStyle = theme.ink; ctx.lineWidth = 9;
      break;
    }
    case 'door': {
      // visible threshold strip + step in both states: crossing it is
      // the readable "through the doorway" beat.
      PO([[-92, 96], [92, 96], [112, 118], [-112, 118]], P.orange, 30);
      L(-92, 96, 92, 96, 31);
      if (propState === 'open') {
        // Light opening keeps passing silhouettes readable against the doorway.
        B(-62, -96, 124, 192, 6, theme.fillProps ? '#b0d3d9' : '#e8e8e8', 1);
        PO([[-62, -96], [-118, -64], [-118, 104], [-62, 96]], P.brown, 2);
        B(-104, -44, 34, 58, 4, P.orange, 3);
        BL(-72, 8, 9, 9, P.yellow, 4);
        if (theme.fillProps) {
          ctx.fillStyle = P.yellow; ctx.globalAlpha = 0.35;
          ctx.beginPath();
          ctx.moveTo(-50, 96); ctx.lineTo(58, 96); ctx.lineTo(128, 150); ctx.lineTo(-16, 150);
          ctx.closePath(); ctx.fill(); ctx.globalAlpha = 1;
        }
        ctx.strokeStyle = theme.ink; ctx.lineWidth = 9;
        break;
      }
      B(-62, -96, 124, 192, 6, P.brown, 1);
      B(-44, -78, 88, 72, 4, P.orange, 2);
      B(-44, 14, 88, 62, 4, P.orange, 3);
      BL(38, 2, 10, 10, P.yellow, 4);
      break;
    }
    case 'tote-bag': {
      // generic container: handles, trapezoid body; open = dark mouth,
      // full = contents peeking out.
      ctx.lineWidth = 10;
      PA([[-42, -34], [-42, -86], [42, -86], [42, -34]], 1);
      ctx.lineWidth = 9;
      PO([[-72, -36], [72, -36], [58, 92], [-58, 92]], P.green, 2);
      if (propState === 'open' || propState === 'full') {
        ctx.fillStyle = theme.fillProps ? '#274435' : theme.inkSoft;
        ctx.beginPath(); ctx.ellipse(0, -36, 70, 16, 0, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = theme.ink;
        circle(ctx, theme, 0, -36, 70, 16, seed + 3, frameSeed);
        if (propState === 'full') {
          BL(-28, -48, 28, 19, P.yellow, 4);
          BL(18, -54, 30, 22, P.pink, 5);
        }
      } else {
        L(-72, -36, 72, -36, 6);
      }
      BL(0, 30, 20, 20, P.yellow, 7);
      break;
    }
    case 'magnifier': {
      if (theme.fillProps) {
        ctx.globalAlpha = 0.45; ctx.fillStyle = P.sky;
        fillBlob(ctx, -22, -26, 66, 66, { seed: seed + 1 }); ctx.globalAlpha = 1;
      }
      ctx.lineWidth = 13;
      C(-22, -26, 68, 68, 1);
      ctx.lineWidth = 9;
      ctx.strokeStyle = theme.fillProps ? '#ffffff' : theme.inkSoft; ctx.lineWidth = 7;
      PA([[-58, -62], [-34, -80]], 2);
      ctx.strokeStyle = theme.ink; ctx.lineWidth = 16;
      L(28, 24, 84, 84, 3);
      ctx.lineWidth = 9;
      break;
    }
    case 'battery': {
      B(-84, -44, 148, 88, 12, theme.fillProps ? '#ffffff' : null, 1);
      B(64, -20, 20, 40, 6, P.blue, 2);
      for (let i = 0; i < 3; i++) B(-72 + i * 34, -28, 26, 56, 6, P.green, 3 + i);
      // empty slot outline
      ctx.strokeStyle = theme.inkSoft; ctx.lineWidth = 5;
      rect(ctx, theme, 30, -28, 26, 56, seed + 9, frameSeed);
      ctx.strokeStyle = theme.ink; ctx.lineWidth = 9;
      break;
    }
    case 'brain': {
      // two lobes made of bumps
      const lobe = (dir, s) => {
        const bumps = [[18, -52, 34], [48, -30, 36], [54, 8, 34], [38, 42, 30], [14, 58, 26]];
        if (theme.fillProps) {
          ctx.fillStyle = P.pink;
          for (const [bx, by, r] of bumps) {
            ctx.beginPath(); ctx.arc(dir * bx, by, r, 0, Math.PI * 2); ctx.fill();
          }
          ctx.fillRect(Math.min(0, dir * 60), -52, 60, 112);
        }
        for (const [bx, by, r] of bumps) {
          const a0 = dir > 0 ? -Math.PI * 0.75 : Math.PI * 0.25;
          sketchCircle(ctx, dir * bx, by, r, r,
            { ...O(theme, seed + s + bx, frameSeed, 0.7), start: a0, end: a0 + Math.PI * 1.15 });
        }
      };
      lobe(1, 10); lobe(-1, 40);
      L(0, -70, 0, 72, 1);
      ctx.strokeStyle = theme.fillProps ? P.red : theme.inkSoft; ctx.lineWidth = 6;
      PA([[-48, -28], [-30, -40], [-18, -24]], 2);
      PA([[24, 6], [42, -4], [52, 12]], 3);
      PA([[-44, 30], [-26, 20], [-16, 36]], 4);
      PA([[20, -48], [38, -56], [48, -42]], 5);
      ctx.strokeStyle = theme.ink; ctx.lineWidth = 9;
      break;
    }
    case 'heart': {
      const heartPath = () => {
        ctx.beginPath();
        ctx.moveTo(0, 78);
        ctx.bezierCurveTo(-105, 8, -78, -78, -34, -78);
        ctx.bezierCurveTo(-12, -78, 0, -62, 0, -44);
        ctx.bezierCurveTo(0, -62, 12, -78, 34, -78);
        ctx.bezierCurveTo(78, -78, 105, 8, 0, 78);
        ctx.closePath();
      };
      if (theme.fillProps) { ctx.fillStyle = P.red; heartPath(); ctx.fill(); }
      ctx.strokeStyle = theme.ink; heartPath(); ctx.stroke();
      ctx.strokeStyle = theme.fillProps ? '#ffffff' : theme.inkSoft; ctx.lineWidth = 7;
      PA([[-52, -34], [-40, -52]], 2);
      ctx.strokeStyle = theme.ink; ctx.lineWidth = 9;
      break;
    }
    case 'dumbbell': {
      ctx.lineWidth = 14;
      L(-88, 0, 88, 0, 1);
      ctx.lineWidth = 9;
      B(-92, -52, 26, 104, 8, P.blue, 2);
      B(-62, -38, 22, 76, 8, P.purple, 3);
      B(66, -52, 26, 104, 8, P.blue, 4);
      B(40, -38, 22, 76, 8, P.purple, 5);
      break;
    }
    case 'calendar': {
      B(-78, -72, 156, 156, 10, theme.fillProps ? '#ffffff' : null, 1);
      PO([[-78, -72], [78, -72], [78, -28], [-78, -28]], P.red, 2);
      for (const rx of [-44, 0, 44]) { ctx.lineWidth = 8; C(rx, -82, 11, 14, 10 + rx); }
      ctx.lineWidth = 9;
      const cols = [P.blue, P.green, P.orange, P.purple];
      ctx.lineWidth = 4.5;
      for (let row = 0; row < 3; row++) {
        for (let col = 0; col < 4; col++) {
          BL(-52 + col * 35, 2 + row * 34, 8, 8, cols[(row + col) % 4], 20 + row * 4 + col);
        }
      }
      // circled day
      ctx.strokeStyle = P.red; ctx.lineWidth = 6;
      C(18, 36, 17, 17, 40);
      ctx.strokeStyle = theme.ink; ctx.lineWidth = 9;
      break;
    }
    case 'key': {
      ctx.lineWidth = 13;
      C(-48, -30, 42, 42, 1);
      ctx.lineWidth = 9;
      C(-48, -30, 24, 24, 2);
      ctx.strokeStyle = P.orange; ctx.lineWidth = 15;
      L(-18, 0, 78, 72, 3);
      ctx.strokeStyle = theme.ink; ctx.lineWidth = 11;
      L(48, 44, 70, 24, 4);
      L(72, 66, 94, 46, 5);
      ctx.lineWidth = 9;
      break;
    }
    case 'umbrella': {
      // canopy: scalloped half-dome
      if (theme.fillProps) {
        ctx.fillStyle = P.blue;
        ctx.beginPath();
        ctx.arc(0, 6, 96, Math.PI, 0);
        for (let i = 0; i < 4; i++) {
          const cx = 72 - i * 48;
          ctx.arc(cx, 6, 24, 0, Math.PI, false);
        }
        ctx.closePath(); ctx.fill();
      }
      sketchCircle(ctx, 0, 6, 96, 96, { ...O(theme, seed + 1, frameSeed, 0.7), start: Math.PI, end: Math.PI * 2 });
      for (let i = 0; i < 4; i++) {
        sketchCircle(ctx, -72 + i * 48, 6, 24, 24,
          { ...O(theme, seed + 2 + i, frameSeed, 0.7), start: 0, end: Math.PI });
      }
      ctx.strokeStyle = theme.fillProps ? '#ffffff' : theme.inkSoft; ctx.lineWidth = 6;
      PA([[0, -90], [-34, -6]], 7); PA([[0, -90], [34, -6]], 8);
      ctx.strokeStyle = theme.ink; ctx.lineWidth = 9;
      L(0, -90, 0, -108, 9);
      L(0, 6, 0, 72, 10);
      sketchCircle(ctx, 20, 72, 20, 20, { ...O(theme, seed + 11, frameSeed), start: Math.PI, end: -0.15 });
      break;
    }
    case 'plant': {
      // leaves
      const leaf = (x, y, ang, len, s) => {
        ctx.save(); ctx.translate(x, y); ctx.rotate(ang);
        BL(len / 2, 0, len / 2, len * 0.22, P.green, s);
        ctx.restore();
      };
      ctx.strokeStyle = theme.fillProps ? P.green : theme.ink; ctx.lineWidth = 7;
      PA([[0, 30], [-6, -30], [-30, -66]], 1);
      PA([[0, 30], [4, -36], [26, -76]], 2);
      PA([[0, 30], [0, -44], [0, -84]], 3);
      ctx.strokeStyle = theme.ink; ctx.lineWidth = 9;
      leaf(-30, -66, -2.5, 62, 4);
      leaf(26, -76, -0.55, 66, 5);
      leaf(0, -84, -1.35, 58, 6);
      leaf(-14, -40, -2.9, 50, 7);
      leaf(16, -44, -0.15, 52, 8);
      PO([[-52, 28], [52, 28], [38, 96], [-38, 96]], P.orange, 10);
      B(-60, 12, 120, 22, 8, P.red, 11);
      // soil surface: dry light -> wet dark as dyn.level (moisture) rises
      { const lv = clamp(dyn.level ?? 0, 0, 1);
        const dry = [196, 154, 108], wet = [74, 48, 30];
        const c = dry.map((v, i) => Math.round(v + (wet[i] - v) * lv));
        BL(0, 24, 48, 11, theme.fillProps ? `rgb(${c[0]},${c[1]},${c[2]})` : null, 12); }
      break;
    }
    case 'speech-bubble': {
      if (theme.fillProps) {
        ctx.fillStyle = '#ffffff';
        roundRectPath(ctx, -92, -72, 184, 118, 34); ctx.fill();
        ctx.beginPath();
        ctx.moveTo(-38, 40); ctx.lineTo(-58, 92); ctx.lineTo(6, 44); ctx.closePath(); ctx.fill();
      }
      // outline: rounded rect with gap for tail approximated by full rect + tail lines
      ctx.strokeStyle = theme.ink;
      roundRectPath(ctx, -92, -72, 184, 118, 34); ctx.stroke();
      PA([[-38, 44], [-58, 92], [6, 44]], 2);
      // cover the rect edge between tail roots
      ctx.strokeStyle = theme.fillProps ? '#ffffff' : theme.bg; ctx.lineWidth = 12;
      L(-34, 46, 2, 46, 3);
      ctx.strokeStyle = theme.ink; ctx.lineWidth = 9;
      PA([[-38, 44], [-58, 92], [6, 44]], 4);
      const cols = [P.red, P.orange, P.green];
      cols.forEach((c, i) => BL(-40 + i * 40, -14, 12, 12, c, 10 + i));
      break;
    }
    case 'question-mark': {
      BL(0, 0, 86, 86, P.yellow, 1);
      text(ctx, theme, '?', 0, 6, 128, theme.fillProps ? P.orange : theme.ink);
      break;
    }
    case 'checkmark': {
      BL(0, 0, 86, 86, P.green, 1);
      ctx.strokeStyle = theme.fillProps ? '#ffffff' : theme.ink;
      ctx.lineWidth = 20;
      PA([[-44, 2], [-14, 38], [50, -42]], 2);
      ctx.strokeStyle = theme.ink; ctx.lineWidth = 9;
      break;
    }
    case 'arrow-sign': {
      ctx.lineWidth = 13;
      L(0, -96, 0, 96, 1);
      ctx.lineWidth = 9;
      PO([[0, -88], [78, -88], [98, -62], [78, -36], [0, -36]], P.orange, 2);
      PO([[0, -18], [-78, -18], [-98, 8], [-78, 34], [0, 34]], P.blue, 3);
      ctx.strokeStyle = theme.fillProps ? '#ffffff' : theme.inkSoft; ctx.lineWidth = 6;
      L(18, -62, 62, -62, 4); L(-62, 8, -18, 8, 5);
      ctx.strokeStyle = theme.ink; ctx.lineWidth = 9;
      BL(0, -96, 11, 11, P.red, 6);
      L(-36, 96, 36, 96, 7);
      break;
    }
    case 'open-book': {
      // Two facing pages with text lines. opts.state (via propState,
      // threaded through drawProp): 'reading' (highlight line travels
      // down the right page), 'lost' (highlight jumps around, pages
      // flip back/forth), 'page-turn' (continuous turning),
      // 'done' (last page, ribbon bookmark, check line filled).
      const st = propState ?? 'reading';
      if (st === 'closed' || st === 'recall') {
        // shut book: cover, spine, page block, ribbon bookmark.
        // 'recall' adds thought sparkles — same object, mind on it.
        PO([[-66, -84], [54, -84], [54, 88], [-66, 88]], P.red, 1);
        PO([[54, -84], [74, -66], [74, 70], [54, 88]], theme.fillProps ? '#ffffff' : null, 2);
        L(-44, -84, -44, 88, 3);
        B(-30, -54, 58, 44, 4, P.yellow, 4);
        PO([[24, 88], [24, 44], [36, 56], [48, 44], [48, 88]], P.orange, 7);
        if (st === 'recall') {
          for (const [sx, sy, r] of [[-52, -118, 10], [6, -136, 13], [58, -112, 9]]) {
            const tw = 0.7 + 0.3 * Math.sin(t * 4 + sx);
            BL(sx, sy, r * tw, r * tw, P.yellow, 40 + sx);
          }
        }
        break;
      }
      const turnCycle = st === 'page-turn' ? (t * 0.55) % 1
        : st === 'lost' ? Math.abs(Math.sin(t * 2.2)) * 0.42
        : Math.max(0, Math.sin(t * 1.05)) ** 10;
      // cover peeking out behind pages
      PO([[-104, -62], [104, -62], [112, 78], [-112, 78]], P.red, 1);
      // left + right pages (slight spine curve)
      PO([[-98, -70], [0, -56], [0, 72], [-98, 60]], theme.fillProps ? '#ffffff' : null, 2);
      PO([[98, -70], [0, -56], [0, 72], [98, 60]], theme.fillProps ? '#ffffff' : null, 3);
      L(0, -56, 0, 72, 4);
      // text lines both pages; one highlighted "current line"
      const rows = 6;
      let hlRow = 2, hlPage = 1;
      if (st === 'reading') { const f = (t * 0.16) % 1; hlPage = f < 0.5 ? 0 : 1; hlRow = Math.floor((f % 0.5) * 2 * rows); }
      if (st === 'lost') { hlPage = Math.floor(t * 1.7) % 2; hlRow = Math.floor(Math.abs(Math.sin(t * 3.1)) * rows) % rows; }
      if (st === 'done') { hlPage = 1; hlRow = rows - 1; }
      for (let pg = 0; pg < 2; pg++) {
        for (let r = 0; r < rows; r++) {
          const y = -38 + r * 17;
          const x0 = pg === 0 ? -84 : 14, x1 = pg === 0 ? -14 : 84 - (r % 3) * 12;
          if (pg === hlPage && r === hlRow && st !== 'page-turn') {
            ctx.fillStyle = P.yellow; ctx.globalAlpha = 0.75;
            ctx.fillRect(x0 - 4, y - 7, x1 - x0 + 8, 13); ctx.globalAlpha = 1;
          }
          ctx.strokeStyle = theme.inkSoft; ctx.lineWidth = 5;
          L(x0, y, x1, y, 10 + pg * 10 + r);
        }
      }
      ctx.strokeStyle = theme.ink; ctx.lineWidth = 9;
      // turning page: quad sweeping from right page to left
      if (turnCycle > 0.03 && turnCycle < 0.97) {
        const f = turnCycle;
        const edgeX = Math.cos(f * Math.PI) * 96;
        const lift = Math.sin(f * Math.PI) * 26;
        PO([[0, -56], [edgeX, -70 - lift], [edgeX, 60 - lift], [0, 72]],
          theme.fillProps ? '#fff7e0' : null, 30);
      }
      if (st === 'done') {
        // ribbon bookmark hanging from the spine + filled last line
        PO([[6, 72], [6, 34], [16, 46], [26, 34], [26, 72]], P.orange, 31);
      }
      break;
    }
    case 'side-table': {
      // small table: top slab, apron, two legs, lower shelf
      B(-92, -78, 184, 24, 8, P.brown, 1);
      B(-76, -54, 152, 20, 6, P.orange, 2);
      L(-70, -34, -78, 92, 3);
      L(70, -34, 78, 92, 4);
      L(-74, 52, 74, 52, 5);
      break;
    }
    case 'watering-can': {
      // body, handle (grip at local -52,-6), long spout to the right
      // ending in a rose head at about (104,-38); tilt rotates whole prop
      PO([[-58, -34], [34, -34], [44, 74], [-48, 74]], P.green, 1);
      B(-64, -52, 112, 22, 9, P.blue, 2);
      ctx.lineWidth = 11;
      PA([[-52, -30], [-84, 2], [-52, 34]], 3); // handle
      ctx.lineWidth = 13;
      L(38, 18, 96, -30, 4); // spout
      ctx.lineWidth = 9;
      BL(104, -38, 17, 12, P.orange, 5); // rose head
      BL(-12, 18, 20, 14, theme.fillProps ? '#ffffff' : null, 6);
      break;
    }
    case 'cup': {
      // open cup; dyn.level 0..1 liquid height inside
      const lv = clamp(dyn.level ?? 0, 0, 1);
      if (lv > 0.01) {
        const topY = 66 - lv * 108;
        PO([[-44 + (66 - topY) * 0.1, topY], [44 - (66 - topY) * 0.1, topY],
            [38, 70], [-38, 70]], P.blue, 3);
      }
      PA([[-54, -52], [-42, 78], [42, 78], [54, -52]], 1);
      L(-54, -52, 54, -52, 2);
      break;
    }
    case 'brake-wheel': {
      // wheel + rim; dyn.spin rad rotates spokes, dyn.clamp 0..1 moves
      // caliper pads onto the rim (gap closes to contact)
      const spin = dyn.spin ?? 0, cl = clamp(dyn.clamp ?? 0, 0, 1);
      C(0, 0, 84, 84, 1); C(0, 0, 64, 64, 2);
      for (let i = 0; i < 5; i++) {
        const a = spin + i * Math.PI * 2 / 5;
        L(0, 0, Math.cos(a) * 62, Math.sin(a) * 62, 10 + i);
      }
      BL(0, 0, 15, 15, P.orange, 3);
      const gap = (1 - cl) * 28; // pad travel toward rim
      B(-104 - gap, -58, 26, 52, 6, P.red, 4);  // outer pad -> rim at clamp
      B(-64 + gap * 0.5, -58, 22, 52, 6, P.red, 5); // inner pad
      L(-91 - gap, -58, -91 - gap, -96, 6); // lever arm up
      break;
    }
    case 'vise': {
      // bench vise: fixed jaw left, moving jaw closes with dyn.clamp,
      // screw handle turns with clamp travel
      const cl = clamp(dyn.clamp ?? 0, 0, 1);
      B(-88, 40, 176, 34, 8, P.blue, 1); // base
      B(-88, -44, 30, 88, 6, P.orange, 2); // fixed jaw
      const jawX = 58 - cl * 74;
      B(jawX, -44, 30, 88, 6, P.orange, 3); // moving jaw
      // workpiece between jaws (visible only while gap allows)
      if (jawX > -50) B(-56, -30, Math.max(8, jawX + 52), 58, 5, P.yellow, 4);
      L(jawX + 30, 8, 108, 8, 5); // screw
      const ha = cl * Math.PI * 3;
      L(108 + Math.cos(ha) * 8, 8 + Math.sin(ha) * 34,
        108 - Math.cos(ha) * 8, 8 - Math.sin(ha) * 34, 6);
      break;
    }
    default: {
      BL(0, 0, 70, 70, P.pink, 1);
      text(ctx, theme, '?', 0, 4, 80, theme.ink);
    }
  }
}

// Dynamic bits that stay procedural on top of / under the SVG base:
// clock hands (second hand moves with t), lightbulb rays (pulse),
// coffee steam (sway). phase 'pre' draws before the SVG paths, 'post' after.
function propOverlay(ctx, id, theme, t, frameSeed, seed, phase, propState = null) {
  const P = theme.palette;
  const L = (x1, y1, x2, y2, s) => line(ctx, theme, x1, y1, x2, y2, seed + s, frameSeed);
  if (id === 'lightbulb' && phase === 'pre') {
    const pulse = 0.75 + 0.25 * Math.sin(t * 3);
    ctx.strokeStyle = P.orange; ctx.lineWidth = 8;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 - Math.PI / 2;
      if (Math.sin(a) > 0.75) continue; // skip bottom ray (base)
      const r1 = 78, r2 = 78 + 30 * pulse;
      L(Math.cos(a) * r1, -18 + Math.sin(a) * r1, Math.cos(a) * r2, -18 + Math.sin(a) * r2, 20 + i);
    }
    ctx.strokeStyle = theme.ink;
  } else if (id === 'coffee' && phase === 'pre') {
    ctx.strokeStyle = theme.inkSoft; ctx.lineWidth = 6;
    for (let i = 0; i < 2; i++) {
      const sx = -22 + i * 42, sway = Math.sin(t * 2.4 + i * 2) * 8;
      path(ctx, theme, [[sx, -52], [sx + sway, -78], [sx - sway, -102]], seed + 20 + i, frameSeed);
    }
    ctx.strokeStyle = theme.ink;
  } else if (id === 'phone' && phase === 'post' && propState) {
    // state variants: 'off' dark screen, 'lit' bright screen + glow
    // rays, 'message' lit screen with chat bubbles. Drawn over the
    // SVG/procedural base so the app dots are covered.
    if (propState === 'off') {
      ctx.fillStyle = theme.fillProps ? '#2b3440' : theme.inkSoft;
      roundRectPath(ctx, -34, -68, 68, 128, 6); ctx.fill();
      ctx.strokeStyle = theme.ink; ctx.lineWidth = 6;
      roundRectPath(ctx, -34, -68, 68, 128, 6); ctx.stroke();
    } else {
      // glow halo + rays (the "lights up" beat, readable muted)
      const pulse = 0.7 + 0.3 * Math.sin(t * 6);
      ctx.fillStyle = P.yellow; ctx.globalAlpha = 0.28 * pulse;
      ctx.beginPath(); ctx.ellipse(0, -4, 92, 128, 0, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 1;
      ctx.strokeStyle = P.orange; ctx.lineWidth = 7;
      for (let i = 0; i < 6; i++) {
        const a = -Math.PI / 2 + (i - 2.5) * 0.55;
        L(Math.cos(a) * 74, -4 + Math.sin(a) * 104,
          Math.cos(a) * (74 + 26 * pulse), -4 + Math.sin(a) * (104 + 26 * pulse), 40 + i);
      }
      ctx.fillStyle = theme.fillProps ? '#fff3b0' : theme.bg;
      roundRectPath(ctx, -34, -68, 68, 128, 6); ctx.fill();
      ctx.strokeStyle = theme.ink; ctx.lineWidth = 6;
      roundRectPath(ctx, -34, -68, 68, 128, 6); ctx.stroke();
      if (propState === 'message') {
        // two chat bubbles with text lines (no readable words needed)
        for (const [by, bw, col] of [[-52, 46, P.blue], [-6, 36, P.green]]) {
          ctx.fillStyle = col;
          roundRectPath(ctx, -26, by, bw, 34, 10); ctx.fill();
          ctx.strokeStyle = theme.fillProps ? '#ffffff' : theme.ink; ctx.lineWidth = 5;
          L(-17, by + 12, -26 + bw - 10, by + 12, 50 + by);
          L(-17, by + 23, -26 + bw - 18, by + 23, 60 + by);
        }
        ctx.fillStyle = P.red;
        ctx.beginPath(); ctx.arc(26, -62, 11, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = theme.ink; ctx.lineWidth = 5;
        ctx.beginPath(); ctx.arc(26, -62, 11, 0, Math.PI * 2); ctx.stroke();
      } else {
        ctx.strokeStyle = theme.inkSoft; ctx.lineWidth = 5;
        L(-20, -34, 20, -34, 51); L(-20, -12, 8, -12, 52); L(-20, 10, 16, 10, 53);
      }
    }
    ctx.strokeStyle = theme.ink;
  } else if (id === 'clock' && phase === 'post') {
    ctx.strokeStyle = theme.ink; ctx.lineWidth = 11;
    L(0, 0, -34, -30, 30); // hour ~10
    L(0, 0, 40, -44, 31); // minute ~2
    ctx.lineWidth = 9;
    ctx.strokeStyle = P.red;
    const sa = t * (Math.PI * 2 / 60) - Math.PI / 2;
    L(0, 0, Math.cos(sa) * 62, Math.sin(sa) * 62, 32);
    ctx.strokeStyle = theme.ink;
    blob(ctx, theme, 0, 0, 9, 9, P.red, seed + 33, frameSeed);
  }
}

// Path2D resolution: browsers provide it natively as globalThis.Path2D.
// Node (@napi-rs/canvas) does not, so Node entry points should inject it:
//   import { Path2D } from '@napi-rs/canvas';
//   import { setPath2D } from './library.mjs'; setPath2D(Path2D);
// Without a constructor, drawProp falls back to the procedural drawing,
// so nothing breaks in either environment.
let injectedPath2D = null;
export function setPath2D(ctor) { injectedPath2D = ctor || null; }
const svgPathCache = new Map(); // id -> { ctor, items: [{p, fill, stroke, width}] }
function svgPathsFor(id, Ctor) {
  const hit = svgPathCache.get(id);
  if (hit && hit.ctor === Ctor) return hit.items;
  const items = SVG_PROPS[id].paths.map(({ d, fill, stroke, width }) => ({
    p: new Ctor(d), fill, stroke, width,
  }));
  svgPathCache.set(id, { ctor: Ctor, items });
  return items;
}

const STATEFUL_PROPS = ['open-book', 'laptop', 'box', 'tote-bag', 'door'];
export function drawProp(ctx, id, theme, x, y, scale = 1, opts = {}) {
  const { flip = false, t = 0, frameSeed = 0, seed = hashStr(id), state = null,
    stateFrom = null, stateBlend = 1 } = opts;
  if (stateFrom && stateBlend < 1) {
    // animated state change: old state fades/squeezes out while the
    // new state fades in (closing/opening reads as motion).
    ctx.save(); ctx.globalAlpha = 1 - stateBlend;
    drawProp(ctx, id, theme, x, y, scale * (1 - 0.12 * Math.sin(stateBlend * Math.PI)),
      { ...opts, flip, t, frameSeed, seed, state: stateFrom, stateFrom: null, stateBlend: 1 });
    ctx.restore();
    ctx.save(); ctx.globalAlpha = stateBlend;
    drawProp(ctx, id, theme, x, y, scale, { ...opts, flip, t, frameSeed, seed, state, stateFrom: null, stateBlend: 1 });
    ctx.restore();
    return;
  }
  ctx.save();
  setup(ctx, theme); // round lineCap/Join for the hand-drawn feel
  // a lit phone vibrates on the surface it rests on / in the hand
  const buzz = id === 'phone' && (state === 'lit' || state === 'message')
    ? Math.sin(t * 55) * 2.2 * scale : 0;
  ctx.translate(x + buzz, y);
  if (opts.rotate) ctx.rotate(opts.rotate * (flip ? -1 : 1));
  ctx.scale((flip ? -1 : 1) * scale, scale);
  ctx.lineWidth = 9; // local units; scales with prop
  const Ctor = injectedPath2D || globalThis.Path2D;
  if (SVG_PROPS[id] && Ctor && !(state && STATEFUL_PROPS.includes(id))) {
    propOverlay(ctx, id, theme, t, frameSeed, seed, 'pre', state);
    for (const { p, fill, stroke, width } of svgPathsFor(id, Ctor)) {
      if (theme.fillProps && fill) {
        ctx.fillStyle = theme.palette[fill] || theme.ink;
        ctx.fill(p);
      }
      if (stroke) {
        ctx.strokeStyle = theme.ink;
        ctx.lineWidth = width;
        ctx.stroke(p);
      }
    }
    propOverlay(ctx, id, theme, t, frameSeed, seed, 'post', state);
  } else {
    // A tracked container has no decorative "full" blobs. Only show a
    // clipped glimpse of the actual item, and only when explicitly full.
    const tracked = (id === 'box' || id === 'tote-bag') && opts.contents !== undefined;
    propDraw(ctx, id, theme, t, frameSeed, seed, tracked && state === 'full' ? 'open' : state, opts);
    if (tracked && state === 'full' && opts.contents) {
      const o = opts.contents, rim = id === 'box' ? -14 : -36;
      ctx.save();
      ctx.beginPath(); ctx.rect(-69,rim-98,138,102); ctx.clip();
      drawProp(ctx,o.id,theme,0,rim-19,.52,{t,frameSeed,seed:hashStr(o.item),flip:o.flip,state:o.state});
      ctx.restore();
    }
    // procedural fallback has no SVG base to overlay; phone state
    // still applies on top of the procedural drawing
    if (id === 'phone' && state) propOverlay(ctx, id, theme, t, frameSeed, seed, 'post', state);
  }
  ctx.restore();
}

// ---------- DIAGRAMS ----------
// Local space: nominal 640 wide, origin center.
function itemProg(progress, i, n) {
  // sequential reveal with slight overlap
  return clamp(progress * (n + 0.6) - i * 0.9, 0, 1);
}

export function drawDiagram(ctx, el, theme, progress = 1, t = 0, frameSeed = 0) {
  const type = el.type;
  const scale = el.scale ?? 1;
  const seed = hashStr(type) + Math.round(el.x) * 3 + Math.round(el.y);
  const P = theme.palette;
  progress = clamp(progress, 0, 1);
  ctx.save();
  setup(ctx, theme);
  ctx.translate(el.x, el.y);
  ctx.scale(scale, scale);
  ctx.lineWidth = 8;
  const L = (x1, y1, x2, y2, s) => line(ctx, theme, x1, y1, x2, y2, seed + s, frameSeed);
  const PA = (pts, s) => path(ctx, theme, pts, seed + s, frameSeed);
  const C = (cx, cy, rx, ry, s) => circle(ctx, theme, cx, cy, rx, ry, seed + s, frameSeed);
  const B = (x, y, w, h, rad, fill, s) => box(ctx, theme, x, y, w, h, rad, fill, seed + s, frameSeed);
  const BL = (cx, cy, rx, ry, fill, s) => blob(ctx, theme, cx, cy, rx, ry, fill, seed + s, frameSeed);
  const PO = (pts, fill, s) => poly(ctx, theme, pts, fill, seed + s, frameSeed);
  const items = (el.items || []).slice(0, 5);

  if (el.title) {
    ctx.globalAlpha = clamp(progress * 3, 0, 1);
    fitText(ctx, theme, el.title, 0, -252, 58, 620, theme.ink);
    ctx.globalAlpha = 1;
  }
  const yOff = el.title ? 26 : 0;
  ctx.translate(0, yOff);

  switch (type) {
    case 'sequence':
      drawSequence(ctx,el,theme,el._fraction??progress);
      break;
    case 'change': {
      // Dashed outlines mark the initial state. Keep the full motion
      // within layout's fixed envelope, including the largest stroke.
      const mode=el.change;
      const u=clamp((progress-.28)/.68,0,1);
      const f=u*u*(3-2*u);
      const ghost=(x,y,w,h)=>{
        ctx.save();ctx.setLineDash([12,14]);ctx.strokeStyle=theme.inkSoft;
        ctx.lineWidth=5;roundRectPath(ctx,x,y,w,h,Math.min(w,h)/2);ctx.stroke();ctx.restore();
      };
      const arrow=(x,y,dx,dy)=>{
        ctx.save();ctx.translate(x,y);ctx.rotate(Math.atan2(dy,dx));
        ctx.lineWidth=9;ctx.strokeStyle=theme.ink;
        L(-30,0,30,0,21);PA([[6,-22],[30,0],[6,22]],22);ctx.restore();
      };
      if(mode==='rotate'){
        const sign=el.reverse?-1:1;
        ctx.save();ctx.rotate(el.angle??0);
        BL(0,0,124,124,theme.fillProps?P.blue:theme.bg,71);
        BL(0,0,103,103,theme.bg,72);
        for(let k=0;k<6;k++){
          ctx.rotate(Math.PI/3);
          L(0,0,102,0,73+k);
        }
        BL(0,0,22,22,P.orange,80);
        BL(0,-111,15,15,P.yellow,81);
        ctx.restore();
        if(el.turning){
          arrow(188*sign,0,0,1);arrow(-188*sign,0,0,-1);
        }
      }else if(['fill','drain','float-up','float-down'].includes(mode)){
        const up=mode==='fill'||mode==='float-up';
        const level=el.levelPose==='low'?0:el.levelPose==='high'?1:up?f:1-f;
        const y=lerp(74,-60,level);
        ctx.fillStyle=theme.fillProps?P.blue:theme.inkSoft;
        ctx.fillRect(-199,y,398,129-y);
        PA([[-200,-130],[-200,130],[200,130],[200,-130]],41);
        L(-198,y,198,y,42);
        if(mode.startsWith('float-'))B(-72,y-50,144,54,14,P.orange,43);
        if(!el.levelPose)arrow(254,0,0,up?-1:1);
      }else if(['compress','compressed','release','rest'].includes(mode)){
        const squeeze=mode==='compress'?f:mode==='release'?1-f:mode==='compressed'?1:0;
        const x=112-46*squeeze,y=94+42*squeeze;
        if(el.material==='foam'){
          const h=73+20*squeeze;
          B(-x,-h,2*x,2*h,18,theme.fillProps?P.yellow:theme.bg,51);
          for(const [a,b] of [[-.62,.4],[-.31,-.36],[.59,-.52],[.25,.3]])
            BL(x*a,h*b,8,9,P.orange,52);
        }else{
          BL(0,0,x,y,P.orange,51);
          if(theme.fillProps)BL(-x*.4,-y*.45,10,16,theme.bg,52);
        }
        const out=mode==='release'||mode==='rest';
        if(mode!=='rest'||el.material!=='foam')
          for(const k of [-1,1])arrow(k*(x+66),0,out?k:-k,0);
      }else if(mode==='extend'||mode==='shrink'){
        const grow=mode==='extend',start=grow?178:516,end=grow?516:178;
        const width=lerp(start,end,f);
        ghost(-264,-38,start,76);
        B(-264,-38,width,76,38,P.blue,1);
        arrow(width-264,-94,grow?1:-1,0);
      }else if(mode==='closer'||mode==='apart'){
        const spread=mode==='apart',start=spread?68:238;
        const x=lerp(start,spread?238:68,f);
        for(const k of [-1,1]){
          ghost(k*start-42,-42,84,84);
          BL(k*x,0,42,42,k<0?P.blue:P.orange,10+k);
          arrow(k*x,-94,spread?k:-k,0);
        }
      }else{
        const start=mode==='rise'?96:-96,y=lerp(start,-start,f);
        ghost(-40,start-40,80,80);
        BL(0,y,40,40,P.orange,3);
        arrow(110,0,0,-start);
      }
      break;
    }
    case 'bar-chart': {
      const n = Math.max(items.length, 1);
      const maxV = Math.max(...items.map((d) => Math.abs(d.value) || 0), 1);
      const baseY = 150, topY = -170, chartH = baseY - topY;
      const slotW = 560 / n, barW = Math.min(110, slotW * 0.62);
      // axes draw on
      const axP = clamp(progress * 2.2, 0, 1);
      ctx.lineWidth = 8;
      L(-300, baseY, -300 + 600 * axP, baseY, 1);
      L(-300, baseY, -300, baseY - (chartH + 30) * axP, 2);
      // faint gridlines
      ctx.strokeStyle = theme.inkSoft; ctx.lineWidth = 3.5;
      for (let g = 1; g <= 3; g++) {
        const gy = baseY - (chartH * g) / 3;
        ctx.setLineDash([8, 10]);
        ctx.beginPath(); ctx.moveTo(-300, gy); ctx.lineTo(300, gy); ctx.stroke();
      }
      ctx.setLineDash([]);
      ctx.strokeStyle = theme.ink; ctx.lineWidth = 8;
      items.forEach((d, i) => {
        const p = easeOut(itemProg(progress, i, n));
        const cx = -280 + slotW * (i + 0.5);
        const h = chartH * (Math.abs(d.value) / maxV) * p;
        if (h > 4) B(cx - barW / 2, baseY - h, barW, h, 8, P[PALETTE_KEYS[i % PALETTE_KEYS.length]], 10 + i);
        if (p > 0.55 && el.qualitative !== true) {
          ctx.globalAlpha = clamp((p - 0.55) * 2.5, 0, 1);
          fitWrappedText(ctx, theme, d.value, cx, baseY - h - 34, 50, slotW - 8, 64, theme.ink);
          ctx.globalAlpha = 1;
        }
        ctx.globalAlpha = clamp(itemProg(progress, i, n) * 2, 0, 1);
        fitWrappedText(ctx, theme, d.label ?? '', cx, baseY + 42, 46, slotW - 6, 84, theme.ink);
        ctx.globalAlpha = 1;
      });
      break;
    }
    case 'donut': {
      const data = items.slice(0, 4);
      const total = data.reduce((s, d) => s + Math.abs(d.value || 0), 0) || 1;
      const cx = -140, cy = 0, R = 168, rIn = 92;
      let a0 = -Math.PI / 2;
      const sweep = Math.PI * 2 * easeOut(clamp(progress * 1.15, 0, 1));
      let drawn = 0;
      data.forEach((d, i) => {
        const frac = Math.abs(d.value || 0) / total;
        const a1 = a0 + frac * Math.PI * 2;
        const visEnd = Math.min(a1, -Math.PI / 2 + sweep);
        if (visEnd > a0 + 0.01) {
          const col = P[PALETTE_KEYS[i % PALETTE_KEYS.length]];
          if (theme.fillProps) {
            ctx.beginPath();
            ctx.arc(cx, cy, R, a0, visEnd);
            ctx.arc(cx, cy, rIn, visEnd, a0, true);
            ctx.closePath();
            ctx.fillStyle = col; ctx.fill();
            ctx.strokeStyle = theme.ink; ctx.lineWidth = 7; ctx.stroke();
          } else {
            // marker-style: thick colored arc between ink rings
            ctx.beginPath();
            ctx.arc(cx, cy, (R + rIn) / 2, a0 + 0.02, visEnd - 0.02);
            ctx.strokeStyle = col; ctx.lineWidth = R - rIn - 14; ctx.stroke();
            ctx.strokeStyle = theme.ink; ctx.lineWidth = 7;
            ctx.beginPath(); ctx.arc(cx, cy, R, a0, visEnd); ctx.stroke();
            ctx.beginPath(); ctx.arc(cx, cy, rIn, a0, visEnd); ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(cx + Math.cos(a0) * rIn, cy + Math.sin(a0) * rIn);
            ctx.lineTo(cx + Math.cos(a0) * R, cy + Math.sin(a0) * R);
            ctx.stroke();
          }
          // % label mid-slice when fully revealed (never when
          // qualitative: relative slices only, no numbers shown)
          if (el.qualitative !== true && visEnd >= a1 - 0.01 && frac > 0.07) {
            const mid = (a0 + a1) / 2, rr = (R + rIn) / 2;
            text(ctx, theme, `${Math.round(frac * 100)}%`,
              cx + Math.cos(mid) * rr, cy + Math.sin(mid) * rr, 46,
              theme.fillProps ? '#ffffff' : theme.ink);
          }
        }
        drawn += frac;
        a0 = a1;
      });
      // center label: qualitative donuts show NO total (only an
      // explicit qualitative el.text word, if provided)
      if (progress > 0.5 && (el.qualitative !== true || el.text)) {
        ctx.globalAlpha = clamp((progress - 0.5) * 2.5, 0, 1);
        fitWrappedText(ctx, theme, el.text ?? `${total}`, cx, -8, 64, 160, 110, theme.ink);
        if (!el.text) text(ctx, theme, 'total', cx, 42, 38, theme.inkSoft);
        ctx.globalAlpha = 1;
      }
      // legend right
      data.forEach((d, i) => {
        const p = itemProg(progress, i, data.length);
        if (p <= 0) return;
        ctx.globalAlpha = clamp(p * 2, 0, 1);
        const ly = -((data.length - 1) * 76) / 2 + i * 76;
        if (theme.fillProps) {
          B(70, ly - 22, 44, 44, 8, P[PALETTE_KEYS[i % PALETTE_KEYS.length]], 30 + i);
        } else {
          ctx.strokeStyle = P[PALETTE_KEYS[i % PALETTE_KEYS.length]]; ctx.lineWidth = 13;
          rect(ctx, theme, 76, ly - 16, 32, 32, seed + 30 + i, frameSeed);
          ctx.strokeStyle = theme.ink; ctx.lineWidth = 8;
        }
        fitWrappedText(ctx, theme, d.label ?? '', 132, ly, 46, 180, 64, theme.ink, 'left');
        ctx.globalAlpha = 1;
      });
      break;
    }
    case 'balance-scale': {
      const tilt = clamp(el.tilt ?? 0, -1, 1) * 0.24 * easeOut(progress);
      const labels = el.labels || ['A', 'B'];
      // pillar + base
      PO([[-16, 190], [16, 190], [8, -120], [-8, -120]], P.brown, 1);
      B(-95, 186, 190, 30, 10, P.brown, 2);
      BL(0, -138, 30, 30, P.yellow, 3);
      // beam
      const beamY = -138, half = 262;
      // tilt>0 => right side down
      const leftEnd = [-Math.cos(tilt) * half, beamY - Math.sin(tilt) * half];
      const rightEnd = [Math.cos(tilt) * half, beamY + Math.sin(tilt) * half];
      ctx.lineWidth = 12;
      L(leftEnd[0], leftEnd[1], rightEnd[0], rightEnd[1], 4);
      ctx.lineWidth = 8;
      BL(leftEnd[0], leftEnd[1], 15, 15, P.orange, 5);
      BL(rightEnd[0], rightEnd[1], 15, 15, P.orange, 6);
      // pans hang vertically from beam ends
      const pan = (ex, ey, label, s, col) => {
        const panY = ey + 150;
        ctx.strokeStyle = theme.inkSoft; ctx.lineWidth = 5;
        L(ex, ey, ex - 78, panY, s);
        L(ex, ey, ex + 78, panY, s + 1);
        L(ex, ey, ex, panY - 6, s + 2);
        ctx.strokeStyle = theme.ink; ctx.lineWidth = 8;
        // pan dish: shallow arc + rim
        if (theme.fillProps) {
          ctx.fillStyle = col;
          ctx.beginPath();
          ctx.arc(ex, panY, 86, 0, Math.PI);
          ctx.closePath(); ctx.fill();
        }
        sketchCircle(ctx, ex, panY, 86, 62, { ...O(theme, seed + s + 3, frameSeed, 0.7), start: 0, end: Math.PI });
        L(ex - 86, panY, ex + 86, panY, s + 4);
        // label below pan (clear of strings)
        ctx.globalAlpha = clamp(progress * 2.5, 0, 1);
        fitWrappedText(ctx, theme, label, ex, panY + 142, 48, 230, 150, theme.ink);
        ctx.globalAlpha = 1;
      };
      pan(leftEnd[0], leftEnd[1], labels[0] ?? '', 10, P.blue);
      pan(rightEnd[0], rightEnd[1], labels[1] ?? '', 20, P.red);
      break;
    }
    case 'timeline': {
      const n = Math.max(items.length, 1);
      const x0 = -285, x1 = 255, y = 0;
      const lineP = easeOut(clamp(progress * 1.2, 0, 1));
      ctx.lineWidth = 9;
      L(x0, y, lerp(x0, x1, lineP), y, 1);
      if (lineP > 0.92) {
        L(x1 - 6, y, x1 + 42, y, 4);
        PA([[x1 + 42, y], [x1 + 8, y - 24]], 5);
        PA([[x1 + 42, y], [x1 + 8, y + 24]], 6);
      }
      items.forEach((d, i) => {
        const p = itemProg(progress, i, n);
        if (p <= 0) return;
        const nx = n === 1 ? 0 : lerp(x0 + 30, x1 - 30, i / (n - 1));
        const pop = easeOut(clamp(p * 1.6, 0, 1));
        const r = 30 * pop;
        if (r > 3) {
          if (!theme.fillProps) { ctx.fillStyle = theme.bg; fillBlob(ctx, nx, y, r, r, { seed: seed + 10 + i, wobble: 1.5 }); }
          BL(nx, y, r, r, P[PALETTE_KEYS[i % PALETTE_KEYS.length]], 10 + i);
        }
        if (pop > 0.7 && el.qualitative !== true) text(ctx, theme, `${i + 1}`, nx, y + 2, 40, theme.fillProps ? '#ffffff' : theme.ink);
        const above = i % 2 === 0;
        ctx.globalAlpha = clamp(p * 2, 0, 1);
        ctx.strokeStyle = theme.inkSoft; ctx.lineWidth = 5;
        L(nx, y + (above ? -34 : 34), nx, y + (above ? -78 : 78), 20 + i);
        ctx.strokeStyle = theme.ink; ctx.lineWidth = 8;
        fitWrappedText(ctx, theme, d.label ?? '', nx, y + (above ? -128 : 128), 46, 560 / n + 40, 110, theme.ink);
        ctx.globalAlpha = 1;
      });
      break;
    }
    case 'callout': {
      const p = easeOut(progress);
      const R = 185 * (0.6 + 0.4 * p);
      if (theme.fillProps) {
        ctx.globalAlpha = 0.5; ctx.fillStyle = P.yellow;
        fillBlob(ctx, 0, -10, R, R, { seed: seed + 1 }); ctx.globalAlpha = 1;
      }
      // dashed ring, slowly rotating dashes
      ctx.strokeStyle = P.red; ctx.lineWidth = 10;
      ctx.setLineDash([34, 24]);
      ctx.lineDashOffset = -t * 26;
      ctx.beginPath();
      ctx.arc(0, -10, R, 0, Math.PI * 2 * Math.max(p, 0.02));
      ctx.stroke();
      ctx.setLineDash([]); ctx.lineDashOffset = 0;
      ctx.strokeStyle = theme.ink; ctx.lineWidth = 8;
      C(0, -10, R - 26, R - 26, 2);
      // magnifier handle
      ctx.lineWidth = 22;
      const ha = Math.PI * 0.25;
      L(Math.cos(ha) * (R - 6), -10 + Math.sin(ha) * (R - 6),
        Math.cos(ha) * (R + 78), -10 + Math.sin(ha) * (R + 78), 3);
      ctx.lineWidth = 8;
      ctx.globalAlpha = clamp(progress * 2.2, 0, 1);
      fitWrappedText(ctx, theme, el.text ?? '', 0, -10, 96, R * 1.45, 260, theme.ink);
      ctx.globalAlpha = 1;
      break;
    }
    case 'thought-bubble': {
      const p = easeOut(progress);
      ctx.save();
      ctx.translate(30, -40);
      ctx.scale(0.7 + 0.3 * p, 0.7 + 0.3 * p);
      // scalloped cloud outline around ellipse 520x300
      const rx = 262, ry = 152, bumps = 14;
      const cloudPath = () => {
        ctx.beginPath();
        for (let i = 0; i < bumps; i++) {
          const a0 = (i / bumps) * Math.PI * 2;
          const a1 = ((i + 1) / bumps) * Math.PI * 2;
          const mx = Math.cos((a0 + a1) / 2) * rx, my = Math.sin((a0 + a1) / 2) * ry;
          const x1 = Math.cos(a1) * rx, y1 = Math.sin(a1) * ry;
          if (i === 0) ctx.moveTo(Math.cos(a0) * rx, Math.sin(a0) * ry);
          ctx.quadraticCurveTo(mx * 1.16, my * 1.22, x1, y1);
        }
        ctx.closePath();
      };
      ctx.fillStyle = theme.fillProps ? '#ffffff' : theme.bg;
      cloudPath(); ctx.fill();
      ctx.strokeStyle = theme.ink; ctx.lineWidth = 8;
      cloudPath(); ctx.stroke();
      ctx.globalAlpha = clamp(progress * 2.2, 0, 1);
      fitWrappedText(ctx, theme, el.text ?? '', 0, 0, 66, 420, 220, theme.ink);
      ctx.globalAlpha = 1;
      ctx.restore();
      // Trailing circles point at the speaker: when the renderer passes
      // el._anchor (speaker head, world coords), interpolate the trail
      // from the bubble edge toward that head, stopping ~90 local px
      // short of it. Anchor conversion uses the final (layout-shifted)
      // el.x/el.y/el.scale; local space here is already yOff-translated.
      // Without an anchor, fall back to the legacy down-left trail.
      const trail = el._anchor
        ? thoughtTrail({
          x: (el._anchor.x - el.x) / scale,
          y: (el._anchor.y - el.y) / scale - yOff,
        }).map(({ x, y, r }) => [x, y, r])
        : OLD_TRAIL;
      trail.forEach(([tx, ty, tr], i) => {
        const tp = clamp(progress * 2.4 - i * 0.35, 0, 1);
        if (tp <= 0) return;
        BL(tx, ty, tr * easeOut(tp), tr * easeOut(tp),
          theme.fillProps ? '#ffffff' : null, 10 + i);
      });
      break;
    }
    case 'arrow-flow': {
      const data = items.slice(0, 4);
      const n = Math.max(data.length, 1);
      const gap = 64;
      const boxW = (620 - gap * (n - 1)) / n;
      const boxH = 190;
      data.forEach((d, i) => {
        const p = el.flow ? 1 : itemProg(progress, i, n);
        if (p <= 0) return;
        const bx = -310 + i * (boxW + gap);
        const pop = easeOut(clamp(p * 1.5, 0, 1));
        ctx.save();
        ctx.translate(bx + boxW / 2, 0);
        ctx.scale(0.75 + 0.25 * pop, 0.75 + 0.25 * pop);
        ctx.globalAlpha = clamp(p * 2.2, 0, 1);
        B(-boxW / 2, -boxH / 2, boxW, boxH, 26, P[PALETTE_KEYS[i % PALETTE_KEYS.length]], 10 + i);
        fitWrappedText(ctx, theme, d.label ?? '', 0, 0, 52, boxW - 34, boxH - 34,
          theme.fillProps ? '#ffffff' : theme.ink);
        ctx.restore();
        ctx.globalAlpha = 1;
        // arrow to next box
        if (i < n - 1) {
          if(el.flow==='blocked'){
            ctx.strokeStyle=theme.ink;ctx.lineWidth=12;
            L(-16,-18,16,18,39);L(-16,18,16,-18,40);ctx.lineWidth=8;
            return;
          }
          const ap = el.flow ? 1 : clamp(itemProg(progress, i + 1, n) * 1.8, 0, 1);
          if (ap > 0) {
            const ax0 = bx + boxW + 8, ax1 = bx + boxW + gap - 8;
            const axEnd = lerp(ax0, ax1, easeOut(ap));
            ctx.strokeStyle = P.accent; ctx.lineWidth = 11;
            L(ax0, 0, axEnd, 0, 30 + i);
            if(el.flow)BL(lerp(ax0,ax1,(t*(el.flow==='slow' ? .48 : 1.55))%1),0,8,8,P.yellow,38);
            if (ap > 0.75) {
              PA([[ax1, 0], [ax1 - 24, -17]], 40 + i);
              PA([[ax1, 0], [ax1 - 24, 17]], 50 + i);
            }
            ctx.strokeStyle = theme.ink; ctx.lineWidth = 8;
          }
        }
      });
      break;
    }

    case 'name-link': {
      // V2 metaphor primitive: a name tag physically binds to a distinctive
      // visual feature. el: {name, feature} — feature drawn as a highlighted
      // badge (bun/glasses/hat/star...) with a dashed link that draws on and
      // ends in a knot + check. Generic: any "attach X to Y" memory trick.
      const name = el.name ?? 'Name';
      const feature = el.feature ?? 'star';
      const tagP = easeOut(clamp(progress * 1.6, 0, 1));
      const linkP = clamp((progress - 0.3) / 0.45, 0, 1);
      const knotP = clamp((progress - 0.72) / 0.28, 0, 1);
      // feature badge (right)
      const bx = 185, by = -95;
      ctx.save();
      ctx.translate(bx, by);
      ctx.scale(0.6 + 0.4 * tagP, 0.6 + 0.4 * tagP);
      ctx.globalAlpha = clamp(tagP * 2, 0, 1);
      BL(0, 0, 88, 88, theme.fillProps ? '#ffffff' : null, 60);
      ctx.strokeStyle = P.accent; ctx.lineWidth = 7;
      ctx.setLineDash([12, 10]);
      ctx.beginPath(); ctx.arc(0, 0, 104, t * 0.4, t * 0.4 + Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
      ctx.strokeStyle = theme.ink; ctx.lineWidth = 8;
      if (feature === 'bun') {
        C(0, 18, 46, 46, 61);
        BL(-34, -34, 24, 24, P.brown, 62);
        ctx.beginPath(); ctx.arc(0, 18, 44, Math.PI * 1.05, Math.PI * 1.8); ctx.stroke();
      } else if (feature === 'glasses') {
        C(-30, 0, 28, 28, 61); C(30, 0, 28, 28, 62);
        L(-4, -4, 4, -4, 63);
      } else if (feature === 'hat') {
        ctx.beginPath(); ctx.arc(0, 16, 48, Math.PI, 0); ctx.closePath();
        ctx.fillStyle = P.blue; ctx.fill(); ctx.stroke();
        L(-66, 18, 66, 18, 61);
      } else { // star / generic sparkle
        ctx.fillStyle = P.yellow;
        ctx.beginPath();
        for (let i = 0; i < 10; i++) {
          const a = -Math.PI / 2 + (i / 10) * Math.PI * 2;
          const rr = i % 2 ? 24 : 54;
          const px = Math.cos(a) * rr, py = Math.sin(a) * rr;
          i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py);
        }
        ctx.closePath(); ctx.fill(); ctx.stroke();
      }
      ctx.restore();
      ctx.globalAlpha = 1;
      // name tag (left): rounded tag with hole + string
      const tx = -190, ty = 85;
      ctx.save();
      ctx.translate(tx, ty);
      ctx.rotate(-0.06 + Math.sin(t * 1.7) * 0.015);
      ctx.scale(0.6 + 0.4 * tagP, 0.6 + 0.4 * tagP);
      ctx.globalAlpha = clamp(tagP * 2, 0, 1);
      B(-150, -62, 300, 124, 22, theme.fillProps ? '#ffffff' : null, 64);
      ctx.fillStyle = P.accent;
      ctx.fillRect(-150, -62, 300, 34);
      C(-118, -45, 11, 11, 65);
      fitWrappedText(ctx, theme, name, 0, 22, 72, 260, 70, theme.ink);
      ctx.restore();
      ctx.globalAlpha = 1;
      // binding link: dashed curve draws from tag hole to badge, knot at end
      if (linkP > 0) {
        const x0 = tx - 118, y0 = ty - 45, x1 = bx - 78, y1 = by + 52;
        const mxp = (x0 + x1) / 2, myp = Math.min(y0, y1) - 120;
        ctx.strokeStyle = P.accent; ctx.lineWidth = 8; ctx.lineCap = 'round';
        ctx.setLineDash([16, 13]);
        ctx.beginPath();
        const steps = 26, upto = Math.floor(steps * easeOut(linkP));
        for (let i = 0; i <= upto; i++) {
          const f = i / steps;
          const px = (1 - f) * (1 - f) * x0 + 2 * (1 - f) * f * mxp + f * f * x1;
          const py = (1 - f) * (1 - f) * y0 + 2 * (1 - f) * f * myp + f * f * y1;
          i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py);
        }
        ctx.stroke();
        ctx.setLineDash([]);
        if (knotP > 0) {
          const ks = easeOut(knotP);
          ctx.save();
          ctx.translate(x1, y1);
          ctx.scale(ks, ks);
          BL(0, 0, 30, 30, P.green, 66);
          ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 9;
          PA([[-14, 1], [-4, 12], [16, -12]], 67);
          ctx.restore();
          // sparkles
          ctx.strokeStyle = P.yellow; ctx.lineWidth = 7;
          for (let i = 0; i < 5; i++) {
            const a = (i / 5) * Math.PI * 2 + 0.5;
            const r0 = 44 + knotP * 22;
            L(x1 + Math.cos(a) * r0, y1 + Math.sin(a) * r0,
              x1 + Math.cos(a) * (r0 + 20), y1 + Math.sin(a) * (r0 + 20), 68 + i);
          }
        }
      }
      break;
    }
    case 'attention-split': {
      // V2 metaphor primitive: qualitative split of a finite resource
      // (attention/energy/time). Two vessels fill to very different levels;
      // NO numbers — labels only ("almost everything" / "almost nothing").
      // el.items: [{label, level:0..1, caption}] x2.
      const data = (items.length ? items : [
        { label: 'Their face', level: 0.92, caption: 'almost everything' },
        { label: 'Their name', level: 0.08, caption: 'almost nothing' },
      ]).slice(0, 2);
      data.forEach((d, i) => {
        const p = easeOut(itemProg(progress, i, 2));
        const cx = i === 0 ? -165 : 165;
        const w = 230, h = 330, top = -h / 2, bot = h / 2;
        // vessel (open-top jar)
        ctx.globalAlpha = clamp(p * 2.4, 0, 1);
        B(cx - w / 2, top, w, h, 26, theme.fillProps ? 'rgba(255,255,255,0.75)' : null, 70 + i);
        // fill level
        const level = clamp(d.level ?? 0.5, 0, 1) * p;
        const fh = (h - 24) * level;
        if (fh > 6) {
          ctx.save();
          ctx.beginPath();
          ctx.rect(cx - w / 2 + 10, bot - 12 - fh, w - 20, fh);
          ctx.clip();
          ctx.fillStyle = i === 0 ? P.blue : P.orange;
          ctx.fillRect(cx - w / 2 + 10, bot - 12 - fh, w - 20, fh);
          // wavy surface
          ctx.strokeStyle = theme.ink; ctx.lineWidth = 5;
          ctx.beginPath();
          for (let x = -w / 2 + 10; x <= w / 2 - 10; x += 14) {
            const y = bot - 12 - fh + Math.sin(x * 0.06 + t * 2.6 + i * 2) * 4;
            x === -w / 2 + 10 ? ctx.moveTo(cx + x, y) : ctx.lineTo(cx + x, y);
          }
          ctx.stroke();
          ctx.restore();
        }
        ctx.strokeStyle = theme.ink; ctx.lineWidth = 8;
        fitWrappedText(ctx, theme, d.label ?? '', cx, bot + 48, 52, w + 60, 60, theme.ink);
        if (d.caption && p > 0.6) {
          ctx.globalAlpha = clamp((p - 0.6) * 2.5, 0, 1);
          fitWrappedText(ctx, theme, d.caption, cx, top - 42, 46, w + 90, 56, P.accent);
        }
        ctx.globalAlpha = 1;
      });
      break;
    }
    default: {
      BL(0, 0, 120, 120, P.pink, 1);
      text(ctx, theme, '?', 0, 4, 110, theme.ink);
    }
  }
  ctx.restore();
}
