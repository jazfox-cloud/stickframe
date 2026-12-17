// Storyboard DSL: the ONLY thing an LLM (or human) produces. The renderer
// executes no model-generated code — it interprets this JSON deterministically.
//
// {
//   "version": 1,
//   "title": "Why You Forget Names",
//   "characters": {                      // cast: consistent looks by id
//     "narrator": {"look": {"hair": "spiky", "shirt": "blue", "glasses": false}},
//     "friend":   {"look": {"hair": "bun", "shirt": "pink"}}
//   },
//   "scenes": [{
//     "narration": "You meet someone new, and they tell you their name.",
//     "background": "street",            // library background id
//     "transition": "cut",               // cut | fade | slide | erase
//     "camera": {"from": {"x":540,"y":960,"zoom":1},
//                "to":   {"x":540,"y":880,"zoom":1.25}},   // push-in
//     "text": {"content": "3 SECONDS", "position": "top"},  // or null
//     "diagram": {"type": "bar-chart", "x": 540, "y": 680, "scale": 1,
//                 "qualitative": true,   // no numbers shown; numeric charts
//                 "items": [{"label":"Their face","value":80},  // need a
//                           {"label":"Their name","value":20}]}, // source record
//     "props": [{"id":"phone","x":780,"y":1180,"scale":1,"flip":false,
//                "appearAt":0.3}],
//     "characters": [{
//       "id": "narrator",
//       "x": 360, "xTo": 620,            // px, or "left"|"center"|"right";
//                                        // xTo = walk/drift target by scene end
//       "y": 0,                          // offset from ground line (neg = up)
//       "scale": 1, "facing": 1,         // facing 1 = right, -1 = left
//       "actions": [{"action":"walk","at":0},{"action":"wave","at":0.5}],
//       "expressions": [{"expression":"happy","at":0},
//                       {"expression":"surprised","at":0.65}],
//       "hold": "phone", "holdAt": 0.4   // prop attached to hand(s)
//     }]
//   }]
// }
// All "at" values are fractions 0..1 of the scene duration, because scene
// duration is only known after TTS. Coordinates are design px (1080x1920,
// ground line y=1520, subtitle zone y>1620 — keep action above it).

import { validSequence } from './sequence.mjs';
import { ACTION_IDS, EXPRESSIONS } from './rig.mjs';

export const TRANSITIONS = ['cut', 'fade', 'slide', 'erase'];
export const SFX_TYPES = ['pop', 'whoosh', 'ding', 'success', 'click', 'boing'];
export const REACH_LIMBS = ['handR', 'handL', 'footR', 'footL'];
export const CAMERA_SHOTS = ['wide', 'medium', 'close-up', 'face', 'thought', 'prop-closeup', 'two-medium'];
export const HAIR_STYLES = ['none', 'cap', 'bun', 'spiky', 'mohawk'];
export const SHIRT_COLORS = ['red', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink', 'brown'];
// Prop state variants (DSL contract; library.mjs draws exactly these).
// A prop absent from this map has NO state variants: setting state /
// stateTo on it is a validation error, not a silent no-op.
export const PROP_STATES = {
  'phone': ['off', 'lit', 'message'],
  'open-book': ['reading', 'lost', 'page-turn', 'done', 'closed', 'recall'],
  'laptop': ['closed', 'open', 'working'],
  'box': ['open', 'closed', 'full'],
  'tote-bag': ['open', 'closed', 'full'],
  'door': ['closed', 'open'],
};
export const DEFAULT_STATE_DUR = 0.15;
// Props held with both hands when grip is omitted (renderer mirrors this).
export const TWO_HAND_PROPS = ['box', 'book', 'open-book', 'laptop', 'dumbbell', 'brain', 'heart', 'battery'];
export const DEFAULT_RELEASE_DUR = 0.12;
// Round 3: same-scene pickup / container retrieve. pickup.at is the
// contact instant (item rests visible before it); retrieve.at is when
// the stored item starts emerging from the container mouth.
export const DEFAULT_PICKUP_DUR = 0.18;
export const DEFAULT_RETRIEVE_DUR = 0.18;
export const CONTAINER_PROPS = ['box', 'tote-bag'];
export const HOLD_GRIPS = ['both', 'handR', 'handL'];
const X_KEYWORDS = { left: 300, center: 540, right: 780 };

export class StoryboardError extends Error {}

// ------------------------------------------------- statistics integrity
// A number on screen is a factual claim. Numeric diagrams are allowed ONLY
// with a full source record identifying a real publication; there is no
// bare "sourced": true escape hatch (that flag alone proved nothing).
//   "source": {"name": "Journal / publisher name",
//              "url": "https://…",            // where the statistic lives
//              "value": "85% of …",           // the statistic as published
//              "checkedAt": "2026-12-14"}     // YYYY-MM-DD it was verified
// Otherwise the diagram must be qualitative (no numbers shown) or use
// qualitative words ("almost everything" / "almost nothing").
// Returns a list of problems ([] = valid record). LLM-repair-friendly:
// each problem says exactly what to add.
export function validateSourceRecord(source) {
  const problems = [];
  if (!source || typeof source !== 'object' || Array.isArray(source)) {
    return ['source record is missing: add "source": {"name": "<publication>", "url": "https://…", "value": "<statistic as published>", "checkedAt": "YYYY-MM-DD"}'];
  }
  for (const field of ['name', 'url', 'value', 'checkedAt']) {
    if (typeof source[field] !== 'string' || !source[field].trim())
      problems.push(`source.${field} must be a non-empty string`);
  }
  if (typeof source.url === 'string' && source.url.trim()) {
    let ok = false;
    try { ok = ['http:', 'https:'].includes(new URL(source.url.trim()).protocol); } catch { ok = false; }
    if (!ok) problems.push(`source.url "${source.url}" must be an http(s) URL of the publication`);
  }
  if (typeof source.checkedAt === 'string' && source.checkedAt.trim()) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(source.checkedAt.trim());
    const valid = m && !Number.isNaN(Date.parse(`${m[1]}-${m[2]}-${m[3]}T00:00:00Z`)) &&
      new Date(`${m[1]}-${m[2]}-${m[3]}T00:00:00Z`).toISOString().slice(0, 10) === source.checkedAt.trim();
    if (!valid) problems.push(`source.checkedAt "${source.checkedAt}" must be a real date in YYYY-MM-DD format`);
  }
  return problems;
}

// Statistic-like token: a % sign, a number >= 100, or a decimal. Small
// integers ("3 SECONDS", "DAY 1") are rhetoric, not statistics.
export function containsStatisticToken(text) {
  if (typeof text !== 'string') return false;
  if (text.includes('%')) return true;
  if (/\d+\.\d+/.test(text)) return true;
  for (const m of text.matchAll(/\d[\d,]*(?:\.\d+)?/g)) {
    if (parseFloat(m[0].replace(/,/g, '')) >= 100) return true;
  }
  return false;
}

// All numbers in a text (for source-value consistency checks).
export function numbersIn(text) {
  if (typeof text !== 'string' && typeof text !== 'number') return [];
  return [...String(text).matchAll(/\d[\d,]*(?:\.\d+)?/g)]
    .map((m) => parseFloat(m[0].replace(/,/g, ''))).filter(Number.isFinite);
}
// Statistic-like numbers only (% / >=100 / decimal), mirroring
// containsStatisticToken but returning the values.
export function statisticNumbersIn(text) {
  if (typeof text !== 'string') return [];
  const out = [];
  for (const m of text.matchAll(/(\d[\d,]*(?:\.\d+)?)(\s*%)?/g)) {
    const v = parseFloat(m[1].replace(/,/g, ''));
    if (m[2] || v >= 100 || m[1].includes('.')) out.push(v);
  }
  return out;
}
// A displayed number is consistent with a source record when the same
// number appears in source.value (85 matches "85%", 0.85 matches "85%").
export function numberMatchesSource(value, source) {
  const nums = numbersIn(source?.value);
  return nums.some((n) => Math.abs(n - value) < 0.01 ||
    Math.abs(n - value * 100) < 0.01 || Math.abs(n / 100 - value) < 0.0001);
}

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const typeName = (v) => Array.isArray(v) ? 'array' : v === null ? 'null' : typeof v;

const SOURCE_HINT = 'either add a full source record "source": {"name": "<real publication>", "url": "https://…", "value": "<statistic as published>", "checkedAt": "YYYY-MM-DD"} for a statistic you actually know from that publication, or remove the numbers (qualitative:true / qualitative words like "almost everything"). Never invent a statistic or a source.';

// catalogs: {backgrounds:[], props:[], diagrams:[]} from library.mjs
// Robust to non-standard model output: every container type is checked
// explicitly (scenes as an object, props as a string, ...) and reported
// as a repair-feeding error — never an uncaught TypeError that callers
// could mistake for "valid".
export function validateStoryboard(sb, catalogs) {
  const errs = [];
  const err = (m) => errs.push(m);
  if (!isPlainObject(sb)) throw new StoryboardError(`invalid storyboard:\n- storyboard must be a JSON object, got ${typeName(sb)}`);
  if (sb.version !== 1) err(`version must be 1, got ${JSON.stringify(sb.version)}`);
  if (sb.title !== undefined && typeof sb.title !== 'string') err(`title must be a string, got ${typeName(sb.title)}`);
  if (!Array.isArray(sb.scenes) || sb.scenes.length === 0)
    err(`scenes must be a non-empty array of scene objects, got ${typeName(sb.scenes)}`);
  if (sb.characters !== undefined && !isPlainObject(sb.characters))
    err(`characters must be an object mapping id -> {look}, got ${typeName(sb.characters)}`);
  const cast = isPlainObject(sb.characters) ? sb.characters : {};
  // Cross-scene item registry (B): one physical object keeps identity,
  // prop type, size and orientation across scenes. Appearances refer
  // to it with "item": "<id>" on a scene prop or a hold; state and
  // resting position must continue from the previous appearance.
  if (sb.items !== undefined && !isPlainObject(sb.items))
    err(`items must be an object mapping id -> {prop, scale?, flip?}, got ${typeName(sb.items)}`);
  const items = isPlainObject(sb.items) ? sb.items : {};
  for (const [id, it] of Object.entries(items)) {
    if (!isPlainObject(it)) { err(`items.${id} must be an object {prop, scale?, flip?}`); continue; }
    if (typeof it.prop !== 'string' || (catalogs && !catalogs.props.includes(it.prop)))
      err(`items.${id}.prop "${it.prop}" unknown prop`);
    if (it.scale !== undefined && !(typeof it.scale === 'number' && it.scale > 0 && it.scale <= 3))
      err(`items.${id}.scale must be a number in (0, 3]`);
    if (it.flip !== undefined && typeof it.flip !== 'boolean')
      err(`items.${id}.flip must be a boolean (orientation is fixed per item)`);
  }
  const itemApps = []; // {item, scene, at, end, startState, endState, resting, scale, flip, what}
  const resolveItem = (what, o) => {
    if (o.item === undefined || o.item === null) return o.id ?? null;
    const it = items[o.item];
    if (!it) { err(`${what} item "${o.item}" not declared in top-level items`); return o.id ?? null; }
    if (o.id !== undefined && o.id !== null && o.id !== it.prop)
      err(`${what} id "${o.id}" conflicts with items.${o.item}.prop "${it.prop}" — an item never changes what it is`);
    if (o.scale !== undefined && o.scale !== null && it.scale !== undefined &&
        Math.abs(o.scale - it.scale) > 0.001)
      err(`${what} scale ${o.scale} differs from items.${o.item}.scale ${it.scale} — the same object keeps its size across scenes`);
    if (o.flip !== undefined && o.flip !== null && it.flip !== undefined && o.flip !== it.flip)
      err(`${what} flip ${o.flip} differs from items.${o.item}.flip ${it.flip} — orientation is preserved`);
    return it.prop;
  };
  for (const [id, c] of Object.entries(cast)) {
    if (!isPlainObject(c)) { err(`characters.${id} must be an object, got ${typeName(c)}`); continue; }
    const look = isPlainObject(c.look) ? c.look : {};
    if (c.look !== undefined && !isPlainObject(c.look)) err(`characters.${id}.look must be an object, got ${typeName(c.look)}`);
    if (look.hair && !HAIR_STYLES.includes(look.hair)) err(`characters.${id}.look.hair "${look.hair}" not in ${HAIR_STYLES}`);
    if (look.shirt && !SHIRT_COLORS.includes(look.shirt)) err(`characters.${id}.look.shirt "${look.shirt}" not in ${SHIRT_COLORS}`);
  }

  // Statistics integrity, everywhere a number can reach the viewer:
  // title, narration (spoken + captions derive from it), on-screen text,
  // and every diagram field (title/text/labels/captions/values).
  // Covering source: sb.source for the title; scene.source (or the
  // scene diagram's source) for narration/text; diagram.source for
  // diagram fields. Displayed numbers must also MATCH source.value.
  const checkStatText = (what, text, source) => {
    const nums = statisticNumbersIn(text);
    if (!nums.length) return;
    const problems = validateSourceRecord(source);
    if (problems.length) {
      err(`${what} "${text}" contains a statistic (${nums.join(', ')}) without a valid source record. Fix: ${SOURCE_HINT} Problems: ${problems.join('; ')}`);
      return;
    }
    for (const n of nums) {
      if (!numberMatchesSource(n, source))
        err(`${what} "${text}" shows ${n}, which does not appear in source.value "${source.value}" — displayed data must match the cited source, or remove the number`);
    }
  };
  checkStatText('title', sb.title, sb.source);

  const scenes = Array.isArray(sb.scenes) ? sb.scenes : [];
  scenes.forEach((sc, i) => {
    const at = `scenes[${i}]`;
    if (!isPlainObject(sc)) { err(`${at} must be an object, got ${typeName(sc)}`); return; }
    if (typeof sc.narration !== 'string' || !sc.narration.trim()) err(`${at}.narration must be non-empty text`);
    if (sc.background && catalogs && !catalogs.backgrounds.includes(sc.background))
      err(`${at}.background "${sc.background}" unknown (have: ${catalogs.backgrounds.join(', ')})`);
    if (sc.transition && !TRANSITIONS.includes(sc.transition)) err(`${at}.transition "${sc.transition}" not in ${TRANSITIONS}`);
    if (sc.diagram !== undefined && sc.diagram !== null && !isPlainObject(sc.diagram))
      err(`${at}.diagram must be an object or null, got ${typeName(sc.diagram)}`);
    const diagram = isPlainObject(sc.diagram) ? sc.diagram : null;
    if (diagram && catalogs && !catalogs.diagrams.includes(diagram.type))
      err(`${at}.diagram.type "${diagram.type}" unknown (have: ${catalogs.diagrams.join(', ')})`);
    if (diagram?.type==='sequence' && !validSequence(diagram))
      err(at + '.diagram.sequence requires matching qualitative poses for a supported subject');
    if (diagram?.type === 'change' && (!['extend','shrink','closer','apart','rise','fall','compress','compressed','release','rest','fill','drain','float-up','float-down','rotate'].includes(diagram.change) ||
        diagram.qualitative !== true || diagram.items?.length))
      err(at + '.diagram.change requires a known qualitative direction without data');
    if (diagram?.change==='rotate' && (diagram.type!=='change' ||
        !['start','steady','faster','slower','stop','still'].includes(diagram.spin) ||
        typeof diagram.reverse!=='boolean'))
      err(at + '.diagram.rotate requires a direction and spin mode');
    if (diagram?.flow != null && (diagram.type!=='arrow-flow' || diagram.items?.length!==2 ||
        !['moving','slow','blocked'].includes(diagram.flow)))
      err(at + '.diagram.flow requires two endpoints and a known flow mode');
    if (diagram?.items !== undefined && !Array.isArray(diagram.items))
      err(`${at}.diagram.items must be an array, got ${typeName(diagram.items)}`);
    if (sc.text !== undefined && sc.text !== null && !isPlainObject(sc.text))
      err(`${at}.text must be an object {content, position} or null, got ${typeName(sc.text)}`);
    if (isPlainObject(sc.text) && typeof sc.text.content !== 'string')
      err(`${at}.text.content must be a string, got ${typeName(sc.text.content)}`);
    if (sc.camera !== undefined && sc.camera !== null && !isPlainObject(sc.camera))
      err(`${at}.camera must be an object, got ${typeName(sc.camera)}`);
    if (isPlainObject(sc.camera)) {
      const SHOTS = ['wide','medium','close-up','face','thought','prop-closeup','two-medium'];
      if (sc.camera.shot !== undefined && sc.camera.shot !== null && !SHOTS.includes(sc.camera.shot))
        err(`${at}.camera.shot "${sc.camera.shot}" not in ${SHOTS}`);
      if (sc.camera.focus !== undefined && sc.camera.focus !== null) {
        if (!Array.isArray(sc.camera.focus)) err(`${at}.camera.focus must be an array of {at,x,y} keyframes`);
        else for (const k of sc.camera.focus)
          if (!isPlainObject(k) || ![k.at,k.x,k.y].every(v => typeof v === 'number' && Number.isFinite(v)))
            err(`${at}.camera.focus keyframes need finite {at,x,y}`);
      }
    }
    if (sc.process !== undefined && sc.process !== null) {
      const pr = sc.process;
      if (!isPlainObject(pr)) err(`${at}.process must be an object {type:'pour'|'linkage', at, dur, ...}`);
      else {
        if (!['pour','linkage'].includes(pr.type))
          err(`${at}.process.type "${pr.type}" must be pour|linkage`);
        const pAt = pr.at ?? 0, pDur = pr.dur ?? 0.4;
        if (!(typeof pAt === 'number' && pAt >= 0 && pAt < 1)) err(`${at}.process.at must be in [0,1)`);
        if (!(typeof pDur === 'number' && pDur > 0 && pDur <= 1)) err(`${at}.process.dur must be in (0,1]`);
        if (typeof pAt === 'number' && typeof pDur === 'number' && pAt + pDur > 1.0001)
          err(`${at}.process at+dur=${pAt + pDur} exceeds the scene`);
        for (const f of ['tilt','sourceLevel','startLevel','endLevel'])
          if (pr[f] !== undefined && !(typeof pr[f] === 'number' && pr[f] >= 0 && pr[f] <= 1.2))
            err(`${at}.process.${f} must be a number in [0,1.2] (qualitative level, not a statistic)`);
        if (pr.type === 'pour') {
          if (!pr.sourceItem && !pr.source) err(`${at}.process pour needs sourceItem (held item) or source (prop identity)`);
          if (!pr.receiver) err(`${at}.process pour needs receiver (staged prop identity)`);
        }
        if (pr.type === 'linkage' && !pr.prop)
          err(`${at}.process linkage needs prop (staged mechanism identity)`);
      }
    }
    for (const field of ['props', 'characters', 'sfx']) {
      if (sc[field] !== undefined && !Array.isArray(sc[field]))
        err(`${at}.${field} must be an array, got ${typeName(sc[field])}`);
    }
    // ---- numeric / state helpers (raw JSON stage: wrong types and
    // out-of-range values are repair-feeding errors here, never NaNs
    // that render as invisible props) ----
    const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
    const fracField = (what, v, required = false) => {
      if (v === undefined || v === null) {
        if (required) err(`${what} is required (scene fraction 0..1)`);
        return null;
      }
      if (!isNum(v)) { err(`${what} must be a number 0..1, got ${JSON.stringify(v)} (${typeName(v)})`); return null; }
      if (v < 0 || v > 1) { err(`${what}=${v} outside 0..1`); return null; }
      return v;
    };
    const scaleField = (what, v, max = 4) => {
      if (v === undefined || v === null) return null;
      if (!isNum(v) || v <= 0 || v > max) { err(`${what} must be a number in (0, ${max}], got ${JSON.stringify(v)}`); return null; }
      return v;
    };
    const coordField = (what, v, { keywords = false } = {}) => {
      if (v === undefined || v === null) return null;
      if (keywords && typeof v === 'string' && v in X_KEYWORDS) return v;
      if (!isNum(v)) { err(`${what} must be a finite number${keywords ? ' or left|center|right' : ''}, got ${JSON.stringify(v)} (${typeName(v)})`); return null; }
      return v;
    };
    // state/stateTo/stateAt for one prop instance. window = [from, to)
    // the interval in which a switch is visible (hold interval for held
    // props, [appearAt, 1] for scene props).
    const checkPropState = (what, propId, o, winFrom, winTo) => {
      const states = PROP_STATES[propId] ?? null;
      for (const f of ['state', 'stateTo']) {
        if (o[f] === undefined || o[f] === null) continue;
        if (!states) err(`${what} ${f} "${o[f]}" invalid: prop "${propId}" has no state variants (only ${Object.keys(PROP_STATES).join(', ')} do) — remove ${f}`);
        else if (!states.includes(o[f])) err(`${what} ${f} "${o[f]}" invalid for prop "${propId}" (have: ${states.join('|')})`);
      }
      const stateAt = fracField(`${what} stateAt`, o.stateAt);
      if (o.stateTo != null && o.stateAt == null)
        err(`${what} stateTo "${o.stateTo}" requires stateAt (scene fraction when the switch happens)`);
      if (o.stateAt != null && o.stateTo == null)
        err(`${what} stateAt=${o.stateAt} without stateTo has no effect — add stateTo or remove stateAt`);
      if (o.stateDur !== undefined && o.stateDur !== null) {
        if (typeof o.stateDur !== 'number' || !Number.isFinite(o.stateDur) || o.stateDur <= 0 || o.stateDur > 0.5)
          err(`${what} stateDur must be a number in (0, 0.5] (scene fraction the state change animates over)`);
        if (o.stateTo == null)
          err(`${what} stateDur without stateTo/stateAt has no effect`);
      }
      if (stateAt !== null && winFrom !== null && stateAt < winFrom)
        err(`${what} stateAt=${stateAt} is before it appears/is picked up at ${winFrom} — the switch would never be seen`);
      if (stateAt !== null && winTo !== null && stateAt >= winTo)
        err(`${what} stateAt=${stateAt} is at/after the hold ends (until=${winTo}) — a state switch after release is never visible; move stateAt before until or use release.state`);
      return stateAt;
    };
    const checkGripOffset = (what, off) => {
      if (off === undefined || off === null) return;
      if (!isPlainObject(off)) { err(`${what} gripOffset must be an object {dx, dy}, got ${typeName(off)}`); return; }
      for (const f of ['dx', 'dy']) {
        if (off[f] === undefined || off[f] === null) continue;
        // Type only: large-but-finite offsets are a geometry problem
        // for QA (actual projected position), not a schema error.
        if (!isNum(off[f]) || Math.abs(off[f]) > 4000)
          err(`${what} gripOffset.${f} must be a finite number, got ${JSON.stringify(off[f])}`);
      }
    };

    for (const p of Array.isArray(sc.props) ? sc.props : []) {
      if (!isPlainObject(p)) { err(`${at}.props entries must be objects, got ${typeName(p)}`); continue; }
      const propId = resolveItem(`${at}.props "${p.item ?? p.id}"`, p);
      if (catalogs && propId && !catalogs.props.includes(propId)) err(`${at}.props id "${propId}" unknown (have: ${catalogs.props.join(', ')})`);
      if (!propId) err(`${at}.props entries need id or item`);
      const what = `${at}.props "${p.item ?? propId}"`;
      coordField(`${what} x`, p.x, { keywords: true });
      coordField(`${what} y`, p.y);
      coordField(`${what} xTo`, p.xTo, { keywords: true });
      coordField(`${what} yTo`, p.yTo);
      scaleField(`${what} scale`, p.scale);
      const appearAt = fracField(`${what} appearAt`, p.appearAt) ?? 0;
      fracField(`${what} moveAt`, p.moveAt);
      if (p.moveDur !== undefined && p.moveDur !== null && (!isNum(p.moveDur) || p.moveDur <= 0 || p.moveDur > 1))
        err(`${what} moveDur must be a number in (0, 1], got ${JSON.stringify(p.moveDur)}`);
      if (p.instance !== undefined && p.instance !== null && typeof p.instance !== 'string')
        err(`${what} instance must be a string id distinguishing same-type items`);
      checkPropState(what, propId, p, appearAt, 1.0001);
      if (p.item && items[p.item]) itemApps.push({
        item: p.item, scene: i, at: appearAt, end: 1, kind: 'scene',
        startState: p.state ?? null, endState: p.stateTo ?? p.state ?? null,
        resting: { x: p.xTo ?? p.x, y: p.yTo ?? p.y },
        startPos: { x: p.x, y: p.y }, what,
      });
    }
    for (const ch of Array.isArray(sc.characters) ? sc.characters : []) {
      if (!isPlainObject(ch)) { err(`${at}.characters entries must be objects, got ${typeName(ch)}`); continue; }
      if (!cast[ch.id]) err(`${at}.characters id "${ch.id}" not declared in top-level characters cast`);
      for (const field of ['actions', 'expressions', 'reach', 'gaze']) {
        if (ch[field] !== undefined && !Array.isArray(ch[field]))
          err(`${at} character "${ch.id}" ${field} must be an array, got ${typeName(ch[field])}`);
      }
      for (const a of Array.isArray(ch.actions) ? ch.actions : []) {
        if (!isPlainObject(a)) { err(`${at} character "${ch.id}" actions entries must be objects`); continue; }
        if (!ACTION_IDS.includes(a.action)) err(`${at} character "${ch.id}" action "${a.action}" unknown (have: ${ACTION_IDS.join(', ')})`);
        if (!(a.at >= 0 && a.at <= 1)) err(`${at} character "${ch.id}" action at=${a.at} outside 0..1`);
      }
      for (const e of Array.isArray(ch.expressions) ? ch.expressions : []) {
        if (!isPlainObject(e)) { err(`${at} character "${ch.id}" expressions entries must be objects`); continue; }
        if (!EXPRESSIONS.includes(e.expression)) err(`${at} character "${ch.id}" expression "${e.expression}" unknown (have: ${EXPRESSIONS.join(', ')})`);
      }
      // ---- held props: legacy `hold` + holds[] share one occupancy
      // model. Identity = instance ?? id, so two distinct same-type
      // items (phone#a, phone#b) are never conflated, while the same
      // item held twice at once is a duplication error.
      const holdEntries = [];
      const sceneCharIds = (Array.isArray(sc.characters) ? sc.characters : []).map((c) => c?.id);
      const addHold = (what, h, legacy = false) => {
        const propId = resolveItem(what, h);
        if (catalogs && propId && !catalogs.props.includes(propId)) err(`${what} id "${propId}" unknown prop`);
        if (!propId) err(`${what} needs id or item`);
        h = { ...h, id: propId };
        const atF = fracField(`${what} at`, h.at) ?? 0;
        const untilF = fracField(`${what} until`, h.until);
        if (untilF !== null && untilF <= atF)
          err(`${what} hold interval at=${atF} until=${untilF} is reversed/empty — until must be after at (omit until to hold to scene end)`);
        if (h.grip !== undefined && h.grip !== null && !HOLD_GRIPS.includes(h.grip))
          err(`${what} grip "${h.grip}" must be both|handR|handL`);
        scaleField(`${what} scale`, h.scale, 3);
        checkGripOffset(what, h.gripOffset);
        if (h.contact !== undefined && typeof h.contact !== 'boolean')
          err(`${what} contact must be a boolean (derive hand/prop geometry from the prop grip point)`);
        if (h.gripPoint !== undefined && h.gripPoint !== null) {
          if (!isPlainObject(h.gripPoint)) err(`${what} gripPoint must be an object {x, y, bottom?} in prop-local px`);
          else for (const f of ['x','y','bottom'])
            if (h.gripPoint[f] !== undefined && (!isNum(h.gripPoint[f]) || Math.abs(h.gripPoint[f]) > 220))
              err(`${what} gripPoint.${f} must be a finite number within prop-local bounds, got ${JSON.stringify(h.gripPoint[f])}`);
        }
        checkPropState(what, h.id, h, atF, untilF ?? 1.0001);
        if (h.instance !== undefined && h.instance !== null && typeof h.instance !== 'string')
          err(`${what} instance must be a string id distinguishing same-type items`);
        // release: continuous hand-to-set-down handoff (see docs).
        if (h.release !== undefined && h.release !== null) {
          if (legacy) err(`${what} release is only supported on holds[] entries, not legacy hold`);
          if (!isPlainObject(h.release)) err(`${what} release must be an object {x, y, scale?, state?, surface?}, got ${typeName(h.release)}`);
          else {
            coordField(`${what} release.x`, h.release.x);
            coordField(`${what} release.y`, h.release.y);
            if (h.release.x == null || h.release.y == null)
              err(`${what} release requires x and y (set-down point in design px)`);
            scaleField(`${what} release.scale`, h.release.scale, 3);
            if (h.release.state != null) {
              const states = PROP_STATES[h.id] ?? null;
              if (!states || !states.includes(h.release.state))
                err(`${what} release.state "${h.release.state}" invalid for prop "${h.id}"${states ? ` (have: ${states.join('|')})` : ' (no state variants)'}`);
            }
            if (h.release.surface !== undefined && h.release.surface !== null && typeof h.release.surface !== 'string')
              err(`${what} release.surface must be a string label (e.g. "side-table")`);
            if (untilF === null)
              err(`${what} release requires until (the scene fraction the hand lets go, < 1)`);
            else if (untilF >= 1)
              err(`${what} release until=${untilF} leaves no time to see the set-down result — use until < 1`);
          }
          const rd = fracField(what + ' releaseDur', h.releaseDur) ?? DEFAULT_RELEASE_DUR;
          if (rd !== null && (rd <= 0 || rd > 0.5))
            err(`${what} releaseDur=${rd} outside (0, 0.5]`);
          if (rd !== null && untilF !== null && rd > untilF - atF + 1e-10)
            err(`${what} releaseDur=${rd} longer than the hold interval ${atF}..${untilF}`);
        } else if (h.releaseDur !== undefined && h.releaseDur !== null) {
          err(`${what} releaseDur without release has no effect — add release {x, y} or remove releaseDur`);
        }
        if (h.release?.into !== undefined && h.release?.into !== null &&
            typeof h.release.into !== 'string')
          err(`${what} release.into must be the container identity (scene prop instance/item id)`);
        if (h.fromTransfer !== undefined && typeof h.fromTransfer !== 'boolean')
          err(`${what} fromTransfer must be a boolean`);
        // pickup: the item rests on a surface in THIS scene, visible
        // from `at`, the hand makes contact at pickup.at, then it
        // lifts to the palm over pickup.dur. One instance throughout.
        let pickupAt = null, retrieveAt = null;
        const checkTake = (kind, take, defDur) => {
          if (take === undefined || take === null) return null;
          if (legacy) err(`${what} ${kind} is only supported on holds[] entries`);
          if (!isPlainObject(take)) { err(`${what} ${kind} must be an object {x, y, at, dur?}`); return null; }
          if (!h.item && !h.instance)
            err(`${what} ${kind} needs an explicit item or instance identity — one tracked object, one copy`);
          coordField(`${what} ${kind}.x`, take.x);
          coordField(`${what} ${kind}.y`, take.y);
          if (take.x == null || take.y == null)
            err(`${what} ${kind} requires x and y (${kind === 'pickup' ? 'resting point on the surface' : 'container mouth point'} in design px)`);
          scaleField(`${what} ${kind}.scale`, take.scale, 3);
          const tAt = fracField(`${what} ${kind}.at`, take.at, kind === 'pickup');
          const tDur = take.dur ?? defDur;
          if (typeof tDur !== 'number' || !(tDur > 0 && tDur <= 0.5))
            err(`${what} ${kind}.dur must be a number in (0, 0.5]`);
          const start = tAt ?? atF;
          if (kind === 'pickup' && tAt !== null && tAt <= atF)
            err(`${what} pickup.at=${tAt} must be after at=${atF} — the item must rest visible before the hand arrives (early disappearance / pop-in is not a pickup)`);
          if (untilF !== null && start + tDur >= untilF)
            err(`${what} ${kind} must finish before until=${untilF} (${kind}.at+dur=${start}+${tDur}) — leave time to carry/set down`);
          if (h.release && untilF !== null && start + tDur > untilF - (h.releaseDur ?? DEFAULT_RELEASE_DUR) + 1e-9)
            err(what + ' ' + kind + ' must finish before release starts');
          if (start + tDur > 1)
            err(`${what} ${kind}.at+dur=${start}+${tDur} runs past the scene end`);
          if (take.state != null) {
            const states = PROP_STATES[h.id] ?? null;
            if (!states || !states.includes(take.state))
              err(`${what} ${kind}.state "${take.state}" invalid for prop "${h.id}"`);
          }
          if (take.surface !== undefined && take.surface !== null && typeof take.surface !== 'string')
            err(`${what} ${kind}.surface must be a string label`);
          return start;
        };
        pickupAt = checkTake('pickup', h.pickup, DEFAULT_PICKUP_DUR);
        retrieveAt = checkTake('retrieve', h.retrieve, DEFAULT_RETRIEVE_DUR);
        if (h.pickup && h.retrieve)
          err(`${what} cannot both pickup from a surface and retrieve from a container`);
        if ((h.pickup || h.retrieve) && h.fromTransfer)
          err(`${what} fromTransfer hold cannot also pickup/retrieve — the giver already has the item in hand`);
        if (h.retrieve) {
          if (!h.item || !Object.hasOwn(items,h.item))
            err(what + ' retrieve requires a registered item to verify storage history');
          if (typeof h.retrieve.from !== 'string' || !h.retrieve.from)
            err(`${what} retrieve.from must be the container identity (scene prop instance/item id) the item was stored into`);
          if (retrieveAt !== null && Math.abs(retrieveAt - atF) > 0.001)
            err(`${what} retrieve.at=${retrieveAt} must equal at=${atF} — the hold starts when the item emerges`);
        }
        // transfer: hand the item to another character in this scene.
        // The giver hold ends exactly when the receiver hold begins;
        // the renderer eases the item palm-to-palm, one copy only.
        if (h.transfer !== undefined && h.transfer !== null) {
          if (legacy) err(`${what} transfer is only supported on holds[] entries`);
          if (!isPlainObject(h.transfer)) err(`${what} transfer must be an object {to, at, dur?}`);
          else {
            if (untilF === null) err(what + ' transfer requires until');
            if (!sceneCharIds.includes(h.transfer.to) || h.transfer.to === ch.id)
              err(`${what} transfer.to "${h.transfer.to}" must be another character in this scene`);
            const tAt = fracField(`${what} transfer.at`, h.transfer.at, true);
            const tDur = h.transfer.dur ?? 0.18;
            if (typeof tDur !== 'number' || !(tDur > 0 && tDur <= 0.5))
              err(`${what} transfer.dur must be a number in (0, 0.5]`);
            if (tAt !== null && (tAt < atF || (untilF !== null && tAt >= untilF)))
              err(`${what} transfer.at=${tAt} must fall inside the hold interval ${atF}..${untilF}`);
            if (tAt !== null && untilF !== null && Math.abs(tAt + tDur - untilF) > 0.001)
              err(`${what} transfer must end when the hold ends: transfer.at + dur = ${tAt}+${tDur}, until=${untilF}`);
            if (h.release) err(`${what} cannot both release and transfer the same item`);
            const takeEnd = pickupAt !== null ? pickupAt + (h.pickup.dur ?? DEFAULT_PICKUP_DUR)
              : retrieveAt !== null ? retrieveAt + (h.retrieve.dur ?? DEFAULT_RETRIEVE_DUR) : null;
            if (tAt !== null && takeEnd !== null && tAt < takeEnd - 0.001)
              err(`${what} transfer.at=${tAt} starts before the ${h.pickup ? 'pickup' : 'retrieve'} finishes at ${takeEnd.toFixed(3)} — finish taking the item before handing it over`);
          }
        }
        if (h.item && items[h.item]) itemApps.push({
          item: h.item, scene: i, at: atF,
          end: untilF ?? 1, kind: 'hold',
          startState: h.pickup?.state ?? h.retrieve?.state ?? h.state ?? null,
          endState: h.release?.state ?? h.stateTo ?? h.state ?? null,
          resting: h.release && !h.release.into ? { x: h.release.x, y: h.release.y } : null,
          stored: !!h.release?.into, storedInto: h.release?.into ?? null,
          pickup: h.pickup ? { x: h.pickup.x, y: h.pickup.y, at: pickupAt } : null,
          retrieve: h.retrieve ? { from: h.retrieve.from, x: h.retrieve.x, y: h.retrieve.y, at: retrieveAt } : null,
          fromTransfer: !!h.fromTransfer, transfer: !!h.transfer, what,
        });
        const grip = h.grip ?? (TWO_HAND_PROPS.includes(h.id) ? 'both' : 'handR');
        holdEntries.push({
          what, id: h.id, identity: h.instance ?? h.item ?? h.id,
          // hand occupancy starts at contact/emergence, not while the
          // item is still resting on the surface
          at: pickupAt ?? retrieveAt ?? atF, until: untilF ?? 1, grip,
          hands: grip === 'both' ? ['handL', 'handR'] : [grip],
        });
      };
      if (ch.hold) {
        addHold(`${at} character "${ch.id}" legacy hold "${ch.hold}"`, {
          id: ch.hold, at: ch.holdAt ?? 0, until: ch.holdUntil ?? null,
          grip: ch.holdGrip?.grip ?? null, scale: ch.holdScale ?? null,
          state: ch.holdState ?? null, stateTo: ch.holdStateTo ?? null,
          stateAt: ch.holdStateAt ?? null,
          gripOffset: isPlainObject(ch.holdGrip) ? ch.holdGrip : null,
        }, true);
      }
      if (ch.holds !== undefined && !Array.isArray(ch.holds))
        err(`${at} character "${ch.id}" holds must be an array, got ${typeName(ch.holds)}`);
      for (const h of Array.isArray(ch.holds) ? ch.holds : []) {
        if (!isPlainObject(h)) { err(`${at} character "${ch.id}" holds entries must be objects`); continue; }
        addHold(`${at} character "${ch.id}" holds "${h.instance ?? h.item ?? h.id}"`, h);
      }
      // Same-hand conflicts + same-item duplication over overlapping
      // intervals [at, until). Touching intervals (until == next at)
      // are a clean handoff, not a conflict.
      for (let a = 0; a < holdEntries.length; a++) {
        for (let b = a + 1; b < holdEntries.length; b++) {
          const A = holdEntries[a], B = holdEntries[b];
          if (!(A.at < B.until && B.at < A.until)) continue;
          if (A.identity === B.identity) {
            err(`${at} character "${ch.id}" holds the same item "${A.identity}" twice at once (${A.at}..${A.until} and ${B.at}..${B.until}) — one item, one hold; use grip:"both" for two hands, or distinct instance ids for two ${A.id} items`);
            continue;
          }
          const shared = A.hands.filter((hand) => B.hands.includes(hand));
          if (shared.length)
            err(`${at} character "${ch.id}" ${shared.join('+')} double-booked: "${A.identity}" (${A.at}..${A.until}, grip ${A.grip}) overlaps "${B.identity}" (${B.at}..${B.until}, grip ${B.grip}) — a hand holds one item at a time; stagger at/until or use the other hand`);
        }
      }
      if (ch.facing !== undefined && ![1, -1].includes(ch.facing)) err(`${at} character "${ch.id}" facing must be 1 or -1`);
      coordField(`${at} character "${ch.id}" x`, ch.x, { keywords: true });
      coordField(`${at} character "${ch.id}" xTo`, ch.xTo, { keywords: true });
      coordField(`${at} character "${ch.id}" y`, ch.y);
      scaleField(`${at} character "${ch.id}" scale`, ch.scale, 3);
      fracField(`${at} character "${ch.id}" xMoveAt`, ch.xMoveAt);
      if (ch.xMoveDur !== undefined && ch.xMoveDur !== null && (!isNum(ch.xMoveDur) || ch.xMoveDur <= 0 || ch.xMoveDur > 1))
        err(`${at} character "${ch.id}" xMoveDur must be a number in (0, 1], got ${JSON.stringify(ch.xMoveDur)}`);
      for (const r of Array.isArray(ch.reach) ? ch.reach : []) {
        if (!isPlainObject(r)) { err(`${at} character "${ch.id}" reach entries must be objects`); continue; }
        if (!REACH_LIMBS.includes(r.limb)) err(`${at} character "${ch.id}" reach limb "${r.limb}" not in ${REACH_LIMBS}`);
        const rAt = fracField(`${at} character "${ch.id}" reach at`, r.at) ?? 0;
        const rUntil = fracField(`${at} character "${ch.id}" reach until`, r.until);
        if (rUntil !== null && rUntil < rAt)
          err(`${at} character "${ch.id}" reach interval at=${rAt} until=${rUntil} is reversed`);
        coordField(`${at} character "${ch.id}" reach x`, r.x, { keywords: true });
        coordField(`${at} character "${ch.id}" reach y`, r.y);
      }
    }
    for (const fx of Array.isArray(sc.sfx) ? sc.sfx : []) {
      if (!isPlainObject(fx)) { err(`${at}.sfx entries must be objects`); continue; }
      if (!SFX_TYPES.includes(fx.type)) err(`${at}.sfx type "${fx.type}" not in ${SFX_TYPES}`);
      if (!(fx.at >= 0 && fx.at <= 1)) err(`${at}.sfx at=${fx.at} outside 0..1`);
    }
    if (sc.camera?.follow && !cast[sc.camera.follow]) err(`${at}.camera.follow "${sc.camera.follow}" not in cast`);
    if (sc.camera?.shot && !CAMERA_SHOTS.includes(sc.camera.shot))
      err(`${at}.camera.shot "${sc.camera.shot}" not in ${CAMERA_SHOTS}`);
    if (sc.camera?.shotFrom && !CAMERA_SHOTS.includes(sc.camera.shotFrom))
      err(`${at}.camera.shotFrom "${sc.camera.shotFrom}" not in ${CAMERA_SHOTS}`);
    // retrieve: container must be staged in this scene, be a real
    // container, and be open when the item emerges (not closed).
    {
      const props = Array.isArray(sc.props) ? sc.props : [];
      const identityOfProp = (p) => p?.instance ?? p?.item ?? p?.id;
      const stateAtFrac = (p, f) => (p.stateTo && f >= (p.stateAt ?? 0)) ? p.stateTo : (p.state ?? null);
      for (const ch of Array.isArray(sc.characters) ? sc.characters : [])
        for (const h of Array.isArray(ch?.holds) ? ch.holds : []) {
          if (!h?.retrieve?.from) continue;
          const what = `${at} character "${ch.id}" holds "${h.instance ?? h.item ?? h.id}" retrieve`;
          const container = props.find((p) => isPlainObject(p) && identityOfProp(p) === h.retrieve.from);
          if (!container) {
            err(`${what}: container "${h.retrieve.from}" is not staged as a scene prop in this scene — stage it so the retrieval is visible`);
            continue;
          }
          const cProp = container.item ? items[container.item]?.prop : container.id;
          if (!CONTAINER_PROPS.includes(cProp))
            err(`${what}: "${h.retrieve.from}" is a "${cProp}", not a container (${CONTAINER_PROPS.join('|')})`);
          const rAt = h.retrieve.at ?? h.at ?? 0;
          if ((container.appearAt ?? 0) >= rAt)
            err(`${what}: container "${h.retrieve.from}" only appears at ${container.appearAt} — it must be visible before retrieval at ${rAt}`);
          const cState = stateAtFrac(container, rAt);
          const change = container.stateAt ?? 0;
          const end = rAt + (h.retrieve.dur ?? DEFAULT_RETRIEVE_DUR);
          if ((container.stateTo && !['open','full'].includes(container.state) &&
              change + (container.stateDur ?? DEFAULT_STATE_DUR) > rAt + 1e-9) ||
              (container.stateTo === 'closed' && change < end - 1e-9))
            err(what + ' container must be fully open for the entire retrieval');
          if (!['open', 'full'].includes(cState))
            err(`${what}: container "${h.retrieve.from}" is "${cState ?? 'stateless'}" at retrieve time ${rAt} — open it first (state/stateTo "open" before ${rAt}); retrieving through a closed container is not allowed`);
        }
    }
    // pass: declared two-person yield + doorway crossing (round 3 C).
    if (sc.pass !== undefined && sc.pass !== null) {
      const chars = Array.isArray(sc.characters) ? sc.characters : [];
      const props = Array.isArray(sc.props) ? sc.props : [];
      if (!isPlainObject(sc.pass)) err(`${at}.pass must be an object {who, yielder, door, direction}`);
      else {
        const { who, yielder, door, direction } = sc.pass;
        const passer = chars.find((c) => c?.id === who);
        const yielderCh = chars.find((c) => c?.id === yielder);
        const doorProp = props.find((p) => isPlainObject(p) &&
          (p.instance ?? p.item ?? p.id) === door);
        if (!passer) err(`${at}.pass.who "${who}" must be a character in this scene`);
        if (!yielderCh || yielder === who) err(`${at}.pass.yielder "${yielder}" must be another character in this scene`);
        if (!doorProp) err(`${at}.pass.door "${door}" must be a staged scene prop (instance/item/id)`);
        else if ((doorProp.item ? items[doorProp.item]?.prop : doorProp.id) !== 'door')
          err(`${at}.pass.door "${door}" is not a door prop`);
        if (!['left', 'right'].includes(direction))
          err(`${at}.pass.direction "${direction}" must be left|right`);
        if (passer && doorProp && ['left', 'right'].includes(direction)) {
          const resolveXv = (x) => typeof x === 'string' ? (X_KEYWORDS[x] ?? 540) : x ?? 540;
          const x0 = resolveXv(passer.x), x1 = resolveXv(passer.xTo ?? passer.x);
          const doorX = resolveXv(doorProp.x);
          const dirSign = direction === 'right' ? 1 : -1;
          if (Math.sign(x1 - x0) !== dirSign)
            err(`${at}.pass: "${who}" moves ${x0} -> ${x1}, which is not ${direction}ward — direction must match the walk`);
          if (!((x0 - doorX) * dirSign < -60 && (x1 - doorX) * dirSign > 120))
            err(`${at}.pass: "${who}" (${x0} -> ${x1}) must actually cross the doorway threshold at x=${doorX} and end clearly past it — waving/swapping places is not a pass`);
          // crossing fraction via the renderer's eased move window
          const moveAt = passer.xMoveAt ?? 0, moveDur = passer.xMoveDur ?? (1 - moveAt);
          let lo = 0, hi = 1;
          for (let k = 0; k < 40; k++) {
            const mid = (lo + hi) / 2;
            const e = mid < 0.5 ? 2 * mid * mid : 1 - ((-2 * mid + 2) ** 2) / 2;
            if ((x0 + (x1 - x0) * e - doorX) * dirSign < 0) lo = mid; else hi = mid;
          }
          const crossFrac = moveAt + ((lo + hi) / 2) * moveDur;
          const doorState = (doorProp.stateTo && crossFrac >= (doorProp.stateAt ?? 0))
            ? doorProp.stateTo : (doorProp.state ?? null);
          if (doorState !== 'open')
            err(`${at}.pass: door "${door}" is "${doorState ?? 'stateless'}" when "${who}" crosses at frac ${crossFrac.toFixed(2)} — open it before the crossing (stateTo "open" with stateAt+stateDur <= ${crossFrac.toFixed(2)})`);
          else if (doorProp.stateTo === 'open' &&
              (doorProp.stateAt ?? 0) + (doorProp.stateDur ?? DEFAULT_STATE_DUR) > crossFrac + 0.001)
            err(`${at}.pass: door "${door}" finishes opening at ${((doorProp.stateAt ?? 0) + (doorProp.stateDur ?? DEFAULT_STATE_DUR)).toFixed(2)}, after "${who}" crosses at ${crossFrac.toFixed(2)} — open earlier`);
          if (yielderCh) {
            const y0 = resolveXv(yielderCh.x), y1 = resolveXv(yielderCh.xTo ?? yielderCh.x);
            if (Math.abs(x1 - y1) < 160)
              err(`${at}.pass: final positions "${who}" x=${x1} and "${yielder}" x=${y1} are too close to read the order — end at least 160px apart`);
            if (Math.abs(y1 - y0) < 60)
              err(`${at}.pass: yielder "${yielder}" barely moves (${y0} -> ${y1}) — step aside at least 60px so the pass reads`);
            const laneDiff = Math.abs((passer.scale ?? 1) - (yielderCh.scale ?? 1)) >= 0.15 &&
              Math.abs((passer.y ?? 0) - (yielderCh.y ?? 0)) >= 70;
            if (!laneDiff)
              err(`${at}.pass: "${who}" and "${yielder}" share a depth lane — give the yielder the near lane (scale +>=0.15, ground y +>=70) so foreground/background occlusion reads and same-layer penetration is avoided`);
          }
        }
      }
    }

    // Narration is spoken AND shown as captions; on-screen text likewise.
    const sceneSource = sc.source ?? diagram?.source;
    checkStatText(`${at}.narration`, sc.narration, sceneSource);
    if (isPlainObject(sc.text)) checkStatText(`${at}.text.content`, sc.text.content, sceneSource);

    if (diagram) {
      const d = diagram;
      // Item caps mirror drawDiagram's slice() limits: over-limit items
      // would be silently dropped on screen, so reject at validation
      // (repair loop can then shorten) instead of losing content.
      const ITEM_LIMITS = { 'bar-chart': 5, 'donut': 4, 'timeline': 5,
        'arrow-flow': 4, 'attention-split': 2 };
      const limit = ITEM_LIMITS[d.type];
      if (limit && Array.isArray(d.items) && d.items.length > limit)
        err(`${at}.diagram ${d.type} has ${d.items.length} items, max ${limit} render — extra items would be silently dropped; keep the ${limit} most important`);
      // Qualitative charts must not smuggle numbers through labels/text
      // (small integers pass the statistic check but still read as data).
      if (d.qualitative === true) {
        const texts = [d.title, d.text,
          ...(Array.isArray(d.labels) ? d.labels : []),
          ...(Array.isArray(d.items) ? d.items.flatMap((it) => [it?.label, it?.caption]) : [])];
        for (const v of texts)
          if (typeof v === 'string' && /\d/.test(v) && !containsStatisticToken(v))
            err(`${at}.diagram qualitative ${d.type} text "${v}" contains digits/% — qualitative charts show no numbers; use words or add a source record and drop qualitative`);
      }
      const items = Array.isArray(d.items) ? d.items : [];
      const sourceProblems = validateSourceRecord(d.source);
      const hasSource = sourceProblems.length === 0;
      const sourcedNote = d.sourced === true && !hasSource
        ? ' "sourced": true alone is not accepted — a source record is required.' : '';
      const requireSource = (what) => {
        if (!hasSource)
          err(`${at}.diagram ${what}.${sourcedNote} Fix: ${SOURCE_HINT} Problems: ${sourceProblems.join('; ')}`);
      };
      // Every textual diagram field, all diagram types.
      checkStatText(`${at}.diagram.title`, d.title, d.source);
      checkStatText(`${at}.diagram.text`, d.text, d.source);
      checkStatText(`${at}.diagram.name`, d.name, d.source);
      for (const lb of Array.isArray(d.labels) ? d.labels : [])
        checkStatText(`${at}.diagram label`, lb, d.source);
      for (const item of items) {
        if (!isPlainObject(item)) { err(`${at}.diagram.items entries must be objects, got ${typeName(item)}`); continue; }
        if (d.type !== 'attention-split') { // stricter digits rule below
          checkStatText(`${at}.diagram item label`, item.label, d.source);
          checkStatText(`${at}.diagram item caption`, item.caption, d.source);
        }
        if (item.value !== undefined && typeof item.value !== 'number')
          err(`${at}.diagram item value must be a number, got ${typeName(item.value)}`);
      }
      if (['bar-chart', 'donut'].includes(d.type)) {
        if (d.qualitative !== true) {
          requireSource(`${d.type} shows numeric values without "qualitative": true`);
          if (hasSource) {
            // Displayed values (bar value; donut slice % and center
            // total) must match the cited source.value.
            const total = items.reduce((sum, it) => sum + Math.abs(it?.value || 0), 0);
            for (const item of items) {
              if (typeof item?.value !== 'number') continue;
              const shown = d.type === 'donut' && total > 0
                ? Math.round(Math.abs(item.value) / total * 100) : item.value;
              if (!numberMatchesSource(item.value, d.source) && !numberMatchesSource(shown, d.source))
                err(`${at}.diagram ${d.type} item "${item.label}" value ${item.value}${d.type === 'donut' ? ` (shown as ${shown}%)` : ''} does not appear in source.value "${d.source.value}" — displayed data must match the cited source`);
            }
            if (d.type === 'donut' && !d.text && total > 0 && !numberMatchesSource(total, d.source))
              err(`${at}.diagram donut center total ${total} does not appear in source.value "${d.source.value}" — set diagram.text to a qualitative word or cite a source containing the total`);
          }
        }
      } else if (d.type === 'attention-split') {
        for (const item of items) {
          for (const field of ['label', 'caption']) {
            const v = item?.[field];
            if (typeof v === 'string' && (v.includes('%') || /\d/.test(v)))
              requireSource(`attention-split ${field} "${v}" contains % or digits; attention-split is qualitative — use words like "almost everything" / "almost nothing"`);
          }
        }
      }
      if (d.anchor !== undefined && !cast[d.anchor])
        err(`${at}.diagram.anchor "${d.anchor}" not declared in top-level characters cast (have: ${Object.keys(cast).join(', ') || 'none'})`);
    }
    if (sc.camera) {
      for (const k of ['from', 'to']) {
        const c = sc.camera[k];
        if (c && !(c.zoom >= 0.7 && c.zoom <= 2.2)) err(`${at}.camera.${k}.zoom ${c.zoom} outside 0.7..2.2`);
      }
    }
  });
  // Transfer receivers must actually take the item at the hand-off
  // instant (same identity, at == giver until, fromTransfer).
  scenes.forEach((sc, i) => {
    if (!isPlainObject(sc)) return;
    const chars = Array.isArray(sc.characters) ? sc.characters : [];
    const holds = c => Array.isArray(c?.holds) ? c.holds.filter(isPlainObject) : [];
    const received = new Set();
    const identityOf = h => h.instance ?? h.item ?? h.id;
    const propOf = h => h.id ?? items[h.item]?.prop;
    for (const giver of chars) for (const h of holds(giver)) {
      if (!h.transfer) continue;
      const identity = identityOf(h);
      const recv = chars.find((c) => c?.id === h.transfer.to);
      const take = holds(recv).find(rh => identityOf(rh) === identity &&
        propOf(rh) === propOf(h) && rh.item === h.item && rh.at === h.until);
      if (!take)
        err(`scenes[${i}] character "${giver.id}" transfers "${identity}" to "${h.transfer.to}" at ${h.until}, but "${h.transfer.to}" has no hold for it starting then — add holds:[{${h.item ? `item:"${h.item}"` : `id:"${h.id}"`}, at:${h.until}, fromTransfer:true}]`);
      else if (take.fromTransfer !== true)
        err(`scenes[${i}] character "${h.transfer.to}" hold "${identity}" receives a transfer — mark fromTransfer:true so it does not pop in`);
      else if (received.has(take)) err('Only one sender per transfer');
      else received.add(take);
    }
    for (const c of chars) for (const h of holds(c))
      if (h.fromTransfer && !received.has(h)) err('fromTransfer needs a matching transfer');
  });
  // Cross-scene continuity per item: no state teleport, no landing
  // teleport, no two copies at once. Omitted state inherits.
  // Round 3 location state machine: an item is resting{pos},
  // held, or stored{container}. pickup requires resting (or first
  // appearance), retrieve requires stored in exactly that container,
  // plain re-hold in the same scene after set-down is a ghost.
  const byItem = new Map();
  for (const app of itemApps) {
    if (!byItem.has(app.item)) byItem.set(app.item, []);
    byItem.get(app.item).push(app);
  }
  for (const [item, apps] of byItem) {
    apps.sort((a, b) => a.scene - b.scene || a.at - b.at);
    let prev = null;
    let location = null; // {kind:'resting',x,y,scene} | {kind:'held'} | {kind:'stored',into}
    for (const app of apps) {
      if (prev) {
        const sequentialTakeover = app.scene === prev.scene &&
          (app.pickup || app.retrieve) && app.at >= prev.end - 0.001;
        if (app.scene === prev.scene && app.at < prev.end - 0.001 && !sequentialTakeover)
          err(`${app.what}: item "${item}" already exists in this scene (${prev.what}, until ${prev.end}) — one object, one copy; stagger the appearances`);
        const prevEnd = prev.endState ?? prev.inheritedEnd ?? null;
        if (prevEnd && app.startState && app.startState !== prevEnd)
          err(`${app.what}: item "${item}" was "${prevEnd}" at the end of its last appearance (scene ${prev.scene}) but starts "${app.startState}" here — state cannot teleport; transition with stateTo in the earlier scene or start from "${prevEnd}" (omit state to inherit)`);
      }
      if (app.kind === 'scene') {
        if (location?.kind === 'stored')
          err(`${app.what}: item "${item}" was stored inside "${location.into}" — retrieve it from that container, do not restage it as a scene prop`);
        if (prev?.kind === 'hold' && prev.scene === app.scene && prev.resting)
          err(`${app.what}: item "${item}" was set down in this scene and is already drawn at its landing — restaging it as a scene prop duplicates it (ghost copy)`);
        if (location?.kind === 'resting' && app.startPos &&
            (Math.abs(app.startPos.x - location.x) > 2 || Math.abs(app.startPos.y - location.y) > 2))
          err(`${app.what}: item "${item}" was left at (${location.x},${location.y}) but reappears at (${app.startPos.x},${app.startPos.y}) — landing position is preserved; pick it up with a hold to move it`);
        location = { kind: 'resting', x: app.resting?.x, y: app.resting?.y, scene: app.scene };
      } else if (app.pickup) {
        if (location?.kind === 'stored')
          err(`${app.what}: item "${item}" is stored inside "${location.into}" — use retrieve {from:"${location.into}"}, not a surface pickup`);
        if (location?.kind === 'resting' &&
            (Math.abs(app.pickup.x - location.x) > 2 || Math.abs(app.pickup.y - location.y) > 2))
          err(`${app.what}: pickup point (${app.pickup.x},${app.pickup.y}) is not where item "${item}" was left (${location.x},${location.y}) — the old landing stays in force until contact`);
        if (location?.kind === 'held' && !app.fromTransfer)
          err(`${app.what}: item "${item}" is already in a hand — it cannot also rest on a surface for pickup`);
        location = app.stored ? { kind: 'stored', into: app.storedInto }
          : app.resting ? { kind: 'resting', ...app.resting, scene: app.scene }
          : { kind: 'held' };
      } else if (app.retrieve) {
        if (location?.kind !== 'stored')
          err(`${app.what}: cannot retrieve item "${item}" from "${app.retrieve.from}" — it is not stored there (${location ? `it is ${location.kind}` : 'it was never stored'}); the container is empty of this item or it was already retrieved`);
        else if (location.into !== app.retrieve.from)
          err(`${app.what}: item "${item}" is stored in "${location.into}", not "${app.retrieve.from}" — wrong container`);
        location = app.stored ? { kind: 'stored', into: app.storedInto }
          : app.resting ? { kind: 'resting', ...app.resting, scene: app.scene }
          : { kind: 'held' };
      } else {
        // plain hold / transfer receiver
        if (location?.kind === 'stored' && !app.fromTransfer)
          err(`${app.what}: item "${item}" is stored inside "${location.into}" — take it out with retrieve {from:"${location.into}", x, y, at}, not a plain hold`);
        if (prev?.kind === 'hold' && prev.scene === app.scene && prev.resting && !app.fromTransfer)
          err(`${app.what}: item "${item}" was set down in this scene at (${prev.resting.x},${prev.resting.y}) — re-holding it without a pickup is a ghost copy; use pickup {x:${prev.resting.x}, y:${prev.resting.y}, at} so the hand visibly takes it`);
        location = app.stored ? { kind: 'stored', into: app.storedInto }
          : app.resting ? { kind: 'resting', ...app.resting, scene: app.scene }
          : { kind: 'held' };
      }
      app.inheritedEnd = app.endState ?? app.startState ?? prev?.endState ?? prev?.inheritedEnd ?? null;
      prev = app;
    }
  }
  if (errs.length) throw new StoryboardError('invalid storyboard:\n- ' + errs.join('\n- '));
  return true;
}

// Fill defaults, resolve keywords, sort tracks. Returns a new object.
export function normalizeStoryboard(sb) {
  const resolveX = (x) => (typeof x === 'string' ? (X_KEYWORDS[x] ?? 540) : x ?? 540);
  const items = sb.items ?? {};
  const itemState = Object.create(null); // last known end state per item, for inheritance
  // Resolve inheritance by appearance time, independent of drawing order.
  const states = new Map();
  // Derive the visible top item from validated events, never from a
  // client-supplied contents list. Keep stored objects out of scene.props.
  const stored = new Map(), contents = new Map();
  for (const scene of sb.scenes) {
    const events = scene.characters.flatMap(c => c.holds ?? []).filter(h => h.item)
      .flatMap(h => [
        ...(h.retrieve ? [{ at:h.at, bin:h.retrieve.from, h, take:true }] : []),
        ...(h.release?.into ? [{ at:h.until, bin:h.release.into, h }] : [])
      ]).sort((a,b) => a.at-b.at);
    const bins = new Map();
    for (const p of scene.props ?? []) {
      const bin = p.instance ?? p.item ?? p.id;
      if (!CONTAINER_PROPS.includes(items[p.item]?.prop ?? p.id)) continue;
      const list = [...stored.values()].filter(o => o.bin === bin).map(o => ({...o,until:1}));
      if (list.length || events.some(e => e.bin === bin)) contents.set(p,list);
      bins.set(bin,list);
    }
    const appearances = [...(scene.props ?? []), ...(scene.characters ?? []).flatMap(c => c.holds ?? [])];
    appearances.sort((a,b) => (a.at ?? a.appearAt ?? 0) - (b.at ?? b.appearAt ?? 0));
    for (const o of appearances) if (o.item) {
      const state = o.state ?? itemState[o.item] ?? null;
      states.set(o, state);
      itemState[o.item] = o.release?.state ?? o.stateTo ?? state;
    }
    for (const {bin,h,at,take} of events) {
      if (take) {
        const old = bins.get(bin)?.find(o => o.item === h.item && o.until === 1);
        if (old) old.until = at;
        stored.delete(h.item);
      } else {
        const item = {bin,item:h.item,id:items[h.item]?.prop ?? h.id,
          state:h.release.state ?? h.stateTo ?? states.get(h),flip:h.flip ?? items[h.item]?.flip ?? false};
        stored.set(h.item,item);
        bins.get(bin)?.push({...item,at,until:1});
      }
    }
  }
  const fillItem = (o) => {
    const it = o.item ? items[o.item] : null;
    const state = states.get(o) ?? o.state ?? null;
    return {
      id: o.id ?? it?.prop ?? null,
      item: o.item ?? null,
      scale: o.scale ?? it?.scale ?? null,
      flip: o.flip ?? it?.flip ?? false,
      state,
    };
  };
  return {
    version: 1,
    title: sb.title ?? 'Untitled',
    characters: sb.characters ?? {},
    items,
    scenes: sb.scenes.map((sc) => ({
      narration: sc.narration.trim(),
      background: sc.background ?? 'plain',
      transition: sc.transition ?? 'cut',
      camera: {
        from: { x: 540, y: 960, zoom: 1, ...(sc.camera?.from ?? {}) },
        to: { x: 540, y: 960, zoom: 1, ...(sc.camera?.to ?? sc.camera?.from ?? {}) },
        follow: sc.camera?.follow ?? null,
        shot: sc.camera?.shot ?? null,
        shotFrom: sc.camera?.shotFrom ?? null,
        focus: sc.camera?.focus ?? null,
      },
      process: sc.process ? { at: 0.2, dur: 0.45, tilt: 0.7,
        sourceLevel: 1, startLevel: 0, ...sc.process } : null,
      sfx: sc.sfx ?? [],
      pass: sc.pass ? { who: sc.pass.who, yielder: sc.pass.yielder,
        door: sc.pass.door, direction: sc.pass.direction } : null,
      text: sc.text ?? null,
      diagram: sc.diagram ? { x: 540, y: 680, scale: 1, ...sc.diagram } : null,
      props: (sc.props ?? []).map((p) => {
        const f = fillItem(p);
        return {
          x: 540, y: 1200, appearAt: 0, ...p, contents: contents.get(p),
          id: f.id, item: f.item, scale: f.scale ?? 1, flip: f.flip,
          x: resolveX(p.x),
          xTo: p.xTo !== undefined ? resolveX(p.xTo) : null,
          yTo: p.yTo ?? null,
          moveAt: p.moveAt ?? 0, moveDur: p.moveDur ?? 0.4,
          state: f.state, stateTo: p.stateTo ?? null,
          stateAt: p.stateAt ?? null, stateDur: p.stateDur ?? null,
          behind: p.behind,
          instance: p.instance ?? null,
        };
      }),
      characters: (sc.characters ?? []).map((ch) => ({
        id: ch.id,
        x: resolveX(ch.x),
        xTo: ch.xTo !== undefined ? resolveX(ch.xTo) : null,
        xMoveAt: ch.xMoveAt ?? null,
        xMoveDur: ch.xMoveDur ?? null,
        y: ch.y ?? 0,
        scale: ch.scale ?? 1,
        facing: ch.facing ?? 1,
        actions: (ch.actions?.length ? [...ch.actions] : [{ action: 'idle', at: 0 }]).sort((a, b) => a.at - b.at),
        expressions: (ch.expressions?.length ? [...ch.expressions] : [{ expression: 'neutral', at: 0 }]).sort((a, b) => a.at - b.at),
        hold: ch.hold ?? null,
        holdAt: ch.holdAt ?? 0,
        holdUntil: ch.holdUntil ?? null,
        holdScale: ch.holdScale ?? null,
        holdState: ch.holdState ?? null,
        holdStateTo: ch.holdStateTo ?? null,
        holdStateAt: ch.holdStateAt ?? null,
        holdGrip: ch.holdGrip ?? null,
        holds: (ch.holds ?? []).map((h) => {
          const f = fillItem(h);
          return {
            id: f.id, item: f.item, instance: h.instance ?? null,
            at: h.at ?? 0, until: h.until ?? null,
            grip: h.grip ?? null, scale: f.scale, flip: h.item ? f.flip : h.flip ?? null,
            state: f.state, stateTo: h.stateTo ?? null,
            stateAt: h.stateAt ?? null, stateDur: h.stateDur ?? null,
            gripOffset: h.gripOffset ?? null,
            contact: h.contact ?? false,
            gripPoint: h.gripPoint ?? null,
            transfer: h.transfer ? { to: h.transfer.to, at: h.transfer.at,
              dur: h.transfer.dur ?? 0.18 } : null,
            fromTransfer: h.fromTransfer ?? false,
            pickup: h.pickup ? { x: h.pickup.x, y: h.pickup.y,
              at: h.pickup.at, dur: h.pickup.dur ?? DEFAULT_PICKUP_DUR,
              scale: h.pickup.scale ?? null, state: h.pickup.state ?? null,
              surface: h.pickup.surface ?? null } : null,
            retrieve: h.retrieve ? { from: h.retrieve.from,
              x: h.retrieve.x, y: h.retrieve.y,
              at: h.retrieve.at ?? h.at ?? 0,
              dur: h.retrieve.dur ?? DEFAULT_RETRIEVE_DUR,
              scale: h.retrieve.scale ?? null, state: h.retrieve.state ?? null,
              surface: h.retrieve.surface ?? null } : null,
            release: h.release ? {
              x: h.release.x, y: h.release.y,
              scale: h.release.scale ?? null,
              state: h.release.state ?? null,
              surface: h.release.surface ?? null,
              into: h.release.into ?? null,
            } : null,
            releaseDur: h.releaseDur ?? null,
          };
        }),
        gaze: (ch.gaze ?? []).map((g) => ({ at: 0, x: 0, y: 0, ...g })).sort((a, b) => a.at - b.at),
        reach: (ch.reach ?? []).map((r) => ({ limb: 'handR', x: 540, y: 1000, at: 0, until: 1, ...r, x: resolveX(r.x) })),
      })),
    })),
  };
}

// Word count / rough duration estimate at ~2.5 words/sec (150 wpm).
export function estimateSeconds(sb) {
  const words = sb.scenes.reduce((n, sc) => n + sc.narration.split(/\s+/).filter(Boolean).length, 0);
  return { words, seconds: words / 2.5 };
}
