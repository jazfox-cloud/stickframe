// Local, offline English text-to-speech for the stickman prototype.
//
// Engine: Kokoro-82M (ONNX, fp16) via the `kokoro-js` npm package, running
// on CPU through Transformers.js / ONNX Runtime. No paid API, no API key.
// The first initTTS() downloads the model weights (~156 MB) from Hugging
// Face into assets/models/ inside this project; every later run loads from
// that cache and needs no network (set TTS_OFFLINE=1 to forbid downloads).
//
// dtype choice, measured on this VM (1.5 shared CPUs) for a 6.8 s sentence:
//   fp16: 156 MB weights, ~8.2 s synth, ~0.68 GB peak RSS  <- default
//   q8:    89 MB weights, ~13-15 s synth, ~0.53 GB peak RSS
//   fp32: 311 MB weights, ~9.2 s synth, ~0.82 GB peak RSS
// fp16 matches fp32 duration/quality closely and is fastest here; q8 is
// the fallback if RAM is tighter (initTTS({ dtype: 'q8' }) or TTS_DTYPE=q8,
// before the first load).
//
// Voice: af_heart (American English female) — the highest-graded voice in
// the Kokoro voice list (overall grade A; the next best English voices are
// af_bella A- and bf_emma B-, the best male voice am_michael is C+).
//
// Timestamps: kokoro-js does NOT expose word or phoneme timings.
// generate() returns only a RawAudio waveform, and stream() yields
// { text, phonemes, audio } per sentence chunk with no timing fields.
// The pipeline must therefore time subtitles proportionally (e.g. by word
// count / character count) against the measured durationSec returned here.
//
// Usage:
//   import { initTTS, synthesize } from './tts.mjs';
//   await initTTS();                                   // load once
//   const info = await synthesize('Hello world.', 'out.wav');
//   // info: { durationSec, sampleRate, engine, voice, synthMs, ... }
//
// CLI:
//   node src/tts.mjs "Some English sentence." /tmp/out.wav

import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { KokoroTTS } from 'kokoro-js';
import { env as transformersEnv } from '@huggingface/transformers';

export const TTS_MODEL_ID = 'onnx-community/Kokoro-82M-v1.0-ONNX';
export const TTS_DTYPE = process.env.TTS_DTYPE || 'fp16';
export const TTS_ENGINE = `kokoro-js (Kokoro-82M ONNX ${TTS_DTYPE}, cpu)`;
export const TTS_VOICE = 'af_heart';

const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// Model weights live inside the project so later runs are offline + fast.
export const TTS_CACHE_DIR = path.join(PROJECT_ROOT, 'assets', 'models');

const VALID_DTYPES = ['fp32', 'fp16', 'q8', 'q4', 'q4f16'];
let dtype = TTS_DTYPE;
const DEVICE = 'cpu'; // native ONNX Runtime in Node (not wasm/webgpu).

// Kokoro accepts at most ~510 phoneme tokens per forward pass and
// kokoro-js silently truncates longer input (tokenizer truncation: true).
// A scene is one or two sentences, far below that, but chunk defensively
// at sentence boundaries so long text is never silently cut off.
// ~280 chars is comfortably under the token limit.
const MAX_CHUNK_CHARS = 280;
const CHUNK_GAP_SEC = 0.15; // silence inserted between chunks only

let ttsPromise = null; // singleton load promise (idempotent init)
let loadInfo = null;
let defaultVoice = TTS_VOICE;

/**
 * Load the model once. Safe to call repeatedly / concurrently.
 * @param {{voice?: string, dtype?: string, progress?: boolean}} [opts]
 *   voice: default voice for synthesize() (default 'af_heart').
 *   dtype: model precision, only honored on the first load
 *     (default 'fp16', or $TTS_DTYPE; 'q8' uses less RAM/disk).
 *   progress: log model download/load progress to stderr.
 * @returns {Promise<{engine: string, voice: string, model: string,
 *   dtype: string, device: string, cacheDir: string, loadMs: number}>}
 */
export async function initTTS(opts = {}) {
  if (opts.voice) defaultVoice = opts.voice;
  if (opts.dtype && !ttsPromise) dtype = opts.dtype;
  if (!VALID_DTYPES.includes(dtype)) {
    throw new Error(`initTTS: invalid dtype "${dtype}" (expected ${VALID_DTYPES.join('|')})`);
  }
  if (!ttsPromise) {
    ttsPromise = (async () => {
      const t0 = performance.now();
      await mkdir(TTS_CACHE_DIR, { recursive: true });
      // Point Transformers.js at the in-project cache before loading.
      // First run downloads from Hugging Face; later runs hit this cache.
      transformersEnv.cacheDir = TTS_CACHE_DIR;
      transformersEnv.useFSCache = true;
      transformersEnv.allowRemoteModels = process.env.TTS_OFFLINE !== '1';

      let lastPct = -1;
      const progress_callback = opts.progress
        ? (p) => {
            if (p.status === 'progress' && p.total) {
              const pct = Math.floor((100 * p.loaded) / p.total);
              if (pct !== lastPct) {
                lastPct = pct;
                process.stderr.write(`\r[tts] loading ${p.file}: ${pct}%`);
              }
            } else if (p.status === 'done') {
              process.stderr.write(`\n[tts] loaded ${p.file}\n`);
            } else if (p.status === 'ready') {
              process.stderr.write('[tts] model ready\n');
            }
          }
        : null;

      const tts = await KokoroTTS.from_pretrained(TTS_MODEL_ID, {
        dtype,
        device: DEVICE,
        progress_callback,
      });
      loadInfo = {
        engine: `kokoro-js (Kokoro-82M ONNX ${dtype}, cpu)`,
        voice: defaultVoice,
        model: TTS_MODEL_ID,
        dtype,
        device: DEVICE,
        cacheDir: TTS_CACHE_DIR,
        loadMs: Math.round(performance.now() - t0),
      };
      return tts;
    })();
    // Allow a retry if loading failed (e.g. network down on first run).
    ttsPromise.catch(() => {
      ttsPromise = null;
      loadInfo = null;
    });
  }
  await ttsPromise;
  return { ...loadInfo, voice: defaultVoice };
}

/** Split text into chunks that each fit one Kokoro forward pass. */
function chunkText(text) {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= MAX_CHUNK_CHARS) return [clean];

  // Sentence-ish pieces, keeping terminal punctuation.
  const sentences = clean.match(/[^.!?…]+[.!?…]+["')\]]*\s*|[^.!?…]+$/g) ?? [clean];
  const chunks = [];
  let current = '';
  const push = () => {
    if (current.trim()) chunks.push(current.trim());
    current = '';
  };
  for (const sentence of sentences) {
    const s = sentence.trim();
    if (!s) continue;
    if (s.length > MAX_CHUNK_CHARS) {
      // One very long sentence: pack by words.
      push();
      let part = '';
      for (const word of s.split(' ')) {
        if (part && part.length + 1 + word.length > MAX_CHUNK_CHARS) {
          chunks.push(part);
          part = word;
        } else {
          part = part ? `${part} ${word}` : word;
        }
      }
      if (part) chunks.push(part);
    } else if (current && current.length + 1 + s.length > MAX_CHUNK_CHARS) {
      push();
      current = s;
    } else {
      current = current ? `${current} ${s}` : s;
    }
  }
  push();
  return chunks.length ? chunks : [clean];
}

/** Encode mono Float32 samples as a 16-bit PCM WAV buffer. */
function encodeWav(samples, sampleRate) {
  const dataBytes = samples.length * 2;
  const buf = Buffer.alloc(44 + dataBytes);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + dataBytes, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16); // fmt chunk size
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(1, 22); // mono
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28); // byte rate
  buf.writeUInt16LE(2, 32); // block align
  buf.writeUInt16LE(16, 34); // bits per sample
  buf.write('data', 36);
  buf.writeUInt32LE(dataBytes, 40);
  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    buf.writeInt16LE(Math.round(clamped * 32767), 44 + i * 2);
  }
  return buf;
}

/**
 * Synthesize one scene's narration to a WAV file (24 kHz mono 16-bit PCM).
 * Loads the model first if initTTS() has not been called; synthMs measures
 * synthesis only, not model load.
 * @param {string} text English text (a sentence or two per scene).
 * @param {string} outWavPath Destination .wav path (parent dirs created).
 * @param {{voice?: string, speed?: number}} [opts]
 * @returns {Promise<{durationSec: number, sampleRate: number,
 *   engine: string, voice: string, synthMs: number,
 *   samples: number, chunks: number, peak: number, outWavPath: string}>}
 *   durationSec is measured from the actual audio (samples / sampleRate).
 */
export async function synthesize(text, outWavPath, opts = {}) {
  if (typeof text !== 'string' || !text.trim()) {
    throw new Error('synthesize: text must be a non-empty string');
  }
  if (!outWavPath) throw new Error('synthesize: outWavPath is required');

  await initTTS(); // no-op after the first load
  const model = await ttsPromise;
  const voice = opts.voice ?? defaultVoice;
  const speed = opts.speed ?? 1;

  const t0 = performance.now();
  const chunks = chunkText(text);
  const parts = [];
  let sampleRate = 24000;
  const gen = async (chunk, rate = speed) => {
    const audio = await model.generate(chunk, { voice, speed: rate });
    sampleRate = audio.sampling_rate;
    let pk = 0;
    for (let i = 0; i < audio.audio.length; i++) {
      const v = audio.audio[i];
      if (!Number.isFinite(v)) { audio.audio[i] = 0; continue; }
      pk = Math.max(pk, Math.abs(v));
    }
    return { samples: audio.audio, peak: pk };
  };
  for (const chunk of chunks) {
    // On CPU fp16 a specific phoneme duration can yield all zeros or
    // NaNs. Retry locally once with identical words before splitting.
    let result = await gen(chunk);
    if (result.peak < 0.001 && speed === 1) {
      console.warn('[tts] silent output, retrying locally at 1.02x');
      result = await gen(chunk, 1.02);
    }
    let { samples: part, peak: partPeak } = result;
    if (!(partPeak >= 0.001)) {
      // Kokoro occasionally returns silence for particular phoneme
      // sequences in longer clauses. Generic recovery: split the clause
      // at commas/semicolons and synthesize the pieces separately.
      const pieces = chunk.split(/(?<=[,;:])\s+/).map((s) => s.trim()).filter(Boolean);
      if (pieces.length > 1) {
        const sub = [];
        for (const piece of pieces) {
          const r = await gen(piece.endsWith('.') || piece.endsWith(',') ? piece : piece + '.');
          if (r.peak < 0.001) throw new Error('synthesize: model produced silent clause');
          if (sub.length) sub.push(new Float32Array(Math.round(0.12 * sampleRate)));
          sub.push(r.samples);
        }
        const len = sub.reduce((n, p) => n + p.length, 0);
        part = new Float32Array(len);
        let o = 0;
        for (const p of sub) { part.set(p, o); o += p.length; }
      }
    }
    if (parts.length) {
      parts.push(new Float32Array(Math.round(CHUNK_GAP_SEC * sampleRate)));
    }
    if (!part.some(v => Math.abs(v) >= 0.001)) throw new Error('synthesize: model produced silent audio');
    parts.push(part);
  }

  const totalSamples = parts.reduce((n, p) => n + p.length, 0);
  if (totalSamples === 0) throw new Error('synthesize: model produced no audio');
  const samples = new Float32Array(totalSamples);
  let offset = 0;
  let peak = 0;
  for (const part of parts) {
    samples.set(part, offset);
    offset += part.length;
    for (let i = 0; i < part.length; i++) {
      const a = Math.abs(part[i]);
      if (a > peak) peak = a;
    }
  }
  if (peak < 0.001) throw new Error('synthesize: model produced silent audio');

  const absOut = path.resolve(outWavPath);
  await mkdir(path.dirname(absOut), { recursive: true });
  await writeFile(absOut, encodeWav(samples, sampleRate));

  return {
    durationSec: totalSamples / sampleRate,
    sampleRate,
    engine: loadInfo.engine,
    voice,
    synthMs: Math.round(performance.now() - t0),
    samples: totalSamples,
    chunks: chunks.length,
    peak: Math.round(peak * 10000) / 10000,
    outWavPath: absOut,
  };
}

// CLI: node src/tts.mjs "Some English sentence." /tmp/out.wav
const isMain =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) {
  const [text, outWavPath] = process.argv.slice(2);
  if (!text || !outWavPath) {
    console.error('Usage: node src/tts.mjs "Some English sentence." /tmp/out.wav');
    process.exit(2);
  }
  try {
    const info = await initTTS({ progress: true });
    const result = await synthesize(text, outWavPath);
    console.log(
      JSON.stringify(
        {
          ...result,
          loadMs: info.loadMs,
          cacheDir: info.cacheDir,
          // maxRSS is KiB on Linux.
          peakRssMB: Math.round(process.resourceUsage().maxRSS / 1024),
        },
        null,
        2,
      ),
    );
  } catch (err) {
    console.error(`[tts] failed: ${err?.stack ?? err}`);
    process.exit(1);
  }
}
