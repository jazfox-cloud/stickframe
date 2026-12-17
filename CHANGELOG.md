# Changelog — StickFrame

All dates are the day the version was frozen/delivered. Cost note for every
version: **$0 paid API** — local models and deterministic code only.

## round4 — 2026-12-16 (Codex patch + contact + process + camera)

Branch `muse/round4-contact-process-camera` off `604ca81`; frozen/prior
branches untouched. $0, zero remote inference, no
web/preview/Workers/prompt/deploy changes.

- Codex `engine.patch` (SHA-256 `97beaf3b…` verified) applied whole
  after `git apply --check`; 54 tests.
- A: `holds[].contact` grip-point derivation (layout `PROP_GRIPS`),
  bend/step-in/weight-shift, QA `contact` (arrival ≤15px, held ≤20px,
  bottom-surface ≤5px; too-far/wrong-offset/floating/early-release
  intercepted). Key/mug/phone, two facings, 24/30fps error curve.
- B: `scene.process` pour (tilt about grip, stream follows spout,
  soil darkens / cup level rises only when earned) + linkage
  (brake caliper / vise jaw clamp, wheel decelerates, release
  separates). New props watering-can/cup/brake-wheel/vise. QA `process`.
- C: `prop-closeup` (authored focus track), `two-medium`, `wide`
  cut-back; QA `camera-occlusion` with per-frame metrics.
- 59 tests pass; V2 fixes-on PASS (18 checks), fixes-off exactly 5
  failures. Spec: `docs/round4-contact-process-camera.md`.

## round3 — 2026-12-16 (Codex patch + pickup + store/retrieve/give + yield/pass)

Branch `muse/round3-pickup-store-duo` off `d4d9a23`; frozen/prior
branches untouched. $0, zero remote inference, no
web/preview/Workers/prompt/deploy changes.

- Codex `engine.patch` (SHA-256 verified) applied whole after
  `git apply --check`; 45 tests; store 92% frames before/after kept
  (stored coins/key no longer float back full-size).
- A: `holds[].pickup {x,y,at,dur}` same-scene pickup — resting
  visible, hand contact, lift to palm, carry, set down; one
  instance, landing continuity, occupancy from contact. Key + mug
  demos, frame-checked 24/30 fps; early-vanish/ghost/teleport/
  occupied-hand negatives rejected.
- B: `holds[].retrieve {from,x,y,at,dur}` + per-item location
  state machine (resting/held/stored{container}); store→close→
  open→retrieve→give for key/tote and coins/box; empty/closed/
  wrong/duplicate retrieve and receiver anomalies rejected.
- C: declared `scene.pass {who,yielder,door,direction}` with
  validator + QA `doorway-pass` (15 checks): actual threshold
  crossing both directions, door-open timing, depth-lane
  occlusion, final order, held-item follow; listen-then-respond.
- 50 tests pass; V2 fixes-on PASS, fixes-off exactly 5 failures.
  Spec: `docs/round3-pickup-store-duo.md`.

## round2b — 2026-12-16 (Codex patch + B/C/P1)

Follow-up branch off `muse/round2-motion-qa` (`e53f06d`, true parent
`c6acac8`); frozen branches untouched. $0, zero remote inference.

- Codex `engine.patch` applied whole after `git apply --check`;
  hold-check matches expected output; five boundary cases now tests.
- B: `items` registry cross-scene state chains (identity/size/
  orientation/state/landing preserved, state inheritance, animated
  `stateDur`); open-book closed/recall, laptop closed/open/working.
  Book + laptop chain demos.
- C: `yield`/`listen`/`give`/`receive` actions, depth-lane passing,
  palm-to-palm `transfer` with receiver validation; QA 14 checks
  (added `item-uniqueness`). Duo demo.
- P1: container storage via `release.into` (stored items not drawn,
  container/mouth QA), new `tote-bag` prop, box/tote open/closed/full,
  door closed/open. Store demo (coins→crate, key→tote).
- Focus scene 4: door opens, visible threshold, walk through before
  setting phone outside. Mug scene 3: actually typing.
- 41 tests pass. Spec: `docs/round2b-state-duo-store.md`.

## round2 P0+A — 2026-12-16 (hold validation/QA + release handoff)

On branch `muse/round2-motion-qa` from `1b6b09d`; frozen branches
untouched. $0, no remote inference, no web/preview/Workers changes.

- Validator: reversed/empty hold intervals, per-prop state enums
  (`PROP_STATES`), state switch after release, non-numeric/out-of-
  range fields, same-hand conflicts and same-item duplication
  (identity = `instance ?? id`) are explicit repair-feeding errors.
  Legacy `hold`, legal defaults, left/right one item each preserved.
- QA 13 checks: `held-prop-frame` (real palm/camera projection,
  scene/character/prop/frac/visible-range), `held-prop-caption`
  (sustained ≥0.3s fails, brief pass-behind passes),
  `handoff-continuity` (teleport/size/disappear/duplicate).
  Event sampling ±1 frame at pickup/switch/release/let-go.
- A: generic `release {x,y,scale,state,surface}` + `releaseDur`
  continuous hand-to-set-down handoff. Focus scene 4 recomposed
  (landing clear of door frame, readable beat); mug→table second
  storyboard. Spec + capability table: `docs/round2-hold-handoff.md`.
- 37 tests pass (32 + 5 round2). B/C/P1 pending, not implemented.
- Voice appendix: 05 passes here; 07 silent-audio reproduced
  (recorded only, narration unchanged).

## focus-round — 2026-12-16 (Muse visuals/narration, on v3.0.1-frozen)

Comparison video for the supplied 5-sentence script (hand-authored
storyboard, exact narration) + two reuse demos (recipe, furniture
manual). Generic extensions only; frozen branch untouched.

- Seated focus-task actions `sit-read/sit-phone/sit-alert/scan`;
  `open-book` (reading/lost/page-turn/done) and `side-table` props;
  `phone` states off/lit/message with glow + buzz.
- Renderer: prop state transitions, multi-hold `holds[]` with
  hand-off, smoothed gaze, character move window.
- QA now 10 checks: `caption-occlusion`, `supporting-frame`.
  Validator: chart item caps (no silent slice), qualitative chart
  text may not contain digits; qualitative timeline draws no
  ordinal numerals. Repros in `samples/regression/`.
- 32 tests pass (26 frozen + 6 focus). Shot system documented in
  `docs/focus-shot-system.md`. Sample topics, not a blind test.

## v3.0.1-frozen — 2026-12-15 (Codex independent-review fixes)

Reliability/delivery fixes only — no new topic-specific assets, no
blind test run, no payment/membership work. Codex pulled ea7dc95,
ran 19/19 tests and reproduced 5 QA warnings with fixes off; the
following were found by extra testing and fixed before re-freeze:

- **Validator robustness** — non-standard model output (e.g. `scenes`
  as an object) is now a repair-feeding validation error; the pipeline
  never treats a validation exception as valid.
- **Qualitative donut** — `qualitative:true` no longer draws slice
  percentages or the center total (regression test asserts the actual
  drawn text).
- **Statistics coverage** — source-record checks now cover title,
  narration/captions, on-screen text, and all diagram fields, and
  displayed numbers must match `source.value`.
- **B&W occlusion** — character head/bun/palms are opaque-filled in
  every theme; background buildings no longer show through faces.
- **Web defaults** — the web app loads the valid V2 storyboard by
  default (not the legacy 30s board that fails validation) and offers
  the Modern style.
- **Run evidence** — each run stores a physical MP4 copy (no symlink
  to the overwritable `--out` file) and logs git SHA, prompt SHA-256,
  model version, and video SHA-256.
- **Acceptance mode** — `node auto.mjs --acceptance`: QA failure or
  skipped QA fails the run with a non-zero exit; all artifacts kept.
- **QA fidelity** — pipeline QA uses real canvas text measurement
  (same fonts as the renderer, display + subtitle), plus new
  caption-region and key-action-frame checks (8 checks total; V2 with
  fixes off still reports the same 5 warnings, fixes on passes).
- **Tests** — 26 tests (19 existing + 7 regression), all passing.

Known delivery limitation: the Muse snapshot-push channel is UTF-8
text only, so binary files (fonts `.ttf`, sample/style `.mp4`,
contact-sheet `.png`) and the `setup-mac.sh` executable bit cannot be
pushed through it. They exist locally and are tracked in `.gitignore`
intent; getting them into GitHub needs a normal `git push` from a
machine with the files (see README "Repository contents"). The
v3.0.1-frozen tag likewise needs a git/API route that can create refs.

## v3.0.0-frozen — 2026-12-14 (automation phase)

The engine is frozen for the unseen-topic acceptance test
(`docs/acceptance-protocol.md`): from here, a new topic must produce a
video with **no manual storyboard edits and no topic-specific animation
code**. Changes in this phase are all generic pipeline/engine work:

- **Composition rules** — layout/safe-zone rules so characters, props,
  diagrams, on-screen text, and captions stop colliding by construction
  rather than by per-storyboard luck.
- **Frame QA** — automated checks over rendered storyboard frames
  (`qa.mjs --storyboard file.json`, `--no-fixes` to report without
  applying automatic fixes), so composition problems are caught before a
  full render.
- **Ollama auto-storyboard + repair loop** — one-command topic → MP4
  (`auto.mjs --topic "..." --style color --out out.mp4`): local Ollama +
  Qwen3 8B writes the storyboard JSON, which is validated and sent back
  for automatic repair when it fails, then QA'd, voiced with local
  Kokoro TTS, and rendered. Every run leaves its artifacts and log in
  `runs/` (first-generation and auto-repaired storyboards both preserved).
- **Statistics source records** — any number shown on screen must carry a
  source record; unsourced chart numbers stay rejected by the validator
  (rule added in v2, now backed by recorded sources instead of a boolean).
- **Modern style** — third product style from the same storyboard:
  low-saturation explainer look (muted slate/teal/terracotta/mustard,
  cleaner lines, soft fills, warm off-white background). Styles are now
  `color` (colorful hand-drawn), `bw` (minimal B&W hand-drawn), and
  `modern`; `whiteboard` remains available as a legacy theme.
- **Run logs** — each automated run records its stages, timings, repairs,
  QA result, and $0 cost, so an acceptance run is auditable after the fact.
- **Packaging** — renamed to **StickFrame** (`package.json` name
  `stickframe`, version 3.0.0), Mac one-command demo documented in
  `docs/mac-setup.md`, acceptance protocol in
  `docs/acceptance-protocol.md`, `.gitignore` prepared for the
  `jazfox-cloud/stickframe` GitHub repo (not yet created/pushed).

Honest status at freeze: the automation path is implemented but the live
Qwen3 8B storyboard generation has **not yet run on Jazfox's Mac**
(Apple M5 / 24 GB) — that first run plus the undisclosed-topic acceptance
test are what v3.0.0-frozen is frozen *for*. The v2 baseline below is
unchanged and remains the visual quality reference.

## v2-baseline — 2026-12-14 (approved quality baseline)

Animation-quality round on the same script as v1 ("Why You Forget
Names"), approved by Jazfox as the quality baseline. Full report:
`V2-REPORT.md`.

- Weight-shift gait + curved spine, parametric cross-fading faces with
  directable gaze, hands/feet shapes, named camera shots
  (wide/medium/close-up/face/thought), handshake contact pairing,
  name-link and attention-split metaphor diagrams, contact-synced SFX.
- No unverified statistics: the v1 85/15 chart was removed and the
  validator now rejects unsourced chart numbers.
- **Frozen reference:** `samples/sample-v2.mp4` +
  `samples/storyboard-v2.json` must not be modified; they are the
  baseline every later version is compared against.
  `samples/v1-vs-v2-contact-sheet.png` holds the A/B frames.
- Output: 1080×1920, 30 fps, 27.7 s, Kokoro-82M `af_heart` local voice,
  $0 API. Storyboard hand-authored (explicitly allowed that round).

## v1 — 2026-12-13 (first sample)

First end-to-end proof of the zero-paid-API architecture:
`samples/sample-30s.mp4` (27.7 s, 6 scenes, 1080×1920) from
`samples/storyboard-30s.json`.

- Deterministic Canvas2D skeletal engine (IK, distance-based gait so feet
  plant, pose blending with anticipation/overshoot), parallax backgrounds,
  virtual camera, self-built SVG prop/diagram library, theme system
  (`color` / `bw` / `whiteboard` from the same storyboard).
- Local Kokoro-82M TTS, synthesized SFX, karaoke captions, Node render →
  ffmpeg → H.264/AAC MP4 loudness-normalized to −14 LUFS; browser path
  (WebCodecs + Mediabunny) sharing the same engine modules.
- Script and storyboard hand-authored as a stand-in for the local LLM;
  no renderer code tuned to the script.
