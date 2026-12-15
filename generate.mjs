#!/usr/bin/env node
// AI Stickman Video Generator — prototype CLI.
//
//   node generate.mjs --storyboard samples/storyboard.json --style color --out samples/sample-color.mp4
//   node generate.mjs --script "Why do we forget names? ..." --style bw --out out.mp4
//   node generate.mjs --topic "why phone batteries die in winter" --provider manual
//   node generate.mjs --topic "why phone batteries die in winter" --provider ollama --out out.mp4
//     (auto pipeline: local Ollama storyboard + validate/repair + render + QA;
//      same as auto.mjs, which is the one-command entry point)
//
// Styles: color | bw | modern | whiteboard (same storyboard, four looks).
// Providers for --script/--topic: rules (offline baseline, default for
// --script), manual (print LLM prompt), ollama (local LLM, zero paid API),
// api (stub — not connected, no paid API in this architecture).

import path from 'node:path';
import { generateVideo } from './src/export.mjs';
import { storyboardFromFile, storyboardManual, storyboardApi, storyboardRules } from './src/providers.mjs';

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith('--')) {
      const key = argv[i].slice(2);
      args[key] = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true;
    }
  }
  return args;
}

const args = parseArgs(process.argv.slice(2));
const style = args.style ?? 'color';
const out = args.out ?? 'out.mp4';
const fps = args.fps ? parseInt(args.fps, 10) : 30;

let storyboard;
let sourceNote;
if (args.storyboard) {
  storyboard = await storyboardFromFile(args.storyboard);
  sourceNote = `storyboard file: ${args.storyboard}`;
} else if (args.script || args.topic) {
  const mode = args.topic ? 'topic' : 'script';
  const input = args.topic ?? args.script;
  const provider = args.provider ?? (mode === 'script' ? 'rules' : 'manual');
  if (provider === 'ollama') {
    // Delegate to the auto pipeline (LLM + validate/repair + render + QA
    // + run log). Live inference needs local Ollama (Mac); see auto.mjs.
    const { autoGenerate } = await import('./src/pipeline.mjs');
    try {
      const { outPath, runDir, runLog } = await autoGenerate({
        topic: args.topic, script: args.script, style, outPath: out,
        runsDir: args['runs-dir'] ?? 'runs',
        model: args.model, host: args.host,
        maxRepairs: args['max-repairs'] !== undefined ? parseInt(args['max-repairs'], 10) : 3,
      });
      console.log(`done: ${outPath} (run dir: ${runDir})`);
      console.log(JSON.stringify(runLog, null, 2));
    } catch (e) {
      console.error(`FAILED: ${e.message}`);
      process.exit(1);
    }
    process.exit(0);
  }
  if (provider === 'rules') {
    if (mode === 'topic') {
      console.error('rules provider needs a --script (it cannot write narration from a topic). Use --provider manual or api.');
      process.exit(2);
    }
    storyboard = storyboardRules(input);
    sourceNote = 'RULE-BASED BASELINE storyboard (no LLM connected — quality is basic by design)';
  } else if (provider === 'manual') {
    await storyboardManual(input, mode); // prints prompt, then throws
  } else if (provider === 'api') {
    await storyboardApi(); // throws with explanation
  } else {
    console.error(`unknown provider "${provider}" (rules|manual|ollama|api)`);
    process.exit(2);
  }
} else {
  console.error('usage: node generate.mjs --storyboard <file.json> | --script "<text>" | --topic "<topic>" [--style color|bw|modern|whiteboard] [--out file.mp4] [--provider rules|manual|ollama|api]');
  process.exit(2);
}

console.log(`source: ${sourceNote}`);
console.log(`style: ${style} -> ${out}`);
const workDir = path.join(path.dirname(path.resolve(out)), '.work');
try {
  const stats = await generateVideo({ storyboard, style, outPath: out, fps, workDir });
  console.log(JSON.stringify(stats, null, 2));
} catch (e) {
  console.error(`FAILED: ${e.message}`);
  process.exit(1);
}
