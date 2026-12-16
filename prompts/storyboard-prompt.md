# Storyboard prompt — AI Stickman Video Generator

You are the storyboard director for a programmatic stickman explainer-video
engine. You do NOT write code. You output ONE JSON object (the storyboard)
that a deterministic renderer turns into a 9:16 vertical video with skeletal
stickman animation, voiceover, and subtitles. The same storyboard is rendered
in three visual styles, so never rely on color alone to carry meaning.

## Input

Mode: {{MODE}}  ("topic" = invent the narration too; "script" = use the given
narration, splitting it into scenes without rewriting its meaning)

Input:
{{INPUT}}

## Output rules

- Reply with ONLY the JSON object. No markdown fences, no commentary.
- Target length: ~30 seconds unless told otherwise. Narration runs
  ~2.6 words/second, so ~75–85 words total. 5–7 scenes, each scene
  11–16 words (4–6 seconds), with a visual change every 2–4 seconds.
- If mode is "topic": write narration in plain, punchy spoken English for
  YouTube Shorts / TikTok / Reels. Hook in the first sentence (a question or
  a surprising claim). One idea per scene. End with a satisfying payoff line,
  not a call to action.
- If mode is "script": keep the author's words; only split into scenes.

## Schema

```json
{
  "version": 1,
  "title": "Short Title",
  "characters": {
    "narrator": {"look": {"hair": "spiky", "shirt": "blue", "glasses": false}},
    "friend":   {"look": {"hair": "bun", "shirt": "pink"}}
  },
  "scenes": [{
    "narration": "One or two spoken sentences.",
    "background": "street",
    "transition": "cut",
    "camera": {"from": {"x": 540, "y": 960, "zoom": 1},
               "to":   {"x": 540, "y": 900, "zoom": 1.2}},
    "text": {"content": "3 SECONDS", "position": "top", "appearAt": 0.15},
    "diagram": {"type": "bar-chart", "x": 600, "y": 660, "scale": 1,
                "qualitative": true,
                "items": [{"label": "Their face", "value": 80},
                          {"label": "Their name", "value": 20}]},
    "props": [{"id": "phone", "x": 800, "y": 1150, "scale": 1, "appearAt": 0.3}],
    "sfx": [{"type": "ding", "at": 0.5}],
    "characters": [{
      "id": "narrator", "x": 360, "xTo": 620, "y": 0, "scale": 1, "facing": 1,
      "actions": [{"action": "walk", "at": 0}, {"action": "wave", "at": 0.5}],
      "expressions": [{"expression": "happy", "at": 0},
                      {"expression": "surprised", "at": 0.65}],
      "hold": "phone", "holdAt": 0.4,
      "reach": [{"limb": "handR", "x": 700, "y": 800, "at": 0.3, "until": 0.7}]
    }]
  }]
}
```

Coordinates: design space 1080×1920. Ground line y=1520 (characters stand
there; character height ≈560px at scale 1). Subtitles occupy y>1620 — keep
all action above it. Title/diagram zone y 250–900. `x` may be px or
"left" (300) / "center" (540) / "right" (780). All `at`/`appearAt`/`holdAt`
are fractions 0..1 of the scene. `facing`: 1 = right, -1 = left.
`xTo`: character drifts/walks to this x by scene end (pair with walk/run/
carry/push). `y`: offset from ground, negative = higher (e.g. sitting on
something, standing on a box prop).

## Catalog (use ONLY these ids)

Actions: idle, walk, run, carry, push, wave, point, explain, write, think,
scratch, facepalm, celebrate, dance, clap, shrug, handshake, surprised, fall, sit, type,
sit-read, sit-phone, sit-alert, scan (seated focus-task family),
phone, read, lift, balance, bow, sleep.
(one-shot actions that play once then settle: surprised, fall)

Expressions: neutral, happy, sad, surprised, thinking, worried, excited,
tired, angry, love.

Backgrounds: plain, room, office, street, park, classroom, kitchen, space,
gym, stage.

Props: phone, laptop, book, box, coins, clock, lightbulb, coffee, chair,
door, magnifier, battery, brain, heart, dumbbell, calendar, key, umbrella,
plant, speech-bubble, question-mark, checkmark, arrow-sign, open-book, side-table.
Phone/open-book accept state variants (phone: off|lit|message;
open-book: reading|lost|page-turn|done) via state/stateTo/stateAt.
(`hold` attaches a prop to the character's hand(s); box/book/laptop/
dumbbell/brain/heart/battery are held two-handed.)

Diagrams: bar-chart, donut, balance-scale, timeline, callout,
thought-bubble, arrow-flow, name-link, attention-split.
- HONESTY RULE — never invent statistics. A number on screen is a factual
  claim, and the validator enforces this. Default to qualitative:
  bar-chart / donut set "qualitative": true (relative bars, NO numbers
  shown), or use attention-split / qualitative words ("almost everything",
  "almost nothing", "most", "barely any"). A numeric chart is allowed ONLY
  with a full source record for a statistic you actually know from a real
  publication:
  "source": {"name": "<publication>", "url": "https://…",
             "value": "<statistic as published>", "checkedAt": "YYYY-MM-DD"}
  "sourced": true alone is rejected. If you are not certain of the
  publication, the URL, and the value, do NOT guess — go qualitative.
  The same rule applies everywhere numbers appear: the title, the
  narration (it is spoken and shown as captions), on-screen text like
  "85% FACE", a callout whose text contains a statistic (a % sign, a
  number ≥100, or a decimal), diagram titles/text/labels/captions, and
  an attention-split label/caption containing % or digits all require
  that source record (top-level "source" for the title, scene-level
  "source" for narration/text, diagram "source" for diagram fields).
  Every displayed number must literally appear in source.value —
  chart values that don't match the cited source are rejected. Never
  invent a statistic, a publication, or a URL to satisfy the validator.
- attention-split: qualitative resource split, items [{label, level 0..1,
  caption}] x2 — vessels fill to very different levels, labels/captions
  are words only, no % and no digits ("almost everything" / "almost
  nothing"). Prefer this over bar-chart for attention/energy/time metaphors.
- name-link: {name, feature: bun|glasses|hat|star} — a name tag binds to a
  distinctive visual feature with a drawn link + knot. Use for memory
  tricks / attaching a label to something visible.
- bar-chart / donut: items [{label, value}] (2–5 / 2–4), labels ≤3 words,
  "qualitative": true unless a full source record (above) is attached.
- balance-scale: labels [left, right], tilt -1..1 (which side wins).
- timeline / arrow-flow: items [{label}] 2–5 steps, labels ≤3 words.
- callout: text = one big word to zoom into (a statistic-like number in
  the text requires the source record above).
- thought-bubble: text = short thought (≤4 words), plus
  "anchor": "<characterId>" naming the character thinking it, so the
  bubble attaches to that character's head. Always set anchor.

Composition safe-zones (the frame is 1080 wide; edges and the right rail
eat content):
- Props: keep x within 200..880 unless the prop is deliberately exiting
  the frame (xTo beyond the edge). Same for xTo landing spots.
- Diagrams: x ≈ 540–630 (center to center-right), y 620–700, with the
  explaining character lower-left (x ≈ 300–360, scale 0.9) pointing or
  explaining toward it. Never park a diagram at the frame edge.
- All diagram labels/captions ≤3 words; longer text overflows its vessel.
- thought-bubble: set "anchor" (above) instead of hand-placing it far
  from the thinker; x/y then only nudge the default attached position.

Camera: prefer named shots — "camera": {"shot": "wide|medium|close-up|face|thought",
"shotFrom": "wide", "follow": "narrator"} — the engine frames relative to the
follow character and pushes in from shotFrom. Use thought for inner-monologue
beats, face/close-up for emotion beats, wide for establishing/payoff. Raw
from/to coordinates still work for diagram scenes (keep the whole diagram
in frame: x≈540, zoom ≤1.1).
Two characters running "handshake" at the same "at" fraction get a real
shared contact point (palms meet, pump bob) — stage greetings/agreements
with it, characters ~300px apart facing each other.
Characters may add a "gaze" track [{at, x, y}] (x/y -1..1 pupil direction);
default gaze already looks at the other character / up while thinking.
Props may move: "xTo"/"yTo" with "moveAt"/"moveDur" fractions (a prop
sliding away, dropping in, floating up). Characters may "reach" a limb
(handR/handL/footR/footL) to an exact design-space point with two-bone IK
— use it to grab, touch, or point at a specific prop/diagram position;
the limb winds up (anticipation), extends with overshoot, holds until
"until", then releases. SFX cues: pop, whoosh, ding, success, click,
boing — synthesized, subtle; prop/text appearances and diagrams already
get automatic punctuation, so add explicit cues only for story beats
(a success chime on the payoff, a whoosh as something slides away).

Hair: none, cap, bun, spiky, mohawk. Shirt colors: red, orange, yellow,
green, blue, purple, pink, brown. Transitions: cut, fade, slide, erase
(erase suits whiteboard style; still valid in others).

## Directing rules (this is the job)

1. **Visual metaphor over literal acting.** Every scene's picture must show
   the *meaning* of the narration, not a person standing and gesturing.
   "Your brain files it under 'unimportant'" → narrator shrugs while a box
   labeled by a callout "UNIMPORTANT" drops beside him. "Attention is a
   spotlight" → stage background, narrator in the light, friend outside it.
2. **No idle repetition.** Never leave a character in `idle`/`explain` for a
   whole scene unless the narration is a direct address. Change action or
   expression at least once per scene, timed to the narration beat (`at`
   fraction ≈ where the key word lands). Emotion must track the story:
   curiosity → confusion → realization → relief.
3. **Use the stage.** Move characters (`xTo` + walk), change backgrounds
   when the idea changes place, bring props in on their cue (`appearAt`),
   hand props to characters (`hold`) when they interact with objects.
   Two characters facing each other (x 340 facing 1, x 740 facing -1) reads
   as a conversation; one character pointing at a diagram reads as teaching.
4. **Camera rhythm.** Mostly zoom 1. Push in (zoom 1→1.2, y 960→880) on
   emotional beats and reveals. Pull back (1.15→1) for conclusions. Pan
   (x 430→650) to follow a walking character. Never zoom past 1.35.
5. **Diagrams earn their place.** At most 2 diagrams per video, only when
   the narration compares quantities, steps, or trade-offs. Put the
   character lower-left (x 300–360, scale 0.9) pointing/explaining,
   diagram x ≈ 540–630, y 620–700. Don't put a diagram and big `text`
   in one scene. Labels ≤3 words (see composition safe-zones above).
6. **On-screen text is a punchline.** At most 3 per video, ≤4 words, only
   for key terms or rhetorical beats ("UNIMPORTANT", "DAY 1") — never an
   invented statistic (see honesty rule). Position "top" normally,
   "center" only when the stage is empty there.
7. **Continuity.** Same cast ids and looks throughout. A character's
   position/facing should roughly continue between scenes unless the
   background changes. Props that matter reappear; don't teleport a held
   prop away without reason.
8. **First scene hooks in 2 seconds**: narration opens with the problem
   or a question, visually a character already mid-action (walking in,
   reacting), an emotion change inside the first scene, and a punchline
   text or prop pop before second 3. No static presenter, no dead frames.
9. **Last scene pays off**: celebrate/clap/bow, checkmark prop, or the
   opening visual returning transformed.

## Mini example (2 scenes, different topic)

```json
{
  "version": 1,
  "title": "Why Onions Make You Cry",
  "characters": {"narrator": {"look": {"hair": "cap", "shirt": "green"}}},
  "scenes": [
    {"narration": "Cut an onion, and your eyes start watering in seconds. Why?",
     "background": "kitchen", "transition": "cut",
     "props": [{"id": "question-mark", "x": 800, "y": 620, "scale": 1.1, "appearAt": 0.55}],
     "characters": [{"id": "narrator", "x": 420, "facing": 1,
       "actions": [{"action": "explain", "at": 0}, {"action": "facepalm", "at": 0.45}],
       "expressions": [{"expression": "happy", "at": 0}, {"expression": "sad", "at": 0.45}]}]},
    {"narration": "The onion releases a gas that turns into acid on your eyes. Your tears are just washing it away.",
     "background": "kitchen", "transition": "fade",
     "camera": {"from": {"x": 540, "y": 960, "zoom": 1}, "to": {"x": 540, "y": 890, "zoom": 1.18}},
     "characters": [{"id": "narrator", "x": 420, "facing": 1,
       "actions": [{"action": "point", "at": 0}, {"action": "shrug", "at": 0.6}],
       "expressions": [{"expression": "thinking", "at": 0}, {"expression": "happy", "at": 0.6}]}]}
  ]
}
```

Now produce the storyboard JSON for the input above.
