# Flight Mode (Plane + Helicopter) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add selectable plane and helicopter vehicles that can take off from the city, fly over it inside an air corridor with a ceiling, and land anywhere on a drivable surface.

**Architecture:** Two new `VehicleType`s (`plane`, `helicopter`) reuse the existing picker/catalog/audio/i18n/neon plumbing. A pure `stepFlight` module (`src/vehicle/flight.ts`) replaces `stepCar` for them in the main loop; a pure airspace module (`src/world/airBounds.ts`) handles the soft edge, hard edge and per-city ceiling. The loop spawns aircraft with guaranteed clearance, forces `free` mode, and persists the vehicle in the session.

**Tech Stack:** TypeScript strict, Three.js, Vitest, Vite. No backend.

**Spec:** `docs/superpowers/specs/2026-12-18-flight-and-bigger-map-design.md`

## Global Constraints

- TypeScript strict with `noUnusedLocals`/`noUnusedParameters` (prefix unused params with `_`).
- `npm test` and `npx tsc --noEmit` pass before every commit; `npm run build` clean; `npm run boot-check` after touching `main.ts` or module-scope imports.
- Data layer knows nothing about Three.js; world layer knows nothing about the network.
- One coordinate frame: XZ ground plane, +Y up, heading 0 = +x, model nose = +x.
- Every new mesh switches look in neon (player mesh gets `userData.neonMover = 'hero'` — automatic via `showVehicle`).
- Instanced meshes never use `vertexColors: true`; moving instanced meshes get `frustumCulled = false`.
- Update `FEATURES.md`, `CHANGELOG.md` (top entry with 👀 what-to-look-for) and bump `package.json` version (minor: `0.149.0` → `0.150.0`) in the same change as the release.
- No module-scope temporal-dead-zone reads in `main.ts` (`boot-check` catches them).
- Aircraft ignore fuel/nitro/all pickups and never run ground-only modes.

## Review Focus

- **Selecting an aircraft mid-gallop next to a tower/bridge:** the swap must not leave the plane inside a collider or under a roof; spawn uses clearance over terrain and roof.
- **Switching back to a car from a plane in mid-air:** the car must land safely on the surface below (not spawn in the sky or inside a building).
- **Saving while flying then reloading (old save without `vehicle` field too):** session restores vehicle/altitude clamped to bounds and ceiling; old save falls back to `car`.
- **Holding W/Space at the map edge or ceiling:** position stays clamped, total speed never becomes zero, no jitter.
- **Start-screen backdrop with plane selected:** the idle demo still drives a ground car, and pressing Play enters with the plane already airborne above the start pose.
- **Autopilot/demo/replay with an aircraft selected:** they never call `stepCar`/drive the plane.

---

### Task 1: Catalog entries, flight map, models, audio, labels

**Files:**
- Modify: `src/vehicle/vehicles.ts`
- Modify: `src/vehicle/model.ts`
- Create: `src/vehicle/models/air.ts`
- Modify: `src/audio/audio.ts`
- Modify: `src/ui/menu.ts`
- Modify: `src/i18n/i18n.ts`
- Test: `test/vehicle/vehicles.test.ts`, `test/vehicle/model.test.ts`

**Interfaces:**
- Produces:
  - `VehicleType` union adds `'plane' | 'helicopter'`.
  - `VEHICLE_TYPES` includes them; `VEHICLE_GROUPS` gets `{ key: 'vehGroup.air', types: ['plane', 'helicopter'] }` after exotic.
  - `export type FlightKind = 'plane' | 'helicopter'`
  - `export const FLIES: Partial<Record<VehicleType, FlightKind>> = { plane: 'plane', helicopter: 'helicopter' }`
  - `VEHICLES.plane` = `{ key:'plane', accel:55, brakeAccel:40, dragForward:0.55, gripLateral:3, turnRate:1.1, turnSpeedRef:30, maxSpeed:90, maxReverse:6, radius:4.5 }`
  - `VEHICLES.helicopter` = `{ key:'helicopter', accel:26, brakeAccel:30, dragForward:1.4, gripLateral:4, turnRate:2.2, turnSpeedRef:8, maxSpeed:48, maxReverse:14, radius:2.6 }`
  - `buildPlane(): THREE.Group`, `buildHelicopter(): THREE.Group` in `models/air.ts`, registered in `BUILDERS` and `STOP_STYLE` (`plane` warm red/white lamp, `helicopter` cyan-ish).
  - Model rotor/prop tags read by the loop: plane prop group `userData.spinX = true`; helicopter main rotor `userData.spinY = true`, tail rotor `userData.spinZ = true`.
  - Audio: `ENGINES.plane = TURBINE`; add `const HELI: EngineProfile = { base: 85, range: 140, wave: 'triangle', cutoff: 420, gain: 0.7 }` and `ENGINES.helicopter = HELI`.
  - Icons: `plane: '✈'`, `helicopter: '🚁'` in the menu icon table.
  - i18n keys in every language dict: `vehicle.plane`, `vehicle.helicopter`, `vehGroup.air`, `air.turnBack`, `hud.altitude`.

- [ ] **Step 1: Write failing tests** in `test/vehicle/vehicles.test.ts`:

```ts
it('exposes plane and helicopter in the air group with specs and flight kinds', () => {
  expect(VEHICLE_TYPES).toContain('plane')
  expect(VEHICLE_TYPES).toContain('helicopter')
  const air = VEHICLE_GROUPS.find((g) => g.key === 'vehGroup.air')
  expect(air?.types).toEqual(['plane', 'helicopter'])
  expect(FLIES.plane).toBe('plane')
  expect(FLIES.helicopter).toBe('helicopter')
  expect(FLIES.car).toBeUndefined()
  for (const k of ['plane', 'helicopter'] as const) expect(VEHICLES[k].key).toBe(k)
})
```

In `test/vehicle/model.test.ts`, add: every entry of `VEHICLE_TYPES` has a builder and `buildVehicleMesh(type)` returns a group; `buildPlane()` contains an object with `userData.spinX`; `buildHelicopter()` contains `spinY` and `spinZ`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run test/vehicle/vehicles.test.ts test/vehicle/model.test.ts`
Expected: FAIL — `'plane'` missing / `FLIES` undefined.

- [ ] **Step 3: Implement catalog, models, audio, labels**

Add the union members, catalog entries, `FLIES`, specs and groups. Build low-poly flat-shaded models in `models/air.ts` (plane: fuselage along x, wings along z, tail fin, nose prop group tagged `spinX` carrying a `userData.prop = true` marker for speed-driven spin; helicopter: cabin + glazed canopy, tail boom, fin, skids on struts, mast + crossed blades grouped `spinY`, tail rotor `spinZ`, nose light via `light()`). Register in `model.ts`. Add `ENGINES` entries. Add icons and all i18n keys (English `Plane`, `Helicopter`, `Air`, `Map edge — turn back`, `Altitude`; provide natural translations in all 10 dicts).

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run test/vehicle/vehicles.test.ts test/vehicle/model.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/vehicle/vehicles.ts src/vehicle/model.ts src/vehicle/models/air.ts src/audio/audio.ts src/ui/menu.ts src/i18n/i18n.ts test/vehicle/vehicles.test.ts test/vehicle/model.test.ts
git commit -m "feat: plane and helicopter catalog entries, models, audio, labels"
```

---

### Task 2: Flight input axis (keyboard + touch)

**Files:**
- Modify: `src/vehicle/input.ts`
- Modify: `src/ui/touchControls.ts`
- Test: `test/vehicle/input.test.ts`

**Interfaces:**
- Consumes: `CarInput` from `src/vehicle/car.ts` (extend it in Task 4 with optional `lift?: number`; add the field to `CarInput` in `src/vehicle/car.ts` now as optional).
- Produces:
  - `CarInput.lift?: number` — vertical axis: `+1` up/climb (Space), `-1` down/descend (ShiftLeft, ShiftRight, KeyC), `0`/absent neutral.
  - `readInput(codes)` keeps returning `{ throttle, steer, brake, lift }`; `brake` stays Space (ground handbrake) and `lift = (Space?1:0) - (ShiftLeft|ShiftRight|KeyC ? 1 : 0)`.
  - Touch: two extra round buttons on the right (`▲` at bottom offset 20 with lift +1, `▼` beside it at offset 116) when touch is active; `read()` includes `lift`.

- [ ] **Step 1: Write failing tests** in `test/vehicle/input.test.ts`:

```ts
it('maps Space to lift +1 and Shift/C to lift -1 while keeping Space as brake', () => {
  expect(readInput(new Set(['Space']))).toMatchObject({ brake: true, lift: 1 })
  expect(readInput(new Set(['ShiftLeft']))).toMatchObject({ brake: false, lift: -1 })
  expect(readInput(new Set(['KeyC']))).toMatchObject({ lift: -1 })
  expect(readInput(new Set(['KeyW']))).toMatchObject({ throttle: 1, lift: 0 })
  expect(readInput(new Set(['Space', 'ShiftLeft']))).toMatchObject({ lift: 0 })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run test/vehicle/input.test.ts`
Expected: FAIL — `lift` undefined / not matching.

- [ ] **Step 3: Implement**

Add `lift?: number` to `CarInput` in `src/vehicle/car.ts`; compute it in `readInput`; add lift state and two buttons in `touchControls.ts`.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run test/vehicle/input.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/vehicle/car.ts src/vehicle/input.ts src/ui/touchControls.ts test/vehicle/input.test.ts
git commit -m "feat: flight climb/descend input axis for keyboard and touch"
```

---

### Task 3: Pure airspace boundary and ceiling

**Files:**
- Create: `src/world/airBounds.ts`
- Test: `test/world/airBounds.test.ts`

**Interfaces:**
- Produces:
  - `export const AIR_SOFT_MARGIN = 90`
  - `export const AIR_SOFT_PUSH = 22` (m/s² inward push at full depth inside the soft band)
  - `export interface Airspace { softHalf: number; hardHalf: number; ceilingY: number }`
  - `export function airspaceFor(hardHalf: number, terrainMax: number, tallestRoof: number): Airspace` — `softHalf = hardHalf - AIR_SOFT_MARGIN`, `ceilingY = Math.max(terrainMax + 220, tallestRoof + 40) + 20`.
  - `export interface AirBody { x: number; z: number; vx: number; vz: number; y: number; vy: number }`
  - `export function confineAir(b: AirBody, air: Airspace, dt: number): { body: AirBody; warn: boolean }` — pure, non-mutating:
    - Inside soft square (Chebyshev distance ≤ softHalf): unchanged, `warn: false`.
    - Between soft and hard: `warn: true`; outward component of velocity is pushed inward by `AIR_SOFT_PUSH * depth * dt` where `depth = clamp((cheb − softHalf)/(hardHalf − softHalf), 0, 1)`; the inward push only adds inward accel, never removes tangential velocity.
    - Past hard: position clamped to the hard half-extent, outward velocity component zeroed, tangential component fully preserved (resulting speed > 0 when tangential ≠ 0).
    - Ceiling: if `y > ceilingY`, `y = ceilingY`; if `vy > 0`, `vy = 0`. Never touches `y` below the ceiling.
  - Use the same axis-selection rule as `rectBounds` (`|x| ≥ |z|` → x axis).

- [ ] **Step 1: Write failing tests** in `test/world/airBounds.test.ts`:

```ts
const air = airspaceFor(990, 100, 310)

it('ceiling clears the tallest roof and a hill city stays sane', () => {
  expect(air.ceilingY).toBe(370)
  expect(airspaceFor(990, 600, 100).ceilingY).toBe(840)
})

it('leaves an aircraft well inside the airspace untouched', () => {
  const b = { x: 0, z: 0, vx: 40, vz: 0, y: 120, vy: 2 }
  const r = confineAir(b, air, 0.1)
  expect(r.warn).toBe(false)
  expect(r.body).toEqual(b)
})

it('warns and pushes inward inside the soft band, keeping tangential speed', () => {
  const b = { x: 950, z: 400, vx: 30, vz: 10, y: 100, vy: 0 } // soft half = 900
  const r = confineAir(b, air, 0.1)
  expect(r.warn).toBe(true)
  expect(r.body.vx).toBeLessThan(30) // pushed inward along -x
  expect(r.body.vz).toBe(10) // tangential untouched
})

it('hard clamps position but keeps tangential velocity (never stops dead)', () => {
  const b = { x: 1200, z: 300, vx: 50, vz: 20, y: 100, vy: 0 }
  const r = confineAir(b, air, 0.1)
  expect(r.body.x).toBe(990)
  expect(r.body.vx).toBe(0)
  expect(r.body.vz).toBe(20) // still glides along the edge
})

it('holds the ceiling and kills upward speed only', () => {
  const r = confineAir({ x: 0, z: 0, vx: 0, vz: 0, y: 400, vy: 10 }, air, 0.1)
  expect(r.body.y).toBe(370)
  expect(r.body.vy).toBe(0)
  const below = confineAir({ x: 0, z: 0, vx: 0, vz: 0, y: 50, vy: -5 }, air, 0.1)
  expect(below.body.y).toBe(50)
  expect(below.body.vy).toBe(-5)
})
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run test/world/airBounds.test.ts`
Expected: FAIL — module missing.

- [ ] **Step 3: Implement `src/world/airBounds.ts`** with the signatures and rules above.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run test/world/airBounds.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/world/airBounds.ts test/world/airBounds.test.ts
git commit -m "feat: pure airspace boundary, ceiling and hard-edge glide"
```

---

### Task 4: Pure flight step (plane + helicopter)

**Files:**
- Create: `src/vehicle/flight.ts`
- Test: `test/vehicle/flight.test.ts`

**Interfaces:**
- Consumes: `CarState`, `CarInput` (`src/vehicle/car.ts`), `SpatialGrid`, `ElevationProvider`, `resolveCircle`, `VehicleSpec`, `Airspace`, `confineAir` (Task 3).
- Produces:
  - Constants (pinned): `PLANE_LIFT_SPEED = 32` (m/s), `PLANE_CLIMB_RATE = 14`, `PLANE_DESCENT_RATE = 18`, `PLANE_LAND_MAX_VY = 12`, `PLANE_BANK_MAX = 0.45` (rad), `HELI_CLIMB_RATE = 12`, `HELI_DESCENT_RATE = 12`, `HELI_LAND_MAX_VY = 14`, `HELI_HOVER_SINK = 0` (auto-hover), `GROUND_EPS = 0.05`.
  - `export function stepFlight(car: CarState, input: CarInput, dt: number, grid: SpatialGrid, provider: ElevationProvider, spec: VehicleSpec, kind: FlightKind, air: Airspace): CarState`
  - Semantics:
    - **Helicopter:** horizontal motion is throttle along heading with `spec.accel`/drag/`maxSpeed`, lateral grip decay; yaw `heading += steer * spec.turnRate * dt` even at zero speed; vertical target `lift * (lift >= 0 ? HELI_CLIMB_RATE : HELI_DESCENT_RATE)` eased toward (`vy += (target - vy) * (1 - exp(-4*dt))`); when on/below surface and target ≤ 0 stay grounded (`y = surfaceY`, `vy = 0`); when `lift > 0` lift off; descending into surface sets `y = surfaceY, vy = 0` (landing always accepted since descent rate ≤ `HELI_LAND_MAX_VY`). Horizontal collision via `resolveCircle(nx, nz, spec.radius, grid, car.y)`. `tumble` = visual pitch (positive nose-up): helicopter pitches slightly nose-down with forward speed (`-min(0.26, |forward| * 0.012)`), like the hover craft.
    - **Plane:** ground phase (on surface and forward speed < `PLANE_LIFT_SPEED`): accelerate/brake along heading using `throttle` (negative throttle decelerates and reverses); steer scales with speed; stay on `provider.heightAt`; when forward speed ≥ `PLANE_LIFT_SPEED` and `input.lift >= 0` → airborne (`vy = input.lift * PLANE_CLIMB_RATE`, at least `2`). Air phase: `heading += steer * spec.turnRate * min(1, speed / spec.turnSpeedRef) * dt` (bank = `-steer * PLANE_BANK_MAX * min(1, speed/40)` exposed in `CarState.tumble`? NO — use `tumble` for pitch and return bank via a new optional `CarState.bank?: number`); drag `dragForward`, throttle accel, max speed clamp; vertical target `lift * (lift >= 0 ? PLANE_CLIMB_RATE : PLANE_DESCENT_RATE)` with ease factor `2.5`; if `lift` is 0, ease `vy` toward 0 (arcade auto-level glide). Descent into surface: if `vy >= -PLANE_LAND_MAX_VY` → land (`y=surfaceY, vy=0`, grounded); else bounce gently (`vy = -vy * 0.25`). If speed drops below `PLANE_LIFT_SPEED * 0.75` mid-air, nose drops gently (vy target ≤ -4) — arcade stall sink. Pitch (`tumble`) = `clamp(lift<0 ? lift*0.3 : lift*0.22 + (thrustPitch?), -0.35, 0.35)` eased. Visual bank: add optional `CarState.bank?: number`, set to `-steer * PLANE_BANK_MAX * min(1, speed/40)`; `syncCamera` in Task 5 reads it; ground cars leave it undefined.
    - Both: after motion, `confineAir` on `{x,z,vx,vz,y,vy}` and return the state with clamped values and `tumbleRate: 0`.
- [ ] **Step 1: Write failing tests** in `test/vehicle/flight.test.ts`:

```ts
const grid = new SpatialGrid([], 25)
const flat = new FlatProvider()
const air = airspaceFor(990, 0, 0)
const noInput = { throttle: 0, steer: 0, brake: false, lift: 0 }

it('helicopter hovers in place with no input and holds altitude', () => {
  const c = { ...createCar(), y: 80, vy: 0 }
  const out = stepFlight(c, noInput, 0.5, grid, flat, VEHICLES.helicopter, 'helicopter', air)
  expect(out.x).toBeCloseTo(0); expect(out.z).toBeCloseTo(0)
  expect(out.y).toBeCloseTo(80)
})

it('helicopter climbs with lift=1 and descends to land with lift=-1', () => {
  let c = { ...createCar(), y: 20 }
  c = stepFlight(c, { ...noInput, lift: 1 }, 0.5, grid, flat, VEHICLES.helicopter, 'helicopter', air)
  expect(c.y).toBeGreaterThan(20.5)
  c = { ...c, y: 2, vy: 0 }
  for (let i = 0; i < 40; i++) c = stepFlight(c, { ...noInput, lift: -1 }, 0.1, grid, flat, VEHICLES.helicopter, 'helicopter', air)
  expect(c.y).toBeCloseTo(0)
  expect(c.vy).toBe(0)
})

it('helicopter can yaw on the spot', () => {
  const out = stepFlight(createCar(), { ...noInput, steer: 1 }, 0.5, grid, flat, VEHICLES.helicopter, 'helicopter', air)
  expect(out.heading).toBeGreaterThan(0.5)
})

it('plane taxis below lift speed and lifts off above it', () => {
  let c = createCar()
  c = stepFlight(c, { ...noInput, throttle: 1 }, 0.5, grid, flat, VEHICLES.plane, 'plane', air)
  expect(c.y).toBeCloseTo(0)
  let fast = { ...createCar(), y: 0, vx: 34, vy: 0 } // 34 m/s along +x
  fast = stepFlight(fast, { ...noInput, throttle: 1, lift: 1 }, 0.2, grid, flat, VEHICLES.plane, 'plane', air)
  expect(fast.y).toBeGreaterThan(0)
  expect(fast.vy).toBeGreaterThan(0)
})

it('plane banks and turns with steer in the air', () => {
  let c = { ...createCar(), y: 100, vx: 45, vz: 0 }
  c = stepFlight(c, { ...noInput, steer: 1, throttle: 1 }, 0.2, grid, flat, VEHICLES.plane, 'plane', air)
  expect(c.heading).toBeGreaterThan(0)
  expect(c.bank).toBeLessThan(0)
})

it('plane lands when descending gently and stays inside the ceiling/edge', () => {
  let c = { ...createCar(), y: 6, vx: 30, vy: -4 }
  c = stepFlight(c, { ...noInput, lift: -0.3 }, 0.2, grid, flat, VEHICLES.plane, 'plane', air)
  expect(c.y).toBe(0)
  expect(c.vy).toBe(0)
  const edge = stepFlight({ ...createCar(), x: 1200, y: 100, vx: 50, vz: 20 }, noInput, 0.1, grid, flat, VEHICLES.plane, 'plane', air)
  expect(edge.x).toBe(990)
  expect(Math.abs(edge.vz)).toBeGreaterThan(0)
  const high = stepFlight({ ...createCar(), y: 500, vy: 20 }, { ...noInput, lift: 1 }, 0.1, grid, flat, VEHICLES.plane, 'plane', air)
  expect(high.y).toBeLessThanOrEqual(air.ceilingY)
})
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run test/vehicle/flight.test.ts`
Expected: FAIL — module missing.

- [ ] **Step 3: Implement `src/vehicle/flight.ts`** to the pinned constants and semantics. Add `bank?: number` to `CarState` in `src/vehicle/car.ts` with a doc comment ("visual bank for aircraft; ground cars leave it 0/undefined").

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run test/vehicle/flight.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/vehicle/flight.ts src/vehicle/car.ts test/vehicle/flight.test.ts
git commit -m "feat: pure arcade flight step for plane and helicopter"
```

---

### Task 5: Spawn helper, session persistence, camera, HUD, mist wall

**Files:**
- Modify: `src/vehicle/flight.ts` (spawn helper)
- Modify: `src/app/prefs.ts`
- Modify: `src/app/scene.ts`
- Modify: `src/ui/hud.ts`
- Modify: `src/world/mistWall.ts`
- Test: `test/vehicle/flight.test.ts`, `test/app/prefs.test.ts`, `test/app/scene.test.ts`, `test/ui/hud.test.ts`

**Interfaces:**
- Produces:
  - `export interface FlightSpawn { x: number; z: number; y: number; heading: number }`
  - `export function flightSpawn(kind: FlightKind, x: number, z: number, heading: number, terrainY: number, roofY: number | null): FlightSpawn` — helicopter: `y = Math.max(terrainY, roofY ?? -Infinity) + 10`; plane: `y = Math.max(terrainY, roofY ?? -Infinity) + 60`. Used for mid-session picks and for a fresh city with the plane; a fresh city with helicopter uses ground at start pose (`y = terrainY`).
  - `Session` gains `vehicle?: VehicleType`, `y?: number`, `vy?: number`; `getSession()` accepts old saves without them and rejects only when existing fields are invalid. `setSession` stores them when present.
  - `syncCamera(..., tumble = 0, bank = 0)` — new trailing default param; if `bank !== 0` apply right-axis? No: bank is roll about local forward `FWD_AXIS` (same axis as `lean`), so compose with existing `lean` (`lean + bank`); keep default behavior unchanged for all existing callers.
  - Camera flight offset: `export function flightCamScale(y: number, groundY: number): number` — returns `1 + Math.min(1, Math.max(0, (y - groundY) / 180)) * 0.8` (camera goes up to 1.8× back/up with altitude); `syncCamera` uses a new optional `flight?: boolean` trailing param or `main` passes scaled `stage.camDist`? Simpler: add trailing `flight = false` param: when true, `back = 14 * d * flightCamScale(car.y, provider.heightAt(car.x, car.z))` and `up = 7 * d * flightCamScale(...)`.
  - Rotor speed: in `syncCamera`'s traverse, handle `d.spinX` too: `o.rotation.x += 34 * dt`. Existing `spinY`/`spinZ` unchanged.
  - HUD: `setAltitude(metres: number | null): void` (shows a small altitude readout when non-null, hides when null) and `setAirWarning(on: boolean): void` (shows `t('air.turnBack')` warning banner). Add both to `Hud` interface.
  - Mist wall: `createMistWall(halfExtent: number, topY = 90)` — veil height extends to `topY`, amber band keeps lower look but gains an upper fade/band segmented to reach flight altitude: compute veil floor `-30`, veil height `topY + 30`; band floor `-12`, band height `Math.min(topY + 12, 58 + (topY > 90 ? 60 : 0))` — simpler rule: pass `flightTopY = ceilingY` from main; `createMistWall(halfExtent, topY)` makes veil from `-30` up to `topY`, with the same solid-to-fade ramp proportional over the lower 42%; band from `-12` up to `Math.min(topY, 46 + 60)` only when `topY > 90`, otherwise exactly today's 58 m band (default call unchanged for tests). Add pure `export function mistDims(topY: number): { veilBottom: number; veilTop: number; bandBottom: number; bandTop: number }` with tests.

- [ ] **Step 1: Write failing tests**

`test/vehicle/flight.test.ts`:
```ts
it('spawns aircraft clear of a roof', () => {
  expect(flightSpawn('plane', 5, 6, 1, 10, 80)).toEqual({ x: 5, z: 6, y: 140, heading: 1 })
  expect(flightSpawn('helicopter', 5, 6, 1, 10, 80).y).toBe(90)
  expect(flightSpawn('plane', 5, 6, 1, 10, null).y).toBe(70)
})
```
`test/app/prefs.test.ts`: round-trip `setSession({ city:'X', x:1, z:2, heading:0, vehicle:'plane', y:120, vy:3 })` returns all fields; a stored legacy session without `vehicle` returns with `vehicle === undefined`.
`test/app/scene.test.ts`: `flightCamScale(0, 0) === 1`; `flightCamScale(200, 0)` is close to 1.8; monotonically grows with altitude up to cap. Rotor spin is verified by `tsc`/manual play-test (no DOM needed for the pure scale helper).
`test/ui/hud.test.ts`: `hud.setAltitude(120)` renders text containing `120`; `hud.setAltitude(null)` hides it; `setAirWarning(true)` shows translated `air.turnBack`, `false` hides.
`test/world/mistWall.test.ts` (new): `mistDims(90)` returns today's dims `{ veilBottom:-30, veilTop:90, bandBottom:-12, bandTop:46 }`; `mistDims(370)` has `veilTop === 370` and `bandTop > 46` and `bandTop <= 370`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run test/vehicle/flight.test.ts test/app/prefs.test.ts test/app/scene.test.ts test/ui/hud.test.ts test/world/mistWall.test.ts`
Expected: FAIL — new exports missing.

- [ ] **Step 3: Implement** the helpers and fields above; keep default parameters so existing behavior/tests are unchanged.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run test/vehicle/flight.test.ts test/app/prefs.test.ts test/app/scene.test.ts test/ui/hud.test.ts test/world/mistWall.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/vehicle/flight.ts src/app/prefs.ts src/app/scene.ts src/ui/hud.ts src/world/mistWall.ts test/
git commit -m "feat: flight spawn, session fields, camera/HUD/mist-wall flight support"
```

---

### Task 6: Wire flight into the main loop, menu modes and session

**Files:**
- Modify: `src/app/main.ts`
- Modify: `src/ui/menu.ts`
- Test: `test/app/sessionHelpers.test.ts` (if pure helpers are extracted), existing tests.

**Interfaces:**
- Consumes: everything from Tasks 1–5.
- Produces (pure, exported from a new `src/app/flightMode.ts` so it is testable):
  - `export function isFlying(v: VehicleType): boolean` (`!!FLIES[v]`).
  - `export function vehicleAfterPick(current: VehicleType, picked: VehicleType, mode: Mode): { vehicle: VehicleType; mode: Mode }` — picking an aircraft returns `{ vehicle: picked, mode: 'free' }`; picking a ground vehicle returns `{ vehicle: picked, mode }`.
  - `export function sessionPose(vehicle: VehicleType, car: CarState): { y?: number; vy?: number }` — empty for ground vehicles; aircraft includes `y` (and `vy` when non-zero).
  - `export function menuModeLocks(vehicle: VehicleType): boolean` — true when an aircraft is selected (menu disables non-free mode buttons).

- [ ] **Step 1: Write failing tests** in `test/app/flightMode.test.ts`:

```ts
it('picking an aircraft forces Free mode; picking a car keeps the mode', () => {
  expect(vehicleAfterPick('car', 'plane', 'race')).toEqual({ vehicle: 'plane', mode: 'free' })
  expect(vehicleAfterPick('plane', 'car', 'free')).toEqual({ vehicle: 'car', mode: 'free' })
})
it('locks mode buttons only while an aircraft is selected', () => {
  expect(menuModeLocks('helicopter')).toBe(true)
  expect(menuModeLocks('car')).toBe(false)
})
it('session pose stores altitude only for aircraft', () => {
  const c = { ...createCar(), y: 80, vy: 3 }
  expect(sessionPose('plane', c)).toEqual({ y: 80, vy: 3 })
  expect(sessionPose('car', c)).toEqual({})
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run test/app/flightMode.test.ts`
Expected: FAIL — module missing.

- [ ] **Step 3: Implement the pure helpers** in `src/app/flightMode.ts`.

- [ ] **Step 4: Wire `main.ts` and `menu.ts`:**

- `selectVehicle(type)`: use `vehicleAfterPick`; if aircraft → `applyMode('free')`, disable menu mode buttons (`menu.setVehicleFlying(isFlying(type))` — add a small `Menu` method that toggles a `disabled` class/attribute on non-free mode buttons); spawn with `flightSpawn` at current x/z/heading (heli +10 m, plane +60 m) or at the city start pose on city load; zero velocities; reset `car.vy`, `car.y`. When picking a ground vehicle back from an aircraft, place it on the surface under it: `car.y = provider.heightAt(car.x, car.z)` (plus HOVER_H for hover), `car.vy = 0`, clear `car.bank`/`tumble`; zero `vx/vz`; use `surfaceUnder`/`roofUnder` logic via existing `surface` provider if on a roof (clamped: if roof under current x/z is below current y and within ROOF_SNAP, place on it).
- **Loop branch:** `const flying = isFlying(vehicle)`. In `startLoop`:
  - input reading: keyboard/touch return `lift`; keep combining throttle/steer; `lift = kb.lift + tc.lift` clamped `[-1,1]`; `brake` stays for ground.
  - if `flying`: skip nitro/fuel/cans/pickups/odometer-ground? keep odometer as horizontal distance; skip `autopilot` (never call), skip demo/handsOn logic; call `stepFlight(car, { throttle, steer, brake: false, lift }, dt, grid, surface, activeSpec, FLIES[vehicle]!, airspace)` where `airspace = airspaceFor(EDGE_HARD, maxTerrain, tallestRoof)` computed per city (store `maxTerrain`, `tallestRoof` from world/provider during load); use `level = true` for camera, pass `car.bank ?? 0` and `car.tumble ?? 0`, pass `flight = true` to `syncCamera`; set HUD speed from horizontal airspeed (`Math.hypot(vx,vz)`), altitude readout `car.y - provider.heightAt(car.x,car.z)`, air warning from `confineAir`? the step doesn't expose warn — compute `const cheb = Math.max(Math.abs(car.x), Math.abs(car.z)); hud.setAirWarning(cheb > airspace.softHalf)`.
  - Suppress fuel drain/pickups/nitro updates for aircraft; keep horns/scatter working (scatter at car.x/z is harmless).
  - `hud.setAltitude(flying ? car.y - provider.heightAt(car.x, car.z) : null)`; `hud.setAirWarning(flying && !pause.paused() && cheb > airspace.softHalf)`.
  - `airborne`/`onDeck`/`overOpenCover`/dip: for flying pass `level = true`, `overOpenCover = NO_HOLE`, `dip` zeroed.
  - Mode HUDs (trial/taxi/excursion/chase) stay hidden because mode is forced `free`; guard `trial.update`, `taxi.update`, `excursion.update`, `chase.update`, `rivals.update` to not run while flying (they're mode-gated; verify `applyMode('free')` disables them).
  - `revs.update` / engine audio: use throttle & airspeed; acceptable to reuse with `spec`; no skid marks (`driftFx` off while flying: pass zeroed velocity or skip `driftFx.update`).
- **Attract/start backdrop:** when `attract` is true and a flying vehicle is picked in the menu, the backdrop demo must still use a ground car: in `selectVehicle`, if `attract` is true, keep `vehicle` as recorded for play but temporarily show a ground car mesh? Simpler rule from spec: while attract, selecting plane/helicopter records `vehicle = picked` for play but `showVehicle` puts the `car` mesh on stage and the loop sets `const driveVehicle = attract ? 'car' : vehicle` for physics/spec/autopilot; on `enterPlay` re-show the picked vehicle at the spawn. Implement `const physicsVehicle = attract && flying ? 'car' : vehicle`; autopilot uses car. On `enterPlay(m)` if flying → spawn aircraft via `flightSpawn` above start pose, `hud.setAltitude`, `menu.setVehicleFlying(true)`.
- **City load/session restore:** on load, if session matches city and `sess.vehicle` is valid, restore `vehicle = sess.vehicle`, `showVehicle(vehicle)`, `audio.setVehicle`, position `car.x/z/heading`, and for aircraft `car.y = clamp(sess.y ?? flightSpawn(...).y, surface, ceiling)`, `car.vy = sess.vy ?? 0`; for ground vehicles `car.y = provider.heightAt(...) + HOVER_H if hover`. Old save without `vehicle` → `car`. When no session and vehicle is aircraft: fresh city with plane → `flightSpawn('plane', start.x, start.z, start.heading, terrain, roofY)`; helicopter → on the ground at start pose.
- **Session save:** `setSession({ city, x, z, heading, dist, vehicle, ...sessionPose(vehicle, car) })`.
- **Mist wall:** build/rebuild per city with `createMistWall(EDGE_HARD + 4, ceilingY)`? The wall is created once at module scope currently (before world); either make `mist` reassignable per city after computing ceiling, disposing old one, or construct at module scope with a lazy per-city rebuild function `setMistCeiling(ceilingY)`. Implement a helper `syncMistWall(ceilingY)` that disposes the old object and adds a new one (ceiling depends on city terrain/buildings). Note module-scope TDZ: define `let mist` above loadCity and create default at module scope before first render as today.
- **Reset location:** for aircraft reset to `flightSpawn` at origin (or ground at origin for helicopter) instead of `y = heightAt(0,0)`.
- **City switch:** aircraft starts per spawn rules; dispose old flight state (`car.bank = undefined`, `tumble = 0`).

- [ ] **Step 5: Run checks**

Run: `npm test && npx tsc --noEmit && npm run build && npm run boot-check`
Expected: all pass, `BOOTED`.

- [ ] **Step 6: Commit**

```bash
git add src/app/main.ts src/ui/menu.ts src/app/flightMode.ts test/app/flightMode.test.ts
git commit -m "feat: fly planes and helicopters in-game with airspace, spawn, modes and session"
```

---

### Task 7: Player docs and release

**Files:**
- Modify: `FEATURES.md`
- Modify: `CHANGELOG.md`
- Modify: `package.json` (`0.149.0` → `0.150.0`)

- [ ] **Step 1: Update `FEATURES.md`**: add plane + helicopter to Vehicles; add flight controls (W/S, A/D, Space climb/pitch-up, Shift/C descend/pitch-down); mention takeoff/landing, air corridor warning, ceiling, and that modes are ground-only.
- [ ] **Step 2: Update `CHANGELOG.md`** with the top entry `## v0.150.0 — flight: plane and helicopter`, bullets covering both aircraft, landing anywhere, boundary/ceiling, mode/session behavior, and a 👀 what-to-look-for line (e.g. pick plane, lift off start pose, fly over a tall tower, land on a roof, fly into the map edge and along it, reload mid-air).
- [ ] **Step 3: Bump version** in `package.json` to `0.150.0`.
- [ ] **Step 4: Run full checks**

Run: `npm test && npx tsc --noEmit && npm run build && npm run boot-check && git status --short`
Expected: all green; working tree clean after commit.

- [ ] **Step 5: Commit**

```bash
git add FEATURES.md CHANGELOG.md package.json
git commit -m "docs: flight mode features, changelog and version 0.150.0"
```
