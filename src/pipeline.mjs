// Auto-storyboard pipeline: topic/script -> local Ollama (Qwen3) ->
// storyboard JSON -> validate -> repair loop -> render -> QA -> run log.
//
// Zero paid API: Ollama + Kokoro TTS + ffmpeg all run locally. Live LLM
// inference is Mac-only (this VM cannot run qwen3:8b, RAM); on the VM use
// mockStoryboard or an injected fetchImpl to exercise everything else.
//
// Evidence discipline: every LLM attempt is preserved verbatim in the run
// directory (attempt-N.raw.txt / .json / .errors.txt). The storyboard is
// NEVER hand-edited in the auto path — repairs come from the model, or
// the run fails with the attempts on disk.

import { mkdir, readFile, writeFile, copyFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildPrompt } from './providers.mjs';
import { ollamaChat, DEFAULT_OLLAMA_HOST, DEFAULT_OLLAMA_MODEL } from './ollama.mjs';
import { validateStoryboard, normalizeStoryboard } from './storyboard.mjs';
import * as library from './library.mjs';
import { getTheme } from './theme.mjs';
import { canvasMeasures } from './measure.mjs';

export const ENGINE_VERSION = '3.0.1-frozen';

const sha256 = (data) => createHash('sha256').update(data).digest('hex');

// Git SHA of the engine checkout, for run provenance. Falls back to
// STICKFRAME_GIT_SHA (set by packaging) or an explicit unknown marker —
// never a fabricated SHA.
export function gitSha() {
  return new Promise((resolve) => {
    if (process.env.STICKFRAME_GIT_SHA) return resolve(process.env.STICKFRAME_GIT_SHA);
    execFile('git', ['rev-parse', 'HEAD'], { cwd: PROJECT_ROOT }, (e, stdout) => {
      resolve(e ? 'unknown (not a git checkout)' : stdout.trim());
    });
  });
}

const PROJECT_ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
export const CATALOGS = {
  backgrounds: library.BACKGROUNDS,
  props: library.PROPS,
  diagrams: library.DIAGRAMS,
};

export function slugify(text, maxLen = 40) {
  const slug = String(text ?? '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
    .slice(0, maxLen).replace(/-+$/, '');
  return slug || 'storyboard';
}

function timestampSlug(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

// Defensive JSON extraction: strip markdown fences, then fall back to the
// outermost {...} span. Throws with a repair-friendly message.
export function parseStoryboardJson(raw) {
  if (typeof raw !== 'string') throw new Error('LLM reply was not text');
  let text = raw.trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();
  try {
    return JSON.parse(text);
  } catch (firstErr) {
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try { return JSON.parse(text.slice(start, end + 1)); } catch { /* fall through */ }
    }
    throw new Error(`reply is not valid JSON (${firstErr.message}). Return ONLY the storyboard JSON object, no markdown fences, no commentary.`);
  }
}

// Validation errors for the repair loop. NEVER returns [] on a throw:
// non-standard model output (scenes as object, props as string, ...)
// must enter repair, not be misjudged valid.
export function validationErrors(storyboard) {
  try {
    validateStoryboard(storyboard, CATALOGS);
    return [];
  } catch (e) {
    const lines = String(e?.message ?? e).split('\n')
      .filter((l) => l.startsWith('- ')).map((l) => l.slice(2));
    return lines.length ? lines
      : [`storyboard failed validation: ${e?.message ?? e}. Return a storyboard JSON object with "version": 1 and "scenes" as an array of scene objects.`];
  }
}

const MOCK_NOTE = 'mock storyboard (no LLM run): VM RAM insufficient for qwen3:8b; ' +
  'live LLM verified on Mac only — not yet run on Mac hardware';

/**
 * @param {object} opts
 * @param {string} [opts.topic]   invent narration + storyboard from a topic
 * @param {string} [opts.script]  storyboard an existing narration script
 * @param {string} [opts.style='color'] color|bw|modern|whiteboard
 * @param {string} [opts.outPath] MP4 output (default: <runDir>/video.mp4)
 * @param {string} [opts.runsDir='runs'] parent dir for timestamped run dirs
 * @param {string} [opts.model='qwen3:8b'] Ollama model
 * @param {string} [opts.host='http://localhost:11434'] Ollama host
 * @param {number} [opts.maxRepairs=3] repair rounds after the first attempt
 * @param {Function} [opts.fetchImpl] injectable fetch (tests / mock Ollama)
 * @param {object|string} [opts.mockStoryboard] storyboard object or JSON file
 *        path; skips the LLM entirely (stage marked mock) — for VM testing
 * @param {boolean} [opts.render=true] false = storyboard + QA + log only
 * @param {Function} [opts.generateVideoImpl] injectable renderer (tests)
 * @param {string} [opts.workDir] TTS cache dir (default: samples/.work,
 *        the shared cache the sample renders use, so re-renders hit it)
 * @param {Function} [opts.log=console.log]
 * @param {boolean} [opts.acceptance=false] formal acceptance mode: QA
 *        failure OR skipped QA fails the run (throw after artifacts +
 *        run log are written; CLI exits non-zero). All artifacts kept.
 * @returns {Promise<{outPath, runDir, storyboard, attempts, qa, runLog, stats}>}
 */
export async function autoGenerate({
  topic, script, style = 'color', outPath, runsDir = 'runs',
  model = DEFAULT_OLLAMA_MODEL, host = DEFAULT_OLLAMA_HOST,
  maxRepairs = 3, fetchImpl, mockStoryboard, render = true,
  generateVideoImpl, workDir, log = console.log, acceptance = false,
} = {}) {
  if (!topic && !script && !mockStoryboard)
    throw new Error('autoGenerate needs a topic, a script, or mockStoryboard');
  if (!Number.isInteger(maxRepairs) || maxRepairs < 0)
    throw new Error(`maxRepairs must be a non-negative integer, got ${maxRepairs}`);
  const mode = script ? 'script' : 'topic';
  const startedAt = new Date();
  const tStart = Date.now();

  // ---- run directory -----------------------------------------------------
  let mockRaw = null, mockObj = null;
  if (mockStoryboard !== undefined && mockStoryboard !== null) {
    if (typeof mockStoryboard === 'string') {
      mockRaw = await readFile(mockStoryboard, 'utf8');
    } else {
      mockObj = mockStoryboard;
      mockRaw = JSON.stringify(mockStoryboard, null, 2);
    }
  }
  const slugSource = topic ?? script ?? mockObj?.title ??
    (typeof mockStoryboard === 'string' ? path.basename(mockStoryboard, '.json') : 'mock-storyboard');
  await mkdir(runsDir, { recursive: true });
  let runDir = path.join(runsDir, `${timestampSlug(startedAt)}-${slugify(slugSource)}`);
  for (let n = 2; ; n++) {
    try { await mkdir(runDir); break; }
    catch (e) {
      if (e.code !== 'EEXIST') throw e;
      runDir = path.join(runsDir, `${timestampSlug(startedAt)}-${slugify(slugSource)}-${n}`);
    }
  }
  const finalOutPath = outPath ? path.resolve(outPath) : path.join(path.resolve(runDir), 'video.mp4');
  log(`[run] ${runDir}`);

  const attemptDetails = [];
  let attempts = 0;
  let llmMs = 0;
  let storyboard = null;
  let stats = null;
  let qa = null;
  let qaMs = 0;
  let runError = null;
  let promptDigest = null;
  let modelVersion = mockStoryboard ? 'mock (no LLM)' : model;
  let videoSha256 = null;
  let measureSource = null;
  const engineGitSha = await gitSha();

  const writeRunLog = async () => {
    const stages = stats?.stages ?? {};
    const runLog = {
      engine: 'stickframe',
      engineVersion: ENGINE_VERSION,
      gitSha: engineGitSha,
      acceptance,
      promptSha256: promptDigest,
      modelVersion,
      topic: topic ?? script ?? mockObj?.title ?? slugSource,
      mode: mockStoryboard ? 'mock' : mode,
      style,
      startedAt: startedAt.toISOString(),
      finishedAt: new Date().toISOString(),
      runDir: path.resolve(runDir),
      stages: {
        llm: {
          ms: Math.round(llmMs),
          attempts,
          model, host,
          mock: Boolean(mockStoryboard),
          note: mockStoryboard ? MOCK_NOTE : 'local Ollama, zero paid API',
        },
        tts: {
          ms: stages.ttsMs ?? stats?.tts?.ms ?? 0,
          cachedScenes: stats?.ttsCachedScenes ?? stats?.tts?.cachedScenes ?? 0,
        },
        // render = accumulated frame-render time; encode = ffmpeg-bound
        // remainder of the render loop (see export.mjs approximation note)
        render: { ms: stages.frameRenderMs ?? stats?.renderMs ?? 0 },
        encode: { ms: stages.encodeMs ?? 0 },
        qa: {
          ms: Math.round(qaMs),
          pass: qa?.pass ?? null,
          measure: measureSource,
          ...(qa?.skipped ? { skipped: qa.skipped } : {}),
          ...(qa?.summary ? { summary: qa.summary } : {}),
        },
      },
      attemptDetails,
      cost: { apiUsd: 0, note: 'zero paid API: local Ollama + Kokoro + ffmpeg' },
      output: render && stats
        ? {
            path: finalOutPath,
            durationSec: stats.totalDurationSec ?? null,
            frames: stats.frames ?? null,
            storyboardPath: path.join(path.resolve(runDir), 'storyboard-final.json'),
            runVideoPath: path.join(path.resolve(runDir), 'video.mp4'),
            videoSha256,
          }
        : { path: null, durationSec: null, frames: null, note: runError ? 'run failed before output' : 'render skipped (render:false)' },
      totalMs: Date.now() - tStart,
      ...(runError ? { error: runError.message } : {}),
    };
    await writeFile(path.join(runDir, 'run-log.json'), JSON.stringify(runLog, null, 2) + '\n');
    return runLog;
  };

  try {
    // ---- stage 1: storyboard (LLM + repair loop, or mock) ----------------
    if (mockStoryboard) {
      attempts = 1;
      log(`[llm] mock storyboard — LLM skipped (${MOCK_NOTE})`);
      await writeFile(path.join(runDir, 'attempt-1.raw.txt'), mockRaw);
      let parsed = mockObj;
      if (!parsed) {
        try { parsed = parseStoryboardJson(mockRaw); }
        catch (e) {
          await writeFile(path.join(runDir, 'attempt-1.errors.txt'), e.message + '\n');
          throw new Error(`mock storyboard is not valid JSON: ${e.message} (see ${runDir}/attempt-1.errors.txt)`);
        }
      }
      mockObj = parsed;
      await writeFile(path.join(runDir, 'attempt-1.json'), JSON.stringify(parsed, null, 2) + '\n');
      const errs = validationErrors(parsed);
      attemptDetails.push({ attempt: 1, mock: true, valid: errs.length === 0, errors: errs });
      if (errs.length) {
        await writeFile(path.join(runDir, 'attempt-1.errors.txt'), errs.map((e) => `- ${e}`).join('\n') + '\n');
        throw new Error(`mock storyboard failed validation:\n- ${errs.join('\n- ')}\n(see ${runDir}/attempt-1.errors.txt)`);
      }
      storyboard = parsed;
      promptDigest = sha256(mockRaw);
      log('[validate] mock storyboard valid');
    } else {
      const prompt = await buildPrompt(topic ?? script, mode);
      promptDigest = sha256(prompt);
      await writeFile(path.join(runDir, 'prompt.txt'), prompt);
      const messages = [{ role: 'user', content: prompt }];
      let lastErrors = [];
      for (let attempt = 1; attempt <= maxRepairs + 1; attempt++) {
        attempts = attempt;
        log(`[llm] attempt ${attempt}${attempt > 1 ? ` (repair ${attempt - 1}/${maxRepairs})` : ''}: ${model} @ ${host}`);
        const reply = await ollamaChat({ host, model, messages, fetchImpl });
        if (reply.model) modelVersion = reply.model;
        llmMs += reply.durationMs;
        await writeFile(path.join(runDir, `attempt-${attempt}.raw.txt`), reply.content);
        let parsed = null;
        let errs;
        try {
          parsed = parseStoryboardJson(reply.content);
          await writeFile(path.join(runDir, `attempt-${attempt}.json`), JSON.stringify(parsed, null, 2) + '\n');
          errs = validationErrors(parsed);
        } catch (e) {
          errs = [e.message];
        }
        attemptDetails.push({
          attempt, valid: errs.length === 0, errors: errs,
          llmMs: reply.durationMs, evalCount: reply.evalCount,
        });
        if (errs.length === 0) {
          storyboard = parsed;
          log(`[validate] attempt ${attempt} valid (${(reply.durationMs / 1000).toFixed(1)}s LLM)`);
          break;
        }
        lastErrors = errs;
        await writeFile(path.join(runDir, `attempt-${attempt}.errors.txt`),
          errs.map((e) => `- ${e}`).join('\n') + '\n');
        log(`[validate] attempt ${attempt} invalid (${errs.length} error${errs.length === 1 ? '' : 's'}): ${errs[0]}`);
        if (attempt > maxRepairs) break;
        messages.push({ role: 'assistant', content: reply.content });
        messages.push({
          role: 'user',
          content: 'Your previous storyboard was invalid. Fix every error below, ' +
            'keep the narration and staging otherwise, and never invent statistics.\n' +
            `Validation errors:\n${errs.map((e) => `- ${e}`).join('\n')}\n` +
            'Return corrected JSON only',
        });
      }
      if (!storyboard)
        throw new Error(
          `storyboard still invalid after ${attempts} attempt(s) (${maxRepairs} repair(s)). ` +
          `Last errors:\n- ${lastErrors.join('\n- ')}\nAttempts preserved in ${runDir} — no hand-editing in the auto path.`);
    }
    await writeFile(path.join(runDir, 'storyboard-final.json'),
      JSON.stringify(storyboard, null, 2) + '\n');

    // ---- stage 2: render (TTS + frames + encode) -------------------------
    if (render) {
      const generateVideo = generateVideoImpl ??
        (await import('./export.mjs')).generateVideo;
      log(`[render] style=${style} -> ${finalOutPath}`);
      stats = await generateVideo({
        storyboard, style, outPath: finalOutPath,
        workDir: workDir ?? path.join(PROJECT_ROOT, 'samples', '.work'),
        log: (m) => log(`[render]${m}`),
      });
      const st = stats.stages ?? {};
      log(`[tts] ${(st.ttsMs ?? stats.tts?.ms ?? 0)}ms (${stats.ttsCachedScenes ?? stats.tts?.cachedScenes ?? 0} scene(s) cached)`);
      log(`[render] frame-render ${st.frameRenderMs ?? stats.renderMs ?? 0}ms + encode ${st.encodeMs ?? 0}ms`);
      // Physical copy into the run dir (never a symlink: the --out file
      // may be overwritten by a later run, which would silently change
      // this run's evidence). Hash the copy for the run log.
      const runVideoPath = path.join(runDir, 'video.mp4');
      if (path.resolve(runVideoPath) !== finalOutPath) {
        await copyFile(finalOutPath, runVideoPath);
      }
      videoSha256 = sha256(await readFile(runVideoPath));
    } else {
      log('[render] skipped (render:false)');
    }

    // ---- stage 3: QA (src/qa.mjs, owned by another agent) ----------------
    const tQa0 = Date.now();
    try {
      const qaMod = await import('./qa.mjs');
      if (typeof qaMod.qaStoryboard !== 'function')
        throw new Error('qa.mjs present but exports no qaStoryboard function');
      const sceneDurs = stats?.sceneDurations ??
        storyboard.scenes.map((sc) => sc.narration.split(/\s+/).filter(Boolean).length / 2.5);
      // applyFixes:true = QA verifies the frames that actually render
      // (renderer + QA share layout.mjs composition corrections);
      // false would measure raw storyboard staging instead.
      const measures = await canvasMeasures(getTheme(style));
      measureSource = measures.source;
      qa = await qaMod.qaStoryboard(normalizeStoryboard(storyboard), {
        sceneDurs, sceneCues: stats?.sceneCues, fps: stats?.fps, applyFixes: true,
        measure: measures.measure, captionMeasure: measures.captionMeasure,
      });
      log(`[qa] pass=${qa.pass}${qa.summary ? ` — ${qa.summary}` : ''}`);
    } catch (e) {
      const missing = e?.code === 'ERR_MODULE_NOT_FOUND' && /qa\.mjs/.test(e.message);
      qa = { pass: null, skipped: missing ? 'qa.mjs not present' : `qa unavailable: ${e.message}` };
      log(`[qa] skipped: ${qa.skipped}`);
    }
    qaMs = Date.now() - tQa0;
    await writeFile(path.join(runDir, 'qa-report.json'), JSON.stringify(qa, null, 2) + '\n');
    if (acceptance && qa.pass !== true) {
      throw new Error(
        `ACCEPTANCE FAILED: QA ${qa.skipped ? `skipped (${qa.skipped})` : 'failed'} — ` +
        `in acceptance mode QA failure or skipped QA is a failed run. ` +
        `All artifacts preserved in ${runDir} (attempts, storyboard-final.json, ` +
        `video.mp4 copy, qa-report.json, run-log.json).`);
    }
  } catch (e) {
    runError = e;
    // Keep a qa-report placeholder so the run dir shape is stable —
    // but never overwrite a real QA report (acceptance failure keeps
    // the actual failing report as evidence).
    if (!qa) {
      try {
        await writeFile(path.join(runDir, 'qa-report.json'),
          JSON.stringify({ pass: null, skipped: `run failed before QA: ${e.message}` }, null, 2) + '\n');
      } catch { /* run dir write already failing; surface original error */ }
    }
    await writeRunLog();
    throw e;
  }

  const runLog = await writeRunLog();
  log(`[done] ${render ? finalOutPath : '(no video)'} | attempts=${attempts} qa=${qa?.pass ?? 'skipped'} ` +
    `total=${(runLog.totalMs / 1000).toFixed(1)}s apiCost=$0 | run log: ${path.join(runDir, 'run-log.json')}`);
  return { outPath: render ? finalOutPath : null, runDir, storyboard, attempts, qa, runLog, stats };
}
