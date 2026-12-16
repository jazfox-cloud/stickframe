# StickFrame — AI Stickman Video Generator (Zero Paid API)

A stickman explainer-video engine where **everything runs locally and free**:
no third-party model services, no API keys, no server, no login, no payment
system. An LLM only ever produces a structured JSON storyboard — never
code — and a deterministic Canvas2D skeletal-animation engine turns it into
a 9:16 MP4 with local voiceover, synthesized SFX, and burned captions.

**Status: v3.0.1-frozen (2026-12-15), automation phase + Codex-review reliability fixes.** The v2 sample
(`samples/sample-v2.mp4` + `samples/storyboard-v2.json`) is the approved
quality baseline and is frozen — do not modify it; see `V2-REPORT.md`.
v3 adds the automation layer on top of that engine: composition rules,
frame QA, an Ollama auto-storyboard pipeline with a validate→repair loop,
statistics source records, run logs in `runs/`, and a third style
(`modern`). The engine is frozen for the undisclosed-topic acceptance
test in `docs/acceptance-protocol.md`. Version history: `CHANGELOG.md`.

**Honest verification status:** the Node render path and the v1/v2 samples
are verified. Live Qwen3 8B storyboard generation has **not yet run on
real Mac hardware** (the build VM has ~1.7 GB RAM; the model needs ~5 GB),
so auto-storyboard directing quality is unproven until the first Mac run
and the acceptance test.

## Run it

### Mac one-command demo (Apple M5 / 24 GB — full local stack)

```bash
./setup-mac.sh        # Homebrew: node>=20, ffmpeg, ollama; pulls qwen3:8b (~5GB); npm install
node auto.mjs --topic "why phone batteries die in winter" --style color --out out.mp4
```

Topic → local Ollama/Qwen3 storyboard JSON → validate/repair → frame QA →
Kokoro TTS → 1080×1920 MP4, with run artifacts and a stage-timing/$0-cost
log in `runs/`. Styles: `--style color|bw|modern`. Step-by-step setup,
dependency sizes, and troubleshooting: `docs/mac-setup.md`.

### Any Node machine (render MP4 from storyboard JSON)

```bash
npm install
node generate.mjs --storyboard samples/storyboard-v2.json --style color --out out-v2.mp4
node qa.mjs --storyboard samples/storyboard-v2.json            # frame QA only
node qa.mjs --storyboard samples/storyboard-v2.json --no-fixes # report, no automatic fixes
```

First run downloads Kokoro TTS weights (free, no key, ~156 MB) into
`assets/models/`; scene audio is cached in `samples/.work/` by text hash.
(Note the `--out out-v2.mp4` above: `samples/sample-v2.mp4` is the frozen
baseline render and must not be overwritten.)

Other modes:

```bash
# your own script -> offline rule-based baseline storyboard (no LLM, basic)
node generate.mjs --script "Why do we forget names? Because ..." --style color --out out.mp4
# topic -> print the LLM prompt to paste into any model, save JSON, render it
node generate.mjs --topic "why phone batteries die in winter" --provider manual
```

### Browser app (Mac)

```bash
npm run serve         # static server on :8321 (project root)
# open http://localhost:8321/web/
```

The browser app (`web/`) reuses the exact same engine modules as the Node
renderer: import storyboard JSON (file/drag/paste), preview with play/scrub,
switch styles, generate a storyboard with local Ollama + Qwen3 8B, synthesize
voice with kokoro-js in-browser, and export MP4 via WebCodecs + Mediabunny.
Step-by-step: `docs/mac-setup.md`. **Honest status:** the browser path is
implemented against verified library APIs but has not yet been run on real
Mac hardware — first-run checklist is in the setup doc. The acceptance MP4
in `samples/` was rendered by the same engine code in Node
(@napi-rs/canvas + ffmpeg), which is the verified path today.

> Why not Ollama here? This VM has ~1.7GB RAM available; Qwen3 8B needs
> ~5GB+. The project is a standalone repo designed for the Mac; manual JSON
> import works everywhere right now.

## Architecture

```
topic/script ─► provider ─► storyboard JSON ─► validator/normalizer
  (Ollama/Qwen3 local,        │                        │
   manual import, rules)      │          ┌─────────────┴──────────────┐
                              ▼          ▼                            ▼
                        Kokoro-82M   deterministic engine      synthesized SFX
                        local TTS    Canvas2D skeletal + IK    (code, no files)
                        (ONNX)       parallax, camera, themes        │
                              │          │                            │
                              └────► timeline from real audio ◄───────┘
                                              │
                              Node: frames ─► ffmpeg ─► MP4 (loudnorm -14 LUFS)
                              Browser: WebCodecs + Mediabunny ─► MP4
```

Engine modules (`src/`, isomorphic — shared by Node and browser):

- `rig.mjs` — skeletal stickman: joint hierarchy, 27 procedural actions
  (walk/run gait with distance-based phase so feet plant instead of
  sliding, gestures, one-shots), 10 expressions, two-bone IK limb targets,
  pose blending with overshoot, anticipation crouches, head-lag secondary
  motion, blinking, per-character looks (hair/shirt/glasses) for consistency.
- `library.mjs` + `assets-svg.mjs` — self-built reusable asset library:
  10 parallax-layered backgrounds, 23 props (SVG-path assets drawn via
  Path2D, procedural overlays where motion is needed), 9 explainer diagrams
  (bar chart, donut, balance scale, timeline, callout, thought bubble,
  arrow flow, name-link, attention-split). All original, all theme-aware.
- `theme.mjs` — visual styles as data, three product styles from the same
  storyboard, switch theme with no engine changes: `color` (colorful
  hand-drawn, the v1/v2 sample look), `bw` (minimal B&W hand-drawn), and
  `modern` (new in v3: low-saturation explainer — muted
  slate/teal/terracotta/mustard palette, cleaner lines with wobble 1.2 /
  boil 0.3, soft fills, warm off-white background, dark-slate subtitle
  backdrop; PatrickHand headings kept over Caveat for label legibility).
  `whiteboard` remains as a legacy fourth theme.
- `renderer.mjs` — virtual camera (pan/zoom/push-in/follow/close-up),
  parallax compositing, transitions (cut/fade/slide/erase), IK reach
  envelopes (anticipation pull-back → overshoot extend → hold → release),
  prop motion, held-prop attachment, on-screen text, Shorts-safe captions
  (above bottom UI zone, clear of right rail) with karaoke highlight.
- `storyboard.mjs` — DSL schema + validator + normalizer. Unknown
  actions/props/diagrams are rejected with readable errors.
- `prompts/storyboard-prompt.md` — the exact prompt for the LLM: schema,
  full catalog, directing rules (visual metaphor, emotion arc, camera
  rhythm, hook in 2s, visual change every 2–4s, no idle looping).
- `tts.mjs` — Kokoro-82M local ONNX TTS (Node). Browser uses kokoro-js.
- `sfx.mjs` — synthesized pop/whoosh/ding/success/click/boing (PCM in Node,
  Web Audio mirror in browser), auto-derived from visual events plus
  explicit storyboard cues, mixed under voice.
- `providers.mjs` — storyboard sources: file import, manual prompt,
  Ollama (browser app), rules baseline. The old `api` provider is a stub
  that fails clearly — there is no paid API in this architecture.
- `export.mjs` — Node pipeline: TTS → timeline from measured audio →
  SFX mix → frames piped to ffmpeg → H.264/AAC MP4, loudness-normalized
  to -14 LUFS (Shorts target), faststart.

Automation layer (v3, Node-side):

- `src/layout.mjs` — composition rules: safe zones and placement so
  characters, props, diagrams, on-screen text, and captions don't collide
  by construction.
- `src/qa.mjs` + `qa.mjs` CLI — frame QA over a storyboard
  (`node qa.mjs --storyboard file.json`, `--no-fixes` for report-only):
  catches composition problems before a full render.
- `src/ollama.mjs` + `src/pipeline.mjs` + `auto.mjs` CLI — the Ollama
  pipeline: topic → Qwen3 8B storyboard JSON → validate/repair loop → QA
  → TTS → MP4 (`node auto.mjs --topic "..." --style color --out out.mp4`),
  preserving first-generation and auto-repaired storyboards, the QA
  report, and a run log (stage timings, $0 cost) in `runs/`.
- Statistics source records — any number shown on screen must carry a
  recorded source; unsourced chart numbers are rejected (validator rule
  from v2, now backed by source records).

## Storyboard DSL (summary)

Scenes: narration, background, transition, camera (from/to/follow),
on-screen text, diagram, props (appear cues + motion), SFX cues, characters
with action/expression tracks, walk targets, held props, and IK `reach`
targets — all timed as fractions of the scene, because scene duration comes
from the real voiceover. Cast looks declared once, consistent throughout.
Full schema + catalog: `prompts/storyboard-prompt.md`. Samples:
`samples/storyboard-v2.json` (frozen baseline, script:
`samples/script-30s.txt`) and `samples/storyboard-30s.json` (v1).

## Samples (reference renders, tracked in git)

`samples/sample-v2.mp4` (~12 MB, frozen v2 baseline) and
`samples/sample-30s.mp4` (~8.8 MB, v1) are committed as reference renders /
baseline evidence — both well under GitHub's 100 MB per-file limit, so
`.gitignore` deliberately does not exclude them. They are evidence, not
build outputs to regenerate over: render experiments to `out*.mp4`
(git-ignored) instead. The three style samples (`samples/style-color.mp4`,
`samples/style-bw.mp4`, `samples/style-modern.mp4`), contact sheets, and
bundled fonts (`assets/fonts/*.ttf`, OFL) are likewise tracked intent.

**Repository contents / binary delivery note:** the Muse snapshot-push
channel used to publish this repo is UTF-8 text only and does not
preserve file modes. Binary files (`.mp4`, `.png`, `.ttf`) and the
`setup-mac.sh` executable bit therefore cannot be delivered through
it; if they are missing from a clone, add them with a normal
`git add` + `git push` from a machine holding the files, and run
`chmod +x setup-mac.sh` (or `bash setup-mac.sh`).

### v1 sample: `samples/sample-30s.mp4`

| Fact | Value |
|---|---|
| Duration | 27.7s (85 words, 6 scenes) |
| Format | 1080×1920, 30fps, H.264 + AAC |
| Voice | Kokoro-82M `af_heart`, local ONNX fp16, loudness-normalized -14.8 LUFS measured |
| Generation time (this VM, 4 cores) | ~90s total (21s TTS + 66s render/encode; TTS-cached re-render ~70s) |
| API cost | $0 (all local) |

## Auto vs. manual — exactly what happened

**Automatic (pipeline, zero human input given a storyboard):** validation,
per-scene TTS, scene timing from real audio, all animation (skeletal poses,
gait, IK reaches, blending, anticipation/overshoot, expressions, blinking),
parallax, camera, transitions, diagram reveals, prop motion/pop-ins,
captions chunking/timing/highlight, SFX synthesis/mixing, loudness
normalization, MP4 encoding.

**Manual (stand-in for Ollama/Qwen3, explicitly allowed for v1/v2):** the
sample script and storyboards were hand-authored by the build agent
following `prompts/storyboard-prompt.md` — same schema, catalog, and
directing rules the local LLM gets. No renderer code is tuned to this
script; only general engine improvements. As of v3, `auto.mjs` generates
this JSON with Qwen3 8B via Ollama on the Mac (with validate/repair + QA),
and the browser app / manual import still work — but live Qwen3 directing
quality remains unverified until the first Mac run and the undisclosed-topic
acceptance test (`docs/acceptance-protocol.md`), where manual storyboard
edits and topic-specific code are explicitly forbidden.

**Not hand-choreographed:** no per-video animation code, no keyframed
timeline, no topic-specific template. Unseen-topic acceptance = new
storyboard JSON only, zero code/template changes.

**Caveat:** the `rules` provider (script→storyboard without any LLM) is a
keyword baseline proving offline operation; its directing quality is far
below an LLM-authored storyboard. Don't judge the product by it.

## Licenses

See `LICENSES.md` — every model/library/font with source URL, license, and
commercial-use terms, verified from official pages.

## Current limitations

- **Finite vocabulary:** 27 actions / 10 expressions / 23 props /
  10 backgrounds / 9 diagrams. Unseen topics will want assets that don't
  exist; the LLM must substitute metaphorically. Library growth is the main
  quality lever. Supported scope: ~30 s explainer, 5–7 scenes (see
  `docs/acceptance-protocol.md`).
- **Profile staging:** two-character interaction is facing/pointing/reaching
  distance, not true contact physics. Sit/push are staged poses + IK, not
  simulation.
- **Composition is mitigated, not guaranteed:** v3 composition rules +
  frame QA catch overlaps/illegibility before render, but they check the
  staging the storyboard asked for — they cannot make a badly directed
  scene well directed.
- **Caption timing is proportional** to word count within each scene
  (Kokoro exposes no word timestamps). Karaoke highlight can drift inside a
  long phrase; phrase boundaries stay correct.
- **One local voice**, no emotion control or multi-speaker dialogue.
  Voice is Kokoro's grade-A `af_heart` at fp16 (benchmarked against q8/fp32; fp16 matched fp32 quality at lower memory). Levels/pauses/rate measured clean, but nobody has listened yet — human listen is the acceptance check.
- **Browser export untested on Mac hardware** (implemented to verified
  Mediabunny/kokoro-js APIs; see `docs/mac-setup.md` first-run checklist).
- **Live Qwen3 unverified:** the Ollama auto-storyboard + validate→repair
  pipeline is implemented, but has never run against real Qwen3 8B on the
  Mac. Validator + QA catch structure and composition, not boring or
  off-topic staging; directing quality is exactly what the acceptance
  test measures.

## V2 baseline (2026-12-14, approved, frozen)

Animation-quality round: weight-shift gait + curved spine, parametric
cross-fading faces with gaze, hands/feet shapes, named camera shots
(wide/medium/close-up/face/thought), handshake contact pairing, two new
metaphor diagrams (name-link, attention-split), contact-synced SFX, and a
validator rule rejecting unsourced chart numbers. Same script as V1:
`samples/sample-v2.mp4` + `samples/storyboard-v2.json` — **frozen quality
baseline, do not modify**; A/B frames in
`samples/v1-vs-v2-contact-sheet.png`; full report in `V2-REPORT.md`.
`frame-test.mjs` renders storyboard frames for visual QA without TTS.

## V3.0.1-frozen (2026-12-15) / V3.0.0-frozen (2026-12-14, automation phase)

Composition rules, frame QA (`qa.mjs`), Ollama auto-storyboard with
validate→repair loop (`auto.mjs`), statistics source records, `modern`
style, run logs in `runs/`, Mac one-command demo, acceptance protocol,
renamed to StickFrame. Details: `CHANGELOG.md`. Frozen means: no manual
storyboard edits and no topic-specific animation code for the acceptance
run — a new topic is JSON only, generated by the local model.

## Next steps

1. Mac first run: `./setup-mac.sh`, one-command demo in all three styles
   (`color` / `bw` / `modern`), QA check, browser preview/export
   (checklist in `docs/mac-setup.md`).
2. Undisclosed-topic acceptance test per `docs/acceptance-protocol.md`;
   first-generation + auto-repaired storyboards, QA report, run log, and
   MP4 preserved from `runs/` either way.
3. Grow the library where acceptance topics fail; word-aligned captions
   via forced alignment if drift bothers.
4. Only after acceptance: product questions (login/payment/landing page
   are explicitly out of scope until then).
