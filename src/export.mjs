// Export pipeline: storyboard -> TTS per scene -> timeline from real audio
// durations -> deterministic frames piped to ffmpeg -> MP4 (1080x1920).

import { createCanvas, Path2D } from '@napi-rs/canvas';
import { spawn } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { W, H } from './drawutil.mjs';
import { getTheme } from './theme.mjs';
import { validateStoryboard, normalizeStoryboard } from './storyboard.mjs';
import { prepareScene, renderFrame } from './renderer.mjs';
import { buildCues } from './subtitles.mjs';
import { registerFonts } from './fonts.mjs';
import * as library from './library.mjs';
import { setPath2D } from './library.mjs';
setPath2D(Path2D); // Node has no global Path2D; browsers provide it natively
import { initTTS, synthesize } from './tts.mjs';
import { deriveSfxEvents, mixSfx } from './sfx.mjs';

export const CATALOGS = {
  backgrounds: library.BACKGROUNDS,
  props: library.PROPS,
  diagrams: library.DIAGRAMS,
};

const SCENE_GAP = 0.32;   // silence after each scene's narration
const TAIL = 0.45;        // extra hold on final scene

// ---- minimal WAV PCM handling (16-bit PCM / float32, mono or stereo) ----
function parseWav(buf) {
  if (buf.toString('ascii', 0, 4) !== 'RIFF') throw new Error('not a WAV file');
  let off = 12, fmt = null, data = null;
  while (off + 8 <= buf.length) {
    const id = buf.toString('ascii', off, off + 4);
    const size = buf.readUInt32LE(off + 4);
    if (id === 'fmt ') {
      fmt = {
        format: buf.readUInt16LE(off + 8),
        channels: buf.readUInt16LE(off + 10),
        sampleRate: buf.readUInt32LE(off + 12),
        bits: buf.readUInt16LE(off + 22),
      };
    } else if (id === 'data') {
      data = buf.subarray(off + 8, off + 8 + size);
    }
    off += 8 + size + (size % 2);
  }
  if (!fmt || !data) throw new Error('WAV missing fmt/data chunk');
  // decode to mono float32
  let samples;
  if (fmt.format === 3 && fmt.bits === 32) {
    const n = Math.floor(data.length / 4 / fmt.channels);
    samples = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      let v = 0;
      for (let c = 0; c < fmt.channels; c++) v += data.readFloatLE((i * fmt.channels + c) * 4);
      samples[i] = v / fmt.channels;
    }
  } else if (fmt.format === 1 && fmt.bits === 16) {
    const n = Math.floor(data.length / 2 / fmt.channels);
    samples = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      let v = 0;
      for (let c = 0; c < fmt.channels; c++) v += data.readInt16LE((i * fmt.channels + c) * 2) / 32768;
      samples[i] = v / fmt.channels;
    }
  } else {
    throw new Error(`unsupported WAV format ${fmt.format}/${fmt.bits}bit`);
  }
  return { sampleRate: fmt.sampleRate, samples };
}

// Kokoro wavs carry ~0.3-0.5s of head/tail silence; trim to keep pacing
// tight (keep small pads so words don't clip).
function trimSilence(samples, sampleRate, threshold = 0.012) {
  let start = 0, end = samples.length;
  while (start < end && Math.abs(samples[start]) < threshold) start++;
  while (end > start && Math.abs(samples[end - 1]) < threshold) end--;
  const padHead = Math.floor(0.05 * sampleRate), padTail = Math.floor(0.07 * sampleRate);
  const body = samples.subarray(Math.max(0, start - padHead), Math.min(samples.length, end + padTail));
  // compress long internal pauses (sentence gaps, clause-split joins)
  // to keep pacing tight: runs >0.38s of near-silence shrink to 0.22s
  const maxRun = Math.floor(0.38 * sampleRate), keepRun = Math.floor(0.22 * sampleRate);
  const out = [];
  let run = 0;
  for (let i = 0; i < body.length; i++) {
    if (Math.abs(body[i]) < threshold) {
      run++;
      if (run > maxRun && run > keepRun && i + 1 < body.length && Math.abs(body[i + 1]) < threshold) continue;
    } else run = 0;
    out.push(body[i]);
  }
  return Float32Array.from(out);
}

function writeWav16(file, sampleRate, samples) {
  const dataLen = samples.length * 2;
  const buf = Buffer.alloc(44 + dataLen);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + dataLen, 4); buf.write('WAVE', 8);
  buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22); buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(dataLen, 40);
  for (let i = 0; i < samples.length; i++) {
    buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, samples[i])) * 32767), 44 + i * 2);
  }
  return writeFile(file, buf);
}

// ---------------------------------------------------------------- pipeline
export async function generateVideo({ storyboard, style = 'color', outPath, fps = 30, workDir, log = console.log }) {
  const tStart = Date.now();
  registerFonts();
  const theme = getTheme(style);
  validateStoryboard(storyboard, CATALOGS);
  const sb = normalizeStoryboard(storyboard);
  await mkdir(workDir, { recursive: true });
  await mkdir(path.dirname(path.resolve(outPath)), { recursive: true });

  // 1) TTS per scene (cached by text hash so re-renders in other styles are fast)
  const ttsInfo = await initTTS();
  const tTts0 = Date.now();
  const sceneAudio = [];
  for (let i = 0; i < sb.scenes.length; i++) {
    const text = sb.scenes[i].narration;
    const hash = crypto.createHash('sha1').update(ttsInfo.engine + ttsInfo.voice + text).digest('hex').slice(0, 16);
    const wavPath = path.join(workDir, `scene-${hash}.wav`);
    let synthMs = 0, cached = false;
    if (existsSync(wavPath)) {
      cached = true;
    } else {
      const r = await synthesize(text, wavPath);
      synthMs = r.synthMs;
    }
    const parsedWav = parseWav(await readFile(wavPath));
    const trimmed = trimSilence(parsedWav.samples, parsedWav.sampleRate);
    const durationSec = trimmed.length / parsedWav.sampleRate;
    sceneAudio.push({ wavPath, durationSec, synthMs, cached, sampleRate: parsedWav.sampleRate, samples: trimmed });
    log(`  scene ${i + 1}/${sb.scenes.length}: narration ${durationSec.toFixed(2)}s${cached ? ' (tts cached)' : ` (tts ${synthMs}ms)`}`);
  }
  const ttsMs = Date.now() - tTts0;

  // 2) timeline: scene duration = narration + gap; combined audio track
  const sceneDurs = sceneAudio.map((a, i) => a.durationSec + (i === sb.scenes.length - 1 ? TAIL : SCENE_GAP));
  const totalDur = sceneDurs.reduce((a, b) => a + b, 0);
  const parsed = sceneAudio;
  const sampleRate = parsed[0].sampleRate;
  const totalSamples = Math.ceil(totalDur * sampleRate);
  const mix = new Float32Array(totalSamples);
  let cursor = 0;
  parsed.forEach((p, i) => {
    if (p.sampleRate !== sampleRate) throw new Error('TTS sample rate changed between scenes');
    mix.set(p.samples, cursor);
    cursor += Math.round(sceneDurs[i] * sampleRate);
  });
  // gentle fade-out on last 0.15s to avoid clicks
  const fadeN = Math.floor(0.15 * sampleRate);
  for (let i = 0; i < fadeN; i++) mix[totalSamples - 1 - i] *= i / fadeN;
  // synthesized SFX punctuation (pop/whoosh/ding) mixed under the voice
  const sceneStarts0 = [];
  { let acc = 0; for (const d of sceneDurs) { sceneStarts0.push(acc); acc += d; } }
  const sfxEvents = deriveSfxEvents(sb, sceneStarts0, sceneDurs);
  mixSfx(mix, sampleRate, sfxEvents);
  log(`  sfx: ${sfxEvents.length} synthesized cues (${sfxEvents.map((e) => e.type).join(', ')})`);
  const audioPath = path.join(workDir, 'combined-audio.wav');
  await writeWav16(audioPath, sampleRate, mix);

  // 3) prepare scenes (continuity poses) + subtitle cues
  const preps = [];
  let prevEndPoses = {};
  sb.scenes.forEach((scene, i) => {
    const prep = prepareScene(scene, sceneDurs[i], prevEndPoses);
    prep.cues = buildCues(scene.narration, sceneAudio[i].durationSec);
    preps.push(prep);
    prevEndPoses = prep.endPoses;
  });

  // 4) render frames -> ffmpeg
  const tRender0 = Date.now();
  const totalFrames = Math.round(totalDur * fps);
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');
  const prevCanvas = createCanvas(W, H);
  const prevCtx = prevCanvas.getContext('2d');

  const ff = spawn('ffmpeg', [
    '-y', '-loglevel', 'error',
    '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${W}x${H}`, '-r', String(fps), '-i', 'pipe:0',
    '-i', audioPath,
    '-map', '0:v', '-map', '1:a',
    '-c:v', 'libx264', '-preset', 'medium', '-crf', '19', '-pix_fmt', 'yuv420p', '-r', String(fps),
    '-af', 'loudnorm=I=-14:TP=-1.5:LRA=11,aresample=48000',
    '-c:a', 'aac', '-b:a', '160k', '-ar', '48000',
    '-movflags', '+faststart',
    '-t', totalDur.toFixed(3),
    outPath,
  ], { stdio: ['pipe', 'inherit', 'inherit'] });
  const ffDone = new Promise((resolve, reject) => {
    ff.on('error', reject);
    ff.on('close', (code) => code === 0 ? resolve() : reject(new Error(`ffmpeg exited ${code}`)));
  });

  const sceneStarts = [];
  { let acc = 0; for (const d of sceneDurs) { sceneStarts.push(acc); acc += d; } }

  let curScene = -1;
  // Timing split (approximate by construction): frameRenderMs accumulates
  // only the time inside renderFrame + getImageData. encodeMs is the rest
  // of the render-loop wall time (pipe writes, drain waits while ffmpeg
  // catches up, final encode flush) — i.e. the ffmpeg-bound share, since
  // encoding overlaps rendering. frameRenderMs + encodeMs = renderMs.
  let frameRenderMs = 0;
  for (let frame = 0; frame < totalFrames; frame++) {
    const tGlobal = frame / fps;
    let si = sceneStarts.length - 1;
    while (si > 0 && tGlobal < sceneStarts[si]) si--;
    if (si !== curScene) {
      // capture previous scene's last frame for transition compositing
      if (curScene >= 0 && sb.scenes[si].transition !== 'cut') {
        const t0 = performance.now();
        renderFrame(prevCtx, preps[curScene], sb.characters, sceneDurs[curScene] - 1 / fps, theme, frame - 1, { cues: null });
        frameRenderMs += performance.now() - t0;
      }
      curScene = si;
    }
    const tLocal = tGlobal - sceneStarts[si];
    const tFrame0 = performance.now();
    renderFrame(ctx, preps[si], sb.characters, tLocal, theme, frame, {
      cues: preps[si].cues,
      prevCanvas: si > 0 && sb.scenes[si].transition !== 'cut' ? prevCanvas : null,
    });
    const buf = Buffer.from(ctx.getImageData(0, 0, W, H).data.buffer);
    frameRenderMs += performance.now() - tFrame0;
    if (!ff.stdin.write(buf)) await new Promise((r) => ff.stdin.once('drain', r));
  }
  ff.stdin.end();
  await ffDone;
  const renderMs = Date.now() - tRender0;
  frameRenderMs = Math.round(frameRenderMs);
  const encodeMs = Math.max(0, renderMs - frameRenderMs);
  const ttsCachedScenes = sceneAudio.filter((a) => a.cached).length;
  const totalMs = Date.now() - tStart;

  const stats = {
    outPath, style, title: sb.title,
    scenes: sb.scenes.length,
    sceneDurations: sceneDurs, sceneCues: preps.map(p => p.cues),
    totalDurationSec: +totalDur.toFixed(2),
    frames: totalFrames, fps,
    tts: { engine: ttsInfo.engine, voice: ttsInfo.voice, ms: ttsMs, cachedScenes: ttsCachedScenes },
    ttsCachedScenes,
    renderMs,
    stages: { ttsMs, frameRenderMs, encodeMs, totalMs },
    totalMs,
    apiCostUsd: 0,
    sfxCues: sfxEvents.length,
  };
  log(`  done: ${totalDur.toFixed(1)}s video, ${totalFrames} frames, frame-render ${(frameRenderMs / 1000).toFixed(1)}s + encode ${(encodeMs / 1000).toFixed(1)}s, total ${(stats.totalMs / 1000).toFixed(1)}s, API cost $0`);
  return stats;
}
