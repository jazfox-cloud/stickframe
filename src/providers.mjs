// Storyboard providers: how a topic/script becomes storyboard JSON.
// The renderer only ever consumes validated JSON, so swapping providers
// (e.g. connecting a real LLM API later) needs zero renderer changes.
//
// Providers:
//   file    read storyboard JSON from disk (human- or LLM-authored)
//   manual  print the filled prompt; a human pastes it into any LLM and
//           saves the JSON reply, then re-runs with --storyboard
//   api     STUB — no key configured. Paid API calls require Jazfox to
//           confirm provider + estimated cost + budget cap first.
//   rules   deterministic rule-based baseline (NOT an LLM): sentence split +
//           keyword heuristics. Exists so the pipeline runs end-to-end
//           offline; quality is deliberately basic and labeled as such.

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

export async function storyboardFromFile(file) {
  const raw = await readFile(file, 'utf8');
  try { return JSON.parse(raw); }
  catch (e) { throw new Error(`storyboard file ${file} is not valid JSON: ${e.message}`); }
}

export async function buildPrompt(scriptOrTopic, mode) {
  const template = await readFile(path.join(root, 'prompts/storyboard-prompt.md'), 'utf8');
  return template
    .replace('{{MODE}}', mode)
    .replace('{{INPUT}}', scriptOrTopic);
}

export async function storyboardManual(scriptOrTopic, mode) {
  const prompt = await buildPrompt(scriptOrTopic, mode);
  console.log('----- COPY THIS PROMPT INTO ANY LLM, SAVE ITS JSON REPLY, THEN RUN:');
  console.log('----- node generate.mjs --storyboard <saved.json> --style color --out out.mp4');
  console.log(prompt);
  throw new Error('manual provider: waiting for storyboard JSON (see prompt above)');
}

export async function storyboardApi() {
  throw new Error(
    'api provider is not connected: no API key configured. ' +
    'Per project rules, paid API calls need provider + estimated cost + budget cap confirmed first. ' +
    'Use --provider manual (paste prompt into an LLM yourself) or --provider rules (offline baseline), ' +
    'or supply --storyboard <file.json>.'
  );
}

// ---------------------------------------------------------- rules baseline
const BG_KEYWORDS = [
  [/office|desk|work|job|email|meeting/i, 'office'],
  [/street|city|walk|outside|town/i, 'street'],
  [/park|tree|nature|garden/i, 'park'],
  [/school|class|learn|study|teach/i, 'classroom'],
  [/kitchen|cook|food|eat|coffee/i, 'kitchen'],
  [/space|star|moon|planet|universe/i, 'space'],
  [/gym|muscle|exercise|workout|strong/i, 'gym'],
  [/home|room|house|sofa/i, 'room'],
];
const PROP_KEYWORDS = [
  [/phone/i, 'phone'], [/computer|laptop/i, 'laptop'], [/book|read/i, 'book'],
  [/money|dollar|price|cost|pay/i, 'coins'], [/time|clock|hour|minute/i, 'clock'],
  [/idea|think|brain/i, 'brain'], [/heart|love/i, 'heart'],
  [/battery|energy|power/i, 'battery'], [/coffee/i, 'coffee'],
  [/key/i, 'key'], [/box/i, 'box'], [/calendar|day|week/i, 'calendar'],
];
const ACTION_ROTATION = ['explain', 'point', 'think', 'explain', 'shrug', 'explain', 'celebrate'];

export function storyboardRules(script) {
  const sentences = script.match(/[^.!?]+[.!?]+/g)?.map((s) => s.trim()).filter(Boolean) ?? [script.trim()];
  // merge very short sentences into neighbours so scenes stay 3-7s
  const merged = [];
  for (const s of sentences) {
    if (merged.length && (merged[merged.length - 1].split(/\s+/).length < 7 || s.split(/\s+/).length < 4)) {
      merged[merged.length - 1] += ' ' + s;
    } else merged.push(s);
  }
  const scenes = merged.map((narration, i) => {
    const bg = BG_KEYWORDS.find(([re]) => re.test(narration))?.[1] ?? (i % 2 ? 'room' : 'plain');
    const prop = PROP_KEYWORDS.find(([re]) => re.test(narration))?.[1];
    const isQuestion = narration.includes('?');
    const isLast = i === merged.length - 1;
    return {
      narration,
      background: bg,
      transition: i === 0 ? 'cut' : 'fade',
      camera: i % 3 === 2
        ? { from: { x: 540, y: 960, zoom: 1 }, to: { x: 540, y: 900, zoom: 1.18 } }
        : { from: { x: 540, y: 960, zoom: 1 }, to: { x: 540, y: 960, zoom: 1 } },
      characters: [{
        id: 'narrator', x: prop ? 380 : 540, facing: 1,
        actions: [{ action: isLast ? 'celebrate' : ACTION_ROTATION[i % ACTION_ROTATION.length], at: 0 }],
        expressions: [{ expression: isQuestion ? 'thinking' : isLast ? 'excited' : 'happy', at: 0 }],
        ...(prop ? { hold: prop, holdAt: 0.25 } : {}),
      }],
    };
  });
  return {
    version: 1,
    title: 'Rule-based baseline (no LLM)',
    characters: { narrator: { look: { hair: 'spiky', shirt: 'blue' } } },
    scenes,
  };
}
