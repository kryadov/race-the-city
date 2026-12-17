# Flight mode (plane + helicopter) and a bigger map — design

Date: 2026-12-18
Status: approved in conversation (two phases, one plan)

## Intent

1. Let the player pick a **plane** or a **helicopter**, take off from the city, fly over it,
   and land again — in the same arcade spirit as the ground vehicles.
2. Make the map **1.5× larger** (target) with an adaptive ceiling of **2×**, without losing
   frame rate on the existing hardware envelope.

## Goals

- Two new selectable vehicles in the existing picker: `plane` and `helicopter`.
- Hover / take off / fly / land anywhere on a drivable surface (terrain, bridge deck, roof).
- A clear, non-punishing airspace boundary and altitude ceiling.
- Flight camera, HUD speed, rotor/prop animation, engine audio, neon and 10-language labels.
- Map radius grows from 1000 m to 1500 m by default, and to 2000 m when there is real
  urban fabric out there; frame cost stays effectively flat via spatial tiling + culling.
- Unit tests for all pure flight/boundary logic; perf harness for the map phase.

## Non-goals

- Study-level flight simulation (stall, wind, ILS, aerodynamics).
- Weapons, missions, races or time trials for aircraft.
- Multiplayer.
- A bigger map for villages (if nothing is built past 1000 m, keep 1000 m).

## Constraints (what the code looks like today)

- The player is always a `CarState` stepped by `stepCar` (`src/vehicle/car.ts`): 2D arcade
  physics, terrain/deck/roof following, height-gated collision grid.
- `hover` already *looks* like a helicopter (rotors tagged `spinY`/`spinZ`, `models/exotic.ts`)
  but is glued 1 m above the ground (`HOVERS` in `car.ts`).
- Vehicle catalog lives in `src/vehicle/vehicles.ts` (`VehicleType`, `VEHICLE_TYPES`,
  `VEHICLE_GROUPS`, `VEHICLES`), models in `src/vehicle/model.ts` + `models/*`,
  sound in `src/audio/audio.ts`, text in `src/i18n/i18n.ts` (10 languages), icons in
  `src/ui/menu.ts`, neon handled automatically via `userData.neonMover = 'hero'`.
- Camera (`syncCamera`, `src/app/scene.ts`) sits 14 m behind / 7 m above the car; fog is
  300–900 m; far plane 2000; `GROUND_SEGMENTS = 160` over ±`RADIUS`.
- World bounds: square `rectBounds(EDGE_SOFT 965, EDGE_HARD 990)`, XZ only;
  `confineToBounds` brakes outward velocity. Mist wall veil is 120 m tall (top y=90),
  amber band 58 m (top y=46).
- Static world is merged per material: buildings one mesh per class, roads/road detail
  merged, props/greenery instanced — no spatial chunking, so frustum/shadow culling cannot
  drop distant geometry.
- Hard-coded 1000 m assumptions exist in `main.ts` (RADIUS/edges/REACH_BOUND),
  `nitro.ts` (RADIUS), `water.ts`/`boats.ts` (map half) and the mist wall.
- Session save stores only `{ city, x, z, heading, dist }`.

## Approaches considered

### Flight

- **A. New vehicle types in the picker + dedicated pure flight step (chosen).**
  Matches how `hover` already works (select → drive), needs no new mode plumbing, and lets
  flight physics live in pure, tested functions.
- B. A separate "Air mode" button/mode with a takeoff pad. More UI and mode state; separates
  flight from the picker players already use. Rejected.
- C. Extend `stepCar` with an altitude flag. Mixes two different motion models in one
  already-subtle function (slope/step/ledge/tumble). Rejected.

### Airspace boundary

- **A. Air corridor (chosen).** Early warning + gentle inward push from the air soft edge
  (~90 m before the world edge), hard edge clamps position but redirects velocity along the
  edge (never stops you dead), altitude ceiling with soft stop. Works for both aircraft.
- B. Reflect/bounce off the hard edge. Simple, but reads as rubber and disorients.
- C. Existing velocity-brake. Plane stalls at the wall in mid-air and falls. Rejected.

### Bigger map

- **A. Spatial tiles + adaptive radius (chosen).** Chunk static meshes into ~500 m tiles so
  frustum/distance culling renders only the same nearby set as today; expand radius to
  1500 m by default and 2000 m only when the outer ring actually has city content.
- B. Just raise RADIUS. 4× vertices per frame, 4× OSM parse/build, slower loads and lower
  FPS on the same hardware. Rejected.
- C. Progressive ring streaming. Best long-term load time, but much more state (partial
  world, pickups/traffic across rings). Deferred; phase A leaves room for it.

## Phase 1 — Flight

### Vehicles & catalog

- `VehicleType` gains `'plane' | 'helicopter'`; add to `VEHICLE_TYPES` and a new
  `VEHICLE_GROUPS` group `vehGroup.air` (types `plane`, `helicopter`), placed after exotic.
- `VEHICLES` entries: `plane` (fast, wide turn, needs speed to lift, radius ~4 m) and
  `helicopter` (moderate speed, tight yaw, vertical lift, radius ~2.5 m). Exact tuning is the
  builder's call, tested for feel via pure numbers.
- Model builders in a new `src/vehicle/models/air.ts`: `buildPlane()` (fixed-wing, prop or
  jet, spinning prop tag `spinX` or `spinY` as appropriate) and `buildHelicopter()` (reuse
  the hover helicopter language: cabin, boom, skids, spinning main + tail rotors). Add to
  `BUILDERS` and `STOP_STYLE` in `model.ts`.
- Audio: engine profiles for both (helicopter rotor chop / plane prop drone) in
  `ENGINES`; horn fallback ok. Menu icons for both in `menu.ts`; labels
  `vehicle.plane`, `vehicle.helicopter`, `vehGroup.air` in all 10 languages i18n.
- A `FLIES: Partial<Record<VehicleType, 'plane' | 'helicopter'>>` map beside `HOVERS`/
  `LEANS` tells the loop which motion model to use.

### Controls

Keyboard (physical key codes, layout-independent), phone touch and horn/zoom unchanged:

- **Helicopter:** W/S = forward/back cyclic tilt (same as throttle/steer analogue), A/D =
  yaw, Space = climb, Shift (or C) = descend. Hovering in place is valid.
- **Plane:** W = throttle up / accelerate, S = brake / reduce thrust, A/D = bank + yaw
  (coordinated turn), Space = pitch nose up, Shift/C = pitch nose down. On the ground
  below takeoff speed it taxis; above takeoff speed with neutral/up pitch it lifts off.
- Input mapping stays pure in `input.ts` (`readInput` extended or a separate
  `readFlightInput`), with touch buttons reusing existing controls plus a climb/descend
  pair.
- **Pitch/collective separation:** the plane needs a second axis (climb/descend vs.
  throttle), hence the added keys. Shift/Ctrl are not used by other gameplay; Shift is safe
  and layout-independent via `e.code`.

### Flight physics (`src/vehicle/flight.ts`, pure)

Extend state (all optional on `CarState` or a `FlightState` attached): pitch, pitchRate,
altitude, vertical speed, throttle, `airborne`/`grounded` flavour. A pure
`stepFlight(state, input, dt, grid, provider, spec, flightKind, bounds)`:

- **Helicopter:** climbs/descends directly; forward/back tilt gives horizontal acceleration
  with lateral drag; yaw turns heading. Vertical speed damped, capped. Gravity only pulls
  when the player asks to descend (arcade auto-hover) — no stall.
- **Plane:** throttle → forward speed, drag; below `LIFT_SPEED` stays on the surface and
  steers like a car (reusing ground collision/taxi behaviour); at/above `LIFT_SPEED` with
  climb input or natural lift, becomes airborne; in the air banking turns the heading
  proportionally to speed (arcade roll+turn), pitch controls climb/descent, gravity mild,
  speed bleed on steep climbs. Landing: descending into a surface with small descent rate
  and low enough relative speed settles on it; too fast a contact is a bounce/slide stop,
  never a death screen.
- **Surfaces / landing:** landing test uses the same `surface` provider as the car
  (terrain, bridge decks, roofs when above them). On the ground the aircraft is a ground
  body: collision grid height-gated as usual; in the air the grid is skipped above roof
  heights (existing height gate) and solid obstacles at the aircraft's altitude still stop
  it.
- **Bounds / ceiling:** see Phase 1 boundary below. Pure functions + unit tests for:
  climb/descent authority, lift-off threshold, landing acceptance, boundary push and hard
  clamp preserving tangential speed, ceiling clamp.
- **State sync:** `main.ts` calls `stepFlight` instead of `stepCar` for `FLIES[vehicle]`;
  movers collision (`hazards`) and HAZARD_CLEAR still apply based on altitude; odometer and
  HUD use ground speed. Fuel/nitro/pickups: aircraft ignore fuel drain and nitro bottles;
  all pickups are skipped for aircraft. Autopilot, replay and modes that assume a ground
  car (taxi, trial, race, chase, excursion, arcade pickups, cops) stay off while a flying
  vehicle is selected (see "Selecting an aircraft" above).
- **Session:** save the vehicle type plus altitude/pitch/flight state; on reload in a
  flying vehicle restore it (clamped inside bounds and below the ceiling). On city switch
  the aircraft spawns as described above.

### Camera, HUD, animation

- Camera for flying vehicles: higher and further back (e.g. ~1.8× distance and +vertical
  offset scaled by altitude), keeps looking at the aircraft; no terrain clamp issues high
  up; fog remains as is. Ease between ground/flight camera smoothly.
- HUD speed shows airspeed (3D speed) for aircraft; altitude readout added when flying.
- Rotor/prop spin driven by a tagged `userData` field in `syncCamera`; model banks with
  turn rate for the plane, slight nose-down with speed for helicopter.
- Neon: automatic through existing `neonMover = 'hero'`.
- Menu/help text: controls updated in `FEATURES.md`, help overlay, i18n.

### Airspace boundary & ceiling

- New pure module (e.g. `src/world/airBounds.ts`) with an "air corridor":
  - **Soft air edge** at `AIR_SOFT` ≈ hard − 90 m (inside the existing square): HUD warning
    `air.turnBack` / arrow, plus an inward acceleration/steer assist proportional to depth
    past soft edge (plane also gets a gentle bank back; helicopter gets inward drift).
  - **Hard edge** at existing `EDGE_HARD` (990): position clamped; outward velocity
    component removed, tangential kept and slightly preserved — you skim along the edge
    until you turn inward. Never zero total velocity, never reflect/teleport.
  - **Ceiling** — a constant per city (not wobbling with terrain under the plane):
    `ceilingY = max(maxTerrain + 220, tallestRoof + 40) + margin`. Soft approach + hard
    clamp on vertical speed. Every city's tallest tower is therefore flyable over, and
    hill cities still have a sane ceiling. The builder computes it once at world build
    from the provider and building tops; the mist wall is sized from it per city.
- Mist wall raised for flight: veil tall enough to cover the ceiling (top above the
  ceiling), amber marker band extended up to flight altitude, so the edge reads as a
  deliberate boundary from above; unchanged look at ground level as much as possible.
- Bounds constants derived from the world size (radius) rather than loose literal 1000s.

### Selecting an aircraft, modes and spawn (decisions)

- **Modes are ground-only.** Selecting `plane` or `helicopter` forces `mode` to `free`:
  any taxi/trial/race/chase/excursion HUD and timers hide, and the mode picker is shown
  disabled (greyed, Free active) while an aircraft is selected on the start screen or
  live. Picking a ground car from the picker restores the mode picker; the session stays
  in `free` (the old mode is not resurrected). Arcade car pickups stay disabled for
  aircraft, so the way back to a car is the menu picker.
- **Attract backdrop always drives a ground car.** On the start screen the idle demo
  ignores the aircraft pick for the backdrop (autopilot cannot fly); the picker merely
  records what the player will play once Play is pressed. Entering play with an aircraft
  selected drops the demo and spawns the aircraft as below.
- **Spawn points:**
  - Selecting an aircraft mid-session swaps at the current x/z/heading, but with
    guaranteed clearance: the helicopter appears hovering ~10 m up (raised further if a
    roof is under the spot); the plane appears in clear air ~60 m up above the spot
    (raised above any roof), zero initial speed. Never inside a collider.
  - A fresh city (or a reset location) entered with `plane` selected starts the plane in
    clear air ~60 m above the start pose on its heading; `helicopter` starts on the
    ground at the start pose, ready to lift off. `helicopter` can also land and re-take
    off anywhere; `plane` lands and can lift off again from wherever it lands.
- **Session persists the vehicle.** The saved session gains the selected `VehicleType`
  (and for aircraft the altitude/pose needed to resume); reloading resumes in that
  vehicle. Old saves without the field fall back to `car`. The picker preference is not
  persisted separately — a fresh boot still defaults to `car` when there is no session.

## Phase 2 — Bigger map (1.5× default, 2× adaptive)

### Radius & adaptivity

- Replace fixed `RADIUS = 1000` with a configurable half-extent: base **1000 m**, default
  target **1500 m**, max **2000 m**. Edges (`EDGE_SOFT/HARD`, `REACH_BOUND`, mist wall,
  nitro corridor, boats/water map half, minimap radius) derive from the chosen radius.
- **Adaptive expansion:** after loading the core 1000 m (or from the probe), measure urban
  content in the outer ring — count buildings/roads past the current radius (cheap OSM
  probe or sample of parsed data). If sparse (e.g. fewer than a threshold of buildings per
  km² or no through-roads), keep 1000 m. Otherwise grow to 1500 m; grow to 2000 m only if
  the ring still has meaningful fabric. Thresholds are tunable constants and tested.
- Loading: expand detection happens before the full build; if expanded, fetch the outer
  ring's OSM (prefer per-tile/ring fetch so a 2× map doesn't always pay 4× and reuses cached
  core), then build the whole world at the chosen radius. Keep the existing bbox query
  cache keyed by query+bbox (already hashes query). Exact fetch strategy (single 2000 m
  query vs. core+ring queries) is the builder's call, guided by load-time measurements.

### Rendering: spatial tiling

- Slice static world geometry into square tiles (target ~500 m; final cell size the
  builder's call) for: buildings (per class per tile), roads, bridges, road detail,
  props/greenery instances, parking/parked cars/furniture where they are merged. Each tile
  is its own mesh/InstancedMesh with a correct bounding sphere so three.js frustum-culls
  it; add distance culling beyond fog range (~950 m from camera) if needed so far tiles
  cost nothing.
- Shadow pass benefits automatically (tile bounding spheres vs. shadow camera).
- Keep per-tile materials shared (one material per class across tiles) so state changes
  (neon, night) stay cheap; dispose all tiles on city switch.
- Goal: visible triangle and draw-call counts at any camera position comparable to today's
  1000 m map.

### Load-time / CPU fixes

- `buildGround`: replace `for each vertex × all polygons` scan with a spatial index or
  per-tile polygon lists; scale `GROUND_SEGMENTS` with radius (160 @1000 m, 240 @1500 m,
  320 @2000 m) to keep ~12.5 m cell size.
- `roadLabels`: bucket labels by spatial cell; update only nearby buckets instead of
  mapping/sorting every name each frame.
- Verify other per-frame whole-world scans (birds perches, minimap, road graph, traffic
  reset) stay bounded; minimap offscreen rebuild is load-time only.
- Keep simulation budgets (traffic/pedestrians/boats/etc.) fixed regardless of radius;
  optionally note that bots thin out on larger maps (acceptable; density setting can raise).
- Memory: release raw OSM/parse temporaries; ensure city switch disposes all tiles and
  geometry (existing disposal path extended).

### Perf harness & acceptance

- A measurement script/page (scratch or `scripts/perf-check.mjs`, removed/kept as agreed
  with AGENTS rules) that loads a dense real city in headless Chrome with a fixed pose and
  reports average frame time, draw calls, triangles, geometry count, and load timings for
  radius 1000 / 1500 / 2000, before and after tiling.
- Acceptance: frame time at 1500/2000 with tiling within ~5–10% of the 1000 m baseline on
  the same machine; load time reported (may rise with map size; adaptive keeps it bounded).
- Existing `npm test`, `npx tsc --noEmit`, `npm run build`, `npm run boot-check` green.
- Version bump (minor), CHANGELOG entry with 👀 what-to-look-for lines, FEATURES update.

## What's left to the builder

- Exact flight tuning numbers (speeds, lift speed, climb/descent rates, turn rates, drag)
  and camera offsets.
- Tile size and exact culling distances; whether to add a simple LOD per tile.
- Adaptive-radius thresholds and fetch strategy (single query vs. core+ring).
- Perf harness details and how to keep it out of the shipped bundle.
- Any additional per-frame whole-world scans found during implementation.
