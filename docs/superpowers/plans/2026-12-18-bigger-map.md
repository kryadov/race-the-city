# Bigger Map (1.5× default, 2× adaptive) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Grow the world from ±1000 m to ±1500 m by default (and ±2000 m where real city fabric exists) while keeping frame time and visible geometry comparable to today via spatial tiling, culling and bounded load work.

**Architecture:** Static merged/instanced world layers are sliced into ~500 m spatial tiles so Three.js frustum/distance culling only renders nearby tiles. A pure `mapSize` module derives radius, edges and ground resolution; an Overpass count probe decides 1000/1500/2000 before fetching, with fallback to 1500. Load-time hot spots (`buildGround` polygon scan, `roadLabels` per-frame scan) are bounded, and a `?perf=1` probe + headless script measure before/after.

**Tech Stack:** TypeScript strict, Three.js, Vitest, Vite, headless Chrome for perf measurement.

**Spec:** `docs/superpowers/specs/2026-12-18-flight-and-bigger-map-design.md`

## Global Constraints

- TypeScript strict with `noUnusedLocals`/`noUnusedParameters` (unused params prefixed `_`).
- `npm test` and `npx tsc --noEmit` pass before every commit; `npm run build` clean; `npm run boot-check` after touching `main.ts` or module-scope imports.
- Data layer knows nothing about Three.js; world layer knows nothing about the network.
- Every world/scene mesh added/changed keeps neon support (instanced neon uses `wireframe`+`emissive` flip, non-instanced hidden + edge lines — do not break the existing ThemeController wiring when splitting into tiles; register all tiles in `WorldRefs`/theme world refs or keep them under the same parent object passed to `theme.setWorld`).
- Shared materials across tiles (do not clone a material per tile).
- Dispose every tile's geometry/material on city switch (extend existing `worldGroup` disposal; no leaked GPU buffers).
- Version bump minor (`0.150.0` → `0.151.0` or current), CHANGELOG top entry with 👀, `FEATURES.md` updated.
- `AGENTS.md`: measure before/after; delete any scratch page afterwards.

## Review Focus

- **Camera near the new edge at 2000 m:** mist wall, bounds, minimap and pickups all move to the new edge; no hardcoded 1000 left behind (nitro corridor, water/boats map half, mist wall, labels).
- **Neon mode after tiling:** every tile of every layer flips look; no tile stays day-styled or disappears.
- **City switch / second load:** all tiles and materials of the old city are disposed (no GPU leak), `theme.setWorld` points at the new tiles.
- **Sparse village (`chooseRadius` → 1000)** vs **dense capital (→1500/2000)** and **probe network failure (→1500 default)**: fetch/build radius matches choice; saved pose far outside a shrunk radius is clamped inside.
- **Shadow pass and distance culling:** tiles behind the camera / beyond fog are hidden; tiles in view (including shadow casters near the player) are visible; nothing pops within fog range.
- **Ground coloring after spatial index:** vertex colors identical to the old brute-force scan for polygons straddling grid cell borders.

---

### Task 1: Pure map-size rules (radius, edges, ground segments)

**Files:**
- Create: `src/world/mapSize.ts`
- Test: `test/world/mapSize.test.ts`

**Interfaces:**
- Produces:
  - `export const BASE_RADIUS = 1000`, `export const DEFAULT_RADIUS = 1500`, `export const MAX_RADIUS = 2000`
  - `export const MIN_BUILDINGS_1500 = 25`, `export const MIN_ROADS_1500 = 20`, `export const MIN_BUILDINGS_2000 = 120`, `export const MIN_ROADS_2000 = 80`
  - `export interface RingProbe { buildings: number; roads: number }` (way counts from Overpass `out count`)
  - `export function chooseRadius(ringTo1500: RingProbe, ringTo2000: RingProbe): number`:
    - `< 25` buildings AND `< 20` road ways in 1000–1500 ring → `BASE_RADIUS (1000)`
    - else `< 120` buildings AND `< 80` road ways in 1500–2000 ring → `1500`
    - else `2000`
  - `export interface WorldExtent { radius: number; edgeSoft: number; edgeHard: number; reachBound: number; mistHalf: number }`
  - `export function extentFor(radius: number): WorldExtent` — `edgeSoft = radius * 0.965`, `edgeHard = radius * 0.99`, `reachBound = edgeSoft - 20`, `mistHalf = edgeHard + 4` (for 1000 matches today: 965 / 990 / 945 / 994).
  - `export function groundSegmentsFor(radius: number): number` — `Math.round(radius / 500) * 80`, giving 160 @1000, 240 @1500, 320 @2000 (keeps ~12.5 m cell).

- [ ] **Step 1: Write failing tests** in `test/world/mapSize.test.ts`:

```ts
it('keeps a village at 1000, grows a town to 1500 and a capital to 2000', () => {
  expect(chooseRadius({ buildings: 2, roads: 3 }, { buildings: 0, roads: 0 })).toBe(1000)
  expect(chooseRadius({ buildings: 60, roads: 30 }, { buildings: 5, roads: 2 })).toBe(1500)
  expect(chooseRadius({ buildings: 60, roads: 30 }, { buildings: 200, roads: 90 })).toBe(2000)
})

it('derives edges from radius matching today at 1000', () => {
  expect(extentFor(1000)).toEqual({ radius: 1000, edgeSoft: 965, edgeHard: 990, reachBound: 945, mistHalf: 994 })
  expect(extentFor(2000).edgeHard).toBeCloseTo(1980)
})

it('keeps the ground cell size constant across radii', () => {
  expect([groundSegmentsFor(1000), groundSegmentsFor(1500), groundSegmentsFor(2000)]).toEqual([160, 240, 320])
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run test/world/mapSize.test.ts`
Expected: FAIL — module missing.

- [ ] **Step 3: Implement `src/world/mapSize.ts`** to the interfaces above.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run test/world/mapSize.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/world/mapSize.ts test/world/mapSize.test.ts
git commit -m "feat: pure map radius, extent and ground resolution rules"
```

---

### Task 2: Tiling utility + tiled buildings

**Files:**
- Create: `src/world/tile.ts`
- Modify: `src/world/buildings.ts`
- Test: `test/world/tile.test.ts`, `test/world/buildings.test.ts`

**Interfaces:**
- Produces:
  - `export const TILE_SIZE = 500`
  - `export function tileIndex(x: number, z: number, size = TILE_SIZE): string` → `${Math.floor(x / size)}:${Math.floor(z / size)}`
  - `export function tileKeyOfPoints(points: Vec2[], size = TILE_SIZE): string` — tile of the polygon's first point/centroid (use centroid of the ring: average of points).
  - `export interface TileCuller { update(camera: THREE.Camera, cullDist?: number): void }`; `export function createTileCuller(tiles: THREE.Object3D[], cullDist = 950): TileCuller` — each tile is a `THREE.Mesh`/`InstancedMesh`/`Group` with geometry bounding sphere (compute once if null); on `update`, `visible = frustumIntersects || dist <= cullDist`? Use Three's `Frustum.setFromProjectionMatrix(camera.projectionMatrix * camera.matrixWorldInverse)` + `frustum.intersectsObject(tile)` and a distance check: `distSq(center, camera.position) <= cullDist²` (so far tiles cost nothing). Restored tests with fake camera or real PerspectiveCamera; verify a tile behind camera is hidden and a tile far beyond `cullDist` is hidden, near tile visible.
  - `buildBuildings` returns the same shape; internally batches by `${kind}|${tileIndex(centroidX, centroidZ)}` and each mesh gets `userData.tile = true`; bounding spheres computed (`geo.computeBoundingSphere()`).

- [ ] **Step 1: Write failing tests**

`test/world/tile.test.ts`: `tileIndex(10, 10) === '0:0'`, `tileIndex(600, -10) === '1:-1'`; culler hides a mesh at (0,0,0) when camera at (0,0,0) looks toward +z? (behind-camera mesh at -z hidden; mesh at +z within cullDist visible; mesh at +z 2000 m away hidden).

`test/world/buildings.test.ts`: using the existing stub provider/building fixtures pattern, build two small buildings at (0,0) and (1200,0) — result has meshes with `userData.tile` in different tiles (`'0:0'` and `'2:0'`), each mesh geometry's bounding sphere radius < 600, and combined vertex count equals a single-tile build of the same two buildings colocated (proves no lost geometry).

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run test/world/tile.test.ts test/world/buildings.test.ts`
Expected: FAIL — `tileIndex` missing / single mesh per class.

- [ ] **Step 3: Implement tile util and batched-by-tile buildings.** Keep materials shared (`facades.of(kind)` once per kind); group all tile meshes under the returned `group`. Doors/shopfronts instanced meshes: if they are single whole-city InstancedMesh, they remain acceptable for this task (only a handful of instances); Task 3 handles heavy instanced layers.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run test/world/tile.test.ts test/world/buildings.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/world/tile.ts src/world/buildings.ts test/world/tile.test.ts test/world/buildings.test.ts
git commit -m "feat: tile static buildings with frustum and distance culling"
```

---

### Task 3: Tile remaining heavy static layers

**Files:**
- Modify: `src/world/roads.ts`, `src/world/roadDetail.ts`, `src/world/bridgeMesh.ts`, `src/world/props.ts`, `src/world/greenery.ts`, `src/world/parkedCars.ts`, `src/world/streetFurniture.ts`, `src/world/parking.ts`, `src/world/infill.ts`, `src/world/water.ts`, `src/world/sea.ts` (whichever build merged/per-polygon meshes — inspect each; skip tiny constant-size layers)
- Test: `test/world/roads.test.ts`, `test/world/greenery.test.ts`, `test/world/props.test.ts` (add assertions)

**Interfaces:**
- Consumes: `tileIndex` from `src/world/tile.ts`.
- Produces: each heavy builder splits geometry into tile meshes (`userData.tile = true`) keyed by tile of the segment/polygon/instance; instanced layers split their instance list per tile (one `InstancedMesh` per tile+kind, sharing geometry & material). Water large polygons: split only if crossing tiles via centroid tile (large single lakes can stay one mesh; acceptable).

- [ ] **Step 1: Write failing tests**

- `test/world/roads.test.ts`: build two road polylines 1200 m apart; result has tile-tagged meshes in at least two different tiles and total triangle count equals a build of the same roads moved next to each other.
- `test/world/greenery.test.ts`: with enough tree spots spread across two tiles (use `MAX_TREES` fixtures or two clusters >500 m apart), result contains instanced meshes with `userData.tile` in two tiles; instance count sum equals total planted spots; same mesh geometry is shared between tiles of the same variant (material identity check optional but geometry sharing asserted via `mesh.geometry === other.geometry` for same variant).
- `test/world/props.test.ts`: props in two far tiles produce tile-tagged meshes; total instances preserved.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run test/world/roads.test.ts test/world/greenery.test.ts test/world/props.test.ts`
Expected: FAIL — single/global meshes, no `userData.tile`.

- [ ] **Step 3: Implement tiling per builder.** Follow the existing merge pattern: accumulate vertices per tile bucket then create one mesh per bucket with the same shared material. For instanced builders, bucket instance matrices by tile then create one `InstancedMesh` per tile (with `frustumCulled = true` — three computes correct bounds from instances only if `computeBoundingSphere()` is called; call `mesh.computeBoundingSphere()` after setting matrices, or set explicit boundingSphere). Keep `userData.neonMover`/theme wiring unchanged: tiles live inside the same returned group so `theme.setWorld` still finds them; verify neon for instanced tiles uses the existing per-material flip.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run test/world/roads.test.ts test/world/greenery.test.ts test/world/props.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/world/ test/world/
git commit -m "feat: tile roads, detail, props, greenery and parked cars for culling"
```

---

### Task 4: Wire tile culling into the world load and loop

**Files:**
- Modify: `src/app/main.ts`
- Test: existing tests; manual smoke via `npm run build && npm run boot-check`.

**Interfaces:**
- Consumes: `createTileCuller` from `src/world/tile.ts`.
- Produces: `let tileCuller: TileCuller | null = null` (declared above `loadCity`, well before module-scope uses). After building/adding all `worldGroup` objects, collect tile meshes (`scene.traverse` or per-layer returned groups filtered by `userData.tile`) and create culler with default 950 m; call `tileCuller.update(stage.camera)` once per frame before render; reset to `null` on city switch and dispose old tiles via existing `worldGroup` loop (which already disposes geometry/materials — verify group traversal covers tile meshes).

- [ ] **Step 1: Implement culler wiring** in `main.ts` (no new pure tests; `tile.test.ts` from Task 2 covers culling logic).
- [ ] **Step 2: Run checks**

Run: `npm test && npx tsc --noEmit && npm run build && npm run boot-check`
Expected: PASS and `BOOTED`.

- [ ] **Step 3: Commit**

```bash
git add src/app/main.ts
git commit -m "feat: cull world tiles behind camera and beyond fog each frame"
```

---

### Task 5: Bounded load work — ground polygon index and road labels

**Files:**
- Modify: `src/world/ground.ts`
- Modify: `src/ui/roadLabels.ts`
- Test: `test/world/ground.test.ts`, `test/ui/roadLabels.test.ts`

**Interfaces:**
- Produces:
  - In `ground.ts`: build a uniform grid index over the `boxes` (cell ~`max(40, halfSize * 2 / segments * 4)`); for each vertex test only boxes in that cell (+ no neighbour needed if boxes are registered in every cell their bbox overlaps). Vertex colors must be bit-identical to the old loop. `buildGround` also keeps `computeVertexNormals` as-is.
  - `roadLabels.ts`: bucket labels into cells of 250 m at `setWorld`; `update(camera, carX, carZ)` iterates only buckets within `MAX_DIST` of the car (9–25 cells) and applies the same distance filter/sort/slice as before.

- [ ] **Step 1: Write failing tests**

- `test/world/ground.test.ts`: create a small grid with two overlapping surface boxes (e.g. one large ring + one small ring inside it) and a provider; assert vertices inside the small ring take the later/priority color and outside take base color (same semantics as the existing priority order); also a ring whose bbox straddles a cell boundary still colors its vertices (no missed box). If existing tests already cover order, add the straddling-case test.
- `test/ui/roadLabels.test.ts`: with a stub canvas capturing `fillText`, set two named roads 100 m and 5000 m from the car; update once; assert only the near label is drawn (far one not looked up/drawn) and result identical to previous behavior within MAX_DIST.

- [ ] **Step 2: Run tests to verify they fail** (or pass if existing tests already cover; the new straddle test must fail against a naive per-vertex-centre-cell-only index if implemented that way — ensure the test forces registering boxes in all overlapping cells).

Run: `npx vitest run test/world/ground.test.ts test/ui/roadLabels.test.ts`

- [ ] **Step 3: Implement** the ground grid index and road-label spatial buckets.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run test/world/ground.test.ts test/ui/roadLabels.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/world/ground.ts src/ui/roadLabels.ts test/world/ground.test.ts test/ui/roadLabels.test.ts
git commit -m "perf: index ground polygons and road labels spatially"
```

---

### Task 6: Overpass ring probe and adaptive radius

**Files:**
- Modify: `src/geo/overpass.ts`
- Create: `src/geo/ringProbe.ts` (or add to overpass.ts)
- Modify: `src/app/main.ts`
- Test: `test/geo/overpass.test.ts` (or `test/geo/ringProbe.test.ts`)

**Interfaces:**
- Produces:
  - `export function countQuery(b: BBox, tag: 'building' | 'highway'): string` in overpass.ts: `[out:json][timeout:90]; way["<tag>"](s,w,n,e); out count;` — Overpass returns `elements: [{ type: 'count', tags: { ways: '123' } }]`.
  - `export function probeRings(center: LatLon, signal?: AbortSignal): Promise<{ ring1500: RingProbe; ring2000: RingProbe } | null>` — for radii 1000, 1500 and 2000, fetch counts of `building` ways and `highway` ways in `bboxAround(center, radius)` (six small count requests, reuse the existing mirror/retry helper), then compute `ring1500 = count1500 − count1000` and `ring2000 = count2000 − count1500` per category. Any failure (no mirror answers / malformed) → `null`; caller falls back to `DEFAULT_RADIUS`. Unit-test with mocked `fetch` parsing count responses and subtracting; failure → `null`.
  - In `main.ts` loadCity: after geocode (not demo), `const probe = await probeRings(center, signal)` (with loading message); `const radius = probe ? chooseRadius(probe.ring1500, probe.ring2000) : DEFAULT_RADIUS`; store as `worldRadius`; `const ext = extentFor(worldRadius)`; `bounds = rectBounds(ext.edgeSoft, ext.edgeHard)` (make `bounds` a `let`, declared above consumers — mind TDZ/boot-check); `bbox = bboxAround(center, worldRadius)`; `provider = griddedProvider(dem, worldRadius, groundSegmentsFor(worldRadius))`; buildGround with `worldRadius` and `groundSegmentsFor(worldRadius)`; minimap, watersideBenches, buildSea use `worldRadius`; mist wall uses `ext.mistHalf`; replace all `RADIUS` / `EDGE_SOFT` / `EDGE_HARD` / `REACH_BOUND` references with `worldRadius` / `ext.*`; demo city path uses default radius 1000? Keep demo world's existing assumption: demo bbox built at 1000 → set `worldRadius = BASE_RADIUS` for demo (check fetchDemoCity; use BASE_RADIUS if demo data fixed).
  - Update hardcoded 1000s: `src/app/nitro.ts` already `corridorSpots(roads, radius = RADIUS)` — pass `worldRadius` at call site; `src/world/water.ts`/`src/app/boats.ts` map-half constants — make them parameters or exported mutable? Inspect and thread radius through (e.g. `waterBarriers`, boat map bounds) so 2000 m cities aren't clipped at 1000; add test where relevant.
  - Session restore/clamp uses new `bounds`; reset location uses `provider.heightAt(0,0)` unchanged.

- [ ] **Step 1: Tests** for count query parsing/subtraction and null on failure (mock fetch); update/add tests for any parameterized water/boat helpers touched.
- [ ] **Step 2: Run tests to verify they fail**
- [ ] **Step 3: Implement probe + main wiring + constant cleanup.**
- [ ] **Step 4: Run checks**

Run: `npm test && npx tsc --noEmit && npm run build && npm run boot-check`
Expected: PASS and `BOOTED`.

- [ ] **Step 5: Commit**

```bash
git add src/geo/ src/app/main.ts src/world/ src/app/nitro.ts src/app/boats.ts test/
git commit -m "feat: adaptive 1.5x/2x map radius with ring probe and derived bounds"
```

---

### Task 7: Perf probe and headless measurement harness

**Files:**
- Create: `src/app/perfProbe.ts`
- Create: `scripts/perf-check.mjs` (model it on `scripts/boot-check.mjs`)
- Modify: `src/app/main.ts` (call probe hooks when `?perf=1`)
- Test: `test/app/perfProbe.test.ts`

**Interfaces:**
- Produces (`src/app/perfProbe.ts`): `export interface PerfSample { frames: number[]; calls: number; triangles: number; geometries: number; loadMs: number; radius: number }`; `export function summarize(s: PerfSample): { avgMs: number; p95Ms: number; fps: number }` (pure, testable); `export function createPerfProbe(enabled: boolean)` with `frame(dtMs: number)`, `markLoad(ms, radius)`, `sampleInfo(renderer: { info: { render: { calls: number; triangles: number }; memory: { geometries: number } } })`, `finish(): void` writing JSON to `document.getElementById('perf-out')` (create a `<pre id="perf-out">` if absent) after 180 frames.
- `main.ts`: when `new URLSearchParams(location.search).get('perf') === '1'`, pass each frame's `wallDt * 1000` to probe, update renderer info, and respect optional `?radius=1000|1500|2000` override for measurement (validated against three values; ignored otherwise). Keep bundled code tiny and inert otherwise.
- `scripts/perf-check.mjs`: starts static server (same approach as boot-check), launches headless Chrome (`--headless=new --dump-dom --virtual-time-budget=…` with WebGL flags as boot-check uses), loads `?city=<arg>&perf=1&radius=<arg>`, extracts `#perf-out` JSON from dumped DOM and prints a one-line table `radius | avgMs | p95Ms | fps | calls | triangles | loadMs`. Usage: `node scripts/perf-check.mjs "Paris" 1000`.

- [ ] **Step 1: Write pure tests** for `summarize` (avg/p95/fps from known frame times).
- [ ] **Step 2: Implement probe + harness** (verify harness runs against `npm run build` preview).
- [ ] **Step 3: Measure before/after tiling** on a dense city: run harness at 1000 / 1500 / 2000; record numbers (in commit message or PR notes). Acceptance: avg frame time at 1500 and 2000 within ~10% of 1000 on the same machine; if not, adjust tile size/cull distance until it is (document chosen values).
- [ ] **Step 4: Commit**

```bash
git add src/app/perfProbe.ts scripts/perf-check.mjs src/app/main.ts test/app/perfProbe.test.ts
git commit -m "perf: perf probe and headless map-size measurement harness"
```

---

### Task 8: Player docs and release

**Files:**
- Modify: `FEATURES.md`, `CHANGELOG.md`, `package.json` (`0.150.0` → `0.151.0` or the current minor +1)

- [ ] **Step 1: Update `FEATURES.md`** — world section: map is 1.5× by default, grows to 2× where the city continues, stays compact for villages.
- [ ] **Step 2: Add CHANGELOG top entry** with bullets (adaptive map size, tiled world, bounded label/ground work) and 👀 what-to-look-for (load a dense capital at 1.5×/2×, drive to the edge and see mist wall/amber marker at the new edge, check FPS and minimap, try neon mode, switch cities and confirm no stutter/leak).
- [ ] **Step 3: Bump `package.json`** version.
- [ ] **Step 4: Full checks**

Run: `npm test && npx tsc --noEmit && npm run build && npm run boot-check && git status --short`
Expected: all green; clean tree after commit.

- [ ] **Step 5: Commit**

```bash
git add FEATURES.md CHANGELOG.md package.json
git commit -m "docs: bigger adaptive map features, changelog and version 0.151.0"
```
