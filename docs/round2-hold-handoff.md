# Round 2 — hold validation, held-prop QA, release handoff (for Codex)

Branch `muse/round2-motion-qa`, based on `1b6b09d` (focus-round).
Scope delivered: P0 batch 1 (four hold holes) + A (hand-to-set-down).
B (state-change chains), C (two-character interaction), P1: **pending,
not implemented**.

## New generic JSON: release handoff

A hold can end by *setting the item down* instead of vanishing:

```json
"holds": [{
  "id": "phone", "at": 0, "until": 0.72, "grip": "handR", "scale": 0.66,
  "state": "lit", "stateTo": "off", "stateAt": 0.68,
  "release": {"x": 1020, "y": 1405, "scale": 0.78, "state": "off",
              "surface": "outside-door"},
  "releaseDur": 0.18
}]
```

| field | type | default | constraints |
|---|---|---|---|
| `holds[].instance` | string | `id` | identity for same-type items (`phone#a`/`phone#b`); same identity twice at once = error |
| `holds[].release.x/y` | number (design px) | required | set-down point; must be readable in frame (QA) |
| `holds[].release.scale` | number (0,3] | hold scale | size change at let-go limited by QA (0.55x–1.8x) |
| `holds[].release.state` | prop state enum | `stateTo ?? state` | must be legal for the prop |
| `holds[].release.surface` | string | null | documentation label only |
| `holds[].releaseDur` | number (0,0.5] | 0.12 | blend window before `until`; ≤ hold interval |
| `holds[].until` | fraction | null = scene end | required and <1 when `release` present; must be > `at` |

Behavior: during `[until-releaseDur, until]` the prop eases from the
palm to the release point (small lift arc, scale eases); from `until`
it rests there (drawn in scene layer, same identity/size/shading).
**Do not also stage a scene prop with the same identity** — QA flags
duplication. Fallback: omit `release` for legacy vanish-at-until;
omit `instance` for single items; legacy `hold`/`holdAt` unchanged
(release not supported on legacy hold).

## Validation (raw JSON, errors enter repair channel)

- `at < until`, both finite fractions; non-numeric/out-of-range
  `at/until/stateAt/scale/gripOffset.dx|dy/x/y/xTo/yTo/moveDur/
  xMoveAt/xMoveDur/reach` rejected with field-level messages.
- Prop states are per-prop enums (`PROP_STATES` in storyboard.mjs):
  `phone: off|lit|message`, `open-book: reading|lost|page-turn|done`;
  every other prop has **no** state variants — `state` on it is an
  error. Applies to holds, legacy hold, and scene props.
- `stateTo` requires `stateAt`; switch must fall inside the visible
  window `[at, until)` (scene props: `[appearAt, 1]`). Switch after
  release → use `release.state`.
- Hand occupancy: grip `both` occupies both hands; overlapping
  holds sharing a hand = error; touching intervals (`until == at`)
  are a clean handoff. Left/right one item each is legal.

## QA (13 checks; new: held-prop-frame, held-prop-caption, handoff-continuity)

- Geometry is the renderer's own: skeleton FK + reach IK palm,
  gripOffset, facing, scale, camera projection, caption backdrop.
  No safe-area widening; held props answer to the same SAFE_RECT.
- Sampling adds pickup / state-switch / release-start / let-go
  ±1 real frame (fps × scene duration) to base + key-action frames.
- `held-prop-frame`: held/releasing/released bbox outside safe area
  fails with scene/character/prop/frac/visible-range. Exemption:
  expected exit (character walking out of frame, `xTo` beyond stage).
- `held-prop-caption`: caption covering held-prop center for ≥0.3s
  of sampled time fails; brief pass-behind passes.
- `handoff-continuity`: teleport >140px at let-go, size jump
  outside 0.55x–1.8x, disappearance, or scene-prop duplication fails.
- Acceptance mode unchanged: QA fail or skipped = non-zero exit.

## Capability table

| capability | status | notes |
|---|---|---|
| Actions | existing set incl. sit-read/sit-phone/sit-alert/scan | no new actions this round |
| Props with states | phone, open-book | enums above; all other props stateless |
| Hold grips | both / handR / handL, defaults by prop | occupancy validated |
| Release handoff | **new** | any prop, any surface point; 1 character |
| Two same-type items | **new** via `instance` | distinct identities, one per hand |
| B state chains (close/reopen book) | pending | open-book states exist; no closed-book prop yet |
| C two-character interaction | pending | handshake exists; approach/yield/listen not yet |
| P1 accumulate/container/orientation | pending | not started |

Time constraints: all `at/until/stateAt` are scene fractions;
`releaseDur` ≤0.5 and ≤ hold length; leave ≥~0.15 of scene after
`until` so the set-down result reads (Focus uses until=0.72).

## Evidence

- `samples/round2/storyboard-mug-table.json` + `mug-table.mp4`
  (coffee mug → side-table, second object/surface).
- Focus scene 4 recomposed (pull-back, landing right of door frame,
  scale 0.78) — `samples/round2/focus-reading-r2.mp4`, 5 sentences
  verbatim, hand-written fields marked in storyboard.
- Negative screenshot: `samples/round2/repro-grip-offset.png`.
- No-caption keyframes: `focus-keyframes-nocaption.png`,
  `mug-keyframes-nocaption.png`.
