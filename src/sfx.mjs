// Synthesized sound effects — no audio files, everything generated in code.
// Pure PCM synthesis (isomorphic): Node export mixes these into the voice
// track; the browser build mirrors them with Web Audio oscillators/noise.
// Keep SFX subtle: they punctuate visual events, never compete with voice.

import { rng } from './drawutil.mjs';

function envelope(n, attack, decayPow = 2.2) {
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const f = i / n;
    out[i] = f < attack ? f / attack : Math.pow(1 - (f - attack) / (1 - attack), decayPow);
  }
  return out;
}

export function synthSfx(type, sampleRate = 24000) {
  const dur = { pop: 0.11, ding: 0.55, success: 0.42, whoosh: 0.38, click: 0.04, boing: 0.34 }[type] ?? 0.15;
  const n = Math.floor(dur * sampleRate);
  const out = new Float32Array(n);
  const env = envelope(n, type === 'whoosh' ? 0.35 : 0.04);
  let phase = 0;
  const rand = rng(12345);
  let lp = 0; // one-pole lowpass state for whoosh
  for (let i = 0; i < n; i++) {
    const t = i / sampleRate, f = i / n;
    let v = 0;
    switch (type) {
      case 'pop': {
        const freq = 540 * Math.pow(0.34, f); // pitch drop
        phase += (2 * Math.PI * freq) / sampleRate;
        v = Math.sin(phase) * 0.9;
        break;
      }
      case 'ding': {
        v = Math.sin(2 * Math.PI * 1568 * t) * 0.62
          + Math.sin(2 * Math.PI * 2093 * t) * 0.3 * Math.exp(-t * 9)
          + Math.sin(2 * Math.PI * 3136 * t) * 0.14 * Math.exp(-t * 16);
        break;
      }
      case 'success': {
        const note = t < 0.14 ? 880 : 1318.5;
        const nt = t < 0.14 ? t : t - 0.14;
        v = (Math.sin(2 * Math.PI * note * nt) * 0.6 + Math.sin(2 * Math.PI * note * 2 * nt) * 0.18) * Math.exp(-nt * 5);
        break;
      }
      case 'whoosh': {
        const noise = rand() * 2 - 1;
        const cutoff = 0.04 + 0.3 * Math.sin(f * Math.PI); // sweep up then down
        lp += cutoff * (noise - lp);
        v = lp * 1.6;
        break;
      }
      case 'click': {
        v = Math.sin(2 * Math.PI * 2100 * t) * 0.7;
        break;
      }
      case 'boing': {
        const freq = 290 * Math.pow(0.32, f) * (1 + 0.24 * Math.sin(2 * Math.PI * 26 * t) * (1 - f));
        phase += (2 * Math.PI * freq) / sampleRate;
        v = Math.sin(phase) * 0.85;
        break;
      }
      default: v = 0;
    }
    out[i] = v * env[i];
  }
  return out;
}

// Derive SFX events from a normalized storyboard + timeline.
// Explicit scene.sfx cues plus automatic punctuation for visual events.
// Returns [{type, time (sec, global), gain}] sorted, de-duplicated.
export function deriveSfxEvents(sb, sceneStarts, sceneDurs) {
  const events = [];
  sb.scenes.forEach((scene, i) => {
    const start = sceneStarts[i], dur = sceneDurs[i];
    for (const fx of scene.sfx ?? []) {
      events.push({ type: fx.type, time: start + fx.at * dur, gain: fx.gain ?? 0.5 });
    }
    if (i > 0 && scene.transition === 'slide') events.push({ type: 'whoosh', time: start, gain: 0.32 });
    if (i > 0 && scene.transition === 'erase') events.push({ type: 'whoosh', time: start, gain: 0.2 });
    for (const p of scene.props) {
      if (p.appearAt > 0.02) {
        events.push({ type: p.id === 'checkmark' ? 'ding' : 'pop', time: start + p.appearAt * dur, gain: 0.34 });
      }
    }
    if (scene.text?.content) {
      events.push({ type: 'pop', time: start + (scene.text.appearAt ?? 0.12) * dur, gain: 0.3 });
    }
    if (scene.diagram && !['thought-bubble', 'callout'].includes(scene.diagram.type)) {
      events.push({ type: 'ding', time: start + 0.72 * dur, gain: 0.3 });
    }
    // V2 contact-synced cues: sounds land on the visual contact frame.
    if (scene.diagram?.type === 'name-link') {
      // knot ties at diagram progress ~0.72; progress = frac/0.72 -> frac .52
      events.push({ type: 'pop', time: start + 0.52 * dur, gain: 0.36 });
      events.push({ type: 'ding', time: start + 0.58 * dur, gain: 0.3 });
    }
    if (scene.diagram?.type === 'attention-split') {
      events.push({ type: 'whoosh', time: start + 0.08 * dur, gain: 0.22 });
    }
    for (const p of scene.props) {
      if (p.xTo !== null && p.xTo !== undefined) {
        events.push({ type: 'whoosh', time: start + (p.moveAt ?? 0.4) * dur, gain: 0.26 });
      }
    }
    for (const ch of scene.characters) {
      if (ch.hold && ch.holdAt > 0.02) events.push({ type: 'click', time: start + ch.holdAt * dur, gain: 0.25 });
      for (const a of ch.actions ?? []) {
        if (a.action === 'handshake') {
          // palms meet at ~22% into the action segment; soft double-pat
          const segDur = dur * 0.5;
          events.push({ type: 'click', time: start + a.at * dur + 0.22 * segDur, gain: 0.42 });
          events.push({ type: 'pop', time: start + a.at * dur + 0.3 * segDur, gain: 0.28 });
        }
        if (a.action === 'celebrate') {
          events.push({ type: 'boing', time: start + a.at * dur + 0.24, gain: 0.3 });
        }
      }
      // footstep taps while translating (walk/run/carry/push with xTo)
      const moving = (ch.actions ?? []).some((a) => ['walk', 'run', 'carry', 'push'].includes(a.action));
      if (moving && ch.xTo !== null && ch.xTo !== undefined && Math.abs(ch.xTo - ch.x) > 60) {
        const steps = Math.max(2, Math.round(Math.abs(ch.xTo - ch.x) / 150));
        for (let sIdx = 0; sIdx < steps; sIdx++) {
          events.push({ type: 'click', time: start + ((sIdx + 0.5) / steps) * dur * 0.55, gain: 0.13 });
        }
      }
    }
  });
  events.sort((a, b) => a.time - b.time);
  // drop near-duplicates of the same type (keep the louder)
  const out = [];
  for (const e of events) {
    const dup = out.find((o) => o.type === e.type && Math.abs(o.time - e.time) < 0.16);
    if (dup) { dup.gain = Math.max(dup.gain, e.gain); continue; }
    out.push(e);
  }
  return out;
}

// Mix SFX events into a mono Float32Array track in place, soft-clipped.
export function mixSfx(track, sampleRate, events) {
  const cache = {};
  for (const e of events) {
    cache[e.type] ??= synthSfx(e.type, sampleRate);
    const buf = cache[e.type];
    const off = Math.floor(e.time * sampleRate);
    for (let i = 0; i < buf.length && off + i < track.length; i++) {
      if (off + i < 0) continue;
      track[off + i] += buf[i] * e.gain;
    }
  }
  // soft clip to avoid harsh peaks before loudness normalization
  for (let i = 0; i < track.length; i++) {
    const v = track[i];
    if (v > 0.92 || v < -0.92) track[i] = Math.sign(v) * (0.92 + 0.08 * Math.tanh((Math.abs(v) - 0.92) / 0.08));
  }
  return track;
}
