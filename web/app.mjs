// Browser/Mac front-end for the stickman prototype.
//
// Reuses the isomorphic engine in ../src unchanged:
//   storyboard.mjs (validate/normalize), theme.mjs, renderer.mjs
//   (prepareScene/renderFrame), subtitles.mjs (buildCues), library.mjs
//   (catalogs). Those modules import only each other + Canvas2D APIs.
//
// NOT imported here (Node-only, would break in a browser — reported, not
// edited): src/providers.mjs (node:fs), src/fonts.mjs (@napi-rs/canvas),
// src/tts.mjs, src/export.mjs. The two-line prompt fill from providers.mjs
// ({{MODE}}/{{INPUT}} replacement) is replicated in generateWithOllama().
//
// External browser deps are CDN ESM, loaded lazily so preview works offline:
//   kokoro-js  (TTS)        — see import map in index.html
//   mediabunny (MP4 export) — see import map in index.html

import { validateStoryboard, normalizeStoryboard } from '../src/storyboard.mjs';
import { getTheme } from '../src/theme.mjs';
import { prepareScene, renderFrame } from '../src/renderer.mjs';
import { buildCues } from '../src/subtitles.mjs';
import { BACKGROUNDS, PROPS, DIAGRAMS } from '../src/library.mjs';
import { W, H } from '../src/drawutil.mjs';

const CATALOGS = { backgrounds: BACKGROUNDS, props: PROPS, diagrams: DIAGRAMS };
const FPS = 30;
const SCENE_GAP = 0.32; // matches src/export.mjs
const TAIL = 0.45;      // matches src/export.mjs
const $ = (id) => document.getElementById(id);

// ------------------------------------------------------------------ state
let sb = null;              // normalized storyboard
let timeline = null;        // {scenes:[{prep,cues,start,sceneDur,narrDur,src}], total, events}
let timelineVersion = 0;
let styleId = 'color';
let playhead = 0;           // seconds
let playing = false;
let playStartedAt = 0;      // performance.now() at (re)start
let playOffset = 0;         // playhead at (re)start
let rafId = null;
let audioCtx = null;
let scheduled = [];         // live AudioBufferSourceNodes / oscillators to stop
const ttsCache = new Map(); // `${voice}\n${text}` -> {samples:Float32Array, sampleRate}
let kokoroPromise = null;
let exportCancelled = false;

// ------------------------------------------------------------- capabilities
function reportCapabilities() {
  const bits = [
    `WebCodecs video: ${'VideoEncoder' in window ? 'yes' : 'NO'}`,
    `WebCodecs audio: ${'AudioEncoder' in window ? 'yes' : 'NO'}`,
    `OffscreenCanvas: ${'OffscreenCanvas' in window ? 'yes' : 'no (fallback canvas)'}`,
    `WebGPU: ${navigator.gpu ? 'yes' : 'no (Kokoro will use WASM)'}`,
  ];
  $('capLine').textContent = bits.join(' · ') +
    (('VideoEncoder' in window) ? '' : ' — MP4 export needs Chrome/Edge; preview still works.');
}

// ------------------------------------------------------------------- fonts
// Engine themes ask for 'PatrickHand', 'Caveat' and 'NotoSansBold'
// (src/theme.mjs). The first two are bundled; NotoSansBold is not bundled
// and usually absent on a Mac, so register that family name against a bold
// system sans — engine code then works unchanged.
async function loadFonts() {
  const faces = [
    new FontFace('PatrickHand', "url(../assets/fonts/PatrickHand-Regular.ttf)"),
    new FontFace('Caveat', "url(../assets/fonts/Caveat-Bold.ttf)"),
    new FontFace('NotoSansBold',
      "local('HelveticaNeue-Bold'), local('Helvetica Neue Bold'), " +
      "local('Arial-BoldMT'), local('Arial Bold'), local('Arial'), local('Helvetica')"),
  ];
  const results = await Promise.allSettled(faces.map(async (f) => {
    await f.load();
    document.fonts.add(f);
    return f.family;
  }));
  const failed = results.filter((r) => r.status === 'rejected');
  if (failed.length) {
    console.warn('font load failures (falling back to system fonts):', failed);
  }
}

// --------------------------------------------------------------- storyboard
function setStoryboard(raw, sourceLabel) {
  const errBox = $('sbErrors');
  try {
    validateStoryboard(raw, CATALOGS);
  } catch (e) {
    errBox.hidden = false;
    errBox.textContent = String(e.message ?? e);
    $('sbStatus').textContent = `✗ ${sourceLabel}: validation failed — previous storyboard kept.`;
    return false;
  }
  errBox.hidden = true;
  sb = normalizeStoryboard(raw);
  $('sbStatus').textContent =
    `✓ ${sourceLabel}: “${sb.title}” — ${sb.scenes.length} scenes, valid.`;
  $('ttsBtn').disabled = false;
  $('exportBtn').disabled = false;
  stopPlayback();
  playhead = 0;
  rebuildTimeline();
  return true;
}

function loadStoryboardText(text, sourceLabel) {
  let raw;
  try {
    raw = JSON.parse(text);
  } catch (e) {
    const errBox = $('sbErrors');
    errBox.hidden = false;
    errBox.textContent = `JSON parse error: ${e.message}`;
    $('sbStatus').textContent = `✗ ${sourceLabel}: not valid JSON.`;
    return false;
  }
  return setStoryboard(raw, sourceLabel);
}

// Scene duration: measured TTS audio when synthesized, else word-count
// estimate at ~2.5 words/sec (same rate as storyboard.mjs estimateSeconds).
function narrationDuration(scene) {
  const hit = ttsCache.get(`${$('voiceSel').value}\n${scene.narration}`);
  if (hit) return { dur: hit.samples.length / hit.sampleRate, src: 'tts', audio: hit };
  const words = scene.narration.split(/\s+/).filter(Boolean).length;
  return { dur: Math.max(1.6, words / 2.5), src: 'est', audio: null };
}

function rebuildTimeline() {
  if (!sb) return;
  timelineVersion++;
  let prevEndPoses = {};
  let start = 0;
  const scenes = sb.scenes.map((scene, i) => {
    const { dur: narrDur, src, audio } = narrationDuration(scene);
    const sceneDur = narrDur + (i === sb.scenes.length - 1 ? TAIL : SCENE_GAP);
    const prep = prepareScene(scene, sceneDur, prevEndPoses);
    prevEndPoses = prep.endPoses;
    const entry = {
      scene, prep, cues: buildCues(scene.narration, narrDur),
      start, sceneDur, narrDur, src, audio,
    };
    start += sceneDur;
    return entry;
  });
  timeline = { scenes, total: start, events: sfxEvents(scenes, start) };
  playhead = Math.min(playhead, timeline.total);

  const ttsCount = scenes.filter((s) => s.src === 'tts').length;
  $('durSource').textContent =
    `Duration ${timeline.total.toFixed(1)}s · scene timings: ` +
    (ttsCount === scenes.length
      ? 'measured TTS audio for every scene.'
      : ttsCount === 0
        ? 'ESTIMATED from word count (~2.5 words/sec) — synthesize voice for real timings.'
        : `measured TTS for ${ttsCount}/${scenes.length} scenes, estimated for the rest.`) +
    ` · ${timeline.events.length} SFX events.`;
  $('sceneList').innerHTML = scenes.map((s, i) =>
    `<li>${s.sceneDur.toFixed(1)}s <span class="src-${s.src}">` +
    `(${s.src === 'tts' ? 'TTS' : 'est.'})</span> ${escapeHtml(s.scene.narration)}</li>`).join('');
  $('scrub').max = timeline.total.toFixed(2);
  $('scrub').disabled = false;
  $('playBtn').disabled = false;
  $('restartBtn').disabled = false;
  prevCanvasKey = '';
  drawAt(playhead);
}

function escapeHtml(s) {
  return s.replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

// ---------------------------------------------------------------- rendering
const canvas = $('preview');
const ctx = canvas.getContext('2d');
const prevCanvas = document.createElement('canvas');
prevCanvas.width = W; prevCanvas.height = H;
let prevCanvasKey = '';

function sceneAt(t) {
  const scenes = timeline.scenes;
  for (let i = scenes.length - 1; i >= 0; i--) {
    if (t >= scenes[i].start) return i;
  }
  return 0;
}

// Draw one frame at global time t into any 2D context (preview or export).
// Mirrors src/export.mjs: previous scene's last frame feeds transitions,
// frameSeed advances at 30fps so line-boil matches the Node export.
function drawFrameInto(c, t) {
  const theme = getTheme(styleId);
  const i = sceneAt(Math.min(t, timeline.total - 1e-4));
  const entry = timeline.scenes[i];
  const local = Math.min(Math.max(t - entry.start, 0), entry.sceneDur - 1e-4);
  let prev = null;
  if (i > 0 && entry.scene.transition !== 'cut') {
    const key = `${timelineVersion}|${styleId}|${i}`;
    if (key !== prevCanvasKey) {
      const p = timeline.scenes[i - 1];
      renderFrame(prevCanvas.getContext('2d'), p.prep, sb.characters,
        p.sceneDur - 1 / FPS, theme, Math.floor(p.start * FPS), { cues: null });
      prevCanvasKey = key;
    }
    prev = prevCanvas;
  }
  renderFrame(c, entry.prep, sb.characters, local, theme,
    Math.floor(t * FPS), { cues: entry.cues, prevCanvas: prev });
}

function drawAt(t) {
  if (!timeline) return;
  drawFrameInto(ctx, t);
  $('scrub').value = t.toFixed(2);
  $('timeLabel').textContent = `${t.toFixed(1)} / ${timeline.total.toFixed(1)}s`;
}

// ---------------------------------------------------------------------- SFX
// All synthesized with Web Audio (oscillators + filtered noise), no files.
// Same functions drive live preview (AudioContext) and export mix
// (OfflineAudioContext): pass the context, destination, start time, volume.
const noiseBuffers = new WeakMap();
function noiseBuffer(ac) {
  let buf = noiseBuffers.get(ac);
  if (!buf) {
    buf = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    noiseBuffers.set(ac, buf);
  }
  return buf;
}

function envGain(ac, dest, when, peak, decay) {
  const g = ac.createGain();
  g.gain.setValueAtTime(0, when);
  g.gain.linearRampToValueAtTime(peak, when + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, when + decay);
  g.connect(dest);
  return g;
}

function playSfx(ac, dest, type, when, vol) {
  const nodes = [];
  const tone = (freqFrom, freqTo, peak, decay, wave = 'sine', at = when) => {
    const osc = ac.createOscillator();
    osc.type = wave;
    osc.frequency.setValueAtTime(freqFrom, at);
    if (freqTo !== freqFrom) osc.frequency.exponentialRampToValueAtTime(freqTo, at + decay * 0.8);
    osc.connect(envGain(ac, dest, at, peak * vol, decay));
    osc.start(at); osc.stop(at + decay + 0.05);
    nodes.push(osc);
  };
  if (type === 'pop') {
    tone(520, 170, 0.16, 0.13);
  } else if (type === 'ding') {
    tone(1318, 1318, 0.07, 0.55);
    tone(1975, 1975, 0.03, 0.4);
  } else if (type === 'success') {
    tone(880, 880, 0.09, 0.35, 'triangle');
    tone(1318, 1318, 0.09, 0.5, 'triangle', when + 0.1);
  } else if (type === 'whoosh') {
    const src = ac.createBufferSource();
    src.buffer = noiseBuffer(ac);
    const filter = ac.createBiquadFilter();
    filter.type = 'bandpass'; filter.Q.value = 1.1;
    filter.frequency.setValueAtTime(380, when);
    filter.frequency.exponentialRampToValueAtTime(2600, when + 0.32);
    const g = ac.createGain();
    g.gain.setValueAtTime(0, when);
    g.gain.linearRampToValueAtTime(0.1 * vol, when + 0.12);
    g.gain.exponentialRampToValueAtTime(0.0001, when + 0.45);
    src.connect(filter).connect(g).connect(dest);
    src.start(when); src.stop(when + 0.5);
    nodes.push(src);
  }
  return nodes;
}

// Derive SFX cues from storyboard events (fractions of scene duration).
function sfxEvents(scenes, total) {
  const events = [];
  scenes.forEach((entry, i) => {
    const { scene, start, sceneDur } = entry;
    const at = (frac) => start + frac * sceneDur;
    if (i > 0 && scene.transition !== 'cut') events.push({ t: start, type: 'whoosh' });
    if (scene.diagram) events.push({ t: at(0.04), type: 'whoosh' });
    if (scene.text?.content) events.push({ t: at(scene.text.appearAt ?? 0.12), type: 'ding' });
    for (const p of scene.props) {
      if ((p.appearAt ?? 0) >= 0.03) {
        events.push({ t: at(p.appearAt), type: p.id === 'checkmark' ? 'success' : 'pop' });
      }
    }
    for (const ch of scene.characters) {
      if (ch.hold && (ch.holdAt ?? 0) >= 0.03) {
        events.push({ t: at(ch.holdAt), type: ch.hold === 'checkmark' ? 'success' : 'pop' });
      }
    }
  });
  events.push({ t: Math.max(0, total - 0.55), type: 'success' });
  events.sort((a, b) => a.t - b.t);
  // Drop near-duplicates of the same type so pops don't machine-gun.
  return events.filter((e, i) =>
    i === 0 || e.type !== events[i - 1].type || e.t - events[i - 1].t > 0.09);
}

// ----------------------------------------------------------------- playback
function ensureAudio() {
  if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  if (audioCtx.state === 'suspended') void audioCtx.resume();
  return audioCtx;
}

function stopScheduled() {
  for (const n of scheduled) { try { n.stop(); } catch { /* already stopped */ } }
  scheduled = [];
}

// Schedule voice buffers + SFX from `offset` seconds into the timeline.
function scheduleAudio(offset) {
  const ac = ensureAudio();
  stopScheduled();
  const t0 = ac.currentTime + 0.06;
  for (const entry of timeline.scenes) {
    if (!entry.audio) continue;
    const sceneEnd = entry.start + entry.narrDur;
    if (sceneEnd <= offset) continue;
    const buf = ac.createBuffer(1, entry.audio.samples.length, entry.audio.sampleRate);
    buf.copyToChannel(entry.audio.samples, 0);
    const src = ac.createBufferSource();
    src.buffer = buf;
    src.connect(ac.destination);
    if (entry.start >= offset) {
      src.start(t0 + (entry.start - offset));
    } else {
      src.start(t0, offset - entry.start); // resume mid-scene
    }
    scheduled.push(src);
  }
  if ($('sfxToggle').checked) {
    const vol = Number($('sfxVol').value);
    for (const e of timeline.events) {
      if (e.t < offset) continue;
      scheduled.push(...playSfx(ac, ac.destination, e.type, t0 + (e.t - offset), vol));
    }
  }
}

function startPlayback(from) {
  if (!timeline) return;
  if (from >= timeline.total - 0.05) from = 0;
  playOffset = from;
  playStartedAt = performance.now();
  playing = true;
  $('playBtn').textContent = '⏸ Pause';
  scheduleAudio(from);
  cancelAnimationFrame(rafId);
  const tick = () => {
    if (!playing) return;
    playhead = playOffset + (performance.now() - playStartedAt) / 1000;
    if (playhead >= timeline.total) {
      playhead = timeline.total;
      drawAt(playhead);
      stopPlayback();
      return;
    }
    drawAt(playhead);
    rafId = requestAnimationFrame(tick);
  };
  rafId = requestAnimationFrame(tick);
}

function stopPlayback() {
  playing = false;
  cancelAnimationFrame(rafId);
  stopScheduled();
  $('playBtn').textContent = '▶ Play';
}

// ---------------------------------------------------------------------- TTS
// kokoro-js browser API (README of kokoro-js@1.2.1, same version as
// package.json): KokoroTTS.from_pretrained(model_id, {dtype, device,
// progress_callback}); tts.generate(text, {voice}) -> RawAudio with
// .audio (Float32Array) and .sampling_rate. WebGPU recommends dtype fp32;
// WASM uses q8. Model + voice files download from Hugging Face on first
// use and are cached by the browser (Transformers.js cache).
async function loadKokoro(onStatus) {
  if (!kokoroPromise) {
    kokoroPromise = (async () => {
      const { KokoroTTS } = await import('kokoro-js');
      const progress_callback = (p) => {
        if (p.status === 'progress' && p.total) {
          onStatus(`Downloading Kokoro model… ${p.file ?? ''} ` +
            `${Math.floor((100 * p.loaded) / p.total)}% (first use only, then cached)`);
        } else if (p.status === 'ready') {
          onStatus('Kokoro model ready.');
        }
      };
      const modelId = 'onnx-community/Kokoro-82M-v1.0-ONNX';
      let useWebGpu = false;
      if (navigator.gpu) {
        try { useWebGpu = !!(await navigator.gpu.requestAdapter()); } catch { useWebGpu = false; }
      }
      if (useWebGpu) {
        try {
          onStatus('Loading Kokoro on WebGPU (fp32, ~310 MB first download)…');
          return await KokoroTTS.from_pretrained(modelId,
            { dtype: 'fp32', device: 'webgpu', progress_callback });
        } catch (e) {
          console.warn('WebGPU Kokoro failed, falling back to WASM/q8:', e);
          onStatus('WebGPU load failed — falling back to WASM (q8, ~90 MB)…');
        }
      } else {
        onStatus('Loading Kokoro on WASM (q8, ~90 MB first download)…');
      }
      return KokoroTTS.from_pretrained(modelId,
        { dtype: 'q8', device: 'wasm', progress_callback });
    })();
    kokoroPromise.catch(() => { kokoroPromise = null; }); // allow retry
  }
  return kokoroPromise;
}

// Kokoro truncates past ~510 phoneme tokens; chunk long narration at
// sentence boundaries (same approach/limit as src/tts.mjs).
function chunkText(text, maxChars = 280) {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxChars) return [clean];
  const sentences = clean.match(/[^.!?…]+[.!?…]+["')\]]*\s*|[^.!?…]+$/g) ?? [clean];
  const chunks = [];
  let current = '';
  for (const s of sentences) {
    if (current && current.length + 1 + s.trim().length > maxChars) {
      chunks.push(current.trim()); current = s;
    } else {
      current = current ? `${current} ${s.trim()}` : s;
    }
  }
  if (current.trim()) chunks.push(current.trim());
  return chunks;
}

async function synthesizeAll() {
  if (!sb) return;
  const btn = $('ttsBtn');
  const status = $('ttsStatus');
  btn.disabled = true;
  try {
    const tts = await loadKokoro((m) => { status.textContent = m; });
    const voice = $('voiceSel').value;
    for (let i = 0; i < sb.scenes.length; i++) {
      const text = sb.scenes[i].narration;
      const key = `${voice}\n${text}`;
      if (ttsCache.has(key)) continue;
      status.textContent = `Synthesizing scene ${i + 1}/${sb.scenes.length}…`;
      const parts = [];
      let sampleRate = 24000;
      for (const chunk of chunkText(text)) {
        const audio = await tts.generate(chunk, { voice });
        sampleRate = audio.sampling_rate;
        if (parts.length) parts.push(new Float32Array(Math.round(0.15 * sampleRate)));
        parts.push(audio.audio);
      }
      const total = parts.reduce((n, p) => n + p.length, 0);
      const samples = new Float32Array(total);
      let off = 0;
      for (const p of parts) { samples.set(p, off); off += p.length; }
      ttsCache.set(key, { samples, sampleRate });
      rebuildTimeline(); // durations firm up scene by scene
    }
    status.textContent = `✓ Voice ready (${voice}). Scene durations now use measured audio.`;
  } catch (e) {
    console.error(e);
    status.textContent = `✗ TTS failed: ${e.message ?? e}\n` +
      'Check network (first run downloads the model from Hugging Face) and ' +
      'try Chrome if this browser lacks WebGPU/WASM support. ' +
      'Preview/export still work with estimated timings and no voice.';
  } finally {
    btn.disabled = false;
  }
}

// ------------------------------------------------------------------- export
// Mediabunny API as documented at mediabunny.dev (quick-start / writing
// media files) and its official procedural-generation example:
//   new Output({format: new Mp4OutputFormat(), target: new BufferTarget()})
//   new CanvasSource(canvas, {codec, quality: new Quality('high')})
//   new AudioBufferSource({codec, quality}); output.addVideoTrack(src,
//   {frameRate}); output.addAudioTrack(src); await output.start();
//   await canvasSource.add(timestamp, duration); canvasSource.close();
//   await audioBufferSource.add(audioBuffer); audioBufferSource.close();
//   await output.finalize(); output.target.buffer; output.format.mimeType
//   getFirstEncodableVideoCodec/AudioCodec probe browser encoder support.
// We prefer 'avc' (H.264) + 'aac' and fail clearly if the browser cannot
// encode them, rather than silently producing an exotic codec.
async function mixAudioOffline() {
  const sampleRate = 48000;
  const offline = new OfflineAudioContext(
    2, Math.ceil(timeline.total * sampleRate), sampleRate);
  for (const entry of timeline.scenes) {
    if (!entry.audio) continue;
    const buf = offline.createBuffer(1, entry.audio.samples.length, entry.audio.sampleRate);
    buf.copyToChannel(entry.audio.samples, 0);
    const src = offline.createBufferSource();
    src.buffer = buf;
    src.connect(offline.destination);
    src.start(entry.start);
  }
  if ($('sfxToggle').checked) {
    const vol = Number($('sfxVol').value);
    for (const e of timeline.events) playSfx(offline, offline.destination, e.type, e.t, vol);
  }
  return offline.startRendering();
}

async function exportMp4() {
  if (!timeline) return;
  const status = $('exportStatus');
  const progress = $('exportProgress');
  const hasVoice = timeline.scenes.some((s) => s.audio);
  stopPlayback();
  exportCancelled = false;
  $('exportBtn').disabled = true;
  $('exportCancelBtn').hidden = false;
  progress.hidden = false;
  progress.value = 0;
  let output = null;
  try {
    status.textContent = 'Loading Mediabunny from CDN…';
    const {
      Output, Mp4OutputFormat, BufferTarget, CanvasSource,
      AudioBufferSource, Quality,
      getFirstEncodableVideoCodec, getFirstEncodableAudioCodec,
    } = await import('mediabunny');

    const renderCanvas = ('OffscreenCanvas' in window)
      ? new OffscreenCanvas(W, H)
      : Object.assign(document.createElement('canvas'), { width: W, height: H });
    const rctx = renderCanvas.getContext('2d', { alpha: false });

    output = new Output({ format: new Mp4OutputFormat(), target: new BufferTarget() });

    const videoCodecs = output.format.getSupportedVideoCodecs();
    const orderedVideo = ['avc', ...videoCodecs.filter((c) => c !== 'avc')];
    const videoCodec = await getFirstEncodableVideoCodec(orderedVideo, { width: W, height: H });
    if (!videoCodec) {
      throw new Error('This browser cannot encode MP4 video via WebCodecs ' +
        '(no encodable codec at 1080×1920). Use Chrome/Edge on the Mac, ' +
        'or the Node path: node generate.mjs --storyboard <file> --style ' +
        `${styleId} --out out.mp4`);
    }
    if (videoCodec !== 'avc') {
      status.textContent = `Note: H.264 (avc) not encodable here; using ${videoCodec}.`;
    }
    const canvasSource = new CanvasSource(renderCanvas,
      { codec: videoCodec, quality: new Quality('high') });
    output.addVideoTrack(canvasSource, { frameRate: FPS });

    const audioCodecs = output.format.getSupportedAudioCodecs();
    const orderedAudio = ['aac', ...audioCodecs.filter((c) => c !== 'aac')];
    const audioCodec = await getFirstEncodableAudioCodec(orderedAudio,
      { numberOfChannels: 2, sampleRate: 48000 });
    let audioSource = null;
    if (audioCodec) {
      audioSource = new AudioBufferSource(
        { codec: audioCodec, quality: new Quality('high') });
      output.addAudioTrack(audioSource);
    } else {
      status.textContent = 'Warning: no encodable audio codec — exporting silent video.';
    }

    await output.start();
    const totalFrames = Math.ceil(timeline.total * FPS);
    for (let frame = 0; frame < totalFrames; frame++) {
      if (exportCancelled) throw new Error('Export cancelled.');
      drawFrameInto(rctx, frame / FPS);
      // Await = backpressure: slows the loop when the encoder can't keep up.
      await canvasSource.add(frame / FPS, 1 / FPS);
      if (frame % 15 === 0) {
        progress.value = (frame / totalFrames) * 0.9;
        status.textContent =
          `Encoding frame ${frame}/${totalFrames} (${videoCodec}` +
          `${audioCodec ? ` + ${audioCodec}` : ''})…`;
      }
    }
    canvasSource.close();

    if (audioSource) {
      status.textContent = hasVoice
        ? 'Mixing voice + SFX and encoding audio…'
        : 'Encoding audio (SFX only — no voice synthesized)…';
      const mixed = await mixAudioOffline();
      await audioSource.add(mixed);
      audioSource.close();
    }
    progress.value = 0.97;
    status.textContent = 'Finalizing MP4…';
    await output.finalize();

    const blob = new Blob([output.target.buffer], { type: output.format.mimeType });
    const name = `${(sb.title || 'stickman').toLowerCase().replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'stickman'}-${styleId}.mp4`;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
    progress.value = 1;
    status.textContent =
      `✓ Exported ${name} — ${(blob.size / 1048576).toFixed(1)} MB, ` +
      `${timeline.total.toFixed(1)}s, ${videoCodec}${audioCodec ? ` + ${audioCodec}` : ' (silent)'}` +
      `${hasVoice ? '' : ' — NOTE: no voice; synthesize first for narration'}.`;
  } catch (e) {
    console.error(e);
    try { await output?.cancel(); } catch { /* already finalized/cancelled */ }
    status.textContent = `✗ Export failed: ${e.message ?? e}`;
  } finally {
    $('exportBtn').disabled = false;
    $('exportCancelBtn').hidden = true;
  }
}

// ------------------------------------------------------------------- Ollama
// POST http://localhost:11434/api/chat {model, stream:false, format:'json',
// messages:[{role:'user', content}]} -> {message:{content}}.
// CORS: Ollama allows localhost/127.0.0.1 origins by default; other origins
// need OLLAMA_ORIGINS set on the server (docs/mac-setup.md).
const OLLAMA_BASE = 'http://localhost:11434';
let lastOllama = null; // {prompt, raw, error} for the fix-it retry

function extractJson(text) {
  const cleaned = text
    .replace(/<think>[\s\S]*?<\/think>/g, '')
    .replace(/```(?:json)?/gi, '')
    .trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const first = cleaned.indexOf('{');
    const last = cleaned.lastIndexOf('}');
    if (first >= 0 && last > first) return JSON.parse(cleaned.slice(first, last + 1));
    throw new Error('model reply contains no JSON object');
  }
}

async function ollamaChat(messages, model) {
  let res;
  try {
    res = await fetch(`${OLLAMA_BASE}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, stream: false, format: 'json', messages }),
    });
  } catch {
    throw new Error(
      'Cannot reach Ollama at http://localhost:11434. Is it running? ' +
      'Start it with:  OLLAMA_ORIGINS=http://localhost:8000,http://127.0.0.1:8000 ollama serve' +
      '  (if the Ollama app is running instead, quit it first, or set ' +
      'OLLAMA_ORIGINS via launchctl and restart the app — see docs/mac-setup.md).');
  }
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    if (res.status === 404) {
      throw new Error(`Ollama returned 404 — model "${model}" is probably not ` +
        `pulled yet. Run:  ollama pull ${model}\n${body}`);
    }
    if (res.status === 403) {
      throw new Error('Ollama returned 403 — this page\'s origin is not allowed. ' +
        'Restart Ollama with OLLAMA_ORIGINS including this origin ' +
        `(${location.origin}); see docs/mac-setup.md.\n${body}`);
    }
    throw new Error(`Ollama HTTP ${res.status}: ${body}`);
  }
  const data = await res.json();
  return data?.message?.content ?? '';
}

async function generateWithOllama(retry) {
  const status = $('ollamaStatus');
  const model = $('ollamaModel').value.trim() || 'qwen3:8b';
  $('ollamaBtn').disabled = true;
  $('ollamaRetryBtn').disabled = true;
  try {
    let messages;
    if (retry && lastOllama) {
      status.textContent = `Asking ${model} to fix its JSON…`;
      messages = [
        { role: 'user', content: lastOllama.prompt },
        { role: 'assistant', content: lastOllama.raw },
        {
          role: 'user',
          content: 'That reply failed validation with this error:\n' +
            `${lastOllama.error}\nReply with ONLY the corrected JSON object. ` +
            'No markdown fences, no commentary.',
        },
      ];
    } else {
      const input = $('ollamaInput').value.trim();
      if (!input) throw new Error('Enter a topic (or script) first.');
      status.textContent = 'Loading prompts/storyboard-prompt.md…';
      const promptRes = await fetch('../prompts/storyboard-prompt.md');
      if (!promptRes.ok) {
        throw new Error('Could not fetch ../prompts/storyboard-prompt.md — ' +
          'serve the project root (python3 -m http.server 8000), not web/.');
      }
      // Same fill as src/providers.mjs buildPrompt() (Node-only module).
      const prompt = (await promptRes.text())
        .replace('{{MODE}}', $('ollamaMode').value)
        .replace('{{INPUT}}', input);
      lastOllama = { prompt, raw: '', error: '' };
      status.textContent =
        `Generating with ${model} (local, may take a minute on first load)…`;
      messages = [{ role: 'user', content: prompt }];
    }
    const raw = await ollamaChat(messages, model);
    $('ollamaRaw').textContent = raw;
    lastOllama.raw = raw;
    let parsed;
    try {
      parsed = extractJson(raw);
      validateStoryboard(parsed, CATALOGS);
    } catch (e) {
      lastOllama.error = String(e.message ?? e);
      $('ollamaRetryBtn').hidden = false;
      status.textContent =
        `✗ Model reply failed validation:\n${lastOllama.error}\n` +
        'Use "Retry: ask model to fix its JSON", or edit the raw reply and paste it above.';
      return;
    }
    $('ollamaRetryBtn').hidden = true;
    $('pasteArea').value = JSON.stringify(parsed, null, 2);
    setStoryboard(parsed, `Ollama (${model})`);
    status.textContent = '✓ Storyboard generated and loaded. Preview it, then synthesize voice.';
  } catch (e) {
    console.error(e);
    status.textContent = `✗ ${e.message ?? e}`;
  } finally {
    $('ollamaBtn').disabled = false;
    $('ollamaRetryBtn').disabled = false;
  }
}

// -------------------------------------------------------------------- wiring
function wire() {
  reportCapabilities();
  document.querySelectorAll('input[name="style"]').forEach((radio) => {
    radio.addEventListener('change', () => {
      styleId = radio.value;
      prevCanvasKey = '';
      drawAt(playhead);
    });
  });
  $('playBtn').addEventListener('click', () => {
    if (playing) { stopPlayback(); } else { startPlayback(playhead); }
  });
  $('restartBtn').addEventListener('click', () => { playhead = 0; startPlayback(0); });
  $('scrub').addEventListener('input', (e) => {
    stopPlayback();
    playhead = Number(e.target.value);
    drawAt(playhead);
  });
  $('fileInput').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (file) loadStoryboardText(await file.text(), file.name);
    e.target.value = '';
  });
  $('loadPasteBtn').addEventListener('click', () =>
    loadStoryboardText($('pasteArea').value, 'pasted JSON'));
  $('loadSampleBtn').addEventListener('click', async () => {
    try {
      const res = await fetch('../samples/storyboard-30s.json');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      loadStoryboardText(await res.text(), 'samples/storyboard-30s.json');
    } catch (e) {
      $('sbStatus').textContent =
        `✗ Could not load sample (${e.message}). Serve the project root: ` +
        'python3 -m http.server 8000, then open http://localhost:8000/web/';
    }
  });
  $('voiceSel').addEventListener('change', () => { stopPlayback(); rebuildTimeline(); });
  $('ttsBtn').addEventListener('click', synthesizeAll);
  $('exportBtn').addEventListener('click', exportMp4);
  $('exportCancelBtn').addEventListener('click', () => { exportCancelled = true; });
  $('ollamaBtn').addEventListener('click', () => generateWithOllama(false));
  $('ollamaRetryBtn').addEventListener('click', () => generateWithOllama(true));

  let dragDepth = 0;
  window.addEventListener('dragenter', (e) => {
    e.preventDefault(); dragDepth++; $('dropHint').hidden = false;
  });
  window.addEventListener('dragleave', () => {
    if (--dragDepth <= 0) { dragDepth = 0; $('dropHint').hidden = true; }
  });
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('drop', async (e) => {
    e.preventDefault();
    dragDepth = 0; $('dropHint').hidden = true;
    const file = e.dataTransfer?.files?.[0];
    if (file) loadStoryboardText(await file.text(), file.name);
  });
}

wire();
loadFonts().then(() => drawAt(playhead));
// Auto-load the sample so the first paint shows the engine working.
$('loadSampleBtn').click();
