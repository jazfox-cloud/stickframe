#!/usr/bin/env node
// One-command auto pipeline: topic -> local Ollama storyboard -> validate
// (+repair loop) -> render -> QA -> MP4 + run log. Zero paid API.
//
//   node auto.mjs --topic "why phone batteries die in winter"
//   node auto.mjs --topic "..." --style bw --out out.mp4 --model qwen3:8b
//   node auto.mjs --script "Why do we forget names? Because ..."
//   node auto.mjs --mock-storyboard samples/storyboard-v2.json --out /tmp/auto-demo.mp4
//
// Live LLM inference needs Ollama running locally (Mac: ollama serve,
// ollama pull qwen3:8b). --mock-storyboard skips the LLM (VM testing);
// everything after the storyboard (validation, TTS, render, QA, run log)
// is the real pipeline either way. Attempts + logs land in runs/<ts>-<slug>/.

import { autoGenerate } from './src/pipeline.mjs';
import { DEFAULT_OLLAMA_HOST, DEFAULT_OLLAMA_MODEL } from './src/ollama.mjs';

const STYLES = ['color', 'bw', 'modern', 'whiteboard'];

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
if (args.help || (!args.topic && !args.script && !args['mock-storyboard'])) {
  console.error(
    'usage: node auto.mjs --topic "<topic>" | --script "<text>" | --mock-storyboard <file.json>\n' +
    '       [--style color|bw|modern|whiteboard] [--out file.mp4]\n' +
    `       [--model ${DEFAULT_OLLAMA_MODEL}] [--host ${DEFAULT_OLLAMA_HOST}]\n` +
    '       [--max-repairs 3] [--runs-dir runs] [--work-dir dir]');
  process.exit(args.help ? 0 : 2);
}
const style = args.style ?? 'color';
if (!STYLES.includes(style)) {
  console.error(`unknown style "${style}" (${STYLES.join('|')})`);
  process.exit(2);
}
const maxRepairs = args['max-repairs'] !== undefined ? parseInt(args['max-repairs'], 10) : 3;
if (!Number.isInteger(maxRepairs) || maxRepairs < 0) {
  console.error(`--max-repairs must be a non-negative integer, got "${args['max-repairs']}"`);
  process.exit(2);
}

try {
  const { outPath, runDir, attempts, qa, runLog } = await autoGenerate({
    topic: args.topic,
    script: args.script,
    style,
    outPath: args.out,
    runsDir: args['runs-dir'] ?? 'runs',
    model: args.model ?? DEFAULT_OLLAMA_MODEL,
    host: args.host ?? DEFAULT_OLLAMA_HOST,
    maxRepairs,
    mockStoryboard: args['mock-storyboard'],
    acceptance: args.acceptance === true,
    workDir: args['work-dir'],
  });
  const s = runLog.stages;
  console.log('\n=== auto run summary ===');
  console.log(`video:    ${outPath}`);
  console.log(`run dir:  ${runDir} (attempts, storyboard-final.json, qa-report.json, run-log.json)`);
  console.log(`llm:      ${s.llm.mock ? 'mock (no LLM run)' : `${s.llm.model} @ ${s.llm.host}`}, attempts=${attempts}, ${s.llm.ms}ms`);
  console.log(`tts:      ${s.tts.ms}ms (${s.tts.cachedScenes} scene(s) cached)`);
  console.log(`render:   frame-render ${s.render.ms}ms + encode ${s.encode.ms}ms`);
  console.log(`qa:       ${qa?.skipped ? `skipped (${qa.skipped})` : `pass=${qa?.pass}`}`);
  console.log(`duration: ${runLog.output.durationSec}s, ${runLog.output.frames} frames, total ${(runLog.totalMs / 1000).toFixed(1)}s`);
  console.log('api cost: $0 (zero paid API: local Ollama + Kokoro + ffmpeg)');
  if (qa && qa.pass === false)
    console.log('WARNING: QA checks failed — see qa-report.json in the run dir.');
  if (args.acceptance === true)
    console.log('acceptance mode: QA passed (failure or skipped QA would exit non-zero)');
} catch (e) {
  console.error(`FAILED: ${e.message}`);
  // Let native inference and encoding resources unwind before Node exits.
  process.exitCode = 1;
}
