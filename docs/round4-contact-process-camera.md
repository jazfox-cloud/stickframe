# Round 4 — contact, process, camera

Baseline `604ca81` + Codex patch (SHA-256 `97beaf3b…`, `git apply --check`
clean, 54 tests after patch). Branch `muse/round4-contact-process-camera`.
$0, zero remote inference, no web/prompt/model/deploy changes. All sample
storyboards hand-written (`_handWritten`/`_hand` marked); no auto-director
claim, blind test untouched.

## A. Hand contact (`holds[].contact: true`)

Geometry derives from the prop's **grip point** (`src/layout.mjs`
`PROP_GRIPS`: key bow `(-48,-30)`, coffee sleeve `(0,25)`, phone `(0,34)`,
watering-can handle `(-52,-6)`, cup wall `(0,16)`, … plus local `bottom`).
Override per hold with `gripPoint: {x, y, bottom?}` (prop-local px).

- Hand IK target **is** the grip point: resting → carry (chest-front) →
  release grip. Prop centre = palm − gripLocal×scale, so grip-to-palm
  error is ~0 by construction; QA measures the residual that matters:
  palm arrival at resting/release grip (≤15px), held error (≤20px),
  bottom-to-surface gap (≤5px, surface top from `SURFACE_TOPS`).
- Body: bend (lean+spine+weightShift+hipDrop) envelope at pickup/set-down;
  step-in (root shift ≤130px) when shoulder→grip exceeds 97% of arm length
  (upperArm+forearm, no stretching — `solveTwoBone` clamps). Residual
  beyond that is a QA `contact` failure ("out of reach"), not a wider
  threshold. The old 210px arrival check still applies to non-contact
  pickup/retrieve; contact holds use the 15px grip criterion.
- `gripOffset` on a contact hold must agree with the derived offset
  (≤15px) or QA fails — the round-3 key offset `{10,-80}` (grip error
  ~101px) and mug `{10,-55}` (~42px) are now intercepted.
- Negatives intercepted: too far, wrong offset, floating/through-table
  resting bottom, early release (release starts before lift ends),
  hand occupied (validator, pre-existing), plus all prior negatives.
- Defaults/compat: `contact` defaults false; legacy holds, reach entries
  and gripOffset behaviour unchanged. Contact holds need no authored
  `reach`. Minimal JSON: `samples/round4/storyboard-contact.json`
  (key/mug/phone, both facings). Error curve:
  `samples/round4/contact-error-curve.csv` (per-frame, 24+30fps).

## B. Visible-result processes (`scene.process`)

```json
{"type":"pour","at":0.2,"dur":0.55,"tilt":0.7,"sourceItem":"can1",
 "receiver":"pot1","sourceLevel":1,"startLevel":0.05,"endLevel":0.82}
{"type":"linkage","at":0.15,"dur":0.7,"prop":"wheel1"}
```

- Pour: source tilts about its grip point (handle stays in palm), stream
  follows spout position/angle and stops when tilt stops; receiver level
  (plant soil moisture darkening / cup liquid) integrates only while
  tilt > 0.25, source has contents, and stream landing is inside the
  receiver mouth (`pourGeometry`, shared renderer/QA). Empty source,
  no tilt, or misaligned receiver earn ~0 level; declaring an
  `endLevel` the geometry didn't earn fails QA `process`. Levels are
  qualitative 0..1, never drawn as numbers. Next-scene continuity:
  author receiver `level` = earned end level (sample scene 2).
- Linkage: clamp envelope press→hold→release drives brake caliper pads
  onto the rim / vise jaw onto the workpiece; wheel spin speed decays
  while clamped and recovers after release. QA checks clamp max > 0.85,
  end clamp < 0.15, mid-press spin speed < 4.2 rad/s.
- New props: `watering-can`, `cup`, `brake-wheel`, `vise`
  (`drawProp` opts `rotate`, `level`, `clamp`, `spin`).
- Sample: `samples/round4/storyboard-process.json` (can→soil, continuity,
  cup→cup, brake, vise).

## C. Camera (`prop-closeup`, `two-medium`, `wide`)

- `camera: {"shot":"prop-closeup","follow":"ben","focus":[{"at":0,"x":330,"y":1120},…]}`
  — focus track (world design px keyframes, smooth travel) follows the
  prop/contact point at zoom 1.55; screen direction preserved by the
  track. `two-medium` frames both characters (midpoint, zoom 1.12);
  `wide` is the cut-back. Shot changes never mutate character/prop state
  (camera is pure framing in `layout.cameraAt`, shared with QA).
- QA `camera-occlusion` (prop-closeup/two-medium/pass scenes): per-frame
  foreground occlusion of held props (caption, front props, nearer-lane
  character face/body; background door does not occlude). Fails when a
  contact/transfer/release frame is >85% covered, full occlusion lasts
  >0.3s, or a second same-type prop is staged in the background.
  Metrics (occluders, longest duration, worst frame) in `qa.metrics`.
- Sample: `samples/round4/storyboard-camera.json` (close-up pass right,
  two-medium handoff, wide pass left; position swap across scenes).

## Capability table (for Codex auto-storyboard)

| Capability | JSON | Needs | Constraints |
|---|---|---|---|
| Contact pickup/carry/set-down | `holds[].contact:true` + existing pickup/release | 1 char, surface prop for bottom check | grip ≤15px arrival; step-in ≤130px else QA error |
| Grip override | `holds[].gripPoint{x,y,bottom?}` | — | prop-local, \|v\|≤220 |
| Pour | `scene.process{type:pour,…}` | held/staged source + staged receiver | tilt>0.25, aligned mouth, sourceLevel>0 to earn level |
| Linkage | `scene.process{type:linkage,prop}` | staged brake-wheel/vise | clamp/spin derived, no authored numbers |
| Prop close-up | `camera{shot:prop-closeup,focus:[{at,x,y}]}` | focus track | zoom 1.55 |
| Two-medium / wide | `camera{shot:two-medium\|wide}` | 2 chars for two-medium | — |

Not implemented: pixel-level finger wrap, fluid simulation (stream is a
drawn curve), container-content pour source depletion visual beyond
level accounting, auto focus-track generation (authored keyframes;
Codex can derive from hold events).
