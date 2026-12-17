# Round 3 — Codex patch + same-scene pickup + store/retrieve/give + yield/pass

Base: `muse/round2b-state-duo-store` content at `d4d9a23` (parent
`e53f06d`). Hand-written sample storyboards only (`_handWritten` /
`_hand` fields); no sample sentences in generic logic. $0, zero remote
inference, main/frozen/prior branches untouched, no
web/preview/Workers/prompt/deploy changes.

## Codex engine.patch — applied

SHA-256 `4b01ac13…f79` verified. `git apply --check` clean in a
scratch copy and in the project; applied whole (nothing already
present). `npm test` 41 → **45 pass**. Store storyboard re-rendered:
at each scene's 92% point the coins/key stay inside their containers
(no full-size float-back to the mouth) —
`samples/round3/store-92-before-patch.png` vs
`store-92-after-patch.png` (pixel regression also in the patch's own
test: post-release frame equals the no-item frame).

## A — same-scene pickup (`holds[].pickup`)

One instance rests on a surface, the hand arrives, contact, lift,
carry, set down — no cut, no duplicate, no scene prop for the item.

Minimal JSON (key; mug/phone identical shape):

```json
"items": { "key1": {"prop": "key", "scale": 0.62, "flip": false} },
"props": [{ "id": "side-table", "x": 720, "y": 1360, "scale": 1.3 }],
"holds": [{ "item": "key1", "at": 0, "until": 0.9, "grip": "handR",
  "pickup":  {"x": 630, "y": 1190, "at": 0.34, "dur": 0.18, "surface": "side-table"},
  "release": {"x": 820, "y": 1190, "surface": "side-table"}, "releaseDur": 0.18 }],
"reach": [{ "limb": "handR", "x": 630, "y": 1190, "at": 0.16, "until": 0.54 }]
```

Semantics: item visible resting from `at` (scene layer, behind
characters); contact at `pickup.at`; lifts to the palm over
`pickup.dur` (arc, scale continuous); then ordinary
held/transfer/release. Before contact the old landing is in force
(validator: pickup point must match where the item was left);
after release the new landing is in force. Hand occupancy starts
at contact, so the same hand may be used before contact.

| field | default | constraints |
|---|---|---|
| `pickup.x/y` | required | resting point, design px |
| `pickup.at` | required | contact frac, `at < pickup.at`, `pickup.at+dur < until` |
| `pickup.dur` | 0.18 | (0, 0.5] |
| `pickup.scale` | hold/item scale | ratio vs hold scale 0.55–1.8 (QA) |
| `pickup.state` | hold state | legal prop state |
| `pickup.surface` | null | label only |
| identity | — | `item` or `instance` required (tracked single copy) |

Negatives rejected: contact at/before `at` (early
disappearance/pop-in), same item also staged as scene prop
(ghost/duplicate), re-hold after set-down without pickup (ghost),
hand double-booked from contact, pickup point ≠ previous landing,
pickup of a stored item. QA (frame grid, `opts.fps`): exactly one
visible instance contact→settle, resting static before contact,
per-frame continuity ≤140px (teleport), palm within 210px of the
resting point at contact (hand actually arrives).

Fallback: no `pickup` = previous behavior (hold pop-in / cut-scene
reappearance). Demo: `samples/round3/storyboard-pickup.json`
(key, then mug reuse), frame-checked at 24 and 30 fps in tests.

## B — store → close → open → retrieve → give (`holds[].retrieve`)

Container-content association is a validator state machine per item:
`resting{pos} | held | stored{container}`. `release.into` records
the exact container; `retrieve.from` must name that same container.
The `full` container drawing is decoration only — contents truth is
the tracked association, and retrieval is only legal for an item
actually stored there.

```json
// scene 1: store + close
"props": [{ "item": "tote", "x": 760, "y": 1390,
  "state": "open", "stateTo": "closed", "stateAt": 0.78, "stateDur": 0.16 }],
"holds": [{ "item": "key1", "at": 0, "until": 0.7, "grip": "handR",
  "release": {"x": 760, "y": 1354, "into": "tote"}, "releaseDur": 0.24 }]
// scene 2: open + retrieve + give
"props": [{ "item": "tote", "x": 760, "y": 1390,
  "state": "closed", "stateTo": "open", "stateAt": 0.08, "stateDur": 0.14 }],
"holds": [{ "item": "key1", "at": 0.34, "until": 0.8, "grip": "handR",
  "retrieve": {"from": "tote", "x": 760, "y": 1354, "at": 0.34, "dur": 0.2},
  "transfer": {"to": "ben", "at": 0.62, "dur": 0.18} }]
// receiver: {"item": "key1", "at": 0.8, "grip": "handL", "fromTransfer": true}
```

Semantics: before `retrieve.at` (= hold `at`) the item is `stored`
(tracked, never drawn); it emerges from the container mouth over
`retrieve.dur`, scale growing from sunk 0.32× back to hold scale;
retrieval clears the stored record; after transfer only the
receiver holds it. Defaults: `retrieve.dur` 0.18 (0, 0.5],
`retrieve.at` = hold `at`, scale/state inherit from the item.

Negatives rejected: retrieve from empty/never-stored, retrieve
while container closed (or not staged / not a container), wrong
container, duplicate retrieval, plain hold of a stored item,
surface pickup of a stored item, receiver missing / wrong item
type / unmatched `fromTransfer` (existing transfer rules).
Cross-scene inheritance: identity, prop type, scale, flip, state
and stored-in association survive cuts (tests cover store in one
scene, retrieve+give in the next, for key→tote and coins→box).

Demo: `samples/round3/storyboard-store-retrieve-give.json`
(4 scenes, two item types, two containers).

## C — two-person yield + doorway pass (`scene.pass`)

Declared pass, checked by validator + QA check `doorway-pass`
(QA now 15 checks):

```json
"pass": {"who": "ben", "yielder": "ana", "door": "door1", "direction": "right"},
"props": [{ "id": "door", "instance": "door1", "x": 640, "y": 1310, "scale": 2.0,
  "state": "closed", "stateTo": "open", "stateAt": 0.1, "stateDur": 0.14 }]
// yielder: near lane (scale 1.12, y 48), steps aside x 540->400, yield action
// passer:  far lane (scale 0.9, y -36), walks x 260->860 holding the item
```

Rules: direction matches the walk; passer starts ≥60px before the
door threshold and ends ≥120px past it (actual crossing, not
waving/place-swapping); door finishes opening before the crossing
fraction; yielder moves ≥60px aside; final separation ≥160px with
the passer on the direction side (order readable); depth lanes must
differ (scale Δ≥0.15 and ground-y Δ≥70) so foreground/background
occlusion reads — same-layer overlap still fails
`interpenetration`; held item must follow through the doorway;
caption zone covered by existing caption checks.

Demo: `samples/round3/storyboard-yield-pass.json` — rightward pass
(key), leftward pass (lit phone), then listen-then-respond (roles
swap at 0.52; listen nod/breath verified non-frozen in tests).

## Capability table delta

| capability | status |
|---|---|
| Codex round2b patch (stored not drawn, transfer matching, decor dedupe, text backdrop) | **applied, 45 tests** |
| A same-scene pickup (resting→contact→lift→carry→set down) | **new** |
| B retrieve from container + contents state machine | **new** |
| C declared doorway pass + `doorway-pass` QA | **new** |
| QA checks | 15 (added `doorway-pass`) |
| Tests | 50 (45 + A/B/C positives & negatives) |
| V2 fixes-on / fixes-off | PASS / exactly 5 failures (unchanged) |

Videos/keyframes (local; binaries cannot snapshot-push):
`samples/round3/pickup.mp4`, `store-retrieve-give.mp4`,
`yield-pass.mp4`, `*-keyframes-nocaption.png`,
`store-92-{before,after}-patch.png`. Storyboard JSON + render
parameters in this doc re-render everything.
