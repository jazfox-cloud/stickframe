// Render single frames from a storyboard for visual QA (no TTS: fixed durs)
import { createCanvas } from '@napi-rs/canvas';
import fs from 'node:fs';
import { validateStoryboard, normalizeStoryboard } from './src/storyboard.mjs';
import { BACKGROUNDS, PROPS, DIAGRAMS, setPath2D } from './src/library.mjs';
import { prepareScene, renderFrame } from './src/renderer.mjs';
import { getTheme } from './src/theme.mjs';
import { registerFonts } from './src/fonts.mjs';
try { const { Path2D } = await import('@napi-rs/canvas'); setPath2D(Path2D); } catch {}
registerFonts();
const sb = normalizeStoryboard(JSON.parse(fs.readFileSync(process.argv[2], 'utf8')));
validateStoryboard(sb, { backgrounds: BACKGROUNDS, props: PROPS, diagrams: DIAGRAMS });
const theme = getTheme(process.argv[3] ?? 'color');
const durs = sb.scenes.map(() => 4.6);
let prev = {};
const preps = sb.scenes.map((sc, i) => { const p = prepareScene(sc, durs[i], prev); prev = p.endPoses; return p; });
const shots = process.argv[4].split(',').map((s) => { const [i, f] = s.split(':'); return [parseInt(i), parseFloat(f)]; });
const tiles = [];
for (const [i, f] of shots) {
  const c = createCanvas(1080, 1920);
  renderFrame(c.getContext('2d'), preps[i], sb.characters, f * durs[i], theme, Math.round(f * 138), {});
  tiles.push(c);
}
const sheet = createCanvas(540 * tiles.length, 960);
const g = sheet.getContext('2d');
tiles.forEach((c, i) => g.drawImage(c, i * 540, 0, 540, 960));
fs.writeFileSync(process.argv[5], sheet.toBuffer('image/png'));
console.log('wrote', process.argv[5]);
