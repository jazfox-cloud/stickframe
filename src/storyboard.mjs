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

import { ACTION_IDS, EXPRESSIONS } from './rig.mjs';

export const TRANSITIONS = ['cut', 'fade', 'slide', 'erase'];
export const SFX_TYPES = ['pop', 'whoosh', 'ding', 'success', 'click', 'boing'];
export const REACH_LIMBS = ['handR', 'handL', 'footR', 'footL'];
export const CAMERA_SHOTS = ['wide', 'medium', 'close-up', 'face', 'thought'];
export const HAIR_STYLES = ['none', 'cap', 'bun', 'spiky', 'mohawk'];
export const SHIRT_COLORS = ['red', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink', 'brown'];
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
    if (diagram?.type === 'change' && (!['extend','shrink','closer','apart','rise','fall','compress','compressed','release','rest','fill','drain','float-up','float-down'].includes(diagram.change) ||
        diagram.qualitative !== true || diagram.items?.length))
      err(at + '.diagram.change requires a known qualitative direction without data');
    if (diagram?.items !== undefined && !Array.isArray(diagram.items))
      err(`${at}.diagram.items must be an array, got ${typeName(diagram.items)}`);
    if (sc.text !== undefined && sc.text !== null && !isPlainObject(sc.text))
      err(`${at}.text must be an object {content, position} or null, got ${typeName(sc.text)}`);
    if (isPlainObject(sc.text) && typeof sc.text.content !== 'string')
      err(`${at}.text.content must be a string, got ${typeName(sc.text.content)}`);
    if (sc.camera !== undefined && sc.camera !== null && !isPlainObject(sc.camera))
      err(`${at}.camera must be an object, got ${typeName(sc.camera)}`);
    for (const field of ['props', 'characters', 'sfx']) {
      if (sc[field] !== undefined && !Array.isArray(sc[field]))
        err(`${at}.${field} must be an array, got ${typeName(sc[field])}`);
    }
    for (const p of Array.isArray(sc.props) ? sc.props : []) {
      if (!isPlainObject(p)) { err(`${at}.props entries must be objects, got ${typeName(p)}`); continue; }
      if (catalogs && !catalogs.props.includes(p.id)) err(`${at}.props id "${p.id}" unknown (have: ${catalogs.props.join(', ')})`);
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
      if (ch.hold && catalogs && !catalogs.props.includes(ch.hold)) err(`${at} character "${ch.id}" hold "${ch.hold}" unknown prop`);
      if (ch.holds !== undefined && !Array.isArray(ch.holds))
        err(`${at} character "${ch.id}" holds must be an array, got ${typeName(ch.holds)}`);
      for (const h of Array.isArray(ch.holds) ? ch.holds : []) {
        if (!isPlainObject(h)) { err(`${at} character "${ch.id}" holds entries must be objects`); continue; }
        if (catalogs && !catalogs.props.includes(h.id)) err(`${at} character "${ch.id}" holds id "${h.id}" unknown prop`);
        if (h.grip && !['both', 'handR', 'handL'].includes(h.grip))
          err(`${at} character "${ch.id}" holds grip "${h.grip}" must be both|handR|handL`);
        for (const f of ['at', 'until', 'stateAt'])
          if (h[f] !== undefined && h[f] !== null && !(h[f] >= 0 && h[f] <= 1))
            err(`${at} character "${ch.id}" holds ${f}=${h[f]} outside 0..1`);
      }
      if (ch.facing !== undefined && ![1, -1].includes(ch.facing)) err(`${at} character "${ch.id}" facing must be 1 or -1`);
      for (const r of Array.isArray(ch.reach) ? ch.reach : []) {
        if (!isPlainObject(r)) { err(`${at} character "${ch.id}" reach entries must be objects`); continue; }
        if (!REACH_LIMBS.includes(r.limb)) err(`${at} character "${ch.id}" reach limb "${r.limb}" not in ${REACH_LIMBS}`);
        if (!(r.at >= 0 && r.at <= 1)) err(`${at} character "${ch.id}" reach at=${r.at} outside 0..1`);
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
  if (errs.length) throw new StoryboardError('invalid storyboard:\n- ' + errs.join('\n- '));
  return true;
}

// Fill defaults, resolve keywords, sort tracks. Returns a new object.
export function normalizeStoryboard(sb) {
  const resolveX = (x) => (typeof x === 'string' ? (X_KEYWORDS[x] ?? 540) : x ?? 540);
  return {
    version: 1,
    title: sb.title ?? 'Untitled',
    characters: sb.characters ?? {},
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
      },
      sfx: sc.sfx ?? [],
      text: sc.text ?? null,
      diagram: sc.diagram ? { x: 540, y: 680, scale: 1, ...sc.diagram } : null,
      props: (sc.props ?? []).map((p) => ({
        x: 540, y: 1200, scale: 1, flip: false, appearAt: 0, ...p,
        x: resolveX(p.x),
        xTo: p.xTo !== undefined ? resolveX(p.xTo) : null,
        yTo: p.yTo ?? null,
        moveAt: p.moveAt ?? 0, moveDur: p.moveDur ?? 0.4,
        state: p.state ?? null, stateTo: p.stateTo ?? null,
        stateAt: p.stateAt ?? null, behind: p.behind,
      })),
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
        holds: (ch.holds ?? []).map((h) => ({
          id: h.id, at: h.at ?? 0, until: h.until ?? null,
          grip: h.grip ?? null, scale: h.scale ?? null,
          state: h.state ?? null, stateTo: h.stateTo ?? null,
          stateAt: h.stateAt ?? null, gripOffset: h.gripOffset ?? null,
        })),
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
