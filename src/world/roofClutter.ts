import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { BuildingKind, Vec2 } from '../geo/types'
import { pointInPolygon } from '../physics/collide'

/** The seven kinds of rooftop clutter. Brick chimneys belong to houses only. */
export type RoofPropKind = 'ac' | 'vent' | 'chimney' | 'antenna' | 'skylight' | 'beacon' | 'lamp'

/** One placed rooftop object: local metres, sitting on the roof at `y`. */
export interface RoofPropSpot {
  kind: RoofPropKind
  x: number
  z: number
  y: number
  rot: number
  scale: number
}

/** A flat roof handed over by `buildBuildings`, parallel to footprints/tops. */
export interface RoofInfo {
  footprint: Vec2[]
  top: number
  height: number
  kind: BuildingKind
}

/** Handle returned by `buildRoofClutter` — its group, prop count and night hook. */
export interface RoofClutter {
  object: THREE.Group
  setNight(night: number): void
  count: number
}

export const MAX_ROOF_PROPS = 6000
export const MAX_PER_ROOF = 6
export const MIN_ROOF_AREA = 12
/** Base clear strip kept inside every roof edge, before the prop's own radius. */
export const EDGE_INSET = 0.45
/** Roof height from which an office/apartment tower earns an antenna beacon. */
export const BEACON_MIN_HEIGHT = 35
/** Tallest a house may be and still carry a traditional brick chimney. */
export const CHIMNEY_MAX_HEIGHT = 14
/** Emissive intensities at full night. */
export const SKYLIGHT_NIGHT_GLOW = 1.5
export const BEACON_NIGHT_GLOW = 2.2
export const LAMP_NIGHT_GLOW = 2.2

const KINDS: readonly RoofPropKind[] = ['ac', 'vent', 'chimney', 'antenna', 'skylight', 'beacon', 'lamp']
const TAU = Math.PI * 2
const POS_JITTER = 0.06 // metres: small deterministic nudge, never a splat
const ROT_JITTER = 0.08 // radians: small deterministic yaw variation
const MIN_SEPARATION_PAD = 0.35 // metres clear between two prop footprints

/** Approximate footprint radius of each model, for edge clearance and separation. */
const PROP_RADIUS: Record<RoofPropKind, number> = {
  ac: 0.8,
  vent: 0.28,
  chimney: 0.45,
  antenna: 0.5,
  skylight: 0.7,
  beacon: 0.15,
  lamp: 0.25,
}

const LIGHT_KINDS: ReadonlySet<RoofPropKind> = new Set<RoofPropKind>(['skylight', 'lamp', 'beacon'])

export type RoofLayout = 'house' | 'rows' | 'grid' | 'symmetrical'

/** Type-aware profile: which props a roof may carry, how many, and how they line up. */
export interface RoofProfile {
  allowed: RoofPropKind[]
  targetCount: number
  maxCount: number
  layout: RoofLayout
}

/**
 * Choose the research-based rooftop profile for a building class, height and
 * roof area. Pure and deterministic so tests and callers can inspect it.
 */
export function roofProfile(kind: BuildingKind, height: number, area: number): RoofProfile {
  switch (kind) {
    case 'house': {
      const low = height < CHIMNEY_MAX_HEIGHT
      const allowed: RoofPropKind[] = low
        ? ['chimney', 'vent', 'skylight', 'lamp']
        : ['vent', 'skylight', 'lamp']
      const targetCount = area < 30 ? 1 : area < 100 ? 2 : 3
      return { allowed, targetCount, maxCount: 3, layout: 'house' }
    }
    case 'apartments': {
      if (height < 10) {
        return {
          allowed: ['vent', 'skylight', 'ac', 'lamp'],
          targetCount: area < 90 ? 2 : 3,
          maxCount: 3,
          layout: 'rows',
        }
      }
      if (height < 30) {
        return {
          allowed: ['vent', 'skylight', 'ac', 'lamp'],
          targetCount: area < 80 ? 2 : area < 180 ? 3 : area < 400 ? 4 : 5,
          maxCount: 5,
          layout: 'rows',
        }
      }
      return {
        allowed: ['vent', 'skylight', 'ac', 'lamp', 'antenna', 'beacon'],
        targetCount: 6,
        maxCount: 6,
        layout: 'rows',
      }
    }
    case 'retail':
      return {
        allowed: ['ac', 'skylight', 'vent', 'lamp'],
        targetCount: area < 80 ? 2 : area < 350 ? 3 : area < 1000 ? 4 : area < 3000 ? 5 : 6,
        maxCount: 6,
        layout: 'rows',
      }
    case 'office': {
      const tall = height >= BEACON_MIN_HEIGHT
      const allowed: RoofPropKind[] = tall
        ? ['ac', 'vent', 'antenna', 'beacon', 'skylight', 'lamp']
        : ['ac', 'vent', 'antenna', 'skylight', 'lamp']
      const targetCount = tall
        ? 6
        : area < 100
          ? 2
          : area < 450
            ? 3
            : area < 1500
              ? 4
              : 5
      return { allowed, targetCount, maxCount: tall ? 6 : 5, layout: 'grid' }
    }
    case 'industrial':
      return {
        allowed: ['skylight', 'vent', 'lamp'],
        targetCount: area < 80 ? 2 : area < 300 ? 3 : area < 900 ? 4 : area < 2000 ? 5 : 6,
        maxCount: 6,
        layout: 'rows',
      }
    case 'civic':
      return {
        allowed: ['vent', 'skylight', 'ac', 'lamp'],
        targetCount: area < 60 ? 1 : area < 220 ? 2 : area < 700 ? 3 : 4,
        maxCount: 4,
        layout: 'symmetrical',
      }
  }
}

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

/** Seed hashes the footprint's coordinates and roof top: stable across reloads. */
function seedFromRoof(roof: RoofInfo): number {
  let h = 0x7f4a7c15
  for (const p of roof.footprint) {
    h = Math.imul(h ^ Math.round(p.x * 100), 0x9e3779b1)
    h = Math.imul(h ^ Math.round(p.z * 100), 0x85ebca6b)
    h ^= h >>> 13
  }
  h = Math.imul(h ^ Math.round(roof.top * 100), 0xc2b2ae35)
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

/** Signed area and centroid of a simple polygon. */
function polygonCentroid(ring: Vec2[]): Vec2 {
  let cross = 0
  let cx = 0
  let cz = 0
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[j]
    const b = ring[i]
    const c = a.x * b.z - b.x * a.z
    cross += c
    cx += (a.x + b.x) * c
    cz += (a.z + b.z) * c
  }
  if (Math.abs(cross) < 1e-9) {
    let sx = 0
    let sz = 0
    for (const p of ring) {
      sx += p.x
      sz += p.z
    }
    return { x: sx / ring.length, z: sz / ring.length }
  }
  return { x: cx / (3 * cross), z: cz / (3 * cross) }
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

/** Oriented local frame built from the footprint's longest edge. */
interface Frame {
  ux: number
  uz: number
  vx: number
  vz: number
  ox: number
  oz: number
  halfU: number
  halfV: number
  /** Building long-axis yaw in [0, π). */
  angle: number
  point(a: number, b: number): Vec2
}

function makeFrame(ring: Vec2[]): Frame {
  let bestLen2 = -1
  let ux = 1
  let uz = 0
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]
    const b = ring[(i + 1) % ring.length]
    const dx = b.x - a.x
    const dz = b.z - a.z
    const len2 = dx * dx + dz * dz
    if (len2 > bestLen2) {
      bestLen2 = len2
      ux = dx
      uz = dz
    }
  }
  const len = Math.sqrt(bestLen2) || 1
  ux /= len
  uz /= len
  // Canonical direction so ring winding can't flip the layout.
  if (ux < -1e-9 || (Math.abs(ux) <= 1e-9 && uz < 0)) {
    ux = -ux
    uz = -uz
  }
  const vx = -uz
  const vz = ux

  let uMin = Infinity
  let uMax = -Infinity
  let vMin = Infinity
  let vMax = -Infinity
  for (const p of ring) {
    const a = p.x * ux + p.z * uz
    const b = p.x * vx + p.z * vz
    if (a < uMin) uMin = a
    if (a > uMax) uMax = a
    if (b < vMin) vMin = b
    if (b > vMax) vMax = b
  }
  const centreU = (uMin + uMax) / 2
  const centreV = (vMin + vMax) / 2
  const ox = ux * centreU + vx * centreV
  const oz = uz * centreU + vz * centreV

  let angle = Math.atan2(-uz, ux)
  angle = ((angle % TAU) + TAU) % TAU
  if (angle >= Math.PI) angle -= Math.PI

  return {
    ux,
    uz,
    vx,
    vz,
    ox,
    oz,
    halfU: (uMax - uMin) / 2,
    halfV: (vMax - vMin) / 2,
    angle,
    point: (a, b) => ({ x: ox + ux * a + vx * b, z: oz + uz * a + vz * b }),
  }
}

interface LocalPoint {
  a: number
  b: number
}

/**
 * Structured local slots in the oriented frame. Capped to a small grid around
 * the centre so layout work is bounded no matter how huge the footprint is.
 */
function gridCandidates(
  frame: Frame,
  stepU: number,
  stepV: number,
  order: 'rows' | 'radial',
): LocalPoint[] {
  const maxI = Math.min(8, Math.ceil(frame.halfU / stepU) + 1)
  const maxJ = Math.min(8, Math.ceil(frame.halfV / stepV) + 1)
  const pts: LocalPoint[] = []
  for (let i = -maxI; i <= maxI; i++) {
    for (let j = -maxJ; j <= maxJ; j++) {
      pts.push({ a: i * stepU, b: j * stepV })
    }
  }
  if (order === 'radial') {
    pts.sort(
      (p, q) =>
        p.a * p.a + p.b * p.b - (q.a * q.a + q.b * q.b) ||
        Math.abs(p.b) - Math.abs(q.b) ||
        Math.abs(p.a) - Math.abs(q.a) ||
        p.b - q.b ||
        p.a - q.a,
    )
  } else {
    pts.sort(
      (p, q) =>
        Math.abs(p.b) - Math.abs(q.b) ||
        Math.abs(p.a) - Math.abs(q.a) ||
        p.b - q.b ||
        p.a - q.a,
    )
  }
  return pts
}

/** AC/RTU service-row slots: centred columns along the long axis, near one long edge first. */
function serviceRowCandidates(frame: Frame, kind: RoofPropKind, side: number, step: number): LocalPoint[] {
  const margin = EDGE_INSET + PROP_RADIUS[kind] + POS_JITTER
  const serviceB = Math.max(0, frame.halfV - margin - 0.25)
  const rows: number[] = []
  const pushRow = (b: number): void => {
    if (!rows.some((r) => Math.abs(r - b) < 0.05)) rows.push(b)
  }
  if (serviceB > 0.4) pushRow(side * serviceB)
  pushRow(0)
  if (serviceB > 0.4) {
    pushRow(-side * serviceB)
    pushRow(side * serviceB * 0.5)
    pushRow(-side * serviceB * 0.5)
  }
  const maxJ = Math.min(8, Math.ceil(frame.halfV / step) + 1)
  for (let k = 1; k <= maxJ; k++) {
    pushRow(k * step)
    pushRow(-k * step)
  }
  const maxI = Math.min(8, Math.ceil(frame.halfU / step) + 1)
  const cols: number[] = [0]
  for (let k = 1; k <= maxI; k++) cols.push(-k * step, k * step)
  const pts: LocalPoint[] = []
  for (const b of rows) {
    for (const a of cols) pts.push({ a, b })
  }
  return pts
}

/**
 * The single shared slot step for a civic roof: all kinds use the same pitch so
 * every mirrored pair lines up on one grid, symmetric about the roof centre.
 */
const CIVIC_STEP = 2.8

/**
 * Symmetrical civic slots: mirrored pairs `(±k·step, 0)` in order, centre only
 * at the head for a single prop, after the first pair for an odd count, and as
 * a last resort for an even count; extra symmetric rows follow for tight shapes.
 */
function symmetricalCandidates(frame: Frame, count: number, step: number): LocalPoint[] {
  const maxI = Math.min(8, Math.ceil(frame.halfU / step) + 1)
  const maxJ = Math.min(8, Math.ceil(frame.halfV / step) + 1)
  const pts: LocalPoint[] = []
  const addPair = (k: number, b = 0): void => {
    pts.push({ a: k * step, b }, { a: -k * step, b })
  }
  if (count <= 1) {
    pts.push({ a: 0, b: 0 })
    for (let k = 1; k <= maxI; k++) addPair(k)
  } else {
    const odd = count % 2 === 1
    for (let k = 1; k <= maxI; k++) {
      addPair(k)
      if (odd && k === 1) pts.push({ a: 0, b: 0 })
    }
    if (!odd) pts.push({ a: 0, b: 0 }) // last resort; keep pairs first
  }
  // Symmetric off-centre rows only if the centre row cannot hold enough slots.
  for (let j = 1; j <= maxJ; j++) {
    for (let k = 1; k <= maxI; k++) {
      pts.push(
        { a: k * step, b: j * step },
        { a: -k * step, b: j * step },
        { a: k * step, b: -j * step },
        { a: -k * step, b: -j * step },
      )
    }
  }
  return pts
}

function candidatesFor(
  prop: RoofPropKind,
  roofKind: BuildingKind,
  frame: Frame,
  side: number,
  layout: RoofLayout,
  slotCount: number,
): LocalPoint[] {
  if (layout === 'symmetrical') {
    return symmetricalCandidates(frame, slotCount, CIVIC_STEP)
  }
  switch (prop) {
    case 'ac':
      if (roofKind === 'retail' || roofKind === 'apartments' || roofKind === 'office') {
        return serviceRowCandidates(frame, 'ac', side, 1.9)
      }
      return gridCandidates(frame, 2.4, 2.4, 'rows')
    case 'vent':
      return gridCandidates(frame, 2.4, 2.4, 'rows')
    case 'lamp':
      return gridCandidates(frame, 2.4, 2.4, 'rows')
    case 'chimney':
      return gridCandidates(frame, 2.4, 2.4, 'radial')
    case 'antenna':
      return gridCandidates(frame, 2.4, 2.4, 'radial')
    case 'skylight':
      return serviceRowCandidates(frame, 'skylight', side, 2.2)
    case 'beacon':
      return []
  }
}

function pickVariant<T>(variants: readonly T[], rng: () => number): T {
  const i = Math.min(variants.length - 1, Math.floor(rng() * variants.length))
  return variants[i]
}

/** The deterministic, seeded kind sequence a roof's profile asks for. */
function planFor(roof: RoofInfo, profile: RoofProfile, rng: () => number): RoofPropKind[] {
  const target = Math.min(profile.targetCount, MAX_PER_ROOF)
  const kind = roof.kind
  if (kind === 'house') {
    if (roof.height < CHIMNEY_MAX_HEIGHT) {
      if (target >= 3) {
        return pickVariant<RoofPropKind[]>(
          [
            ['skylight', 'chimney', 'vent'],
            ['skylight', 'chimney', 'lamp'],
            ['lamp', 'chimney', 'vent'],
          ],
          rng,
        )
      }
      if (target === 2) {
        return pickVariant<RoofPropKind[]>(
          [
            ['skylight', 'chimney'],
            ['lamp', 'chimney'],
            ['skylight', 'lamp'],
          ],
          rng,
        )
      }
      return [rng() < 0.5 ? 'skylight' : 'lamp']
    }
    if (target >= 3) {
      return pickVariant<RoofPropKind[]>(
        [
          ['skylight', 'vent', 'lamp'],
          ['lamp', 'vent', 'skylight'],
          ['skylight', 'vent', 'vent'],
        ],
        rng,
      )
    }
    if (target === 2) {
      return pickVariant<RoofPropKind[]>(
        [
          ['skylight', 'vent'],
          ['lamp', 'vent'],
          ['skylight', 'lamp'],
        ],
        rng,
      )
    }
    return [rng() < 0.5 ? 'skylight' : 'lamp']
  }
  if (kind === 'apartments') {
    if (roof.height < 10) {
      if (target >= 3) {
        return pickVariant<RoofPropKind[]>(
          [
            ['lamp', 'skylight', 'vent'],
            ['skylight', 'ac', 'vent'],
            ['lamp', 'ac', 'vent'],
            ['skylight', 'vent', 'lamp'],
          ],
          rng,
        )
      }
      return pickVariant<RoofPropKind[]>(
        [
          ['skylight', 'vent'],
          ['skylight', 'ac'],
          ['lamp', 'skylight'],
        ],
        rng,
      )
    }
    if (roof.height < 30) {
      if (target >= 5) {
        return pickVariant<RoofPropKind[]>(
          [
            ['skylight', 'ac', 'ac', 'vent', 'lamp'],
            ['lamp', 'ac', 'ac', 'vent', 'skylight'],
            ['lamp', 'ac', 'ac', 'ac', 'vent'],
          ],
          rng,
        )
      }
      if (target === 4) {
        return pickVariant<RoofPropKind[]>(
          [
            ['skylight', 'ac', 'ac', 'vent'],
            ['lamp', 'ac', 'ac', 'vent'],
            ['skylight', 'ac', 'ac', 'lamp'],
            ['lamp', 'ac', 'ac', 'skylight'],
          ],
          rng,
        )
      }
      if (target === 3) {
        return pickVariant<RoofPropKind[]>(
          [
            ['skylight', 'ac', 'vent'],
            ['lamp', 'ac', 'vent'],
            ['skylight', 'vent', 'lamp'],
            ['skylight', 'ac', 'lamp'],
          ],
          rng,
        )
      }
      return pickVariant<RoofPropKind[]>(
        [
          ['skylight', 'ac'],
          ['lamp', 'vent'],
          ['skylight', 'vent'],
          ['skylight', 'lamp'],
        ],
        rng,
      )
    }
    if (roof.height >= BEACON_MIN_HEIGHT) {
      return pickVariant<RoofPropKind[]>(
        [
          ['skylight', 'antenna', 'beacon', 'ac', 'ac', 'vent'],
          ['lamp', 'antenna', 'beacon', 'ac', 'ac', 'vent'],
        ],
        rng,
      )
    }
    return pickVariant<RoofPropKind[]>(
      [
        ['skylight', 'antenna', 'ac', 'ac', 'vent', 'lamp'],
        ['lamp', 'antenna', 'ac', 'ac', 'vent', 'skylight'],
      ],
      rng,
    )
  }
  if (kind === 'retail') {
    if (target >= 6) {
      return pickVariant<RoofPropKind[]>(
        [
          ['skylight', 'skylight', 'skylight', 'vent', 'vent', 'lamp'],
          ['lamp', 'ac', 'ac', 'ac', 'skylight', 'vent'],
          ['skylight', 'ac', 'ac', 'ac', 'vent', 'lamp'],
        ],
        rng,
      )
    }
    if (target === 5) {
      return pickVariant<RoofPropKind[]>(
        [
          ['skylight', 'skylight', 'skylight', 'vent', 'lamp'],
          ['lamp', 'ac', 'ac', 'ac', 'skylight'],
          ['skylight', 'ac', 'ac', 'ac', 'vent'],
        ],
        rng,
      )
    }
    if (target === 4) {
      return pickVariant<RoofPropKind[]>(
        [
          ['skylight', 'ac', 'ac', 'vent'],
          ['lamp', 'ac', 'ac', 'skylight'],
          ['skylight', 'ac', 'ac', 'lamp'],
        ],
        rng,
      )
    }
    if (target === 3) {
      return pickVariant<RoofPropKind[]>(
        [
          ['skylight', 'ac', 'ac'],
          ['lamp', 'ac', 'skylight'],
          ['skylight', 'ac', 'vent'],
        ],
        rng,
      )
    }
    return pickVariant<RoofPropKind[]>(
      [
        ['skylight', 'ac'],
        ['lamp', 'ac'],
        ['skylight', 'vent'],
      ],
      rng,
    )
  }
  if (kind === 'office') {
    if (roof.height >= BEACON_MIN_HEIGHT) {
      return pickVariant<RoofPropKind[]>(
        [
          ['skylight', 'antenna', 'beacon', 'ac', 'ac', 'vent'],
          ['lamp', 'skylight', 'antenna', 'beacon', 'ac', 'ac'],
        ],
        rng,
      )
    }
    if (target >= 5) {
      return pickVariant<RoofPropKind[]>(
        [
          ['skylight', 'ac', 'ac', 'ac', 'vent'],
          ['lamp', 'ac', 'ac', 'ac', 'vent'],
        ],
        rng,
      )
    }
    if (target === 4) {
      return pickVariant<RoofPropKind[]>(
        [
          ['skylight', 'ac', 'ac', 'vent'],
          ['lamp', 'ac', 'ac', 'vent'],
          ['skylight', 'ac', 'ac', 'lamp'],
        ],
        rng,
      )
    }
    if (target === 3) {
      return pickVariant<RoofPropKind[]>(
        [
          ['skylight', 'ac', 'ac'],
          ['lamp', 'ac', 'vent'],
          ['skylight', 'ac', 'vent'],
        ],
        rng,
      )
    }
    return pickVariant<RoofPropKind[]>(
      [
        ['skylight', 'ac'],
        ['lamp', 'ac'],
        ['skylight', 'vent'],
      ],
      rng,
    )
  }
  if (kind === 'industrial') {
    if (target >= 6) {
      return pickVariant<RoofPropKind[]>(
        [
          ['skylight', 'skylight', 'skylight', 'vent', 'vent', 'lamp'],
          ['skylight', 'vent', 'skylight', 'vent', 'skylight', 'lamp'],
        ],
        rng,
      )
    }
    if (target === 5) {
      return pickVariant<RoofPropKind[]>(
        [
          ['skylight', 'skylight', 'skylight', 'vent', 'lamp'],
          ['skylight', 'skylight', 'vent', 'vent', 'lamp'],
        ],
        rng,
      )
    }
    if (target === 4) {
      return pickVariant<RoofPropKind[]>(
        [
          ['skylight', 'skylight', 'vent', 'lamp'],
          ['skylight', 'skylight', 'vent', 'vent'],
        ],
        rng,
      )
    }
    if (target === 3) {
      return pickVariant<RoofPropKind[]>(
        [
          ['skylight', 'skylight', 'vent'],
          ['skylight', 'vent', 'lamp'],
        ],
        rng,
      )
    }
    return pickVariant<RoofPropKind[]>(
      [
        ['skylight', 'vent'],
        ['lamp', 'vent'],
      ],
      rng,
    )
  }
  // civic: sparse, symmetrical mirrored pairs about the roof centre, with at
  // least one glowing skylight (centre for odd counts, pair for even).
  if (target >= 4) return ['vent', 'vent', 'skylight', 'skylight']
  if (target === 3) return ['vent', 'vent', 'skylight']
  if (target === 2) return ['skylight', 'skylight']
  return ['skylight']
}

function tooClose(x: number, z: number, kind: RoofPropKind, placed: RoofPropSpot[]): boolean {
  const r = PROP_RADIUS[kind]
  for (const s of placed) {
    if (s.kind === 'beacon') continue // sits on the antenna tip, same spot by design
    const min = r + PROP_RADIUS[s.kind] + MIN_SEPARATION_PAD
    if (Math.hypot(s.x - x, s.z - z) < min) return true
  }
  return false
}

/**
 * Best strictly-interior point, preferring the point farthest from every edge.
 * Scans the whole oriented frame bbox, so a rotated or concave footprint whose
 * bbox centre (or even centroid) lies outside still gets a reasonable interior
 * spot. `accept` lets a caller demand clearance from already-placed props.
 */
function findInteriorPoint(
  ring: Vec2[],
  frame: Frame,
  accept?: (x: number, z: number) => boolean,
): { x: number; z: number; dist: number } | null {
  let best: { x: number; z: number; dist: number } | null = null
  const consider = (x: number, z: number): void => {
    if (!pointInPolygon(x, z, ring)) return
    if (accept && !accept(x, z)) return
    const d = distToEdges(x, z, ring)
    if (!best || d > best.dist) best = { x, z, dist: d }
  }
  const c = polygonCentroid(ring)
  consider(c.x, c.z)
  const centre = frame.point(0, 0)
  consider(centre.x, centre.z)
  const N = 16
  for (let i = 0; i <= N; i++) {
    const a = -frame.halfU + (2 * frame.halfU * i) / N
    for (let j = 0; j <= N; j++) {
      const b = -frame.halfV + (2 * frame.halfV * j) / N
      const p = frame.point(a, b)
      consider(p.x, p.z)
    }
  }
  return best
}

function normalizeAngle(a: number): number {
  let r = a % TAU
  if (r < 0) r += TAU
  return r
}

/**
 * Pure, deterministic, type-aware rooftop layout for one building.
 *
 * The frame is aligned to the footprint's longest edge; a regular slot grid is
 * filtered to points inside the polygon with `EDGE_INSET + prop radius` clear of
 * every edge, then each profile kind takes the next free slot so units line up
 * in rows/columns rather than scattering. Every roof of at least MIN_ROOF_AREA
 * gets at least one prop AND at least one night-lit prop (skylight, lamp or
 * beacon): the plan leads with a light kind, and if the structured plan cannot
 * place any light (sliver/concave roof), a lamp — or skylight when there is
 * room — is dropped at the best interior point.
 */
export function roofPropSpots(roof: RoofInfo): RoofPropSpot[] {
  const ring = roof.footprint
  if (ring.length < 3) return []
  const area = polygonArea(ring)
  if (area < MIN_ROOF_AREA) return []

  const rng = makeRng(seedFromRoof(roof))
  const profile = roofProfile(roof.kind, roof.height, area)
  const frame = makeFrame(ring)
  const plan = planFor(roof, profile, rng)
  const side = rng() < 0.5 ? 1 : -1
  const spots: RoofPropSpot[] = []
  let antennaSpot: RoofPropSpot | null = null

  for (const propKind of plan) {
    if (spots.length >= MAX_PER_ROOF) break
    if (propKind === 'beacon') {
      if (antennaSpot) spots.push({ ...antennaSpot, kind: 'beacon' })
      continue
    }
    const margin = EDGE_INSET + PROP_RADIUS[propKind] + POS_JITTER
    const candidates = candidatesFor(propKind, roof.kind, frame, side, profile.layout, plan.length)
    let placed: RoofPropSpot | null = null
    for (const c of candidates) {
      const base = frame.point(c.a, c.b)
      if (!pointInPolygon(base.x, base.z, ring)) continue
      if (distToEdges(base.x, base.z, ring) < margin) continue
      if (tooClose(base.x, base.z, propKind, spots)) continue

      // Civic keeps exact mirror symmetry: no positional nudge on the shared
      // symmetric slot grid (rot/scale still vary). Other layouts allow a tiny
      // deterministic nudge, but it must still clear edge inset AND separation.
      const jitter = profile.layout === 'symmetrical' ? 0 : POS_JITTER
      const da = (rng() * 2 - 1) * jitter
      const db = (rng() * 2 - 1) * jitter
      const nudged = frame.point(c.a + da, c.b + db)
      const nudgeOk =
        pointInPolygon(nudged.x, nudged.z, ring) &&
        distToEdges(nudged.x, nudged.z, ring) >= EDGE_INSET + PROP_RADIUS[propKind] &&
        !tooClose(nudged.x, nudged.z, propKind, spots)
      const final = nudgeOk ? nudged : base
      const rot = normalizeAngle(frame.angle + rng() * ROT_JITTER)
      const scale = 0.9 + rng() * 0.2
      placed = { kind: propKind, x: final.x, z: final.z, y: roof.top, rot, scale }
      break
    }
    if (placed) {
      spots.push(placed)
      if (propKind === 'antenna') antennaSpot = placed
    }
  }

  // Guarantee a night-lit prop on every eligible roof: fallback is a small
  // service lamp (or a skylight when there is room), never just a vent stick.
  if (!spots.some((s) => LIGHT_KINDS.has(s.kind))) {
    const fallback = (): RoofPropSpot | null => {
      if (spots.length >= MAX_PER_ROOF) return null
      const accept = spots.length
        ? (x: number, z: number): boolean => !tooClose(x, z, 'lamp', spots)
        : undefined
      const p = findInteriorPoint(ring, frame, accept)
      if (!p || p.dist <= 1e-4) return null
      const room = p.dist >= EDGE_INSET + PROP_RADIUS.skylight
      // Prefer a skylight on an otherwise-empty roof when it fits; when other
      // props are already down, a small lamp is the safe fallback.
      const kind: RoofPropKind = room && spots.length === 0 ? 'skylight' : 'lamp'
      const scale =
        kind === 'lamp' ? Math.min(0.95, Math.max(0.35, p.dist / PROP_RADIUS.lamp)) : 0.95
      return {
        kind,
        x: p.x,
        z: p.z,
        y: roof.top,
        rot: normalizeAngle(frame.angle),
        scale,
      }
    }
    const fb = fallback()
    if (fb) {
      spots.push(fb)
    } else if (spots.length > 0) {
      // Full roof with no light: convert the last plain prop into a lamp in
      // place (smaller footprint, so edge inset and separation stay valid).
      for (let i = spots.length - 1; i >= 0; i--) {
        if (spots[i].kind !== 'antenna' && spots[i].kind !== 'beacon') {
          spots[i] = { ...spots[i], kind: 'lamp', scale: Math.min(spots[i].scale, 0.95) }
          break
        }
      }
    }
  }

  return spots
}

// ---------------------------------------------------------------------------
// Shared low-poly models and cool-palette materials: one geometry + one material
// per kind, rendered as one global InstancedMesh per kind (≤ 7 draw calls).
// ---------------------------------------------------------------------------

const MATERIAL_COLOR: Record<RoofPropKind, number> = {
  ac: 0xd5d9dc, // bright galvanized light grey, stands out on grey roofs
  vent: 0x9aa1a6, // medium steel
  chimney: 0x9a6b55, // brick / terracotta — houses only
  antenna: 0x4f565c, // dark metal
  skylight: 0x8fb6c9, // cool blue glass
  beacon: 0xd7d9d6, // off-white housing with red emissive lens
  lamp: 0xe6dcc8, // pale warm service-light housing
}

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

/** Packaged AC / RTU: chunky housing box + raised top fan cowl (24 tris). */
function acGeometry(): THREE.BufferGeometry {
  return mergeGeometries([boxAt(1.5, 0.8, 1.05, 0.4), boxAt(0.6, 0.12, 0.6, 0.86)])
}

/** Vent pipe / steel exhaust stack: tapered 6-sided cylinder (24 tris). */
function ventGeometry(): THREE.BufferGeometry {
  return cylAt(0.16, 0.21, 1.1, 0, 6)
}

/** Brick chimney stack with a concrete cap (24 tris); houses only. */
function chimneyGeometry(): THREE.BufferGeometry {
  return mergeGeometries([boxAt(0.65, 1.5, 0.65, 0.75), boxAt(0.85, 0.16, 0.85, 1.58)])
}

/** Comms antenna: slim mast + one crossbar, 3 m tall to the tip (24 tris). */
function antennaGeometry(): THREE.BufferGeometry {
  return mergeGeometries([boxAt(0.08, 3.0, 0.08, 1.5), boxAt(0.9, 0.06, 0.06, 2.25)])
}

/** Low-poly flat skylight glass pane in a shallow kerb (12 tris). */
function skylightGeometry(): THREE.BufferGeometry {
  return boxAt(1.25, 0.16, 1.0, 0.08)
}

/** Aviation beacon lamp seated at the 3 m antenna tip (12 tris). */
function beaconGeometry(): THREE.BufferGeometry {
  return boxAt(0.24, 0.24, 0.24, 3.12)
}

/** Rooftop service light: slim 4-sided post + glowing warm head box (~20 tris). */
function lampGeometry(): THREE.BufferGeometry {
  const post = new THREE.CylinderGeometry(0.035, 0.05, 0.7, 4, 1, true)
  post.translate(0, 0.35, 0)
  return mergeGeometries([post, boxAt(0.32, 0.14, 0.32, 0.77)])
}

const GEOMETRY: Record<RoofPropKind, () => THREE.BufferGeometry> = {
  ac: acGeometry,
  vent: ventGeometry,
  chimney: chimneyGeometry,
  antenna: antennaGeometry,
  skylight: skylightGeometry,
  beacon: beaconGeometry,
  lamp: lampGeometry,
}

function makeMaterial(kind: RoofPropKind): THREE.MeshStandardMaterial {
  const base = {
    color: MATERIAL_COLOR[kind],
    flatShading: true,
    roughness: 0.75,
    metalness: 0.2,
    emissiveIntensity: 0,
  }
  switch (kind) {
    case 'ac':
      return new THREE.MeshStandardMaterial({ ...base, metalness: 0.15, roughness: 0.6 })
    case 'vent':
      return new THREE.MeshStandardMaterial({ ...base, metalness: 0.3, roughness: 0.65 })
    case 'chimney':
      return new THREE.MeshStandardMaterial({ ...base, metalness: 0, roughness: 0.9 })
    case 'antenna':
      return new THREE.MeshStandardMaterial({ ...base, metalness: 0.35, roughness: 0.55 })
    case 'skylight':
      return new THREE.MeshStandardMaterial({
        ...base,
        metalness: 0.1,
        roughness: 0.25,
        emissive: 0xffd89a,
        emissiveIntensity: 0,
      })
    case 'beacon':
      return new THREE.MeshStandardMaterial({
        ...base,
        roughness: 0.5,
        emissive: 0xff3322,
        emissiveIntensity: 0,
      })
    case 'lamp':
      return new THREE.MeshStandardMaterial({
        ...base,
        metalness: 0.05,
        roughness: 0.45,
        emissive: 0xffcf80,
        emissiveIntensity: 0,
      })
  }
}

/**
 * Build the rooftop clutter for a city's roofs.
 *
 * Spots are capped at MAX_ROOF_PROPS deterministically — every roof keeps its
 * first prop (a night-lit kind, since each plan leads with one) before any roof
 * gets extras — then bucketed by kind into ONE global InstancedMesh per kind
 * (≤ 7 draw calls per city, never tile-tagged, so the tile culler leaves these
 * city-wide meshes alone). Decorative only: no colliders and no shadows. The
 * returned handle exposes `setNight` to glow skylights and lamps warm and
 * beacons red after dusk.
 */
export function buildRoofClutter(roofs: RoofInfo[]): RoofClutter {
  const group = new THREE.Group()
  const perRoof = roofs.map((r) => roofPropSpots(r))
  let uncapped = 0
  for (const spots of perRoof) uncapped += spots.length
  if (!uncapped) {
    return { object: group, setNight: () => undefined, count: 0 }
  }

  const picked: RoofPropSpot[][] = perRoof.map(() => [])
  if (uncapped <= MAX_ROOF_PROPS) {
    for (let i = 0; i < perRoof.length; i++) picked[i] = perRoof[i]
  } else {
    let count = 0
    // Pass 1: at least one prop per roof first.
    for (let i = 0; i < perRoof.length && count < MAX_ROOF_PROPS; i++) {
      if (perRoof[i].length) {
        picked[i].push(perRoof[i][0])
        count++
      }
    }
    // Pass 2: extras in order until the cap is reached.
    for (let i = 0; i < perRoof.length && count < MAX_ROOF_PROPS; i++) {
      for (let k = 1; k < perRoof[i].length && count < MAX_ROOF_PROPS; k++) {
        const s = perRoof[i][k]
        if (s.kind === 'beacon') {
          const hasAntenna = picked[i].some(
            (p) => p.kind === 'antenna' && p.x === s.x && p.z === s.z,
          )
          if (!hasAntenna) continue
        }
        picked[i].push(s)
        count++
      }
    }
  }

  const byKind = new Map<RoofPropKind, RoofPropSpot[]>()
  let total = 0
  for (const spots of picked) {
    for (const s of spots) {
      let list = byKind.get(s.kind)
      if (!list) {
        list = []
        byKind.set(s.kind, list)
      }
      list.push(s)
      total++
    }
  }

  const geometries = new Map<RoofPropKind, THREE.BufferGeometry>()
  const materials = new Map<RoofPropKind, THREE.MeshStandardMaterial>()
  const up = new THREE.Vector3(0, 1, 0)
  const pos = new THREE.Vector3()
  const quat = new THREE.Quaternion()
  const scl = new THREE.Vector3()
  const mat4 = new THREE.Matrix4()

  for (const kind of KINDS) {
    const spots = byKind.get(kind)
    if (!spots || !spots.length) continue
    const geo = GEOMETRY[kind]()
    geo.computeBoundingSphere()
    geometries.set(kind, geo)
    const mat = makeMaterial(kind)
    materials.set(kind, mat)
    const mesh = new THREE.InstancedMesh(geo, mat, spots.length)
    mesh.name = `roof-${kind}`
    for (let i = 0; i < spots.length; i++) {
      const s = spots[i]
      pos.set(s.x, s.y, s.z)
      quat.setFromAxisAngle(up, s.rot)
      scl.setScalar(s.scale)
      mesh.setMatrixAt(i, mat4.compose(pos, quat, scl))
    }
    mesh.instanceMatrix.needsUpdate = true
    mesh.castShadow = false
    mesh.receiveShadow = false
    mesh.computeBoundingSphere()
    group.add(mesh)
  }

  const skylightMat = materials.get('skylight') ?? null
  const beaconMat = materials.get('beacon') ?? null
  const lampMat = materials.get('lamp') ?? null
  const setNight = (night: number): void => {
    const n = Math.max(0, Math.min(1, Number.isFinite(night) ? night : 0))
    if (skylightMat) skylightMat.emissiveIntensity = n * SKYLIGHT_NIGHT_GLOW
    if (beaconMat) beaconMat.emissiveIntensity = n * BEACON_NIGHT_GLOW
    if (lampMat) lampMat.emissiveIntensity = n * LAMP_NIGHT_GLOW
  }

  return { object: group, setNight, count: total }
}
