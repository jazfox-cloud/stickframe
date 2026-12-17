// Plain-node tests (no framework): node tests/pipeline.test.mjs
// Covers statistics-integrity validation, the Ollama client error paths,
// and the auto pipeline repair loop with a mock Ollama (fetchImpl) +
// stub renderer. Live Qwen3 inference is Mac-only and NOT tested here.

import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateStoryboard, validateSourceRecord, containsStatisticToken } from '../src/storyboard.mjs';
import { ollamaChat, ollamaHealth } from '../src/ollama.mjs';
import { autoGenerate, parseStoryboardJson, validationErrors, CATALOGS } from '../src/pipeline.mjs';
import { drawDiagram } from '../src/library.mjs';
import { getTheme } from '../src/theme.mjs';
import { drawCharacter, evalActionTrack } from '../src/rig.mjs';
import { qaStoryboard } from '../src/qa.mjs';
import { normalizeStoryboard } from '../src/storyboard.mjs';
import { lstat, writeFile as writeFileFs } from 'node:fs/promises';
import { createHash } from 'node:crypto';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
let passed = 0;
function ok(name, fn) {
  return Promise.resolve().then(fn).then(
    () => { passed++; console.log(`ok - ${name}`); },
    (e) => { console.error(`FAIL - ${name}\n  ${e.message}`); process.exitCode = 1; throw e; });
}

const SOURCE = {
  name: 'Example Journal of Examples',
  url: 'https://example.org/study',
  value: '85% of participants forgot the name, 15% remembered it (100 total)',
  checkedAt: '2026-12-14',
};

function board(diagram, action = 'explain') {
  return {
    version: 1,
    title: 'Test Board',
    characters: { narrator: { look: { hair: 'spiky', shirt: 'blue' } } },
    scenes: [{
      narration: 'Here is the thing nobody tells you about names.',
      background: 'plain',
      diagram,
      characters: [{
        id: 'narrator', x: 360, facing: 1,
        actions: [{ action, at: 0 }],
        expressions: [{ expression: 'happy', at: 0 }],
      }],
    }],
  };
}
const chart = (extra = {}) => ({
  type: 'bar-chart', x: 600, y: 660,
  items: [{ label: 'Their face', value: 85 }, { label: 'Their name', value: 15 }],
  ...extra,
});
const errorsOf = (sb) => {
  try { validateStoryboard(sb, CATALOGS); return []; }
  catch (e) { return e.message.split('\n').filter((l) => l.startsWith('- ')); }
};

// ---------------------------------------------------------- validator
await ok('validator: sourced:true alone is rejected with repair guidance', () => {
  const errs = errorsOf(board(chart({ sourced: true })));
  assert.equal(errs.length, 1);
  assert.match(errs[0], /"sourced": true alone is not accepted/);
  assert.match(errs[0], /source record/);
  assert.match(errs[0], /qualitative/);
});

await ok('validator: numeric chart without any source is rejected', () => {
  assert.equal(errorsOf(board(chart())).length, 1);
  assert.equal(errorsOf(board({ ...chart(), type: 'donut' })).length, 1);
});

await ok('validator: full source record is accepted', () => {
  assert.deepEqual(errorsOf(board(chart({ source: SOURCE }))), []);
  assert.deepEqual(validateSourceRecord(SOURCE), []);
});

await ok('validator: incomplete / malformed source records are rejected', () => {
  assert.ok(validateSourceRecord(null).length > 0);
  assert.ok(validateSourceRecord({ ...SOURCE, url: 'not-a-url' }).some((p) => p.includes('source.url')));
  assert.ok(validateSourceRecord({ ...SOURCE, url: 'ftp://example.org' }).some((p) => p.includes('source.url')));
  assert.ok(validateSourceRecord({ ...SOURCE, checkedAt: '14/12/2026' }).some((p) => p.includes('checkedAt')));
  assert.ok(validateSourceRecord({ ...SOURCE, checkedAt: '2026-02-30' }).some((p) => p.includes('checkedAt')));
  assert.ok(validateSourceRecord({ ...SOURCE, value: '' }).some((p) => p.includes('source.value')));
  assert.ok(errorsOf(board(chart({ source: { name: 'X' } }))).length > 0);
});

await ok('validator: qualitative chart is accepted (no numbers shown)', () => {
  assert.deepEqual(errorsOf(board(chart({ qualitative: true }))), []);
});

await ok('validator: qualitative chart label smuggling a % is rejected', () => {
  const d = chart({ qualitative: true });
  d.items = [{ label: '85% face', value: 85 }, { label: 'Name', value: 15 }];
  assert.equal(errorsOf(board(d)).length, 1);
});

await ok('validator: callout "85%" without source is rejected, with source accepted', () => {
  assert.equal(errorsOf(board({ type: 'callout', text: '85%' })).length, 1);
  assert.deepEqual(errorsOf(board({ type: 'callout', text: '85%', source: SOURCE })), []);
  assert.equal(errorsOf(board({ type: 'callout', text: '10000 hours' })).length, 1);
  assert.equal(errorsOf(board({ type: 'callout', text: '2.5x faster' })).length, 1);
});

await ok('validator: callout rhetorical small numbers / words are accepted', () => {
  assert.deepEqual(errorsOf(board({ type: 'callout', text: '3 SECONDS' })), []);
  assert.deepEqual(errorsOf(board({ type: 'callout', text: 'UNIMPORTANT' })), []);
  assert.equal(containsStatisticToken('DAY 1'), false);
  assert.equal(containsStatisticToken('85%'), true);
});

await ok('validator: attention-split qualitative words accepted, % caption rejected', () => {
  const good = {
    type: 'attention-split', x: 600, y: 660,
    items: [
      { label: 'Their face', level: 0.92, caption: 'almost everything' },
      { label: 'Their name', level: 0.08, caption: 'almost nothing' },
    ],
  };
  assert.deepEqual(errorsOf(board(good)), []);
  const bad = structuredClone(good);
  bad.items[0].caption = '85% of attention';
  const errs = errorsOf(board(bad));
  assert.equal(errs.length, 1);
  assert.match(errs[0], /attention-split caption/);
  const badDigits = structuredClone(good);
  badDigits.items[1].caption = 'only 15 left';
  assert.equal(errorsOf(board(badDigits)).length, 1);
});

await ok('validator: thought-bubble anchor must be a cast id', () => {
  assert.deepEqual(errorsOf(board({ type: 'thought-bubble', text: 'Hmm', anchor: 'narrator' })), []);
  assert.equal(errorsOf(board({ type: 'thought-bubble', text: 'Hmm', anchor: 'ghost' })).length, 1);
});

await ok('validator: V1 sample still fails, V2 sample still passes', () => {
  const v1 = JSON.parse(readFileSync(path.join(ROOT, 'samples/storyboard-30s.json'), 'utf8'));
  const v2 = JSON.parse(readFileSync(path.join(ROOT, 'samples/storyboard-v2.json'), 'utf8'));
  assert.ok(errorsOf(v1).length > 0, 'V1 unsourced 85/15 chart must fail');
  assert.deepEqual(errorsOf(v2), [], 'V2 attention-split board must pass');
});

await ok('parseStoryboardJson strips fences and rejects malformed JSON', () => {
  assert.deepEqual(parseStoryboardJson('```json\n{"a":1}\n```'), { a: 1 });
  assert.deepEqual(parseStoryboardJson('Here you go: {"a":2} hope it helps'), { a: 2 });
  assert.throws(() => parseStoryboardJson('not json at all'), /not valid JSON/);
});

// ---------------------------------------------------------- ollama client
const ollamaReply = (content) => ({
  ok: true, status: 200,
  text: async () => JSON.stringify({
    model: 'qwen3:8b', message: { role: 'assistant', content },
    total_duration: 2_500_000_000, eval_count: 321, prompt_eval_count: 123,
  }),
  json: async () => ({}),
});

await ok('ollama: chat posts format=json stream=false and parses timings', async () => {
  let seen;
  const fetchImpl = async (url, opts) => { seen = { url, body: JSON.parse(opts.body) }; return ollamaReply('{"ok":true}'); };
  const r = await ollamaChat({ messages: [{ role: 'user', content: 'hi' }], fetchImpl });
  assert.equal(seen.url, 'http://localhost:11434/api/chat');
  assert.equal(seen.body.model, 'qwen3:8b');
  assert.equal(seen.body.format, 'json');
  assert.equal(seen.body.stream, false);
  assert.equal(r.content, '{"ok":true}');
  assert.equal(r.evalCount, 321);
  assert.equal(r.totalDurationMs, 2500);
});

await ok('ollama: connection refused gives the ollama serve (Mac) message', async () => {
  const fetchImpl = async () => {
    const e = new TypeError('fetch failed');
    e.cause = Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:11434'), { code: 'ECONNREFUSED' });
    throw e;
  };
  await assert.rejects(
    ollamaChat({ messages: [{ role: 'user', content: 'hi' }], fetchImpl }),
    /Ollama not reachable at http:\/\/localhost:11434 — start it with: ollama serve \(Mac\)/);
  const health = await ollamaHealth('http://localhost:11434', { fetchImpl });
  assert.equal(health.ok, false);
  assert.deepEqual(health.models, []);
});

await ok('ollama: 404 gives the ollama pull message; health lists models', async () => {
  const fetch404 = async () => ({
    ok: false, status: 404,
    text: async () => JSON.stringify({ error: 'model "qwen3:8b" not found' }),
    json: async () => ({}),
  });
  await assert.rejects(
    ollamaChat({ messages: [{ role: 'user', content: 'hi' }], fetchImpl: fetch404 }),
    /model qwen3:8b not pulled: ollama pull qwen3:8b/);
  const fetchTags = async () => ({
    ok: true, status: 200,
    json: async () => ({ models: [{ name: 'qwen3:8b' }, { name: 'llama3:8b' }] }),
    text: async () => '',
  });
  const health = await ollamaHealth('http://localhost:11434/', { fetchImpl: fetchTags });
  assert.deepEqual(health, { ok: true, host: 'http://localhost:11434', models: ['qwen3:8b', 'llama3:8b'] });
});

// ---------------------------------------------------------- pipeline
const stubRender = async ({ outPath }) => {
  await writeFileFs(outPath, 'STUB-MP4');
  return {
  outPath, style: 'color', title: 'Test Board', scenes: 1,
  sceneDurations: [4.2], totalDurationSec: 4.2, frames: 126, fps: 30,
  tts: { engine: 'stub', voice: 'stub', ms: 12, cachedScenes: 1 },
  ttsCachedScenes: 1, renderMs: 3000,
  stages: { ttsMs: 12, frameRenderMs: 2000, encodeMs: 1000, totalMs: 3012 },
  totalMs: 3012, apiCostUsd: 0, sfxCues: 0,
  };
};

await ok('pipeline: repair loop fixes unknown action + unsourced chart, attempts preserved', async () => {
  const runsDir = await mkdtemp(path.join(os.tmpdir(), 'stickframe-runs-'));
  const invalid = board(chart(), 'fly'); // unknown action + numeric chart, no source
  const valid = board(chart({ qualitative: true }));
  const replies = [
    '```json\n' + JSON.stringify(invalid) + '\n```', // fenced, invalid
    JSON.stringify(valid),
  ];
  const requests = [];
  const fetchImpl = async (url, opts) => {
    requests.push(JSON.parse(opts.body));
    return ollamaReply(replies[requests.length - 1]);
  };
  const result = await autoGenerate({
    topic: 'why we forget names', style: 'color',
    outPath: path.join(runsDir, 'out.mp4'), runsDir,
    fetchImpl, generateVideoImpl: stubRender, log: () => {},
  });
  assert.equal(result.attempts, 2);
  assert.equal(requests.length, 2);
  // repair message feeds back the exact validation errors
  const repairMsg = requests[1].messages.at(-1);
  assert.equal(repairMsg.role, 'user');
  assert.match(repairMsg.content, /Validation errors:/);
  assert.match(repairMsg.content, /action "fly" unknown/);
  assert.match(repairMsg.content, /bar-chart shows numeric values/);
  assert.match(repairMsg.content, /Return corrected JSON only/);
  assert.equal(requests[1].messages.at(-2).role, 'assistant');
  // attempt evidence preserved verbatim, final storyboard written
  const files = await readdir(result.runDir);
  for (const f of ['attempt-1.raw.txt', 'attempt-1.json', 'attempt-1.errors.txt',
                   'attempt-2.raw.txt', 'attempt-2.json', 'storyboard-final.json',
                   'qa-report.json', 'run-log.json', 'prompt.txt'])
    assert.ok(files.includes(f), `missing ${f} in run dir`);
  assert.match(await readFile(path.join(result.runDir, 'attempt-1.raw.txt'), 'utf8'), /^```json/);
  assert.match(await readFile(path.join(result.runDir, 'attempt-1.errors.txt'), 'utf8'), /fly/);
  assert.deepEqual(JSON.parse(await readFile(path.join(result.runDir, 'storyboard-final.json'), 'utf8')), valid);
  // run log schema + stage timings from the stub renderer
  const log = result.runLog;
  assert.equal(log.engine, 'stickframe');
  assert.equal(log.cost.apiUsd, 0);
  assert.equal(log.stages.llm.mock, false);
  assert.equal(log.stages.llm.attempts, 2);
  assert.equal(log.stages.tts.cachedScenes, 1);
  assert.equal(log.stages.render.ms, 2000);
  assert.equal(log.stages.encode.ms, 1000);
  assert.equal(log.output.frames, 126);
  assert.ok('pass' in log.stages.qa);
  assert.deepEqual(JSON.parse(await readFile(path.join(result.runDir, 'run-log.json'), 'utf8')), log);
});

await ok('pipeline: exhausted repairs fail loudly, attempts + error log preserved', async () => {
  const runsDir = await mkdtemp(path.join(os.tmpdir(), 'stickframe-runs-'));
  const fetchImpl = async () => ollamaReply(JSON.stringify(board(chart(), 'fly')));
  await assert.rejects(
    autoGenerate({
      topic: 'never valid', runsDir, maxRepairs: 1,
      fetchImpl, generateVideoImpl: stubRender, log: () => {},
    }),
    /still invalid after 2 attempt\(s\)/);
  const [runName] = await readdir(runsDir);
  const files = await readdir(path.join(runsDir, runName));
  assert.ok(files.includes('attempt-2.errors.txt'));
  assert.ok(!files.includes('storyboard-final.json'));
  const log = JSON.parse(await readFile(path.join(runsDir, runName, 'run-log.json'), 'utf8'));
  assert.match(log.error, /still invalid/);
  assert.equal(log.stages.llm.attempts, 2);
});

await ok('pipeline: mockStoryboard skips LLM, marks stage mock, render:false works', async () => {
  const runsDir = await mkdtemp(path.join(os.tmpdir(), 'stickframe-runs-'));
  const result = await autoGenerate({
    mockStoryboard: board(chart({ qualitative: true })),
    runsDir, render: false, log: () => {},
  });
  assert.equal(result.attempts, 1);
  assert.equal(result.outPath, null);
  assert.equal(result.runLog.stages.llm.mock, true);
  assert.equal(result.runLog.stages.llm.ms, 0);
  assert.match(result.runLog.stages.llm.note, /VM RAM insufficient for qwen3:8b/);
  assert.equal(result.runLog.output.path, null);
  assert.ok(existsSync(path.join(result.runDir, 'storyboard-final.json')));
  assert.ok(existsSync(path.join(result.runDir, 'qa-report.json')));
});

await ok('pipeline: invalid mock storyboard fails validation (no silent fix)', async () => {
  const runsDir = await mkdtemp(path.join(os.tmpdir(), 'stickframe-runs-'));
  await assert.rejects(
    autoGenerate({ mockStoryboard: board(chart({ sourced: true })), runsDir, render: false, log: () => {} }),
    /mock storyboard failed validation/);
});


// ------------------------------------------------- Codex review regressions
await ok('regression: scenes as object is invalid and enters repair (not valid:true)', async () => {
  const bad = { version: 1, title: 'X', characters: {}, scenes: { 0: { narration: 'hi' } } };
  const errs = validationErrors(bad);
  assert.ok(errs.length > 0 && /scenes must be a non-empty array/.test(errs[0]));
  assert.ok(validationErrors(null).length > 0);
  assert.ok(validationErrors('nope').length > 0);
  assert.ok(validationErrors(board(null)).length === 0);
  const badProps = board(null); badProps.scenes[0].props = 'phone';
  assert.ok(validationErrors(badProps).some((e) => /props must be an array/.test(e)));
  // repair loop: first reply scenes-as-object, second valid
  const runsDir = await mkdtemp(path.join(os.tmpdir(), 'stickframe-runs-'));
  const replies = [JSON.stringify(bad), JSON.stringify(board(chart({ qualitative: true })))];
  let n = 0;
  const fetchImpl = async () => ollamaReply(replies[n++]);
  const result = await autoGenerate({
    topic: 'repair scenes object', runsDir, render: false, fetchImpl, log: () => {},
  });
  assert.equal(result.attempts, 2);
  assert.equal(result.runLog.attemptDetails[0].valid, false);
});

await ok('regression: statistics checked in title/narration/text/diagram fields + value consistency', () => {
  const t1 = board(null); t1.title = 'Why 85% of people forget';
  assert.ok(errorsOf(t1).some((e) => /title/.test(e)));
  const t2 = board(null); t2.source = SOURCE;
  assert.deepEqual(errorsOf(t2), []);
  const n1 = board(null); n1.scenes[0].narration = 'Studies show 85% of people forget names.';
  assert.ok(errorsOf(n1).some((e) => /narration/.test(e)));
  const n2 = board(null);
  n2.scenes[0].narration = 'Studies show 85% of people forget names.';
  n2.scenes[0].source = SOURCE;
  assert.deepEqual(errorsOf(n2), []);
  const n3 = board(null);
  n3.scenes[0].narration = 'A full 42% of people forget names.';
  n3.scenes[0].source = SOURCE; // 42 not in source.value
  assert.ok(errorsOf(n3).some((e) => /does not appear in source\.value/.test(e)));
  const x1 = board(null); x1.scenes[0].text = { content: '85% FORGET', position: 'top' };
  assert.ok(errorsOf(x1).some((e) => /text\.content/.test(e)));
  const d1 = board({ type: 'thought-bubble', text: '85% sure I knew it' });
  assert.ok(errorsOf(d1).some((e) => /diagram\.text/.test(e)));
  const d2 = board({ type: 'arrow-flow', items: [{ label: '85% fail' }, { label: 'retry' }] });
  assert.ok(errorsOf(d2).some((e) => /item label/.test(e)));
  // chart values inconsistent with cited source
  const c1 = board(chart({ source: { ...SOURCE, value: '85% forgot' } }));
  assert.ok(errorsOf(c1).some((e) => /does not appear in source\.value/.test(e)));
  const c2 = board({ ...chart(), type: 'donut', source: SOURCE });
  assert.deepEqual(errorsOf(c2), []); // 85/15 slices + total 100 all in source
});

function recordingCtx() {
  const texts = [];
  const ctx = new Proxy({ texts }, {
    get(t, k) {
      if (k === 'texts') return texts;
      if (k === 'measureText') return (str) => ({ width: String(str).length * 20 });
      if (k === 'fillText') return (str) => texts.push(String(str));
      if (k === 'createLinearGradient' || k === 'createRadialGradient')
        return () => ({ addColorStop() {} });
      if (typeof t[k] !== 'undefined') return t[k];
      return () => {};
    },
    set(t, k, v) { t[k] = v; return true; },
  });
  return ctx;
}

await ok('regression: qualitative donut draws no % and no total; numeric donut does', () => {
  const items = [{ label: 'Face', value: 85 }, { label: 'Name', value: 15 }];
  const q = recordingCtx();
  drawDiagram(q, { type: 'donut', x: 540, y: 680, qualitative: true, items },
    getTheme('color'), 1, 0, 0);
  assert.ok(!q.texts.some((t) => t.includes('%')), `qualitative donut drew %: ${q.texts}`);
  assert.ok(!q.texts.includes('100') && !q.texts.includes('total'),
    `qualitative donut drew total: ${q.texts}`);
  assert.ok(q.texts.includes('Face') && q.texts.includes('Name'));
  const num = recordingCtx();
  drawDiagram(num, { type: 'donut', x: 540, y: 680, items }, getTheme('color'), 1, 0, 0);
  assert.ok(num.texts.includes('85%') && num.texts.includes('15%'));
  assert.ok(num.texts.includes('100') && num.texts.includes('total'));
});

await ok('regression: bw head is opaque over dark background (no see-through face)', async () => {
  const { createCanvas } = await import('@napi-rs/canvas');
  const canvas = createCanvas(1080, 1920);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#202020'; // dark "building" behind the character
  ctx.fillRect(0, 0, 1080, 1920);
  const pose = evalActionTrack([{ action: 'idle', at: 0 }], 0.5, 4);
  const J = drawCharacter(ctx, pose,
    { x: 540, groundY: 1520, scale: 1, facing: 1 },
    'neutral', { hair: 'bun', shirt: 'blue' }, getTheme('bw'), 0.5, 0);
  // sample inside the head, away from face features/hair sweep
  const px = ctx.getImageData(Math.round(J.head.x - J.headR * 0.55),
    Math.round(J.head.y + J.headR * 0.45), 1, 1).data;
  assert.ok(px[0] > 240 && px[1] > 240 && px[2] > 240,
    `head interior should be opaque white in bw, got rgb(${px[0]},${px[1]},${px[2]})`);
});

await ok('regression: run video is a physical copy with hashes + provenance in log', async () => {
  const runsDir = await mkdtemp(path.join(os.tmpdir(), 'stickframe-runs-'));
  const outPath = path.join(runsDir, 'out.mp4');
  const renderImpl = async (opts) => {
    const stats = await stubRender(opts);
    await writeFileFs(opts.outPath, 'FAKE-MP4-BYTES');
    return stats;
  };
  const result = await autoGenerate({
    topic: 'copy check', runsDir, outPath,
    fetchImpl: async () => ollamaReply(JSON.stringify(board(chart({ qualitative: true })))),
    generateVideoImpl: renderImpl, log: () => {},
  });
  const runVideo = path.join(result.runDir, 'video.mp4');
  const st = await lstat(runVideo);
  assert.equal(st.isSymbolicLink(), false, 'run video must not be a symlink');
  assert.equal(await readFile(runVideo, 'utf8'), 'FAKE-MP4-BYTES');
  const expectSha = createHash('sha256').update('FAKE-MP4-BYTES').digest('hex');
  assert.equal(result.runLog.output.videoSha256, expectSha);
  assert.match(result.runLog.promptSha256, /^[0-9a-f]{64}$/);
  assert.equal(result.runLog.modelVersion, 'qwen3:8b');
  assert.ok('gitSha' in result.runLog && result.runLog.gitSha.length > 0);
  assert.equal(result.runLog.engineVersion, '3.0.1-frozen');
  // overwriting --out later must not change the run copy
  await writeFileFs(outPath, 'OVERWRITTEN');
  assert.equal(await readFile(runVideo, 'utf8'), 'FAKE-MP4-BYTES');
});

await ok('regression: acceptance mode fails on QA failure, artifacts preserved', async () => {
  const runsDir = await mkdtemp(path.join(os.tmpdir(), 'stickframe-runs-'));
  // diagram far outside safe area even after fixes clamp? x=2000 clamps;
  // use a label that cannot fit -> text-overflow QA failure
  const badQa = board({
    type: 'callout', x: 540, y: 680,
    text: 'supercalifragilisticexpialidocious '.repeat(6).trim(),
  });
  await assert.rejects(
    autoGenerate({
      mockStoryboard: badQa, runsDir, render: false, acceptance: true, log: () => {},
    }),
    /ACCEPTANCE FAILED/);
  const [runName] = await readdir(runsDir);
  const files = await readdir(path.join(runsDir, runName));
  for (const f of ['attempt-1.raw.txt', 'storyboard-final.json', 'qa-report.json', 'run-log.json'])
    assert.ok(files.includes(f), `acceptance artifacts missing ${f}`);
  const qaReport = JSON.parse(await readFile(path.join(runsDir, runName, 'qa-report.json'), 'utf8'));
  assert.equal(qaReport.pass, false, 'real failing QA report preserved, not placeholder');
  // same board without acceptance: succeeds with QA warning only
  const okRun = await autoGenerate({
    mockStoryboard: badQa, runsDir, render: false, log: () => {},
  });
  assert.equal(okRun.qa.pass, false);
});

await ok('regression: QA caption-region + key-action-frame checks exist and pass on V2', () => {
  const v2 = JSON.parse(readFileSync(path.join(ROOT, 'samples/storyboard-v2.json'), 'utf8'));
  const result = qaStoryboard(normalizeStoryboard(v2), { applyFixes: true });
  const ids = result.checks.map((c) => c.id);
  assert.ok(ids.includes('caption-region') && ids.includes('key-action-frame'));
  assert.equal(result.pass, true, result.summary);
  const noFix = qaStoryboard(normalizeStoryboard(v2), { applyFixes: false });
  assert.equal(noFix.pass, false);
  assert.equal(noFix.checks.reduce((n, c) => n + c.failures.length, 0), 5);
});

// ------------------------------------------------- focus round (2026-12-16)
await ok('focus: qualitative chart labels with small integers are rejected', () => {
  const sb = board({ type: 'bar-chart', qualitative: true, x: 600, y: 660,
    items: [{ label: 'Step 2', value: 3 }, { label: 'Step 10', value: 5 }] });
  const errs = errorsOf(sb);
  assert.equal(errs.length, 2);
  assert.match(errs[0], /qualitative .* contains digits/);
  const clean = board({ type: 'bar-chart', qualitative: true, x: 600, y: 660,
    items: [{ label: 'First step', value: 3 }, { label: 'Later step', value: 5 }] });
  assert.deepEqual(errorsOf(clean), []);
});

await ok('focus: qualitative timeline draws no ordinal numerals', () => {
  const items = [{ label: 'Wake', caption: 'alarm' }, { label: 'Read', caption: 'page' },
    { label: 'Sleep', caption: 'dark' }];
  const q = recordingCtx();
  drawDiagram(q, { type: 'timeline', x: 540, y: 680, qualitative: true, items },
    getTheme('color'), 1, 0, 0);
  assert.ok(!q.texts.some((t) => /^\d+$/.test(t)), `qualitative timeline drew numerals: ${q.texts}`);
  const num = recordingCtx();
  drawDiagram(num, { type: 'timeline', x: 540, y: 680, items }, getTheme('color'), 1, 0, 0);
  assert.ok(num.texts.includes('1') && num.texts.includes('3'));
});

await ok('focus: chart item overflow is rejected at validation (no silent slice)', () => {
  const many = (n) => Array.from({ length: n }, (_, i) => ({ label: `Item ${'ABCDEFG'[i]}`, value: i + 2 }));
  const over = board({ type: 'bar-chart', qualitative: true, x: 600, y: 660, items: many(7) });
  assert.ok(errorsOf(over).some((e) => /7 items, max 5/.test(e)));
  const atCap = board({ type: 'bar-chart', qualitative: true, x: 600, y: 660, items: many(5) });
  assert.deepEqual(errorsOf(atCap), []);
  const donutOver = board({ type: 'donut', qualitative: true, x: 600, y: 660, items: many(5) });
  assert.ok(errorsOf(donutOver).some((e) => /5 items, max 4/.test(e)));
});

await ok('focus: QA caption-occlusion catches prop staged in caption zone', () => {
  const repro = JSON.parse(readFileSync(
    path.join(ROOT, 'samples/regression/repro-caption-occlusion.json'), 'utf8'));
  const result = qaStoryboard(normalizeStoryboard(repro), { applyFixes: true });
  const check = result.checks.find((c) => c.id === 'caption-occlusion');
  assert.ok(check && check.failures.length > 0, 'caption-occlusion must fail on repro');
  const focus = JSON.parse(readFileSync(
    path.join(ROOT, 'samples/focus/storyboard-focus.json'), 'utf8'));
  assert.equal(qaStoryboard(normalizeStoryboard(focus), { applyFixes: true }).pass, true);
});

await ok('focus: QA supporting-frame catches half-out supporting character', () => {
  const repro = JSON.parse(readFileSync(
    path.join(ROOT, 'samples/regression/repro-supporting-frame.json'), 'utf8'));
  const result = qaStoryboard(normalizeStoryboard(repro), { applyFixes: true });
  const check = result.checks.find((c) => c.id === 'supporting-frame');
  assert.ok(check && check.failures.length > 0, 'supporting-frame must fail on repro');
  // V2 thought-shot secondary framing stays exempt (intentional close framing)
  const v2 = JSON.parse(readFileSync(path.join(ROOT, 'samples/storyboard-v2.json'), 'utf8'));
  assert.equal(qaStoryboard(normalizeStoryboard(v2), { applyFixes: true }).pass, true);
});

await ok('focus: seated action family + prop states validate and normalize', () => {
  const focus = JSON.parse(readFileSync(
    path.join(ROOT, 'samples/focus/storyboard-focus.json'), 'utf8'));
  assert.deepEqual(errorsOf(focus), []);
  const norm = normalizeStoryboard(focus);
  assert.equal(norm.scenes[0].props.find((p) => p.id === 'phone').stateTo, 'lit');
  assert.equal(norm.scenes[1].characters[0].holds[0].state, 'message');
  assert.equal(norm.scenes[3].characters[0].xMoveAt, 0.14); // round2b door-crossing retime
  for (const demo of ['storyboard-demo-recipe.json', 'storyboard-demo-manual.json']) {
    const sb = JSON.parse(readFileSync(path.join(ROOT, 'samples/focus', demo), 'utf8'));
    assert.deepEqual(errorsOf(sb), [], demo);
    assert.equal(qaStoryboard(normalizeStoryboard(sb), { applyFixes: true }).pass, true, demo);
  }
});


// ------------------------------------------------- round2 P0 holds QA
const focusRaw = () => JSON.parse(readFileSync(
  path.join(ROOT, 'samples/focus/storyboard-focus.json'), 'utf8'));
const withHoldChange = (changes, scene = 0) => {
  const sb = focusRaw();
  Object.assign(sb.scenes[scene].characters[0].holds[0], changes);
  return sb;
};

await ok('round2: four hold holes from Codex repro are rejected / QA-fail', () => {
  assert.ok(errorsOf(withHoldChange({ at: 0.85, until: 0.25 }))
    .some((e) => /reversed\/empty/.test(e)), 'reversed interval');
  assert.ok(errorsOf(withHoldChange({ state: 'unsupported' }))
    .some((e) => /state "unsupported" invalid for prop "open-book"/.test(e)), 'illegal state');
  assert.ok(errorsOf(withHoldChange({ until: 0.25, stateAt: 0.8, stateTo: 'done' }))
    .some((e) => /state switch after release/.test(e)), 'switch after release');
  const grip = withHoldChange({ gripOffset: { dx: 1800, dy: 0 } });
  assert.deepEqual(errorsOf(grip), [], 'finite gripOffset is schema-valid');
  const qa = qaStoryboard(normalizeStoryboard(grip), { applyFixes: true });
  const check = qa.checks.find((c) => c.id === 'held-prop-frame');
  assert.equal(qa.pass, false);
  assert.ok(check.failures.length > 0, 'held-prop-frame must fail');
  assert.match(check.failures[0].detail, /scene 0 character "reader" held prop "open-book"/);
  assert.match(check.failures[0].detail, /visible range \d+% of prop in frame/);
});

await ok('round2: cross-object variants (phone state, coffee interval, mug grip)', () => {
  // phone with a book state; coffee (no states) with any state
  const sb1 = focusRaw();
  sb1.scenes[1].characters[0].holds[0].state = 'reading';
  assert.ok(errorsOf(sb1).some((e) => /invalid for prop "phone"/.test(e)));
  const mug = JSON.parse(readFileSync(
    path.join(ROOT, 'samples/round2/storyboard-mug-table.json'), 'utf8'));
  const mugBad = structuredClone(mug);
  mugBad.scenes[1].characters[0].holds[0].state = 'full';
  assert.ok(errorsOf(mugBad).some((e) => /prop "coffee" has no state variants/.test(e)));
  const mugGrip = structuredClone(mug);
  mugGrip.scenes[1].characters[0].holds[0].gripOffset = { dx: -1600, dy: 0 };
  const qa = qaStoryboard(normalizeStoryboard(mugGrip), { applyFixes: true });
  assert.ok(qa.checks.find((c) => c.id === 'held-prop-frame').failures.length > 0);
  // passing counterparts
  assert.deepEqual(errorsOf(mug), []);
  assert.equal(qaStoryboard(normalizeStoryboard(mug), { applyFixes: true }).pass, true);
  assert.equal(qaStoryboard(normalizeStoryboard(focusRaw()), { applyFixes: true }).pass, true);
});

await ok('round2: raw-JSON types, hand conflicts, identity, legacy hold', () => {
  const base = (holds, extra = {}) => ({
    version: 1, title: 'T',
    characters: { a: { look: { hair: 'cap', shirt: 'red' } } },
    scenes: [{ narration: 'One two three four five six.', background: 'plain',
      characters: [{ id: 'a', x: 400, facing: 1,
        actions: [{ action: 'idle', at: 0 }], holds, ...extra }] }],
  });
  // non-numeric / out-of-range / wrong combos
  assert.ok(errorsOf(base([{ id: 'phone', at: '0.5' }])).some((e) => /must be a number/.test(e)));
  assert.ok(errorsOf(base([{ id: 'phone', at: 1.4 }])).some((e) => /outside 0\.\.1/.test(e)));
  assert.ok(errorsOf(base([{ id: 'phone', scale: -1 }])).some((e) => /scale/.test(e)));
  assert.ok(errorsOf(base([{ id: 'phone', gripOffset: { dx: 'far' } }])).some((e) => /gripOffset\.dx/.test(e)));
  assert.ok(errorsOf(base([{ id: 'phone', stateTo: 'lit' }])).some((e) => /requires stateAt/.test(e)));
  assert.ok(errorsOf(base([{ id: 'phone', release: { x: 700, y: 1200 } }]))
    .some((e) => /release requires until/.test(e)));
  // same-hand conflict; both-hands book + phone overlaps both hands
  assert.ok(errorsOf(base([
    { id: 'phone', grip: 'handR', at: 0, until: 0.8 },
    { id: 'coffee', grip: 'handR', at: 0.4 },
  ])).some((e) => /double-booked/.test(e)));
  assert.ok(errorsOf(base([
    { id: 'open-book', grip: 'both', at: 0 },
    { id: 'phone', grip: 'handL', at: 0.2 },
  ])).some((e) => /double-booked/.test(e)));
  // left/right each holding one: legal. Two same-type items with
  // distinct instances: legal, not conflated. Same item twice: error.
  assert.deepEqual(errorsOf(base([
    { id: 'phone', instance: 'phone#a', grip: 'handR', at: 0, state: 'lit' },
    { id: 'phone', instance: 'phone#b', grip: 'handL', at: 0, state: 'off' },
  ])), []);
  assert.ok(errorsOf(base([
    { id: 'phone', grip: 'handR', at: 0 },
    { id: 'phone', grip: 'handL', at: 0 },
  ])).some((e) => /same item "phone" twice/.test(e)));
  // touching intervals = clean handoff between hands
  assert.deepEqual(errorsOf(base([
    { id: 'phone', grip: 'handR', at: 0, until: 0.5 },
    { id: 'phone', grip: 'handL', at: 0.5 },
  ])), []);
  // legacy hold still works and joins occupancy
  assert.deepEqual(errorsOf(base([], { hold: 'phone', holdAt: 0.2 })), []);
  assert.ok(errorsOf(base(
    [{ id: 'coffee', grip: 'handR', at: 0.3 }],
    { hold: 'phone', holdAt: 0.2 },
  )).some((e) => /double-booked/.test(e)));
});

await ok('round2: QA counterexamples pass (exit, both-hands, brief occlusion)', () => {
  const mk = (scene) => normalizeStoryboard({
    version: 1, title: 'T',
    characters: { a: { look: { hair: 'cap', shirt: 'red' } } },
    scenes: [{ narration: 'One two three four five six seven eight.',
      background: 'plain', ...scene }],
  });
  // expected exit: walks out holding phone
  const exit = mk({ characters: [{ id: 'a', x: 700, xTo: 1250, facing: 1,
    actions: [{ action: 'walk', at: 0 }],
    holds: [{ id: 'phone', grip: 'handR', at: 0, state: 'lit' }] }] });
  assert.equal(qaStoryboard(exit, { applyFixes: true })
    .checks.find((c) => c.id === 'held-prop-frame').pass, true);
  // two hands, one item
  const both = mk({ characters: [{ id: 'a', x: 480, facing: 1,
    actions: [{ action: 'sit-read', at: 0 }],
    holds: [{ id: 'open-book', grip: 'both', at: 0, state: 'reading' }] }] });
  assert.equal(qaStoryboard(both, { applyFixes: true }).pass, true);
  // sustained caption occlusion of a held prop fails; brief pass ok
  const low = (until) => mk({ camera: { from: { x: 540, y: 1250, zoom: 1.3 },
      to: { x: 540, y: 1250, zoom: 1.3 } },
    characters: [{ id: 'a', x: 480, facing: 1,
      actions: [{ action: 'idle', at: 0 }],
      holds: [{ id: 'open-book', grip: 'both', at: 0, until, state: 'reading',
        gripOffset: { dx: 0, dy: 460 } }] }] });
  assert.equal(qaStoryboard(low(0.08), { applyFixes: true })
    .checks.find((c) => c.id === 'held-prop-caption').pass, true, 'brief occlusion passes');
  assert.equal(qaStoryboard(low(null), { applyFixes: true })
    .checks.find((c) => c.id === 'held-prop-caption').pass, false, 'sustained occlusion fails');
});

await ok('round2: handoff continuity (teleport + duplicate caught, clean passes)', () => {
  const mug = JSON.parse(readFileSync(
    path.join(ROOT, 'samples/round2/storyboard-mug-table.json'), 'utf8'));
  assert.equal(qaStoryboard(normalizeStoryboard(mug), { applyFixes: true })
    .checks.find((c) => c.id === 'handoff-continuity').pass, true);
  const teleport = structuredClone(mug);
  teleport.scenes[1].characters[0].holds[0].release.x = 180;
  teleport.scenes[1].characters[0].holds[0].releaseDur = 0.02;
  // hand never goes near x=180; blend is too fast to read as carried
  const qaT = qaStoryboard(normalizeStoryboard(teleport), { applyFixes: true });
  assert.ok(qaT.checks.find((c) => c.id === 'held-prop-frame').failures.length > 0 ||
    qaT.checks.find((c) => c.id === 'handoff-continuity').failures.length > 0);
  const dup = structuredClone(mug);
  dup.scenes[1].props.push({ id: 'coffee', x: 665, y: 1235, scale: 0.7, appearAt: 0.62 });
  const qaD = qaStoryboard(normalizeStoryboard(dup), { applyFixes: true });
  assert.ok(qaD.checks.find((c) => c.id === 'handoff-continuity')
    .failures.some((f) => /duplicate|exist once/.test(f.detail)));
});

await ok('round2b: Codex patch boundary cases (default releaseDur, scale jump, re-hold)', () => {
  const mug = JSON.parse(readFileSync(
    path.join(ROOT, 'samples/round2/storyboard-mug-table.json'), 'utf8'));
  const short = structuredClone(mug);
  delete short.scenes[1].characters[0].holds[0].releaseDur;
  short.scenes[1].characters[0].holds[0].at =
    short.scenes[1].characters[0].holds[0].until - 0.08;
  assert.throws(() => validateStoryboard(short), /releaseDur/);
  const huge = structuredClone(mug);
  huge.scenes[1].characters[0].holds[0].release.scale = 1.4;
  assert.equal(qaStoryboard(normalizeStoryboard(huge), { applyFixes: true })
    .checks.find((c) => c.id === 'handoff-continuity').pass, false);
  const again = structuredClone(mug);
  again.scenes[1].characters[0].holds.push({ id: 'coffee', at: 0.77, grip: 'handR' });
  assert.equal(qaStoryboard(normalizeStoryboard(again), { applyFixes: true })
    .checks.find((c) => c.id === 'handoff-continuity').pass, false);
  const distinct = structuredClone(mug);
  distinct.scenes[1].characters[0].holds.push(
    { id: 'coffee', instance: 'second-mug', at: 0.77, grip: 'handR' });
  assert.equal(qaStoryboard(normalizeStoryboard(distinct), { applyFixes: true }).pass, true);
});

await ok('round2b B: item state chain continuity (book + laptop, errors caught)', () => {
  for (const f of ['storyboard-book-chain.json', 'storyboard-laptop-chain.json']) {
    const sb = JSON.parse(readFileSync(path.join(ROOT, 'samples/round2b', f), 'utf8'));
    validateStoryboard(sb, CATALOGS);
    assert.equal(qaStoryboard(normalizeStoryboard(sb), { applyFixes: true }).pass, true, f);
  }
  const book = JSON.parse(readFileSync(
    path.join(ROOT, 'samples/round2b/storyboard-book-chain.json'), 'utf8'));
  const teleportState = structuredClone(book);
  teleportState.scenes[1].props.at(-1).state = 'reading';
  assert.throws(() => validateStoryboard(teleportState), /state cannot teleport/);
  const teleportPos = structuredClone(book);
  teleportPos.scenes[1].props.at(-1).x = 700;
  assert.throws(() => validateStoryboard(teleportPos), /landing position is preserved/);
  const resize = structuredClone(book);
  resize.scenes[1].props.at(-1).scale = 0.6;
  assert.throws(() => validateStoryboard(resize), /keeps its size/);
  const dup = structuredClone(book);
  dup.scenes[1].characters[0].holds = [{ item: 'novel', at: 0, grip: 'both' }];
  assert.throws(() => validateStoryboard(dup), /one object, one copy/);
  // omitted state inherits previous end state
  const norm = normalizeStoryboard(book);
  assert.equal(norm.scenes[2].characters[0].holds[0].state, 'recall');
});

await ok('round2b C: two-character yield/listen/transfer, one copy only', () => {
  const duo = JSON.parse(readFileSync(
    path.join(ROOT, 'samples/round2b/storyboard-duo.json'), 'utf8'));
  validateStoryboard(duo, CATALOGS);
  assert.equal(qaStoryboard(normalizeStoryboard(duo), { applyFixes: true }).pass, true);
  const noReceiver = structuredClone(duo);
  noReceiver.scenes[2].characters[1].holds = [];
  assert.throws(() => validateStoryboard(noReceiver), /no hold for it/);
  const earlyReceiver = structuredClone(duo);
  earlyReceiver.scenes[2].characters[1].holds[0].at = 0.5;
  assert.throws(() => validateStoryboard(earlyReceiver), /no hold for it|one object/);
});

await ok('round2b P1: container storage (crate + tote, missing container caught)', () => {
  const store = JSON.parse(readFileSync(
    path.join(ROOT, 'samples/round2b/storyboard-store.json'), 'utf8'));
  validateStoryboard(store, CATALOGS);
  assert.equal(qaStoryboard(normalizeStoryboard(store), { applyFixes: true }).pass, true);
  const noContainer = structuredClone(store);
  noContainer.scenes[0].props = [];
  assert.equal(qaStoryboard(normalizeStoryboard(noContainer), { applyFixes: true })
    .checks.find((c) => c.id === 'handoff-continuity').pass, false);
  const wrongPlace = structuredClone(store);
  wrongPlace.scenes[0].characters[0].holds[0].release.x = 200;
  wrongPlace.scenes[0].characters[0].holds[0].releaseDur = 0.4;
  assert.equal(qaStoryboard(normalizeStoryboard(wrongPlace), { applyFixes: true })
    .checks.find((c) => c.id === 'handoff-continuity').pass, false);
});

const roundB = name => JSON.parse(readFileSync(path.join(ROOT, 'samples/round2b/storyboard-' + name + '.json')));
await ok('storage renders exactly the empty hand and filled container after release', async () => {
  const { createCanvas, Path2D } = await import('@napi-rs/canvas');
  const { setPath2D } = await import('../src/library.mjs');
  const { renderFrame, prepareScene } = await import('../src/renderer.mjs');
  setPath2D(Path2D);
  const board = normalizeStoryboard(roundB('store'));
  const draw = (scene, frac) => {
    const canvas = createCanvas(1080, 1920);
    renderFrame(canvas.getContext('2d'), prepareScene(scene, 2, {}), board.characters, frac * 2, getTheme('color'), 51);
    return createHash('sha256').update(canvas.data()).digest('hex');
  };
  for (const s of board.scenes) {
    const noItem = structuredClone(s);
    noItem.characters[0].holds = [];
    assert.notEqual(draw(s, .54), draw(noItem, .54));
    assert.equal(draw(s, .92), draw(noItem, .92));
  }
});
await ok('storage needs a visible open container and a release at the mouth', () => {
  for (const change of [{state:'closed', stateTo:null, stateAt:null, stateDur:null}, {appearAt:.89}, {id:'clock', item:null, instance:'crate', state:null, stateTo:null}]) {
    const b=normalizeStoryboard(roundB('store'));
    Object.assign(b.scenes[0].props[0],change);
    assert.equal(qaStoryboard(b).checks.find(c=>c.id==='handoff-continuity').pass,false);
  }
});
await ok('transfer requires matching type, time and sender even if identity is aliased', () => {
  const b = roundB('duo'), [giver, receiver] = b.scenes[2].characters;
  const take = receiver.holds[0];
  receiver.holds = [{...take,item:undefined,id:'coffee',instance:'key1'}];
  assert.throws(()=>validateStoryboard(b), /transfer/);
  receiver.holds = [take];
  delete giver.holds[0].transfer;
  assert.throws(()=>validateStoryboard(b), /transfer/i);
});
await ok('transfer preserves orientation, grip offset and inherited state in either cast order', async () => {
  const { prepareScene, heldPropsAt } = await import('../src/renderer.mjs');
  const b = roundB('duo'), [giver,receiver] = b.scenes[2].characters;
  b.items.key1.prop='phone';
  Object.assign(giver.holds[0],{state:'lit',stateTo:'off',stateAt:.15});
  receiver.holds[0].gripOffset={dx:46,dy:28};
  b.scenes[2].characters.reverse();
  validateStoryboard(b,CATALOGS);
  const s=normalizeStoryboard(b).scenes[2], prep=prepareScene(s,2,{});
  assert.equal(s.characters[0].holds[0].state,'off');
  assert.equal(s.characters[0].holds[0].flip,false);
  const before=heldPropsAt(prep,prep.chars[1],.719999)[0], after=heldPropsAt(prep,prep.chars[0],.72)[0];
  assert.ok(Math.hypot(before.x-after.x,before.y-after.y)<1);
});

// ---------------------------------------------------------- round 3
const round3 = name => JSON.parse(readFileSync(
  path.join(ROOT, 'samples/round3/storyboard-' + name + '.json'), 'utf8'));

await ok('round3 A: same-scene pickup frame-checked at 24 and 30 fps (key + mug)', async () => {
  const { prepareScene, heldPropsAt } = await import('../src/renderer.mjs');
  const sb = round3('pickup');
  validateStoryboard(sb, CATALOGS);
  const norm = normalizeStoryboard(sb);
  for (const fps of [24, 30]) {
    const qa = qaStoryboard(norm, { applyFixes: true, fps });
    assert.equal(qa.pass, true, `fps ${fps}: ` + qa.checks.flatMap(c => c.failures.map(f => f.detail)).join('; '));
    assert.equal(qa.checks.length, 18); // round4: +contact/process/camera-occlusion
  }
  // contact -> settle: exactly one visible instance, continuous
  // position, resting before contact, released at the new landing.
  for (const [sceneIdx, item] of [[0, 'key1'], [1, 'mug1']]) {
    const prep = prepareScene(norm.scenes[sceneIdx], 4.4, {});
    for (const fps of [24, 30]) {
      let prev = null;
      for (let k = 0; k <= Math.floor(4.4 * fps); k++) {
        const frac = k / (4.4 * fps);
        const visible = prep.chars.flatMap(c => heldPropsAt(prep, c, frac))
          .filter(hp => hp.identity === item && hp.phase !== 'stored');
        assert.equal(visible.length, 1, `${item} fps${fps} frac${frac.toFixed(3)} count`);
        const cur = visible[0];
        if (frac < 0.34) {
          assert.equal(cur.phase, 'resting');
          assert.deepEqual([cur.x, cur.y], [630, 1190]);
        }
        if (prev) assert.ok(Math.hypot(cur.x - prev.x, cur.y - prev.y) <= 140,
          `${item} teleport at frac ${frac}`);
        prev = cur;
      }
      assert.equal(prev.phase, 'released');
      assert.deepEqual([prev.x, prev.y], [820, 1190], 'new landing effective after release');
    }
  }
});

await ok('round3 A negatives: early vanish, ghost, teleport, occupied hand rejected', () => {
  const sb = round3('pickup');
  const early = structuredClone(sb);
  early.scenes[0].characters[0].holds[0].pickup.at = 0; // no resting beat
  assert.throws(() => validateStoryboard(early, CATALOGS), /rest visible before/);
  const ghost = structuredClone(sb);
  ghost.scenes[0].props.push({ item: 'key1', x: 630, y: 1190 });
  assert.throws(() => validateStoryboard(ghost, CATALOGS), /one object, one copy/);
  const noIdentity = structuredClone(sb);
  delete noIdentity.scenes[0].characters[0].holds[0].item;
  noIdentity.scenes[0].characters[0].holds[0].id = 'key';
  assert.throws(() => validateStoryboard(noIdentity, CATALOGS), /explicit item or instance/);
  const occupied = structuredClone(sb);
  occupied.scenes[0].characters[0].holds.push(
    { id: 'phone', instance: 'phone1', grip: 'handR', at: 0.4, state: 'lit' });
  assert.throws(() => validateStoryboard(occupied, CATALOGS), /double-booked/);
  // hand free while item rests: same hand used before contact is legal
  const freeBefore = structuredClone(sb);
  freeBefore.scenes[0].characters[0].holds.push(
    { id: 'phone', instance: 'phone1', grip: 'handR', at: 0, until: 0.34, state: 'lit' });
  validateStoryboard(freeBefore, CATALOGS);
  // teleport: pickup point far from any reach, near-instant lift
  const teleport = structuredClone(sb);
  teleport.scenes[0].characters[0].holds[0].pickup = { x: 180, y: 700, at: 0.34, dur: 0.02 };
  const qaT = qaStoryboard(normalizeStoryboard(teleport), { applyFixes: true, fps: 30 });
  assert.equal(qaT.checks.find(c => c.id === 'handoff-continuity').pass, false);
  // re-hold after set-down without pickup = ghost; with pickup = legal
  const rehold = structuredClone(sb);
  rehold.scenes[0].characters[0].holds.push({ item: 'key1', at: 0.92, grip: 'handR' });
  assert.throws(() => validateStoryboard(rehold, CATALOGS), /ghost copy/);
});

await ok('round3 B: store -> close -> open -> retrieve -> give, two items/containers', async () => {
  const { prepareScene, heldPropsAt } = await import('../src/renderer.mjs');
  const sb = round3('store-retrieve-give');
  validateStoryboard(sb, CATALOGS);
  const norm = normalizeStoryboard(sb);
  for (const fps of [24, 30])
    assert.equal(qaStoryboard(norm, { applyFixes: true, fps }).pass, true, `fps ${fps}`);
  // cross-scene: stored hidden before retrieve, emerges, only receiver holds after
  const prep = prepareScene(norm.scenes[1], 4.4, {});
  const at = (frac) => prep.chars.flatMap(c => heldPropsAt(prep, c, frac)
    .map(hp => ({ who: c.id, ...hp }))).filter(hp => hp.identity === 'key1');
  assert.deepEqual(at(0.2).map(hp => hp.phase), ['stored'], 'fully stored = hidden');
  assert.equal(at(0.44).length, 1);
  assert.equal(at(0.44)[0].phase, 'retrieving');
  assert.deepEqual(at(0.95).map(hp => hp.who), ['ben'], 'only receiver holds after transfer');
});

await ok('round3 B negatives: empty/closed/wrong/duplicate retrieve, receiver anomaly', () => {
  const sb = round3('store-retrieve-give');
  const empty = structuredClone(sb);
  empty.scenes = [empty.scenes[1]]; // retrieve without ever storing
  assert.throws(() => validateStoryboard(empty, CATALOGS), /not stored there/);
  const closed = structuredClone(sb);
  closed.scenes[1].props[0].stateTo = null; closed.scenes[1].props[0].stateAt = null;
  assert.throws(() => validateStoryboard(closed, CATALOGS), /open it first/);
  const wrong = structuredClone(sb);
  wrong.scenes[1].characters[0].holds[0].retrieve.from = 'crate';
  wrong.scenes[1].props.push({ item: 'crate', x: 300, y: 1380, state: 'open' });
  assert.throws(() => validateStoryboard(wrong, CATALOGS), /wrong container/);
  const dup = structuredClone(sb);
  dup.scenes.push(structuredClone(sb.scenes[1])); // retrieve same key again
  assert.throws(() => validateStoryboard(dup, CATALOGS), /not stored there|already retrieved/);
  const plainHold = structuredClone(sb);
  delete plainHold.scenes[1].characters[0].holds[0].retrieve;
  assert.throws(() => validateStoryboard(plainHold, CATALOGS), /take it out with retrieve/);
  const noReceiver = structuredClone(sb);
  noReceiver.scenes[1].characters[1].holds = [];
  assert.throws(() => validateStoryboard(noReceiver, CATALOGS), /no hold for it/);
  const wrongReceiverItem = structuredClone(sb);
  wrongReceiverItem.scenes[1].characters[1].holds[0] =
    { id: 'coffee', instance: 'key1', at: 0.8, grip: 'handL', fromTransfer: true };
  assert.throws(() => validateStoryboard(wrongReceiverItem, CATALOGS), /transfer/);
});

await ok('round3 C: yield + doorway pass both directions, listen-then-respond', async () => {
  const { prepareScene, jointsAt } = await import('../src/renderer.mjs');
  const { charXAt } = await import('../src/layout.mjs');
  const sb = round3('yield-pass');
  validateStoryboard(sb, CATALOGS);
  const norm = normalizeStoryboard(sb);
  assert.equal(qaStoryboard(norm, { applyFixes: true }).pass, true);
  // passer actually crosses threshold; final order readable both ways
  const [r, l] = norm.scenes;
  assert.ok(charXAt(r.characters[1], 0) < 640 && charXAt(r.characters[1], 0.99) > 760);
  assert.ok(charXAt(l.characters[1], 0) > 440 && charXAt(l.characters[1], 0.99) < 320);
  // listen pose is alive (nod/breath), not frozen
  const prep = prepareScene(norm.scenes[2], 4.4, {});
  const ana = prep.chars[0];
  const heads = [0.1, 0.2, 0.3, 0.4].map(f => jointsAt(prep, ana, f).J.head);
  const spread = Math.max(...heads.map(h => h.y)) - Math.min(...heads.map(h => h.y));
  assert.ok(spread > 2, `listen head movement spread ${spread.toFixed(1)}px`);
  // negatives: no crossing, door opens late, same lane, unreadable order
  const noCross = structuredClone(sb);
  noCross.scenes[0].characters[1].xTo = 560;
  assert.throws(() => validateStoryboard(noCross, CATALOGS), /actually cross/);
  const lateDoor = structuredClone(sb);
  lateDoor.scenes[0].props[0].stateAt = 0.8;
  assert.throws(() => validateStoryboard(lateDoor, CATALOGS), /door/);
  const sameLane = structuredClone(sb);
  sameLane.scenes[0].characters[0].scale = 0.95;
  sameLane.scenes[0].characters[0].y = 0;
  assert.throws(() => validateStoryboard(sameLane, CATALOGS), /depth lane/);
  const wrongDir = structuredClone(sb);
  wrongDir.scenes[0].pass.direction = 'left';
  assert.throws(() => validateStoryboard(wrongDir, CATALOGS), /not leftward|actually cross/);
});

await ok('retrieval cannot use an unregistered instance to bypass the storage ledger', () => {
  const b=round3('store-retrieve-give');
  b.scenes=[b.scenes[1]];
  const scene=b.scenes[0],h=scene.characters[0].holds[0];
  scene.characters.splice(1);
  delete h.transfer;delete h.until;delete h.item;
  Object.assign(h,{id:'key',instance:'fresh'});
  assert.throws(()=>validateStoryboard(b,CATALOGS),/registered item/);
});
await ok('pickup must finish before the release starts', () => {
  const b=round3('pickup');
  b.scenes[0].characters[0].holds[0].releaseDur=.48;
  assert.throws(()=>validateStoryboard(b,CATALOGS),/before release starts/);
});
await ok('opening must finish before retrieval and stay open during the lift', () => {
  for(const props of [{stateAt:.32},{state:'open',stateTo:'closed',stateAt:.39}]){
    const b=round3('store-retrieve-give');
    Object.assign(b.scenes[1].props[0],props);
    assert.throws(()=>validateStoryboard(b,CATALOGS),/fully open/);
  }
});
await ok('tracked contents are visible only as the real item inside the open rim', async()=>{
  const {createCanvas,Path2D}=await import('@napi-rs/canvas');
  const {setPath2D}=await import('../src/library.mjs');
  const {renderFrame,prepareScene}=await import('../src/renderer.mjs');
  setPath2D(Path2D);
  const board=normalizeStoryboard(roundB('store'));
  const pixels=(s,f)=>{
    const c=createCanvas(1080,1920);
    renderFrame(c.getContext('2d'),prepareScene(s,3),board.characters,3*f,getTheme('color'),7);
    return createHash('sha256').update(c.data()).digest('hex');
  };
  for(const s of board.scenes){
    const bin=s.props.find(p=>p.contents);
    assert.equal(bin.contents[0].id,s.characters[0].holds[0].id);
    const empty=structuredClone(s);
    empty.props.find(p=>p.contents).contents=[];
    assert.equal(pixels(s,.35),pixels(empty,.35));
    assert.notEqual(pixels(s,.96),pixels(empty,.96));
    for(const sc of [s,empty]){
      const p=sc.props.find(p=>p.contents);
      p.state='closed';p.stateTo=null;
    }
    assert.equal(pixels(s,.96),pixels(empty,.96));
  }
});

// ---------------------------------------------------------- round 4
const round4 = name => JSON.parse(readFileSync(
  path.join(ROOT, 'samples/round4/storyboard-' + name + '.json'), 'utf8'));
const qaFailures = (sb, id, fps = 30) =>
  qaStoryboard(normalizeStoryboard(sb), { applyFixes: true, fps })
    .checks.find(c => c.id === id).failures;

await ok('round4 A: contact grip precision key/mug/phone, two facings, 24/30fps', async () => {
  const sb = round4('contact');
  validateStoryboard(sb, CATALOGS);
  for (const fps of [24, 30]) {
    const qa = qaStoryboard(normalizeStoryboard(sb), { applyFixes: true, fps });
    assert.equal(qa.pass, true, qa.checks.flatMap(c => c.failures.map(f => f.detail)).join('; '));
    const contact = qa.metrics.filter(m => m.kind === 'contact');
    assert.equal(contact.length, 3);
    for (const m of contact) {
      assert.ok(m.maxContactErrPx <= 15, `${m.identity} contact err ${m.maxContactErrPx}`);
      assert.ok(m.maxHeldErrPx <= 20, `${m.identity} held err ${m.maxHeldErrPx}`);
    }
  }
});

await ok('round4 A negatives: too far, wrong offset, floating, early release, occupied hand', async () => {
  const sb = round4('contact');
  const far = structuredClone(sb);
  far.scenes[0].characters[0].holds[0].pickup.x = 980;
  far.scenes[0].characters[0].holds[0].release.x = 980;
  assert.ok(qaFailures(far, 'contact').some(f => /out of reach|from grip point/.test(f.detail)),
    'far pickup must fail contact');
  const wrongOff = structuredClone(sb);
  wrongOff.scenes[0].characters[0].holds[0].gripOffset = { dx: 10, dy: -80 };
  assert.ok(qaFailures(wrongOff, 'contact').some(f => /gripOffset/.test(f.detail)));
  const floating = structuredClone(sb);
  floating.scenes[0].characters[0].holds[0].pickup.y -= 70;
  assert.ok(qaFailures(floating, 'contact').some(f => /floating|above/.test(f.detail)));
  const early = structuredClone(sb);
  early.scenes[0].characters[0].holds[0].until = 0.45;
  assert.ok(qaFailures(early, 'contact').some(f => /early release/.test(f.detail)) ||
    (() => { try { validateStoryboard(early, CATALOGS); return false; } catch { return true; } })());
  const occupied = structuredClone(sb);
  occupied.scenes[0].characters[0].holds.push(
    { item: 'phone1', at: 0.2, until: 0.8, grip: 'handR', contact: true });
  assert.throws(() => validateStoryboard(occupied, CATALOGS), /hand|occupied|both|conflict/i);
});

await ok('round4 B: pour earns level (can->soil, cup->cup), linkage clamp/decelerate/release', async () => {
  const sb = round4('process');
  validateStoryboard(sb, CATALOGS);
  const qa = qaStoryboard(normalizeStoryboard(sb), { applyFixes: true });
  assert.equal(qa.pass, true, qa.checks.flatMap(c => c.failures.map(f => f.detail)).join('; '));
  const pours = qa.metrics.filter(m => m.kind === 'pour');
  assert.equal(pours.length, 2);
  for (const m of pours) { assert.equal(m.aligned, true); assert.ok(m.endLevel > 0.6); }
  const links = qa.metrics.filter(m => m.kind === 'linkage');
  assert.equal(links.length, 2);
  for (const m of links) {
    assert.ok(m.clampMax > 0.85 && m.clampEnd < 0.15 && m.spinSpeedMid < 4.2);
  }
});

await ok('round4 B negatives: empty source, no tilt, misaligned receiver cannot claim result', async () => {
  const sb = round4('process');
  for (const mutate of [
    b => { b.scenes[0].process.sourceLevel = 0; b.scenes[0].process.endLevel = 0.8; },
    b => { b.scenes[0].process.tilt = 0; b.scenes[0].process.endLevel = 0.8; },
    b => { b.scenes[0].props[1].x = 300; b.scenes[0].props[0].x = 300;
           b.scenes[0].process.endLevel = 0.8; },
  ]) {
    const bad = structuredClone(sb); mutate(bad);
    assert.ok(qaFailures(bad, 'process').some(f => /endLevel|earned/.test(f.detail)),
      'unearned pour result must fail');
  }
});

await ok('round4 C: prop close-up, two-medium handoff, wide cut-back occlusion measured', async () => {
  const sb = round4('camera');
  validateStoryboard(sb, CATALOGS);
  for (const fps of [24, 30]) {
    const qa = qaStoryboard(normalizeStoryboard(sb), { applyFixes: true, fps });
    assert.equal(qa.pass, true, qa.checks.flatMap(c => c.failures.map(f => f.detail)).join('; '));
    const occ = qa.metrics.filter(m => m.kind === 'camera-occlusion');
    assert.equal(occ.length, 3);
    for (const m of occ) assert.ok(m.longestFullOcclusionSec <= 0.3);
  }
  const dup = structuredClone(sb);
  dup.scenes[1].props.push({ id: 'key', instance: 'key2', x: 200, y: 700, scale: 0.5 });
  assert.ok(qaFailures(dup, 'camera-occlusion').some(f => /second "key"/.test(f.detail)));
  const covered = structuredClone(sb);
  covered.scenes[1].props.push({ id: 'door', instance: 'doorX', x: 540, y: 1120, scale: 2.2, behind: false });
  assert.ok(qaFailures(covered, 'camera-occlusion').length > 0,
    'front door covering handoff prop must fail');
});


console.log(`\n${passed} tests passed`);
