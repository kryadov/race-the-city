import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { Vec2 } from '../geo/types'
import { pointInPolygon } from '../physics/collide'
import { tileIndex } from './tile'

/** The four kinds of rooftop clutter: AC condenser, vent pipe, chimney, TV mast. */
export type RoofPropKind = 'ac' | 'vent' | 'chimney' | 'antenna'

/** One placed rooftop object: local metres, sitting on the roof at `y`. */
export interface RoofPropSpot {
  kind: RoofPropKind
  x: number
  z: number
  y: number
  rot: number
  scale: number
}

export const MAX_ROOF_PROPS = 4000
export const MAX_PER_ROOF = 4
export const MIN_ROOF_AREA = 36

const KINDS: readonly RoofPropKind[] = ['ac', 'vent', 'chimney', 'antenna']
const EDGE_MARGIN = 0.7 // metres kept clear of every roof edge
const MIN_SPACING = 1.4 // metres between two props on the same roof
const MIN_ROOF_SPAN = 2.5 // narrowest bbox axis a roof needs to host anything
const ATTEMPTS_PER_SPOT = 24 // bounded rejection sampling per requested spot
const TAU = Math.PI * 2

/** Deterministic PRNG (mulberry32), so a roof always dresses the same on reload. */
function makeRng(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * Seed hashes the footprint's coordinates only. Roof height is deliberately left
 * out: `y` is just added to every spot, so changing elevation shifts the layout
 * vertically without reshuffling which props a roof gets.
 */
function seedFromFootprint(ring: Vec2[]): number {
  let h = 0x7f4a7c15
  for (const p of ring) {
    h = Math.imul(h ^ Math.round(p.x * 100), 0x9e3779b1)
    h = Math.imul(h ^ Math.round(p.z * 100), 0x85ebca6b)
    h ^= h >>> 13
  }
  return h >>> 0
}

/** Polygon area in m² via the shoelace formula (absolute value; winding-agnostic). */
function polygonArea(ring: Vec2[]): number {
  let sum = 0
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    sum += ring[j].x * ring[i].z - ring[i].x * ring[j].z
  }
  return Math.abs(sum) / 2
}

/** Distance from a point to the nearest polygon edge segment (metres). */
function distToEdges(x: number, z: number, ring: Vec2[]): number {
  let best = Infinity
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[j]
    const b = ring[i]
    const abx = b.x - a.x
    const abz = b.z - a.z
    const len2 = abx * abx + abz * abz || 1
    let t = ((x - a.x) * abx + (z - a.z) * abz) / len2
    t = Math.max(0, Math.min(1, t))
    const dx = x - (a.x + abx * t)
    const dz = z - (a.z + abz * t)
    const d = Math.hypot(dx, dz)
    if (d < best) best = d
  }
  return best
}

/**
 * Pure, deterministic rooftop layout for one building footprint.
 *
 * Skips roofs below MIN_ROOF_AREA or too narrow to hold anything with clearance,
 * budgets 1 prop under 120 m², 2 under 300 m² and 2–4 above, then places them by
 * bounded rejection sampling: inside the polygon, ≥ EDGE_MARGIN from every edge,
 * ≥ MIN_SPACING apart. Deterministic for the same footprint and roof height.
 */
export function roofPropSpots(footprint: Vec2[], roofY: number): RoofPropSpot[] {
  if (footprint.length < 3) return []
  const area = polygonArea(footprint)
  if (area < MIN_ROOF_AREA) return []

  let minX = Infinity
  let maxX = -Infinity
  let minZ = Infinity
  let maxZ = -Infinity
  for (const p of footprint) {
    if (p.x < minX) minX = p.x
    if (p.x > maxX) maxX = p.x
    if (p.z < minZ) minZ = p.z
    if (p.z > maxZ) maxZ = p.z
  }
  const w = maxX - minX
  const d = maxZ - minZ
  if (w < MIN_ROOF_SPAN || d < MIN_ROOF_SPAN) return []

  const rng = makeRng(seedFromFootprint(footprint))
  const budget = Math.min(
    MAX_PER_ROOF,
    area < 120 ? 1 : area < 300 ? 2 : 2 + Math.floor(rng() * (MAX_PER_ROOF - 1)),
  )
  const spots: RoofPropSpot[] = []
  const maxAttempts = budget * ATTEMPTS_PER_SPOT
  for (let attempt = 0; attempt < maxAttempts && spots.length < budget; attempt++) {
    const x = minX + rng() * w
    const z = minZ + rng() * d
    if (!pointInPolygon(x, z, footprint)) continue
    if (distToEdges(x, z, footprint) < EDGE_MARGIN) continue
    let tooClose = false
    for (const s of spots) {
      if (Math.hypot(s.x - x, s.z - z) < MIN_SPACING) {
        tooClose = true
        break
      }
    }
    if (tooClose) continue
    const kind = KINDS[Math.floor(rng() * KINDS.length)]
    const rot = rng() * TAU
    const scale = 0.85 + rng() * 0.3
    spots.push({ kind, x, z, y: roofY, rot, scale })
  }
  return spots
}

// ---------------------------------------------------------------------------
// Shared low-poly models: one merged geometry and one flat-shaded material per
// kind. Every tile's InstancedMesh shares both, so the city costs at most
// 4 kinds × occupied tiles draw calls.
// ---------------------------------------------------------------------------

const boxAt = (w: number, h: number, d: number, y: number, x = 0, z = 0): THREE.BufferGeometry => {
  const g = new THREE.BoxGeometry(w, h, d)
  g.translate(x, y, z)
  return g
}

/** Cylinder whose base sits at `y` and rises by `h`. */
const cylAt = (rTop: number, rBot: number, h: number, y: number, seg = 8): THREE.BufferGeometry => {
  const g = new THREE.CylinderGeometry(rTop, rBot, h, seg)
  g.translate(0, y + h / 2, 0)
  return g
}

/** AC condenser: a grey box with a raised fan grille on top and a side louvre. */
function acGeometry(): THREE.BufferGeometry {
  return mergeGeometries([
    boxAt(1.15, 0.8, 0.85, 0.4), // housing
    cylAt(0.3, 0.3, 0.1, 0.8, 8), // top fan cowl
    boxAt(0.85, 0.5, 0.06, 0.42, 0, 0.44), // side grille
  ])
}

/** Vent pipe: dark base collar, tall pipe and a wide cap. */
function ventGeometry(): THREE.BufferGeometry {
  return mergeGeometries([
    cylAt(0.3, 0.32, 0.14, 0, 8), // base collar
    cylAt(0.2, 0.24, 1.3, 0.14, 8), // pipe
    cylAt(0.36, 0.36, 0.12, 1.44, 8), // cap
  ])
}

/** Brick chimney stack with a concrete cap and one clay pot. */
function chimneyGeometry(): THREE.BufferGeometry {
  return mergeGeometries([
    boxAt(0.65, 1.5, 0.65, 0.75), // stack
    boxAt(0.85, 0.16, 0.85, 1.58), // cap
    cylAt(0.16, 0.18, 0.35, 1.66, 6), // pot
  ])
}

/** Rooftop antenna: a thin mast on a foot plate with three crossbars. */
function antennaGeometry(): THREE.BufferGeometry {
  return mergeGeometries([
    boxAt(0.3, 0.08, 0.3, 0.04), // foot plate
    cylAt(0.045, 0.07, 3.0, 0, 6), // mast
    boxAt(1.0, 0.05, 0.05, 2.3), // lower crossbar
    boxAt(0.7, 0.05, 0.05, 2.62), // middle crossbar
    boxAt(0.45, 0.05, 0.05, 2.9), // top crossbar
  ])
}

const GEOMETRY: Record<RoofPropKind, () => THREE.BufferGeometry> = {
  ac: acGeometry,
  vent: ventGeometry,
  chimney: chimneyGeometry,
  antenna: antennaGeometry,
}

const MATERIAL: Record<RoofPropKind, () => THREE.MeshStandardMaterial> = {
  ac: () => new THREE.MeshStandardMaterial({ color: 0x9aa0a6, flatShading: true, metalness: 0.15, roughness: 0.75 }),
  vent: () => new THREE.MeshStandardMaterial({ color: 0x4e5862, flatShading: true, metalness: 0.2, roughness: 0.7 }),
  chimney: () => new THREE.MeshStandardMaterial({ color: 0x9a5c48, flatShading: true, roughness: 0.9 }),
  antenna: () => new THREE.MeshStandardMaterial({ color: 0x5b626c, flatShading: true, metalness: 0.25, roughness: 0.6 }),
}

/**
 * Build the rooftop clutter for a city's buildings (footprints + roof tops,
 * parallel arrays as `buildBuildings` returns them).
 *
 * Spots are bucketed by kind and 500 m tile (`tileIndex`), one InstancedMesh per
 * occupied kind+tile sharing that kind's merged geometry and material. Global
 * count is capped at MAX_ROOF_PROPS, deterministically (first buildings win).
 * Decorative only — no colliders, and shadows are off to keep the pass cheap.
 */
export function buildRoofClutter(footprints: Vec2[][], tops: number[]): THREE.Group {
  const group = new THREE.Group()
  const n = Math.min(footprints.length, tops.length)
  const buckets = new Map<string, { kind: RoofPropKind; spots: RoofPropSpot[] }>()
  let total = 0
  outer: for (let i = 0; i < n; i++) {
    for (const spot of roofPropSpots(footprints[i], tops[i])) {
      if (total >= MAX_ROOF_PROPS) break outer
      const key = `${spot.kind}|${tileIndex(spot.x, spot.z)}`
      let bucket = buckets.get(key)
      if (!bucket) {
        bucket = { kind: spot.kind, spots: [] }
        buckets.set(key, bucket)
      }
      bucket.spots.push(spot)
      total++
    }
  }
  if (!total) return group

  const geometries = new Map<RoofPropKind, THREE.BufferGeometry>()
  const materials = new Map<RoofPropKind, THREE.MeshStandardMaterial>()
  const geoFor = (kind: RoofPropKind): THREE.BufferGeometry => {
    let g = geometries.get(kind)
    if (!g) {
      g = GEOMETRY[kind]()
      g.computeBoundingSphere()
      geometries.set(kind, g)
    }
    return g
  }
  const matFor = (kind: RoofPropKind): THREE.MeshStandardMaterial => {
    let m = materials.get(kind)
    if (!m) {
      m = MATERIAL[kind]()
      materials.set(kind, m)
    }
    return m
  }

  const up = new THREE.Vector3(0, 1, 0)
  const pos = new THREE.Vector3()
  const quat = new THREE.Quaternion()
  const scl = new THREE.Vector3()
  const mat4 = new THREE.Matrix4()

  for (const { kind, spots } of buckets.values()) {
    const mesh = new THREE.InstancedMesh(geoFor(kind), matFor(kind), spots.length)
    mesh.name = `roof-${kind}`
    for (let i = 0; i < spots.length; i++) {
      const s = spots[i]
      pos.set(s.x, s.y, s.z)
      quat.setFromAxisAngle(up, s.rot)
      scl.setScalar(s.scale)
      mesh.setMatrixAt(i, mat4.compose(pos, quat, scl))
    }
    mesh.instanceMatrix.needsUpdate = true
    mesh.userData.tile = true
    mesh.castShadow = false
    mesh.receiveShadow = false
    mesh.computeBoundingSphere()
    group.add(mesh)
  }
  return group
}
