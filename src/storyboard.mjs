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

const SOURCE_HINT = 'either add a full source record "source": {"name": "<real publication>", "url": "https://…", "value": "<statistic as published>", "checkedAt": "YYYY-MM-DD"} for a statistic you actually know from that publication, or remove the numbers (qualitative:true / qualitative words like "almost everything"). Never invent a statistic or a source.';

// catalogs: {backgrounds:[], props:[], diagrams:[]} from library.mjs
export function validateStoryboard(sb, catalogs) {
  const errs = [];
  const err = (m) => errs.push(m);
  if (!sb || typeof sb !== 'object') throw new StoryboardError('storyboard must be a JSON object');
  if (sb.version !== 1) err(`version must be 1, got ${JSON.stringify(sb.version)}`);
  if (!Array.isArray(sb.scenes) || sb.scenes.length === 0) err('scenes must be a non-empty array');
  const cast = sb.characters ?? {};
  for (const [id, c] of Object.entries(cast)) {
    const look = c?.look ?? {};
    if (look.hair && !HAIR_STYLES.includes(look.hair)) err(`characters.${id}.look.hair "${look.hair}" not in ${HAIR_STYLES}`);
    if (look.shirt && !SHIRT_COLORS.includes(look.shirt)) err(`characters.${id}.look.shirt "${look.shirt}" not in ${SHIRT_COLORS}`);
  }
  (sb.scenes ?? []).forEach((sc, i) => {
    const at = `scenes[${i}]`;
    if (typeof sc.narration !== 'string' || !sc.narration.trim()) err(`${at}.narration must be non-empty text`);
    if (sc.background && catalogs && !catalogs.backgrounds.includes(sc.background))
      err(`${at}.background "${sc.background}" unknown (have: ${catalogs.backgrounds.join(', ')})`);
    if (sc.transition && !TRANSITIONS.includes(sc.transition)) err(`${at}.transition "${sc.transition}" not in ${TRANSITIONS}`);
    if (sc.diagram && catalogs && !catalogs.diagrams.includes(sc.diagram.type))
      err(`${at}.diagram.type "${sc.diagram.type}" unknown (have: ${catalogs.diagrams.join(', ')})`);
    for (const p of sc.props ?? []) {
      if (catalogs && !catalogs.props.includes(p.id)) err(`${at}.props id "${p.id}" unknown (have: ${catalogs.props.join(', ')})`);
    }
    for (const ch of sc.characters ?? []) {
      if (!cast[ch.id]) err(`${at}.characters id "${ch.id}" not declared in top-level characters cast`);
      for (const a of ch.actions ?? []) {
        if (!ACTION_IDS.includes(a.action)) err(`${at} character "${ch.id}" action "${a.action}" unknown (have: ${ACTION_IDS.join(', ')})`);
        if (!(a.at >= 0 && a.at <= 1)) err(`${at} character "${ch.id}" action at=${a.at} outside 0..1`);
      }
      for (const e of ch.expressions ?? []) {
        if (!EXPRESSIONS.includes(e.expression)) err(`${at} character "${ch.id}" expression "${e.expression}" unknown (have: ${EXPRESSIONS.join(', ')})`);
      }
      if (ch.hold && catalogs && !catalogs.props.includes(ch.hold)) err(`${at} character "${ch.id}" hold "${ch.hold}" unknown prop`);
      if (ch.facing !== undefined && ![1, -1].includes(ch.facing)) err(`${at} character "${ch.id}" facing must be 1 or -1`);
      for (const r of ch.reach ?? []) {
        if (!REACH_LIMBS.includes(r.limb)) err(`${at} character "${ch.id}" reach limb "${r.limb}" not in ${REACH_LIMBS}`);
        if (!(r.at >= 0 && r.at <= 1)) err(`${at} character "${ch.id}" reach at=${r.at} outside 0..1`);
      }
    }
    for (const fx of sc.sfx ?? []) {
      if (!SFX_TYPES.includes(fx.type)) err(`${at}.sfx type "${fx.type}" not in ${SFX_TYPES}`);
      if (!(fx.at >= 0 && fx.at <= 1)) err(`${at}.sfx at=${fx.at} outside 0..1`);
    }
    if (sc.camera?.follow && !cast[sc.camera.follow]) err(`${at}.camera.follow "${sc.camera.follow}" not in cast`);
    if (sc.camera?.shot && !CAMERA_SHOTS.includes(sc.camera.shot))
      err(`${at}.camera.shot "${sc.camera.shot}" not in ${CAMERA_SHOTS}`);
    if (sc.camera?.shotFrom && !CAMERA_SHOTS.includes(sc.camera.shotFrom))
      err(`${at}.camera.shotFrom "${sc.camera.shotFrom}" not in ${CAMERA_SHOTS}`);
    // Statistics integrity: numbers on screen are factual claims.
    // - bar-chart/donut without qualitative:true show numeric values, so
    //   they REQUIRE a full source record (see validateSourceRecord).
    //   "sourced": true alone is rejected — it identifies nothing.
    // - callout text containing a statistic-like token (%, number >= 100,
    //   decimal) requires the same source record.
    // - attention-split is qualitative (levels, no numbers shown), but its
    //   labels/captions must not smuggle in % or digits without a source.
    if (sc.diagram) {
      const d = sc.diagram;
      const sourceProblems = validateSourceRecord(d.source);
      const hasSource = sourceProblems.length === 0;
      const sourcedNote = d.sourced === true && !hasSource
        ? ' "sourced": true alone is not accepted — a source record is required.' : '';
      const requireSource = (what) => {
        if (!hasSource)
          err(`${at}.diagram ${what}.${sourcedNote} Fix: ${SOURCE_HINT} Problems: ${sourceProblems.join('; ')}`);
      };
      if (['bar-chart', 'donut'].includes(d.type)) {
        if (d.qualitative !== true) requireSource(`${d.type} shows numeric values without "qualitative": true`);
        // qualitative hides the values, but a label like "85%" still shows
        // a statistic — that needs a source record too.
        for (const item of d.items ?? []) {
          if (containsStatisticToken(item?.label))
            requireSource(`${d.type} label "${item.label}" contains a statistic`);
        }
      } else if (d.type === 'callout') {
        if (containsStatisticToken(d.text))
          requireSource(`callout text "${d.text}" contains a statistic-like number`);
      } else if (d.type === 'attention-split') {
        for (const item of d.items ?? []) {
          for (const field of ['label', 'caption']) {
            const v = item?.[field];
            if (typeof v === 'string' && (v.includes('%') || /\d/.test(v)))
              requireSource(`attention-split ${field} "${v}" contains % or digits; attention-split is qualitative — use words like "almost everything" / "almost nothing"`);
          }
        }
      }
      // thought-bubble (or any diagram) may anchor to a character so the
      // renderer can attach it to that character's head.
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
      })),
      characters: (sc.characters ?? []).map((ch) => ({
        id: ch.id,
        x: resolveX(ch.x),
        xTo: ch.xTo !== undefined ? resolveX(ch.xTo) : null,
        y: ch.y ?? 0,
        scale: ch.scale ?? 1,
        facing: ch.facing ?? 1,
        actions: (ch.actions?.length ? [...ch.actions] : [{ action: 'idle', at: 0 }]).sort((a, b) => a.at - b.at),
        expressions: (ch.expressions?.length ? [...ch.expressions] : [{ expression: 'neutral', at: 0 }]).sort((a, b) => a.at - b.at),
        hold: ch.hold ?? null,
        holdAt: ch.holdAt ?? 0,
        holdGrip: ch.holdGrip ?? null,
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
