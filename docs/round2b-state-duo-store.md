# Round 2b — Codex patch + B state chains + C duo + P1 storage (for Codex)

Base: `muse/round2-motion-qa` content at `e53f06d` (true git parent
`c6acac8`; content diff vs `1b6b09d` = 9 files, as Codex noted).
Hand-written sample storyboards only; auto/remote results are separate
and unchanged. $0, zero remote inference, main/frozen untouched.

## Codex engine.patch — applied

`git apply --check` clean on the e53f06d snapshot; applied whole
(nothing already present). All five boundary fixes landed:
default-`releaseDur` validation, full-handoff scale + per-frame
teleport checks (24/30 fps), released-item re-hold ghost rejection,
QA real scene durations/cues/fps + natural exit code, and the
`holds[].release`-only interface. `hold-check.mjs` output matches
`hold-check.txt` exactly (clean ok / short releaseDur / huge
handoff-continuity / again handoff-continuity / distinct ok), exit 0.
The five cases are now also regression tests.

## B — cross-scene state chain (`items` registry)

One physical object keeps identity, prop type, size, orientation,
state and landing across scenes:

```json
"items": { "novel": {"prop": "open-book", "scale": 1.05, "flip": false} },
"holds": [{ "item": "novel", "at": 0, "until": 0.84, "grip": "both",
  "state": "reading", "stateTo": "closed", "stateAt": 0.48, "stateDur": 0.24,
  "release": {"x": 545, "y": 1210, "state": "closed", "surface": "side-table"},
  "releaseDur": 0.2 }]
// next scene:  "props": [{ "item": "novel", "x": 545, "y": 1210,
//   "state": "closed", "stateTo": "recall", "stateAt": 0.25 }]
// later scene: hold again, "state": "recall", "stateTo": "reading"
```

| field | default | constraints |
|---|---|---|
| `items.<id>.prop` | required | known prop; appearances may omit `id` |
| `items.<id>.scale` / `.flip` | appearance value | appearance scale/flip differing = error |
| `item` on prop/hold | null | must be declared; `id` if present must match |
| omitted `state` | inherits previous end state | explicit state ≠ previous end = "state cannot teleport" error |
| resting position | — | scene-prop reappearance must match release/scene landing (±2px); pick up with a hold to move it |
| `stateDur` | 0.15 | (0, 0.5]; animated crossfade/squeeze between states; requires stateTo |

Legal states now: `open-book: reading|lost|page-turn|done|closed|recall`,
`laptop: closed|open|working`, `box/tote-bag: open|closed|full`,
`door: closed|open`, `phone: off|lit|message`. Same item twice in one
scene (overlapping) = error. Fallback: no `items` = previous behavior.

Demos (hand-written, acceptance exit 0, QA 14/14):
`samples/round2b/storyboard-book-chain.json` (open→close→recall→reopen)
and `storyboard-laptop-chain.json` (working→closed→recall→working,
state inherited where omitted).

Not yet: pickup-from-surface animation within a scene (reappearance as
a hold at a cut is supported; a scene prop + hold of the same item in
one scene is rejected as duplication).

## C — two-character interaction

New actions: `yield` (step aside, open palm), `listen` (lean in, nods,
quiet hands), `give`, `receive`. Passing uses depth lanes: nearer
character larger scale + lower ground line; QA interpenetration
exempts different lanes (scale Δ≥0.15 and groundY Δ≥70), same-lane
overlap still fails. Intentional exit: walk `xTo` beyond stage (held
props exempt via expected-exit; supporting-frame fully-out is legal).

Item handoff, exactly one copy before/during/after:

```json
// giver
"holds": [{ "item": "key1", "at": 0, "until": 0.72, "grip": "handR",
  "transfer": {"to": "ben", "at": 0.48, "dur": 0.24} }]
// receiver (must exist, at == giver until)
"holds": [{ "item": "key1", "at": 0.72, "grip": "handL", "fromTransfer": true }]
```

`transfer.at + dur` must equal giver `until`; receiver hold required
(validator error otherwise); item eases palm-to-palm; new QA check
`item-uniqueness` counts explicit item/instance identities across
scene props + all characters at sampled frames (stored items exempt).
Demo: `samples/round2b/storyboard-duo.json` (yield/pass, listen,
key transfer).

## P1 — generic container storage

```json
"props": [{ "item": "crate", "x": 760, "y": 1380,
  "state": "open", "stateTo": "full", "stateAt": 0.66 }],
"holds": [{ "item": "coins1", "at": 0, "until": 0.72, "grip": "both",
  "release": {"x": 757, "y": 1330, "into": "crate"}, "releaseDur": 0.24 }]
```

`release.into` = container identity (scene prop instance/item/id).
Item eases to the container mouth, shrinks as it sinks in, then is
`stored` (not drawn). QA: container must exist and the release point
must be at its mouth; size-jump rule waived for storage. A stored item
cannot be restaged as a scene prop later — take it out with a hold.
New prop `tote-bag` (open/closed/full). Demo:
`samples/round2b/storyboard-store.json` (coins→crate, key→tote).

## Also fixed

- Focus scene 4: door `closed→open` with visible threshold strip and
  light spill; reader walks through the doorway before setting the
  phone outside; scene 5 door stays open, phone dark outside.
  Five sentences verbatim. `focus-reading-r2b.mp4`.
- Mug scene 3: worker actually types (`type` action, both hands to
  keyboard, laptop `working`). `mug-table-r2b.mp4`.

## Capability table delta

| capability | status |
|---|---|
| B state chains (items registry, animated stateDur) | **new** |
| C yield / listen / give / receive + transfer | **new** |
| P1 container storage (release.into) | **new** |
| QA checks | 14 (added item-uniqueness) |
| Tests | 41 (37 + patch boundary + B + C + P1) |
| Pickup-from-surface in-scene | pending |
| Accumulate / orientation mechanisms | pending |

Videos (local, binaries cannot snapshot-push): book-chain 6.83s,
laptop-chain 7.40s, duo 6.84s, store 3.77s, focus-reading-r2b 11.91s,
mug-table-r2b 6.00s — all acceptance exit 0. No-caption keyframes in
`samples/round2b/*-nocaption.png` + `focus-door-check.png`,
`mug-typing-check.png`.
