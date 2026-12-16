# Acceptance protocol — frozen-engine unseen-topic test

Purpose: prove (or disprove) that StickFrame v3.0.1-frozen turns an
**undisclosed topic** into a publishable 30-second stickman explainer with
zero human intervention in the storyboard or the animation code. This is
the test the engine was frozen for; the v2 sample
(`samples/sample-v2.mp4` + `samples/storyboard-v2.json`, frozen, do not
modify) is the visual quality baseline it is judged against.

Everything runs locally on Jazfox's Mac (Apple M5 / 24 GB): Ollama +
Qwen3 8B for the storyboard, Kokoro-82M for voice, deterministic
Canvas2D engine for animation. **$0 paid API** — no keys, no server, no
login, no payment step anywhere in the run.

## Setup (once, before the topic is revealed)

```bash
./setup-mac.sh   # node, ffmpeg, ollama + qwen3:8b, npm install (idempotent)
```

See `docs/mac-setup.md` for dependencies, disk/RAM sizes, and
troubleshooting. The engine version under test is recorded in the run log
(v3.0.1-frozen, see `CHANGELOG.md`); no code changes are allowed between
setup and the acceptance run. If a bug fix is unavoidable mid-test, the
run is void, the fix is logged in `CHANGELOG.md`, and the test restarts
with a **new** undisclosed topic.

## The run

1. Jazfox supplies one undisclosed topic (a short phrase, e.g. the shape
   of "why phone batteries die in winter" — not a script, not scene
   directions).
2. One command, chosen style (`color` | `bw` | `modern`):

   ```bash
   node auto.mjs --topic "<undisclosed topic>" --style color --out out.mp4 --acceptance
   ```

3. The pipeline does the rest unattended: topic → Ollama/Qwen3 storyboard
   JSON → validation with automatic repair rounds when validation fails →
   frame QA → Kokoro TTS → render → MP4. Nobody watches-and-tweaks; if it
   needs a human hand, that is a result, and it gets recorded as one.

## Rules (what "automatic" means here)

- **No manual storyboard edits.** The JSON the model produced — and the
  JSON after automatic repairs — is rendered as-is. Fixing a coordinate,
  swapping a prop, or rewording narration by hand voids the run.
- **No topic-specific animation code.** No new actions, props, diagrams,
  backgrounds, or renderer tweaks written for this topic. The frozen
  catalog is the whole vocabulary; the model must substitute
  metaphorically when the ideal asset doesn't exist.
- **No prompt tuning for the topic.** The storyboard prompt is the frozen
  one every topic gets.
- **First result counts.** Re-rolling the generation until a nicer
  storyboard appears is not allowed; the first completed run is the
  acceptance result. (A run that crashes on infrastructure — Ollama not
  running, disk full — may be restarted once the cause is fixed, and the
  crash is still logged.)
- **Statistics honesty applies.** Any number shown on screen must carry a
  source record; unsourced chart numbers are rejected by validation, as
  in the v2 baseline.

## Evidence preserved (in `runs/`)

Every run leaves its artifacts under `runs/`; for the acceptance run, all
of the following are kept and reported, pass or fail:

- **First-generation storyboard** exactly as Qwen3 returned it, before
  any repair.
- **Auto-repaired storyboard** actually rendered (identical to the first
  if it validated cleanly), plus how many repair rounds it took.
- **QA report** for the rendered storyboard (the same check available
  standalone as `node qa.mjs --storyboard file.json`; `--no-fixes`
  reports without applying automatic fixes).
- **Run log**: stage timings (storyboard generation, repairs, QA, TTS,
  render), model/style/topic, engine version, git SHA, prompt SHA-256,
  model version, video SHA-256, and the **$0 cost** line. The run
  directory holds a physical MP4 copy (never a symlink to `--out`).
- **Acceptance mode** (`--acceptance`): QA failure or skipped QA fails
  the run with a non-zero exit code; all artifacts are preserved.
- **The MP4** itself.

Nothing is deleted because it looks bad — a failed or ugly first
generation is evidence about directing quality, which is exactly what
this test measures.

## Pass criteria

The run passes only if **all** of these hold:

1. A valid storyboard is produced within the pipeline's maximum automatic
   repair rounds — no manual edits (see Rules).
2. Frame QA passes on the storyboard that gets rendered.
3. The output is a playable MP4 at **1080×1920** with audible Kokoro
   voiceover and burned captions synced to the narration.
4. The video is recognizably *about the supplied topic*: a viewer can
   state the topic's point after one watch, with a hook early and a
   visual change every few seconds (the directing rules in the frozen
   prompt).
5. Visual quality is in the v2 baseline's league: characters readable,
   contact points correct, no overlapping/illegible text, no invisible
   elements — in whichever of the three styles was chosen. (Style itself
   is Jazfox's pick; `color`, `bw`, and `modern` all render the same
   storyboard.)
6. Total cost $0 and total wall-clock time recorded in the run log.

## What counts as failure

- Validation never passes within the repair budget, or QA fails and
  automatic fixes can't clear it.
- The MP4 is missing, unplayable, wrong dimensions, silent, or
  caption-less.
- The video is off-topic, incoherent, or so generically staged that the
  topic's point doesn't land — even if every technical check passed.
  Directing quality is part of the product being tested.
- Any rule above was broken to get the result (manual edit, new code,
  re-roll, prompt tweak). A rescued run is reported as a failure with the
  rescue described, not quietly upgraded to a pass.
- An on-screen statistic without a source record.

Failure is a useful outcome: the preserved artifacts show whether the
weak link is model directing, the finite catalog, composition, or QA —
and that decides what gets built next. It does not get hidden by
re-running until it passes.

## Supported topic scope (honest limits)

- **Format:** ~30-second explainer, **5–7 scenes**, one or two
  characters, narration-driven. Not: dialogue scenes, songs, tutorials
  with real screenshots, anything needing photographic accuracy.
- **Vocabulary:** the frozen catalog (actions, expressions, props,
  backgrounds, diagrams — counts in `README.md`). Topics whose core idea
  needs an asset outside the catalog will be told through metaphor
  substitution; some topics will land better than others, and that gap is
  a known limitation, not a test bug.
- **Voice:** one local Kokoro voice, no emotion control, no multi-speaker
  dialogue. Caption timing is proportional within a scene.
- **Facts:** the model writes the script; statistics need source records,
  but general factual accuracy of the narration is reviewed by Jazfox
  after the run, not guaranteed by the pipeline.

## After the run

Report, in this order: pass/fail against each criterion above, the MP4,
the QA report, repair count, stage timings and $0 cost from the run log,
and the first-generation vs. auto-repaired storyboards. Then Jazfox's
visual pass decides whether v3 unfreezes for library growth and product
work, or loops back on the specific weak link the artifacts exposed.
