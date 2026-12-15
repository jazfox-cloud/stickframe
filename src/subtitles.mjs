// Subtitle chunking + timing. The TTS engines available locally do not
// expose word timestamps, so phrases and words are timed proportionally to
// word count within each scene's measured audio duration. This is stated
// in the README; swapping in a TTS with real timings only changes this file.

const MAX_WORDS = 7;
const MAX_CHARS = 46;

// Split narration into display phrases: respect punctuation, then cap size.
export function chunkNarration(text) {
  // display cleanup: ellipsis as one glyph, drop quote marks (TTS keeps them)
  const clean = text.replace(/\.\.\./g, '…').replace(/["“”]/g, '');
  const parts = clean.match(/[^.!?,;:—-]+[.!?,;:—-]?/g)?.map((s) => s.trim()).filter(Boolean) ?? [clean];
  const chunks = [];
  for (const part of parts) {
    const words = part.split(/\s+/);
    let cur = [];
    for (const w of words) {
      if (cur.length >= MAX_WORDS || (cur.join(' ').length + w.length > MAX_CHARS && cur.length)) {
        chunks.push(cur.join(' ')); cur = [];
      }
      cur.push(w);
    }
    if (cur.length) {
      // merge a tiny tail into previous chunk if it fits
      if (cur.length <= 2 && chunks.length && (chunks[chunks.length - 1] + ' ' + cur.join(' ')).length <= MAX_CHARS + 8) {
        chunks[chunks.length - 1] += ' ' + cur.join(' ');
      } else chunks.push(cur.join(' '));
    }
  }
  return chunks;
}

// Build timed subtitle cues for one scene.
// Returns [{text, start, end, words:[{w,start,end}]}] in scene-local seconds.
export function buildCues(narration, sceneDur) {
  const chunks = chunkNarration(narration);
  const counts = chunks.map((c) => c.split(/\s+/).length);
  const total = counts.reduce((a, b) => a + b, 0) || 1;
  const t0 = 0.04, t1 = Math.max(t0 + 0.3, sceneDur - 0.08);
  let acc = 0;
  return chunks.map((text, i) => {
    const start = t0 + (acc / total) * (t1 - t0);
    acc += counts[i];
    const end = t0 + (acc / total) * (t1 - t0);
    const ws = text.split(/\s+/);
    const words = ws.map((w, j) => ({
      w,
      start: start + (j / ws.length) * (end - start),
      end: start + ((j + 1) / ws.length) * (end - start),
    }));
    return { text, start, end, words };
  });
}

export function cueAt(cues, t) {
  return cues.find((c) => t >= c.start && t < c.end) ?? null;
}
