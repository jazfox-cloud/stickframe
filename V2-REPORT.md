# Stickman V2 — Technical Report

Date: 2026-12-14. Sample: `samples/sample-v2.mp4` (same script/storyboard
topic as V1, "Why You Forget Names", for direct A/B). Comparison frames:
`samples/v1-vs-v2-contact-sheet.png` (V1 left, V2 right, matched timestamps
2.0 / 6.5 / 11.0 / 15.5 / 21.0 / 24.0s).

## What changed, per Jazfox's 8 requirements

1. **Skeletal motion quality** (`src/rig.mjs`, `src/renderer.mjs`)
   - New pose channels: `spine` (curvature) and `weightShift` (lateral
     center-of-mass translation). Walk/run/carry/push gait now shifts CoM
     over the stance leg each step with pelvis sway; idle sways weight
     slowly; think/scratch/facepalm/bow bend the spine.
   - Foot planting retained and strengthened: gait phase is distance-based
     (stance foot moves backward at ground speed), feet now draw heel→toe
     with toe-lift during swing and flat plant on contact.
   - IK unchanged in solver (two-bone, exact reach), now also used for
     handshake contact pinning (see 4). Anticipation/overshoot blends and
     head-lag follow-through retained; expression morphing adds another
     follow-through layer.
2. **Proportions / hands / feet / face**
   - Proportions: head radius 64→72, legs 260→276, torso 185→178 — less
     top-heavy, face reads at Shorts size and in close-up.
   - Torso is a 2-segment curved spine (hip→chest→neck); shirt follows the
     curve with waist taper.
   - Hands: palm + 3 finger ticks + thumb, oriented along forearm; grip
     variant curls fingers. Feet: heel/toe shoe shape with ankle connector.
   - Face is now parametric (`FACE_PARAMS`): brow raise/angle, eye
     open/squint, mouth curve/open/wobble, blush — expressions cross-fade
     over ~0.45s instead of popping. Pupil gaze is directable (storyboard
     `gaze` track; default: look at partner, up-away while thinking, down
     when sad/tired). Nose hint added. Blinking retained.
3. **Camera language** (`src/renderer.mjs`, DSL)
   - Named shots in storyboard: `camera.shot` = wide | medium | close-up |
     face | thought, with `shotFrom` for push-in start; framing is computed
     relative to the follow character. Raw from/to coordinates still work.
   - V2 sample uses: wide→medium push-in + follow (S1), thought shot (S2),
     explicit diagram framing (S3/S5), medium→close-up (S4), medium→wide
     pull-back payoff (S6). Parallax layers retained.
4. **Real interaction / contact points**
   - New `handshake` action + renderer pairing: when two characters run it
     at the same `at`, both near hands IK-pin to one shared contact point
     (midpoint, chest height) with a shared pump bob and grip fingers —
     palms actually meet. Used twice in V2 (greeting + payoff).
   - Held props: grip anchor at palm center (`holdGrip` override in DSL),
     grip fingers close around the prop.
5. **Visual metaphors** (new generic DSL primitives in `src/library.mjs`)
   - `name-link` diagram: a name tag binds to a distinctive feature badge
     (bun/glasses/hat/star) via a dashed link that draws on and ties a knot
     with a check + sparkles. V2 S5 shows "Maya" ↔ her bun association
     forming while narration says "attach it to something you can see".
   - `attention-split` diagram: two vessels fill to very different levels
     with qualitative captions ("almost everything" / "almost nothing").
     V2 S3 replaces the V1 bar chart.
6. **Art polish**: sky gradient, shaded ground band (horizon→foreground),
   two-layer contact shadow that shrinks/lightens when airborne, soft
   vignette + warm top light (color theme), slightly deeper ground tone.
   B&W and whiteboard themes verified rendering the same storyboard.
7. **No unverified statistics**: V1 audit found exactly one — the 85/15 bar
   chart. Removed (replaced by attention-split, no numbers). Script text
   unchanged ("three seconds later" is rhetorical, kept). Enforced in code:
   the storyboard validator now rejects bar-chart/donut numbers unless
   `qualitative:true` (no numbers shown) or `sourced:true` (verified stat).
   The V1 storyboard now fails validation, by design. LLM prompt updated
   with the same honesty rule.
8. **Voice + SFX sync**: same Kokoro-82M `af_heart` local voice; narration
   text identical so TTS audio is byte-identical to V1 (cache hit). SFX
   cues 12→19, now contact-synced: handshake palm-meet click+pat, footstep
   taps during translation, name-link knot pop+ding, vessel-fill whoosh,
   prop slide whoosh, celebrate boing on jump anticipation.

## Technical facts

| Item | V2 |
|---|---|
| Models | Kokoro-82M ONNX fp16 (local TTS, `af_heart`). No LLM used for this sample (hand-authored storyboard, see below). Ollama + Qwen3 8B remains the planned local storyboard model on Jazfox's Mac, still untested on hardware. |
| APIs | None. Zero paid API, zero API keys, no network calls in generation. |
| Per-video cost | $0 API. Compute only: 97s wall-clock on this VM (render+encode 95s, TTS cached; ~2min with fresh TTS). |
| Render method | Deterministic Canvas2D engine (Node @napi-rs/canvas) → frames piped to ffmpeg → H.264/AAC MP4, loudnorm −14 LUFS target, faststart. Browser path (WebCodecs + Mediabunny) shares the same engine modules; still untested on Mac hardware. |
| Output | 1080×1920, 30fps, 27.74s (identical duration to V1 — same audio), 11.8MB, ffprobe-verified. |
| Action library | 27 actions (V1: 26; +handshake). All procedural pose functions with anticipation/easing/overshoot blending. |
| Expression system | 10 expressions as continuous parameter points, cross-faded; directable gaze. |
| Asset library | 10 parallax backgrounds, 23 props (self-built SVG-path + procedural), 9 diagrams (V1: 7; +name-link, +attention-split). All original, theme-aware (color/bw/whiteboard). |
| Storyboard production | Hand-authored JSON (`samples/storyboard-v2.json`) following `prompts/storyboard-prompt.md`, explicitly allowed this round. Same narration as V1; staging/camera/diagrams re-directed. |
| Written specifically for this video | Only the storyboard JSON (scene staging, which metaphor, camera shots, timings). Zero engine code is tuned to this script; every V2 improvement is a generic rig/renderer/library/DSL capability. |
| Licenses | Unchanged; see `LICENSES.md`. No new third-party assets. |

## Generalization: new topic, zero new animation code?

**Yes for animation, with one honest caveat about storyboard authorship.**

- Everything visual in V2 — weight-shift gait, spine bend, expression
  morphs, gaze, handshake contact, camera shots, name-link/attention-split
  metaphors, contact-synced SFX — is engine/library level. A new topic
  needs only a new storyboard JSON referencing the catalog; no animation
  code, no template changes. The validator + prompt catalog were updated so
  an LLM knows the new primitives and the no-fake-stats rule.
- Caveat: today that JSON is hand-authored (or pasted from any LLM via
  manual import). The fully automatic path — topic → Ollama/Qwen3 8B on
  the Mac → JSON → video — is implemented in the browser app but has never
  run on real Mac hardware, and Qwen3's directing quality (metaphor choice,
  staging coordinates, timing) is unproven. Expect first auto-storyboards
  to need the planned validate→repair loop and possibly 1–2 regenerations
  to match hand-authored quality. The animation quality ceiling is the
  same; the directing quality is the risk.
- Finite vocabulary remains the main limit: 27 actions / 23 props /
  9 diagrams / 10 backgrounds. Topics needing an asset that doesn't exist
  must substitute metaphorically until the library grows.

## Path to deployable SaaS (not built this round, per instruction)

Already in place: deterministic engine shared Node/browser, JSON DSL +
validator, local TTS, browser MP4 export code, license inventory.
Still needed: (1) Mac first-run verification of browser export + Ollama
storyboard; (2) unseen-topic acceptance test; (3) auth + credits +
payments (Stripe); (4) server-side render for long videos / mobile users
who can't run WebCodecs (Remotion Lambda or Cloudflare Containers were
costed in feasibility research at ~$0.02/min); (5) queue + storage (R2);
(6) library growth + validate→repair loop for LLM storyboards;
(7) distribution-time license handling (eSpeak NG GPL inside kokoro-js
phonemizer; avoid bundling FFmpeg+libx264).
