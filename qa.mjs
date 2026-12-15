#!/usr/bin/env node
// Frame QA CLI: check a storyboard's composition without rendering.
//
//   node qa.mjs --storyboard samples/storyboard-v2.json [--no-fixes] [--json]
//
// Default mode applies the renderer's generic composition fixes (safe-
// area clamping, label de-occlusion, thought-bubble tail anchoring) and
// verifies the frames that will actually render. --no-fixes measures
// the raw storyboard staging instead. Exit 1 on QA failure, 2 on
// usage/IO/validation errors. Text is measured with the real bundled
// PatrickHand font via @napi-rs/canvas when available.

import fs from 'node:fs';
import { validateStoryboard, normalizeStoryboard } from './src/storyboard.mjs';
import { BACKGROUNDS, PROPS, DIAGRAMS } from './src/library.mjs';
import { qaStoryboard } from './src/qa.mjs';

const args = process.argv.slice(2);
let storyboardPath = null;
let applyFixes = true;
let json = false;
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--storyboard') storyboardPath = args[++i];
  else if (args[i] === '--no-fixes') applyFixes = false;
  else if (args[i] === '--json') json = true;
  else {
    console.error(`unknown argument: ${args[i]}`);
    console.error('usage: node qa.mjs --storyboard file.json [--no-fixes] [--json]');
    process.exit(2);
  }
}
if (!storyboardPath) {
  console.error('usage: node qa.mjs --storyboard file.json [--no-fixes] [--json]');
  process.exit(2);
}

let sb;
try {
  sb = normalizeStoryboard(JSON.parse(fs.readFileSync(storyboardPath, 'utf8')));
  validateStoryboard(sb, { backgrounds: BACKGROUNDS, props: PROPS, diagrams: DIAGRAMS });
} catch (e) {
  console.error(`storyboard error: ${e.message}`);
  process.exit(2);
}

// Real canvas text measurement with the bundled display font; falls
// back to layout.mjs's proportional approximation if canvas is absent.
let measure;
try {
  const { createCanvas } = await import('@napi-rs/canvas');
  const { registerFonts } = await import('./src/fonts.mjs');
  registerFonts();
  const ctx = createCanvas(16, 16).getContext('2d');
  measure = (text, size) => {
    ctx.font = `${size}px PatrickHand`;
    return ctx.measureText(String(text)).width;
  };
} catch {
  measure = undefined;
}

const result = qaStoryboard(sb, { applyFixes, measure });

if (json) {
  console.log(JSON.stringify(result, null, 2));
} else {
  console.log(`QA ${storyboardPath} (fixes ${applyFixes ? 'on' : 'off'})`);
  for (const check of result.checks) {
    console.log(`${check.pass ? 'PASS' : 'FAIL'}  ${check.id}`);
    for (const f of check.failures) {
      console.log(`      scene ${f.scene} frac ${f.frac}: ${f.detail}`);
    }
  }
  console.log(result.summary);
}
process.exit(result.pass ? 0 : 1);
