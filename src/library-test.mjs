// Contact sheet: all backgrounds / props / diagrams in 'color' theme.
import { createCanvas, GlobalFonts, Path2D } from '@napi-rs/canvas';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { getTheme } from './theme.mjs';
import { BACKGROUNDS, PROPS, DIAGRAMS, drawBackground, drawProp, drawDiagram, setPath2D } from './library.mjs';

setPath2D(Path2D); // Node has no global Path2D; browsers do

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
GlobalFonts.registerFromPath(join(root, 'assets/fonts/PatrickHand-Regular.ttf'), 'PatrickHand');
GlobalFonts.registerFromPath(join(root, 'assets/fonts/Caveat-Bold.ttf'), 'Caveat');
GlobalFonts.registerFromPath('/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf', 'NotoSansBold');
GlobalFonts.registerFromPath('/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf', 'NotoSans');

const theme = getTheme(process.argv[2] || 'color');
const out = process.argv[3] || '/tmp/library-contact.png';
const W = 1620;
const bgCols = 5, bgW = 300, bgH = 533, bgLabel = 44;
const bgRows = Math.ceil(BACKGROUNDS.length / bgCols);
const propCols = 6, propCell = 260, propLabel = 40;
const propRows = Math.ceil(PROPS.length / propCols);
const diaCols = 2, diaW = 780, diaH = 600;
const diaRows = Math.ceil(DIAGRAMS.length / diaCols);
const parW = 540, parH = 960, parLabel = 44, parRows = 2; // 1080x1920 at half scale
const H = 70 + bgRows * (bgH + bgLabel) + 70 + parRows * (parH + parLabel) + 70 + propRows * (propCell + propLabel) + 70 + diaRows * diaH + 30;

const canvas = createCanvas(W, H);
const ctx = canvas.getContext('2d');
ctx.fillStyle = '#e9e2d4';
ctx.fillRect(0, 0, W, H);
ctx.lineCap = 'round'; ctx.lineJoin = 'round';

function heading(txt, y) {
  ctx.fillStyle = '#263238';
  ctx.font = '52px PatrickHand';
  ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  ctx.fillText(txt, 30, y);
}
function label(txt, x, y, size = 34) {
  ctx.fillStyle = '#263238';
  ctx.font = `${size}px PatrickHand`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(txt, x, y);
}

let y = 0;
heading(`BACKGROUNDS (${theme.id})`, y + 38);
y += 70;
BACKGROUNDS.forEach((id, i) => {
  const cx = 30 + (i % bgCols) * (bgW + 18);
  const cy = y + Math.floor(i / bgCols) * (bgH + bgLabel);
  const off = createCanvas(1080, 1920);
  drawBackground(off.getContext('2d'), id, theme, 1.3, 7);
  ctx.drawImage(off, cx, cy, bgW, bgH);
  ctx.strokeStyle = '#263238'; ctx.lineWidth = 2;
  ctx.strokeRect(cx, cy, bgW, bgH);
  label(id, cx + bgW / 2, cy + bgH + 22);
});
y += bgRows * (bgH + bgLabel);


heading('PARALLAX (far/mid/near offsets)', y + 38);
y += 70;
// Row 1: literal layer separation far=-60, mid=0, near=+60.
// Row 2: simulated camera pan (all layers shift left, near most).
const parSets = [
  { label: 'far-60 mid0 near+60', off: { far: -60, mid: 0, near: 60 } },
  { label: 'camera pan far-15 mid-40 near-70', off: { far: -15, mid: -40, near: -70 } },
];
parSets.forEach((set, row) => {
  ['street', 'park'].forEach((id, col) => {
    const cx = 30 + col * (parW + 36);
    const cy = y + row * (parH + parLabel);
    const off = createCanvas(1080, 1920);
    const octx = off.getContext('2d');
    for (const layer of ['far', 'mid', 'near']) {
      octx.save();
      octx.translate(set.off[layer], 0);
      drawBackground(octx, id, theme, 1.3, 7, layer);
      octx.restore();
    }
    ctx.drawImage(off, cx, cy, parW, parH);
    ctx.strokeStyle = '#263238'; ctx.lineWidth = 2;
    ctx.strokeRect(cx, cy, parW, parH);
    label(`${id} ${set.label}`, cx + parW / 2, cy + parH + 22, 30);
  });
});
y += parRows * (parH + parLabel);

heading('PROPS', y + 38);
y += 70;
PROPS.forEach((id, i) => {
  const cx = 30 + (i % propCols) * (propCell + 8);
  const cy = y + Math.floor(i / propCols) * (propCell + propLabel);
  ctx.fillStyle = theme.bg;
  ctx.fillRect(cx, cy, propCell, propCell);
  ctx.strokeStyle = '#b8ab90'; ctx.lineWidth = 2;
  ctx.strokeRect(cx, cy, propCell, propCell);
  drawProp(ctx, id, theme, cx + propCell / 2, cy + propCell / 2, 1.05, { t: 1.3, frameSeed: 7 });
  label(id, cx + propCell / 2, cy + propCell + 20, 32);
});
y += propRows * (propCell + propLabel);

heading('DIAGRAMS (progress=1)', y + 38);
y += 70;
const samples = {
  'bar-chart': { title: 'Hours per day', items: [
    { label: 'Sleep', value: 8 }, { label: 'Work', value: 9 },
    { label: 'Phone', value: 5 }, { label: 'Exercise', value: 1 }] },
  'donut': { title: 'Where money goes', items: [
    { label: 'Rent', value: 40 }, { label: 'Food', value: 25 },
    { label: 'Fun', value: 20 }, { label: 'Save', value: 15 }] },
  'balance-scale': { labels: ['More money', 'More free time'], tilt: 0.7 },
  'timeline': { items: [
    { label: 'Idea' }, { label: 'Build it' }, { label: 'Launch' }, { label: 'Grow' }] },
  'callout': { text: '90% quit' },
  'thought-bubble': { text: 'What if it actually works?' },
  'arrow-flow': { items: [
    { label: 'Hook' }, { label: 'Story' }, { label: 'Payoff' }] },
};
DIAGRAMS.forEach((id, i) => {
  const cx = 30 + (i % diaCols) * (diaW + 20);
  const cy = y + Math.floor(i / diaCols) * diaH;
  ctx.fillStyle = theme.bg;
  ctx.fillRect(cx, cy, diaW, diaH - 16);
  ctx.strokeStyle = '#b8ab90'; ctx.lineWidth = 2;
  ctx.strokeRect(cx, cy, diaW, diaH - 16);
  drawDiagram(ctx, { type: id, x: cx + diaW / 2, y: cy + diaH / 2 - 10, scale: 1, ...samples[id] },
    theme, 1, 1.3, 7);
  label(id, cx + diaW / 2, cy + diaH - 38, 32);
});

writeFileSync(out, canvas.toBuffer('image/png'));
console.log(`wrote ${out} ${W}x${H} theme=${theme.id}`);
