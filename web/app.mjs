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
const studio = !!document.getElementById('form');
const kit = document.body.hasAttribute('data-kit') ? await import('/kit.mjs') : null;
const FPS = 30;
const SCENE_GAP = 0.32; // matches src/export.mjs
const TAIL = 0.45;      // matches src/export.mjs
const $ = (id) => document.getElementById(id);

// ------------------------------------------------------------------ state
let rawBoard, editingScene, editor, applied='', draftPending=false;
const stats={exports:0,projects:0};
const made=new Set();
const lines=raw=>raw.scenes.map(s=>s.narration).join('\n');
const seconds=start=>Math.round((performance.now()-start)/10)/100;
function metrics(){
  const labels={openTime:'Open',firstVoiceTime:'First voice',voiceTime:'Last voice',exportTime:'Last encode',
    firstDownloadRequestTime:'First download request at',secondProjectTime:'Second project at',exports:'Exports',projects:'Distinct scripts'};
  $('metrics').textContent=Object.entries(stats).map(([name,v])=>labels[name]+' '+v+(name.endsWith('Time')?'s':'')).join(' · ');
}
function pending(){
  draftPending=$('script').value.trim()!==applied;
  $('exportBtn').disabled=busy||draftPending||!timeline;
  $('ttsBtn').disabled=busy||draftPending||!timeline||!$('voiceSel').value||timeline.scenes.every(s=>s.audio);
  for(const edit of document.querySelectorAll('#sceneList button:last-child'))edit.disabled=draftPending;
  kit?.sync(busy,draftPending,timeline);
}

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
let previewGain = null;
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
  const faces = studio ? [
    new FontFace('PatrickHand', 'url(/patrick-hand.woff2)'),
    new FontFace('Caveat', 'url(/caveat.woff2)'),
    new FontFace('NotoSansBold', 'url(/noto-sans.woff2)'),
  ] : [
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
  rawBoard = raw;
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
  if(kit){
    timeline.lesson=kit.planLesson(rawBoard.scenes,scenes);
    if(timeline.lesson?.kind==='ball'){
      timeline.impacts=timeline.lesson.shots.flatMap((shot,i)=>shot.phase==='bounce'?
        (timeline.lesson.shots[i+1]?.phase==='bounce'?[0]:[0,.09+(shot.length-.09)*.64])
          .map(dt=>({t:scenes[i].start+dt,type:'pop'})):[]);
    }
  }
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
  if(studio){
    $('durSource').textContent = ttsCount === scenes.length ? 'Narrated · '+timeline.total.toFixed(1)+' seconds' : 'No full narration yet · estimated timing';
    $('ttsBtn').disabled = busy || !$('voiceSel').value || ttsCount===scenes.length;
    $('sceneList').replaceChildren(...scenes.map((s,i)=>{
      const li=document.createElement('li'),button=document.createElement('button');
      button.textContent='▶ '+(i+1);
      button.setAttribute('aria-label','Play scene '+(i+1));
      button.onclick=()=>{if(busy)return;
        if(kit)return playPreview(i);
        stopPlayback();startPlayback(s.start,s.start+s.sceneDur);
        if(matchMedia('(max-width:800px)').matches)$('preview').scrollIntoView({block:'center'});};
      const edit=document.createElement('button');
      edit.textContent='Edit';
      edit.setAttribute('aria-label','Edit scene '+(i+1));
      edit.onclick=()=>{
        if(busy)return;
        stopPlayback();
        editingScene=i;editor.openScene(rawBoard.scenes[i],i);
        $('newLine').value=s.scene.narration;
        $('editError').textContent='';
        $('editDialog').showModal();
      };
      const desc=document.createElement('span'),head=document.createElement('small');
      head.textContent=[s.scene.text?.content,s.scene.characters[0]?.actions[0]?.action,s.sceneDur.toFixed(1)+'s'].filter(Boolean).join(' · ');
      desc.append(head,document.createTextNode(s.scene.narration));
      const note=rawBoard.scenes[i]._review;
      if(note){
        const hint=document.createElement('span');
        hint.className='shot-note';
        hint.textContent=note;
        desc.append(hint);
      }
      li.append(button,desc,edit);
      return li;
    }));
  }
  kit?.strip(timeline, rawBoard, styleId);
  $('scrub').max = timeline.total.toFixed(2);
  $('scrub').disabled = !!kit&&busy;
  $('playBtn').disabled = !!kit&&busy;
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
  if(kit?.paintLesson(c,timeline,i,local,styleId,kit.captions()))return;
  if(kit?.wide()){
    renderFrame(c,entry.prep,sb.characters,local,theme,Math.floor(t*FPS),
      {stage:kit.wideStage,cues:kit.captions()?entry.cues:null});
    return;
  }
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
    Math.floor(t * FPS), { cues: kit&&!kit.captions()?null:entry.cues, prevCanvas: prev });
}

function drawAt(t) {
  if (!timeline) return;
  drawFrameInto(ctx, t);
  if(studio){
    const current=$('sceneList').children[sceneAt(Math.min(t,timeline.total-1e-4))];
    if(current&&current.getAttribute('aria-current')!=='true'){
      $('sceneList').querySelector('[aria-current]')?.removeAttribute('aria-current');
      current.setAttribute('aria-current','true');
    }
  }
  if(kit) return kit.position(t,timeline.total,sceneAt(t));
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
  if(type==='click')tone(880,260,.12,.07);
  else if (type === 'pop') {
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
    for(const fx of scene.sfx||[])events.push({t:at(fx.at),type:fx.type});
    if (i > 0 && scene.transition !== 'cut') events.push({ t: start, type: 'whoosh' });
    if (scene.diagram) events.push({ t: at(0.04), type: 'whoosh' });
    if (scene.text?.content) events.push({ t: at(scene.text.appearAt ?? 0.12), type: 'ding' });
    for (const p of scene.props) {
      if ((p.appearAt ?? 0) >= 0.03 && !scene.sfx.some(f=>f.at===p.appearAt)) {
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
  if (!audioCtx||audioCtx.state==='closed') {
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    previewGain = audioCtx.createGain();
    previewGain.gain.value = kit && !kit.soundOn() ? 0 : 1;
    previewGain.connect(audioCtx.destination);
  }
  if (audioCtx.state !== 'running') audioCtx.resume().catch(()=>{});
  return audioCtx;
}

function stopScheduled() {
  for (const n of scheduled) { try { n.stop(); } catch { /* already stopped */ } }
  scheduled = [];
}

function soundEvents(){
  if(!timeline.impacts||!kit?.activeLesson(timeline))return timeline.events;
  return [...timeline.events.filter(e=>e.type==='success'),...timeline.impacts];
}

// Schedule voice buffers + SFX from `offset` seconds into the timeline.
function scheduleAudio(offset,end) {
  const ac = ensureAudio();
  stopScheduled();
  const t0 = ac.currentTime + 0.06;
  for (const entry of timeline.scenes) {
    if (!entry.audio || entry.start>=end) continue;
    const sceneEnd = entry.start + entry.narrDur;
    if (sceneEnd <= offset) continue;
    const buf = ac.createBuffer(1, entry.audio.samples.length, entry.audio.sampleRate);
    buf.copyToChannel(entry.audio.samples, 0);
    const src = ac.createBufferSource();
    src.buffer = buf;
    src.connect(previewGain);
    if (entry.start >= offset) {
      src.start(t0 + (entry.start - offset));
    } else {
      src.start(t0, offset - entry.start); // resume mid-scene
    }
    scheduled.push(src);
  }
  if ($('sfxToggle').checked) {
    const vol = Number($('sfxVol').value);
    for (const e of soundEvents()) {
      if (e.t < offset||e.t>=end) continue;
      scheduled.push(...playSfx(ac, previewGain, e.type, t0 + (e.t - offset), vol));
    }
  }
}

function playSelection(index) {
  const scene=timeline.scenes[index];
  kit.showPlayer();
  if(scene)startPlayback(scene.start,scene.start+scene.sceneDur);
  else startPlayback(playhead);
}

function playPreview(index) {
  if(busy||!timeline)return;
  // Unlock audio during the click, before any asynchronous voice preparation.
  ensureAudio();
  if(draftPending)return animate(index);
  if($('voiceSel').value && timeline.scenes.some(s=>!s.audio)){
    return run(async()=>{if(await synthesizeAll())playSelection(index)});
  }
  playSelection(index);
}

let firstFramePlayed=false, cancelAudioWait;
function soundBlocked(){
  stopPlayback();
  $('ttsStatus').textContent='Sound paused by your browser. Press Play to retry or allow sound for this site.';
}
function startPlayback(from,end=timeline?.total) {
  if (!timeline) return;
  if (from >= timeline.total - 0.05) from = 0;
  // A browser can delay or refuse resume(). Keep the video and preview
  // event at the starting frame until the audio clock is actually running.
  if(kit){
    stopPlayback();
    const ac=ensureAudio();
    $('ttsStatus').textContent='';
    if(kit.soundOn()&&ac.state!=='running'){
      playhead=from;drawAt(from);
      $('ttsStatus').textContent='Starting audio…';
      const resume=()=>{if(ac.state==='running')startPlayback(from,end)};
      const timeout=setTimeout(soundBlocked,1800);
      ac.addEventListener('statechange',resume);
      cancelAudioWait=()=>{clearTimeout(timeout);ac.removeEventListener('statechange',resume)};
      return;
    }
  }
  playOffset = from;
  playStartedAt = performance.now();
  playing = true;
  $('playBtn').textContent = '⏸ Pause';
  kit?.transport(true);
  scheduleAudio(from,end);
  const clock=audioCtx.currentTime;
  const timedAudio=kit&&audioCtx.state==='running';
  cancelAnimationFrame(rafId);
  const tick = () => {
    if (!playing) return;
    if(kit&&kit.soundOn()&&audioCtx.state!=='running')return soundBlocked();
    const elapsed=timedAudio&&audioCtx.state==='running'?audioCtx.currentTime-clock:(performance.now()-playStartedAt)/1000;
    playhead=playOffset+elapsed;
    if (playhead >= end) {
      playhead = Math.max(0,end-.001);
      drawAt(playhead);
      stopPlayback();
      return;
    }
    drawAt(playhead);
    if(kit&&!firstFramePlayed){
      firstFramePlayed=true;
      document.dispatchEvent(new Event('editor_first_play'));
    }
    rafId = requestAnimationFrame(tick);
  };
  rafId = requestAnimationFrame(tick);
}

function stopPlayback() {
  cancelAudioWait?.();cancelAudioWait=undefined;
  playing = false;
  cancelAnimationFrame(rafId);
  stopScheduled();
  $('playBtn').textContent = '▶ Play';
  kit?.transport(false);
}

// ---------------------------------------------------------------------- TTS
// kokoro-js browser API (README of kokoro-js@1.2.1, same version as
// package.json): KokoroTTS.from_pretrained(model_id, {dtype, device,
// progress_callback}); tts.generate(text, {voice}) -> RawAudio with
// .audio (Float32Array) and .sampling_rate. WebGPU recommends dtype fp32;
// WASM uses q8. Model + voice files download from Hugging Face on first
// use and are cached by the browser (Transformers.js cache).
async function loadKokoro(onStatus) {
  if(studio) return (await import('/speech.mjs')).browserVoice(onStatus);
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
      if (!studio && navigator.gpu) {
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
  const voice = $('voiceSel').value;
  const bundled=kit&&voice==='af_heart'&&kit.voiceTemplate(sb.scenes.map(s=>s.narration).join('\n'));
  btn.disabled = true;
  try {
    if(bundled){
      status.textContent='Loading template narration…';
      await kit.starterVoice(bundled,ttsCache);
      rebuildTimeline();
      status.textContent='';
      return true;
    }
    const started=performance.now();
    if(studio)$('skipVoice').hidden=false;
    let created=0;
    const tts = await loadKokoro((m) => { status.textContent = m; });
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
      kit?.levelReplacement(samples);
      created++;
      ttsCache.set(key, { samples, sampleRate });
      if(ttsCache.size>40)ttsCache.delete(ttsCache.keys().next().value);
      rebuildTimeline(); // durations firm up scene by scene
    }
    if(studio) {
      stats.voiceTime=seconds(started);
      stats.firstVoiceTime??=stats.voiceTime;
      metrics();
      status.textContent=kit?'':'Narration ready · '+created+' new, '+(sb.scenes.length-created)+' reused. Press Play to review.';
      return true;
    }
    status.textContent = `✓ Voice ready (${voice}). Scene durations now use measured audio.`;
  } catch (e) {
    console.error(e);
    if(studio&&e.message==='Voice stopped'){
      if(kit){
        status.textContent='Voice generation cancelled. Press Play to retry or choose No voice for effects only.';
        return false;
      }
      $('voiceSel').value='';rebuildTimeline();status.textContent='Voice stopped. Export with sound effects or choose a voice to retry.';return false;
    }
    if(bundled){
      status.textContent='Template narration could not load. Press Play to retry or select No voice for sound effects only.';
      return false;
    }
    if(studio){status.dataset.failure=String(e.message||e).slice(0,200);status.textContent='Voice download or synthesis failed. Retry narration or select No voice to export with sound effects.';return false;}
    status.textContent = `✗ TTS failed: ${e.message ?? e}\n` +
      'Check network (first run downloads the model from Hugging Face) and ' +
      'try Chrome if this browser lacks WebGPU/WASM support. ' +
      'Preview/export still work with estimated timings and no voice.';
  } finally {
    if(studio)$('skipVoice').hidden=true;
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
    for (const e of soundEvents()) playSfx(offline, offline.destination, e.type, e.t, vol);
  }
  return offline.startRendering();
}

async function exportMp4() {
  if (!timeline) return;
  const started=performance.now(),lite=studio&&$('quality').value==='lite';
  const [baseW,baseH]=kit?.wide()?[H,W]:[W,H];
  const width=lite?baseW*2/3:baseW,height=lite?baseH*2/3:baseH,fps=lite?24:FPS;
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
    status.textContent = 'Preparing video…';
    const {
      Output, Mp4OutputFormat, BufferTarget, CanvasSource,
      AudioBufferSource, Quality,
      getFirstEncodableVideoCodec, getFirstEncodableAudioCodec,
    } = await import('mediabunny');

    const renderCanvas = ('OffscreenCanvas' in window)
      ? new OffscreenCanvas(width,height)
      : Object.assign(document.createElement('canvas'), { width,height });
    const rctx = renderCanvas.getContext('2d', { alpha: false });

    rctx.scale(width/baseW,height/baseH);
    output = new Output({ format: new Mp4OutputFormat(), target: new BufferTarget() });

    const videoCodecs = output.format.getSupportedVideoCodecs();
    const orderedVideo = studio ? ['avc'] : ['avc', ...videoCodecs.filter((c) => c !== 'avc')];
    const videoCodec = await getFirstEncodableVideoCodec(orderedVideo, { width,height });
    if (!videoCodec) {
      if(studio) throw new Error('This device lacks H.264 export. Try a desktop browser.');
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
    output.addVideoTrack(canvasSource, { frameRate: fps });

    const audioCodecs = output.format.getSupportedAudioCodecs();
    const orderedAudio = studio ? ['aac'] : ['aac', ...audioCodecs.filter((c) => c !== 'aac')];
    const audioCodec = await getFirstEncodableAudioCodec(orderedAudio,
      { numberOfChannels: 2, sampleRate: 48000 });
    let audioSource = null;
    if (audioCodec) {
      audioSource = new AudioBufferSource(
        { codec: audioCodec, quality: new Quality('high') });
      output.addAudioTrack(audioSource);
    } else {
      if(studio) throw new Error('AAC encoding unavailable. Try a desktop browser.');
      status.textContent = 'Warning: no encodable audio codec — exporting silent video.';
    }

    await output.start();
    const totalFrames = Math.ceil(timeline.total * fps);
    for (let frame = 0; frame < totalFrames; frame++) {
      if (exportCancelled) throw new Error('Export cancelled.');
      drawFrameInto(rctx, frame / fps);
      // Await = backpressure: slows the loop when the encoder can't keep up.
      await canvasSource.add(frame / fps, 1 / fps);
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
    if(exportCancelled) throw new Error('Export cancelled.');
    progress.value = 0.97;
    status.textContent = 'Finalizing MP4…';
    await output.finalize();

    const blob = new Blob([output.target.buffer], { type: output.format.mimeType });
    const name = `${(sb.title || 'stickman').toLowerCase().replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'stickman'}-${kit?.activeLesson(timeline)?'whiteboard-':''}${styleId}.mp4`;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    if(studio){
      const save=$('save');
      save.href=a.href;save.download=name;save.hidden=false;
    }
    a.click();
    if(studio){
      stats.exportTime=seconds(started);
      stats.firstDownloadRequestTime??=seconds(0);
      stats.exports++;
      if(kit)document.dispatchEvent(new CustomEvent('video_export_ready',{detail:kit.changedEnding(rawBoard)}));
      made.add(lines(rawBoard));
      stats.projects=made.size;
      if(made.size===2)stats.secondProjectTime??=seconds(0);
      metrics();
    }
    if(!studio)setTimeout(() => URL.revokeObjectURL(a.href), 30000);
    progress.value = 1;
    status.textContent =
      `MP4 ready · ${Math.min(width,height)}p · ${name} — ${(blob.size / 1048576).toFixed(1)} MB, ` +
      `${timeline.total.toFixed(1)}s, ${videoCodec}${audioCodec ? ` + ${audioCodec}` : ' (silent)'}` +
      `${hasVoice ? '' : ' · no voice'}.`;
  } catch (e) {
    console.error(e);
    try { await output?.cancel(); } catch { /* already finalized/cancelled */ }
    status.textContent = exportCancelled ? 'Export cancelled. Your scenes are ready to export again.' : `Export failed. ${e.message ?? e}`;
  } finally {
    $('exportBtn').disabled = false;
    $('exportCancelBtn').hidden = true;
  }
}

function wire() {
  if(!studio) reportCapabilities();
  document.querySelectorAll('input[name="style"]').forEach((radio) => {
    radio.addEventListener('change', () => {
      styleId = radio.value;
      prevCanvasKey = '';
      drawAt(playhead);
    });
  });
  $('playBtn').addEventListener('click', () => {
    if (playing) stopPlayback();
    else if(kit) playPreview();
    else startPlayback(playhead);
  });
  $('restartBtn').addEventListener('click', () => { playhead = 0; startPlayback(0); });
  $('scrub').addEventListener('input', (e) => {
    stopPlayback();
    playhead = Number(e.target.value);
    drawAt(playhead);
  });
}

function clearDownload(){
  if(!$('save').hidden) URL.revokeObjectURL($('save').href);
  $('save').hidden=true;
  $('exportStatus').textContent='';
}

let busy=false;
async function run(fn){
  if(busy)return;
  busy=true;
  $('sceneList').inert=true;
  stopPlayback();
  clearDownload();
  const controls=document.querySelectorAll('form button,form textarea,select,#sample,#focus,#ttsBtn,#exportBtn,#sfxToggle');
  controls.forEach(el=>el.disabled=true);
  kit?.sync(true,draftPending,timeline);
  try{await fn();}
  catch(e){$(kit&&$('exportDialog').open?'exportStatus':'message').textContent=e.message||'Please try again.';}
  finally{
    busy=false;
    $('sceneList').inert=false;
    controls.forEach(el=>el.disabled=false);
    pending();
  }
}
async function showBoard(raw,source){
  if(!setStoryboard(raw,source))throw new Error('Invalid scenes. Please try again.');
  applied=$('script').value.trim();
  $('sbStatus').textContent=source+' · '+sb.title;
  $('ttsStatus').textContent='';
  $('message').textContent='';
  $('ttsBtn').disabled=$('exportBtn').disabled=true;
  playhead=kit?0:Math.min(1.4,timeline.scenes[0].sceneDur/2);
  drawAt(playhead);
  stats.openTime??=seconds(0);metrics();
}
let animate;
async function initStudio(){
  const {fromScript}=await import('/scenes.mjs');
  const {check,autoLight}=await import('/director.mjs');
  editor=await import('/editor.mjs');
  if(autoLight(navigator)){
    $('quality').value='lite';
    if(!kit)$('voiceSel').value='';
  }
  $('quality').onchange=clearDownload;
  $('skipVoice').onclick=async()=>{(await import('/speech.mjs')).stopVoice();};
  function draftChanged(){
    if(kit)stopPlayback();
    pending();
    clearDownload();
    $('ttsStatus').textContent='';
    $('message').textContent=draftPending?(kit?'Press Play or Animate video to preview your changes.':'Apply this script with Animate five scenes before editing or exporting.'):'';
  }
  $('script').oninput=draftChanged;
  const examples=kit?{}:{
    fillScript:
      "A phone lights up beside your book.\nYou read one message and lose your place.\nYour brain needs to find the thread again.\nLeave your phone outside the room.\nNow read a whole page without stopping.",
    keys:
      "A friend meets you at the door.\nYou pick up the spare key.\nYou hand it to your friend.\nYour friend checks the key.\nYour friend puts it in a bag.",
    seed:
      "A seed rests in dark soil.\nA root starts growing down.\nA green shoot breaks through.\nTwo small leaves unfold in the sun.\nA flower opens above the leaves."
  };
  let exampleBoard;
  function loadExample(source,getBoard){
    if(rawBoard && (draftPending||rawBoard!==exampleBoard) &&
       !confirm('Replace your script and scene edits?'))return;
    return run(async()=>{
      const board=await getBoard();
      await showBoard(board,source);
      exampleBoard=rawBoard;
      $('script').value=board.scenes.length===5?lines(board):'';
      applied=$('script').value.trim();
    });
  }
  for(const [id,script] of Object.entries(examples)){
    $(id).onclick=()=>loadExample('Script',()=>fromScript(script));
  }
  $('dismiss').onclick=()=>$('editDialog').close();
  $('applyEdit').onclick=()=>{
    const i=editingScene;
    try{
      let revised=editor.saveScene(rawBoard,i);
      if(kit)revised=kit.revisedLesson(rawBoard,revised,i,fromScript,!!timeline.lesson);
      const previous=rawBoard.scenes.map(s=>s.narration).join('\n');
      const copy=$('script').value.trim().split(/\r?\n/).map(l=>l.trim()).filter(Boolean).join('\n');
      if(!setStoryboard(revised,'Edited'))throw Error('Check the wording and try again.');
      if(copy===previous||revised.scenes.length===5)$('script').value=lines(revised);
      applied=$('script').value.trim();
      kit?.setLines(lines(revised));
      if(kit&&kit.changedEnding(revised))document.dispatchEvent(new Event('phone_ending_applied'));
      pending();
      $('editDialog').close();
      $('editError').textContent='';
      clearDownload();
      $('message').textContent='Scene '+(i+1)+' updated. Check the preview before exporting.';
      $('ttsStatus').textContent='';
      playhead=timeline.scenes[i].start+.5;
      drawAt(playhead);
      if($('voiceSel').value && timeline.scenes.filter(s=>!s.audio).length===1)run(synthesizeAll);
    }catch(error){$('editError').textContent=error.message;}
  };
  $('form').onsubmit=e=>{e.preventDefault();animate()};
  animate=index=>{
    if(kit&&!$('form').reportValidity())return;
    if(kit)ensureAudio();
    run(async()=>{
      $('ttsStatus').textContent='';
      const script=$('script').value;
      const board=rawBoard?.scenes.length===5&&script.trim()===lines(rawBoard)?rawBoard:fromScript(script);
      await showBoard(board,'Script');
      const review=board.scenes.flatMap((s,i)=>s._review?[i+1]:[]);
      $('message').textContent=review.length?
        'Review the visuals in '+(review.length===1?'scene ':'scenes ')+review.join(', ')+'. See the scene list below.':
        'Five scenes ready. Use Edit for titles, actions and props.';
      if(kit)$('message').textContent=kit.activeLesson(timeline)?'Whiteboard ready. Select Classic for scene edits.':'Use the pencil on a scene to edit its actions and props.';
      if($('voiceSel').value && timeline.scenes.some(s=>!s.audio) && !await synthesizeAll())return;
      playhead=0;drawAt(0);
      if(kit){playSelection(index);document.dispatchEvent(new CustomEvent('animation_preview',{detail:kit.changedEnding(board)}))}
    });
  };
  if($('ask')) $('ask').onclick=()=>{
    run(async()=>{
      const topic=$('topic').value.trim();
      if(topic.length<3)throw new Error('Enter at least three characters.');
      $('message').textContent='Writing and checking your scenes…';
      const r=await fetch('/api/storyboard',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({topic}),signal:AbortSignal.timeout(195000)});
      const data=await r.json().catch(()=>null);
      if(!r.ok || !data?.board)throw new Error(data?.error||'Generation unavailable. Please try again later.');
      await showBoard(data.board,'AI draft');
      $('message').textContent='Five scenes ready · '+data.provider+' · '+data.attempt+' model call(s). Review the script before sharing.';
      if($('voiceSel').value)await synthesizeAll();
      playhead=0;drawAt(0);
    });
  };
  for(const [id,file] of [['focus','focus'],['sample','example']]){
    $(id).onclick=()=>loadExample('Hand-directed',async()=>{
      const res=await fetch('/'+file+'.json');
      if(!res.ok)throw Error('Demo unavailable. Try reloading.');
      return res.json();
    });
  }
  $('style').onchange=()=>{clearDownload();styleId=$('style').value;prevCanvasKey='';kit?.strip(timeline,rawBoard,styleId);drawAt(playhead);};
  $('voiceSel').onchange=()=>{stopPlayback();clearDownload();$('ttsStatus').textContent='';if(kit)playhead=0;rebuildTimeline();pending();};
  $('sfxToggle').onchange=()=>{stopPlayback();clearDownload();};
  $('ttsBtn').onclick=()=>run(synthesizeAll);
  $('exportBtn').onclick=()=>run(async()=>{
    if($('voiceSel').value && timeline.scenes.some(s=>!s.audio) && !await synthesizeAll())return;
    if($('script').value.trim()!==applied||styleId!==$('style').value||timeline.scenes.some((e,i)=>e.scene!==sb.scenes[i]))
      throw Error('Apply the script and review your preview first.');
    const theme=getTheme(styleId);
    const probe=document.createElement('canvas').getContext('2d');
    const measure=font=>(text,size)=>{
      probe.font=size+'px '+font;
      return probe.measureText(text).width;
    };
    check(rawBoard,sb,{fps:$('quality').value==='lite'?24:FPS,
      sceneDurs:timeline.scenes.map(s=>s.sceneDur),sceneCues:timeline.scenes.map(s=>s.cues),
      measure:measure(theme.fontDisplay),captionMeasure:measure(theme.fontSub)});
    await exportMp4();
  });
  $('exportCancelBtn').onclick=()=>{exportCancelled=true;};
  if(kit){
    const initial=kit.bind({stopPlayback,clearDownload,fromScript,
      setSound(on){
        if(previewGain)previewGain.gain.value=on?1:0;
        if(on&&playing&&audioCtx.state!=='running')startPlayback(playhead);
      },
      redraw(){prevCanvasKey='';kit.strip(timeline,rawBoard,styleId);drawAt(playhead);pending()},
      seek(i){if(timeline&&!busy){stopPlayback();playhead=timeline.scenes[i].start+.35;drawAt(playhead)}}
    });
    $('form').inert=false;
    await run(async()=>{
      await showBoard(fromScript(initial),'Script');
      $('voiceSel').value='af_heart';
      await synthesizeAll();
    });
  }else $('fillScript').click();
}

wire();
await loadFonts();
if(studio) initStudio();
else (await import('./local.mjs')).init({$,validateStoryboard,CATALOGS,setStoryboard,loadStoryboardText,stopPlayback,rebuildTimeline,synthesizeAll,exportMp4,cancel:()=>{exportCancelled=true;}});
