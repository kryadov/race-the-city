import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { Road, Vec2 } from '../geo/types'
import type { ElevationProvider } from '../terrain/provider'
import { isOverWater } from './waterArea'
import { tileBucket } from './tile'

/**
 * Street furniture from OSM: benches (some empty, some with a person sat on
 * them) and bus stops, standing on the terrain.
 *
 * Everything is instanced — one draw per part-kind for the whole city, no matter
 * how many benches or stops there are. A bench is a metal frame with wooden
 * slats; roughly two in five carry a simple blocky seated figure. A bus stop is
 * a two-post shelter with a flat roof and a sign on its own post beside it.
 *
 * Neon: every material is a `MeshStandardMaterial` with `flatShading`, so
 * `ThemeController` can flip the whole group to wireframe + emissive and back.
 * The seated figures carry their colour in `instanceColor` (a white base
 * material so `material.color * instanceColor` lands exactly on the picked
 * shade); the rigid furniture uses its material colour directly.
 */

const UP = new THREE.Vector3(0, 1, 0)

/** Share of benches that get someone sitting on them. */
const OCCUPANCY = 0.4

// A muted, low-poly palette in keeping with the rest of the city.
const METAL = 0x565a5f // bench legs and back frame
const WOOD = 0x93744f // bench slats
const POLE = 0x74777c // bus-stop poles and roof
const SIGN = 0x2f5d86 // bus-stop sign (a muted blue, not the green of road signs)
const SKIN = 0xc39a72
const SHIRT = 0x6d7f8e
const TROUSER = 0x40434a

/** A bench (or stop) this close to a road lines up parallel to it, not any-old-way. */
const ROADSIDE_DIST = 13
/** Keep the clutter down — OSM over-maps benches in a well-surveyed city. */
const BENCH_CAP = 55
const BUSSTOP_CAP = 40

/** A placed item: where it stands and which way it faces. */
interface Placed {
  x: number
  z: number
  yaw: number
  /** Force a seated figure regardless of the random occupancy roll — the waterside
   *  benches are there to be sat on (watching the water). Undefined → roll for it. */
  seated?: boolean
}

/** Squared distance from (x,z) to segment a-b. */
function segDist2(x: number, z: number, a: Vec2, b: Vec2): number {
  const dx = b.x - a.x
  const dz = b.z - a.z
  const len2 = dx * dx + dz * dz
  const t = len2 > 1e-9 ? Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / len2)) : 0
  const cx = a.x + dx * t
  const cz = a.z + dz * t
  return (x - cx) ** 2 + (z - cz) ** 2
}

/** Nearest drivable road segment to (x,z): its distance and heading, or null. */
function nearestRoad(x: number, z: number, roads: Road[]): { dist: number; angle: number } | null {
  let bestD2 = Infinity
  let angle = 0
  for (const r of roads) {
    if (r.bridge || r.tunnel) continue
    const p = r.points
    for (let i = 0; i < p.length - 1; i++) {
      const d2 = segDist2(x, z, p[i], p[i + 1])
      if (d2 < bestD2) {
        bestD2 = d2
        angle = Math.atan2(p[i + 1].z - p[i].z, p[i + 1].x - p[i].x)
      }
    }
  }
  return bestD2 === Infinity ? null : { dist: Math.sqrt(bestD2), angle }
}

/** Keep at most `max`, evenly spaced through the list. */
function thin<T>(items: T[], max: number): T[] {
  if (items.length <= max) return items
  const out: T[] = []
  const step = items.length / max
  for (let i = 0; out.length < max && Math.floor(i) < items.length; i += step) out.push(items[Math.floor(i)])
  return out
}

/**
 * Place items: split them into roadside and out-in-the-open, orient each — the
 * roadside ones parallel to the nearest road (so a run of benches stands in a
 * line down the street), the open ones any-which-way (a park bench faces the
 * view, not a kerb) — then thin *each group on its own* to the cap.
 *
 * The per-group cap is the whole point. A well-surveyed park carries far more
 * benches than the streets around it, so thinning one combined list spends the
 * cap almost entirely on park benches and leaves the pavements bare — which is
 * how street benches vanished. Capping the two groups apart keeps a park's
 * clutter down without ever starving the streets of their own.
 */
function place(spots: Vec2[], roads: Road[], cap: number, rand: () => number): Placed[] {
  const roadside: Placed[] = []
  const open: Placed[] = []
  for (const s of spots) {
    const near = nearestRoad(s.x, s.z, roads)
    if (near && near.dist < ROADSIDE_DIST) roadside.push({ x: s.x, z: s.z, yaw: near.angle })
    else open.push({ x: s.x, z: s.z, yaw: rand() * Math.PI * 2 })
  }
  return [...thin(roadside, cap), ...thin(open, cap)]
}

/**
 * Benches (with a fraction seated) and bus stops, sitting on `provider`'s
 * surface. `rand` is injectable so the layout can be made stable across reloads
 * by passing a seeded PRNG (see greenery.ts / props.ts for why that matters);
 * it defaults to `Math.random`.
 */
export function buildStreetFurniture(
  benches: Vec2[],
  busStops: Vec2[],
  roads: Road[],
  provider: ElevationProvider,
  rand: () => number = Math.random,
  water: Vec2[][] = [],
  waterHoles: Vec2[][] = [],
  waterside: { x: number; z: number; yaw: number }[] = [],
): THREE.Group {
  const group = new THREE.Group()
  // Drop anything mapped out over the water — a bench that sits in the river reads
  // as floating. Ones on the bank or on an island (a water hole) are kept.
  const dry = (spots: Vec2[]): Vec2[] => spots.filter((s) => !isOverWater(s.x, s.z, water, waterHoles))
  // Waterside benches come pre-placed (facing the water) and always occupied — add
  // them to the street benches so they share the one instanced draw.
  const watersideSeats: Placed[] = waterside.map((w) => ({ x: w.x, z: w.z, yaw: w.yaw, seated: true }))
  const placedBenches = [...place(dry(benches), roads, BENCH_CAP, rand), ...watersideSeats]
  const placedStops = place(dry(busStops), roads, BUSSTOP_CAP, rand)
  if (placedBenches.length) addBenches(group, placedBenches, provider, rand)
  if (placedStops.length) addBusStops(group, placedStops, provider)
  return group
}

/** One seated figure's world position and the yaw of the bench it sits on. */
interface Seat {
  x: number
  z: number
  yaw: number
}

function addBenches(group: THREE.Group, benches: Placed[], provider: ElevationProvider, rand: () => number): void {
  const frameGeo = benchFrameGeo()
  const slatGeo = benchSlatGeo()
  const frameMat = matte(METAL)
  const slatMat = matte(WOOD)

  const m = new THREE.Matrix4()
  const q = new THREE.Quaternion()
  const pos = new THREE.Vector3()
  const one = new THREE.Vector3(1, 1, 1)
  const tiles = new Map<string, THREE.Matrix4[]>()
  const seats: Seat[] = []

  for (const b of benches) {
    const yaw = b.yaw // parallel to the road when roadside, else free (see `place`)
    const sit = b.seated ?? rand() < OCCUPANCY // waterside benches are always occupied
    q.setFromAxisAngle(UP, yaw)
    pos.set(b.x, provider.heightAt(b.x, b.z), b.z)
    tileBucket(tiles, b.x, b.z, () => []).push(m.compose(pos, q, one).clone())
    if (sit) seats.push({ x: b.x, z: b.z, yaw })
  }

  for (const matrices of tiles.values()) {
    const n = matrices.length
    const frame = new THREE.InstancedMesh(frameGeo, frameMat, n)
    const slats = new THREE.InstancedMesh(slatGeo, slatMat, n)
    frame.name = 'bench-frame'
    slats.name = 'bench-slats'
    matrices.forEach((mat, i) => {
      frame.setMatrixAt(i, mat)
      slats.setMatrixAt(i, mat)
    })
    for (const im of [frame, slats]) {
      im.instanceMatrix.needsUpdate = true
      im.userData.tile = true
      im.computeBoundingSphere()
    }
    group.add(frame, slats)
  }

  if (seats.length) addFigures(group, seats, provider, rand)
}

/**
 * The people on the occupied benches: head, torso and bent legs, one instanced
 * mesh per part per tile. The figure geometry is baked in the bench's local frame
 * (back against +Z, facing −Z), so the bench's own position + yaw seats it
 * correctly. Clothing and skin vary per instance via `setColorAt` on a white base.
 */
function addFigures(group: THREE.Group, seats: Seat[], provider: ElevationProvider, rand: () => number): void {
  const headGeo = figureHeadGeo()
  const torsoGeo = figureTorsoGeo()
  const legsGeo = figureLegsGeo()
  const headMat = white()
  const torsoMat = white()
  const legsMat = white()

  const m = new THREE.Matrix4()
  const q = new THREE.Quaternion()
  const pos = new THREE.Vector3()
  const one = new THREE.Vector3(1, 1, 1)
  const col = new THREE.Color()
  const tiles = new Map<string, { matrix: THREE.Matrix4; head: THREE.Color; torso: THREE.Color; legs: THREE.Color }[]>()

  for (const s of seats) {
    q.setFromAxisAngle(UP, s.yaw)
    pos.set(s.x, provider.heightAt(s.x, s.z), s.z)
    const matrix = m.compose(pos, q, one).clone()
    const head = col.setHex(SKIN).offsetHSL((rand() - 0.5) * 0.02, (rand() - 0.5) * 0.1, (rand() - 0.5) * 0.12).clone()
    const torso = col.setHex(SHIRT).offsetHSL((rand() - 0.5) * 0.5, (rand() - 0.5) * 0.18, (rand() - 0.5) * 0.14).clone()
    const legs = col.setHex(TROUSER).offsetHSL((rand() - 0.5) * 0.4, (rand() - 0.5) * 0.14, (rand() - 0.5) * 0.1).clone()
    tileBucket(tiles, s.x, s.z, () => []).push({ matrix, head, torso, legs })
  }

  for (const entries of tiles.values()) {
    const n = entries.length
    const head = new THREE.InstancedMesh(headGeo, headMat, n)
    const torso = new THREE.InstancedMesh(torsoGeo, torsoMat, n)
    const legs = new THREE.InstancedMesh(legsGeo, legsMat, n)
    head.name = 'figure-head'
    torso.name = 'figure-torso'
    legs.name = 'figure-legs'
    entries.forEach((e, i) => {
      head.setMatrixAt(i, e.matrix)
      torso.setMatrixAt(i, e.matrix)
      legs.setMatrixAt(i, e.matrix)
      head.setColorAt(i, e.head)
      torso.setColorAt(i, e.torso)
      legs.setColorAt(i, e.legs)
    })
    for (const im of [head, torso, legs]) {
      im.instanceMatrix.needsUpdate = true
      if (im.instanceColor) im.instanceColor.needsUpdate = true
      im.userData.tile = true
      im.computeBoundingSphere()
    }
    group.add(head, torso, legs)
  }
}

function addBusStops(group: THREE.Group, busStops: Placed[], provider: ElevationProvider): void {
  const frameGeo = busStopFrameGeo()
  const signGeo = busStopSignGeo()
  const frameMat = matte(POLE)
  const signMat = matte(SIGN)

  const m = new THREE.Matrix4()
  const q = new THREE.Quaternion()
  const pos = new THREE.Vector3()
  const one = new THREE.Vector3(1, 1, 1)
  const tiles = new Map<string, THREE.Matrix4[]>()

  for (const b of busStops) {
    q.setFromAxisAngle(UP, b.yaw)
    pos.set(b.x, provider.heightAt(b.x, b.z), b.z)
    tileBucket(tiles, b.x, b.z, () => []).push(m.compose(pos, q, one).clone())
  }
  for (const matrices of tiles.values()) {
    const n = matrices.length
    const frame = new THREE.InstancedMesh(frameGeo, frameMat, n)
    const sign = new THREE.InstancedMesh(signGeo, signMat, n)
    frame.name = 'busstop-frame'
    sign.name = 'busstop-sign'
    matrices.forEach((mat, i) => {
      frame.setMatrixAt(i, mat)
      sign.setMatrixAt(i, mat)
    })
    for (const im of [frame, sign]) {
      im.instanceMatrix.needsUpdate = true
      im.userData.tile = true
      im.computeBoundingSphere()
    }
    group.add(frame, sign)
  }
}

// --- geometry (local space, y = 0 at the ground) --------------------------

/** A box translated so its centre sits at (x, y, z). */
function box(w: number, h: number, d: number, x: number, y: number, z: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d)
  g.translate(x, y, z)
  return g
}

/**
 * The bench's metal skeleton: four legs and two uprights that carry the back.
 * Merged into one geometry so every bench in the city is a single instanced
 * draw for its frame.
 */
function benchFrameGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = []
  for (const sx of [0.8, -0.8]) {
    for (const sz of [0.16, -0.16]) parts.push(box(0.07, 0.45, 0.07, sx, 0.225, sz)) // legs
    parts.push(box(0.07, 0.55, 0.07, sx, 0.725, 0.18)) // back upright, above the rear legs
  }
  return mergeGeometries(parts)
}

/** The wooden slats: three across the seat, two up the back. One draw for all. */
function benchSlatGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = []
  for (const sz of [-0.15, 0, 0.15]) parts.push(box(1.7, 0.05, 0.12, 0, 0.46, sz)) // seat
  for (const sy of [0.62, 0.82]) parts.push(box(1.7, 0.12, 0.05, 0, sy, 0.19)) // back
  return mergeGeometries(parts)
}

/** A blocky head, sat on the shoulders and leaning against the backrest. */
function figureHeadGeo(): THREE.BufferGeometry {
  return box(0.2, 0.22, 0.2, 0, 1.18, 0.06)
}

/** A blocky torso rising off the seat. */
function figureTorsoGeo(): THREE.BufferGeometry {
  return box(0.34, 0.55, 0.24, 0, 0.78, 0.08)
}

/**
 * Bent legs: two thighs lying forward across the seat and two shins dropping to
 * the ground — the pose that reads as "sitting" rather than "standing on a
 * bench". Merged, so both legs cost one instanced draw.
 */
function figureLegsGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = []
  for (const sx of [0.11, -0.11]) {
    parts.push(box(0.14, 0.14, 0.42, sx, 0.52, -0.13)) // thigh, hip → knee (toward −Z)
    parts.push(box(0.13, 0.45, 0.13, sx, 0.225, -0.32)) // shin, knee → ground
  }
  return mergeGeometries(parts)
}

/**
 * A bus shelter: two back poles carrying a flat roof, plus a slimmer post out
 * front that holds the sign. Merged into one geometry — one draw per city.
 */
function busStopFrameGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = []
  for (const sx of [0.85, -0.85]) parts.push(box(0.08, 2.4, 0.08, sx, 1.2, 0.55)) // back poles
  parts.push(box(1.9, 0.08, 1.1, 0, 2.44, 0.05)) // flat roof, cantilevered forward a touch
  parts.push(box(0.06, 2.2, 0.06, 1.05, 1.1, -0.55)) // sign post, out front beside the shelter
  return mergeGeometries(parts)
}

/** The small flat sign on top of the sign post. */
function busStopSignGeo(): THREE.BufferGeometry {
  return box(0.5, 0.5, 0.06, 1.05, 2.0, -0.55)
}

// --- materials (fresh per build, so teardown disposes them cleanly) --------

/** A flat-shaded matte solid in the given colour. */
const matte = (color: number): THREE.MeshStandardMaterial =>
  new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: 0.9, metalness: 0.0 })

/**
 * A white base for a per-instance-coloured mesh: three multiplies
 * `material.color * instanceColor`, so a white base lets `setColorAt` land the
 * figure's colour exactly instead of squaring it.
 */
const white = (): THREE.MeshStandardMaterial =>
  new THREE.MeshStandardMaterial({ color: 0xffffff, flatShading: true, roughness: 0.9 })
