# Seated focus-task shot system (2026-12-16, Muse visual/narration round)

Reusable staging for "focused task -> interruption -> lose place ->
remove distraction -> resume" stories. Built for the 5-sentence
comparison script (`samples/focus/storyboard-focus.json`) and reused
unchanged for two other topics (recipe, furniture manual). Sample
topics only — **not** a blind test.

## Generic engine extensions (no topic-specific code)

- Actions (`src/rig.mjs`): `sit-read` (seated, page-turn beat),
  `sit-phone` (seated, thumb-scroll), `sit-alert` (head lifts/turns
  toward stimulus, one hand stays on task), `scan` (head sweep +
  tracing hand = "lost my place"). All share the `sit` base so the
  character stays in one chair across beats without pose pops.
- Props (`src/library.mjs`): `open-book` with states
  `reading|lost|page-turn|done` (highlight line travels / jumps /
  pages turn / ribbon), `side-table`, and `phone` states
  `off|lit|message` (dark screen / glow+rays+buzz / chat bubbles).
- Renderer (`src/renderer.mjs`): prop `state/stateTo/stateAt`
  transitions, multi-hold `holds[]` (book in lap + phone in hand,
  per-hold grip/scale/state, `until` for hand-off to a scene prop),
  smoothed gaze travel between keyframes, character move window
  `xMoveAt/xMoveDur` (stand first, then walk).
- QA (`src/qa.mjs`, now 10 checks): `caption-occlusion` (caption
  backdrop covering a prop/diagram center), `supporting-frame`
  (supporting character half-in/half-out of a wide/medium shot;
  close-up/face/thought exempt).
- Validator (`src/storyboard.mjs`): chart item caps mirror the
  renderer's slice limits (bar/timeline 5, donut/arrow-flow 4,
  attention-split 2) — overflow is a repair-feeding error, not a
  silent drop; qualitative chart text may not contain digits.

## Shot-selection conditions

Pick the beat by what the narration claims, in this order:

1. **Establish task** — narration names a seated focus task
   (reading, recipe, manual, instructions): `sit-read` +
   `open-book(state=reading)` held `grip:"both"`, distraction prop
   present but inert (`phone state:"off"` on `side-table`).
   Camera: medium raw push-in (zoom 1.28->1.36, y~1140).
2. **Interruption** — a stimulus arrives: same framing, prop
   `stateTo:"lit"` at the narration beat + `ding` sfx +
   `sit-alert` + gaze keyframe task->stimulus + expression change.
   The glow/buzz/head-lift must read muted; no floating icons.
3. **Engagement** — character uses the distraction: `sit-phone`,
   task prop stays visible on lap (static prop, free hand reaches
   its edge), phone held `grip:"handR" state:"message"`, gaze on
   phone. Camera pushes closer (zoom ->1.48) so book (low-left)
   and phone (high-right) separate; captions stay below both.
4. **Cost / lost place** — return to task but degraded: `scan` +
   `open-book(state:"lost")`, distraction still `lit` beside.
   No diagram, no numbers — the jumping highlight carries it.
5. **Removal** — character relocates the distraction: task prop
   left on chair, `walk` with `xMoveAt` after standing, phone held
   until `until`, then appears as scene prop beyond `door`
   `state:"off"`, reach to door, expression relief. Camera pulls
   wide (zoom ->1.1) so chair/table/door read in one frame.
6. **Resume** — beat 1 framing restored, `open-book`
   `page-turn -> done`, distraction visible but dark in background.
   Continuity of framing is the payoff; do not add new props.

Rules that held across all three topics: one chair, one table, one
door, fixed world coordinates per set; props move only via holds or
state changes (never teleport except the hold->scene-prop hand-off
at the door); captions never cover a held prop (QA enforces);
every beat change is an action/state/gaze change, not a text card.

## Prop anchors (design px, 1080x1920, ground y=1520)

- Chair: x=285, y=1363, scale 1.5 (seat meets seated hip y~1371).
- Character seated: x=320, facing 1; held open-book scale 1.05
  centers on both palms (~x455, y1375), bottom ~1463 — above the
  caption backdrop top (~1480).
- Side table: x=615, y=1399, scale 1.3 (top y~1298); phone on it
  x=615, y=1224, scale 0.78.
- Door: x=860, y=1309, scale 2.2 (safe-area clamp keeps it in
  frame); phone outside x=1015, y=1428, scale 0.5, state off.
- Phone in hand: scale 0.62-0.7, reach target ~(665,1215) seated.
- Book left behind: on chair x=395, y=1338, scale 0.82.

## Still needs human directing

- Topic->metaphor choice: which task prop, which distraction, and
  whether the 6-beat arc fits the script at all.
- Beat timing: state-change fractions (`stateAt`, action `at`)
  against the actual TTS pacing; defaults are guesses.
- Expression/gaze targets per beat and camera push amounts.
- New task/distraction props outside the current catalog
  (open-book/phone/coffee/box covered; e.g. laptop coding, piano,
  workout would need new generic props/actions first).
- Judging muted readability: QA checks geometry, not whether a
  viewer actually reads causality. A human still watches the cut.
- Scripts that are not interruption-shaped (explainers, lists,
  comparisons) still use the V2 diagram/shot vocabulary, not this.
