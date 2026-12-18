import * as THREE from 'three'
import type { Railway, Road, RoadKind, Vec2 } from '../geo/types'
import { densify } from './polyline'
import { tileBucket } from './tile'
import type { ElevationProvider } from '../terrain/provider'

const WIDTHS: Record<RoadKind, number> = {
  motorway: 12, primary: 9, secondary: 7, residential: 5, service: 3.5, path: 2, other: 4,
}
/**
 * How far the tarmac ribbon is lifted above the terrain the provider reports, to
 * avoid z-fighting with the ground. Exported so road dressing (markings) can lay
 * itself a hair above the ROAD rather than a fixed height above the bare terrain
 * — a deck reports its own top and is NOT lifted, so paint that blindly added
 * this offset floated that far above the bridge.
 */
export const ROAD_Y_OFFSET = 0.15
/**
 * A ribbon vertex at least this often, in metres.
 *
 * The ribbon takes its height at its vertices and stretches flat between them.
 * OSM's are as sparse as it can manage — 28% of Monaco's road segments are
 * longer than the terrain grid's own cell, the longest 160m — so without this
 * the road is a chord over the ground and the car, which follows the ground,
 * ends up under its own road.
 */
const RIBBON_STEP = 5
const MITER_LIMIT = 4 // cap the joint stretch so sharp turns don't spike

export function roadWidth(kind: RoadKind): number {
  return WIDTHS[kind]
}

export interface RibbonSide {
  left: Vec2
  right: Vec2
}

/**
 * Left/right edge points for each vertex of a polyline, mitered at joints so
 * consecutive segments share their joint vertices — no gaps/overlaps at turns.
 * Endpoints use the plain segment normal; interior vertices use the averaged
 * normal scaled by 1/cos(half-angle), clamped by MITER_LIMIT for sharp turns.
 */
export function offsetsForPolyline(points: Vec2[], hw: number): RibbonSide[] {
  if (points.length < 2) return []
  const seg: Vec2[] = [] // per-segment unit normal (left of travel)
  for (let i = 0; i < points.length - 1; i++) {
    const dx = points[i + 1].x - points[i].x
    const dz = points[i + 1].z - points[i].z
    const len = Math.hypot(dx, dz) || 1
    seg.push({ x: -dz / len, z: dx / len })
  }

  const out: RibbonSide[] = []
  for (let j = 0; j < points.length; j++) {
    let mx: number, mz: number, scale: number
    if (j === 0) {
      ;({ x: mx, z: mz } = seg[0])
      scale = 1
    } else if (j === points.length - 1) {
      ;({ x: mx, z: mz } = seg[seg.length - 1])
      scale = 1
    } else {
      const a = seg[j - 1]
      const b = seg[j]
      const sx = a.x + b.x
      const sz = a.z + b.z
      const slen = Math.hypot(sx, sz)
      if (slen < 1e-4) {
        // ~180° reversal: fall back to the outgoing segment normal
        ;({ x: mx, z: mz } = b)
        scale = 1
      } else {
        mx = sx / slen
        mz = sz / slen
        const cos = mx * b.x + mz * b.z // cos(half-angle) between miter and segment normal
        scale = 1 / Math.max(cos, 1 / MITER_LIMIT)
      }
    }
    const ox = mx * hw * scale
    const oz = mz * hw * scale
    const p = points[j]
    out.push({ left: { x: p.x + ox, z: p.z + oz }, right: { x: p.x - ox, z: p.z - oz } })
  }
  return out
}

export interface RoadStyle {
  lift?: number // raise the ribbon (bridges)
  color?: number
}

/** Builds continuous mitered ribbons along each road, following terrain height. */
export function buildRoads(roads: Road[], provider: ElevationProvider, style: RoadStyle = {}): THREE.Object3D {
  const lift = style.lift ?? 0
  const color = style.color ?? 0x5b5c62 // tarmac grey, not a hole in the ground
  const y = (v: Vec2): number => provider.heightAt(v.x, v.z) + ROAD_Y_OFFSET + lift
  // One merged ribbon per 500 m tile, keyed by each segment's midpoint.
  const buckets = new Map<string, number[]>()
  for (const road of roads) {
    const pts = densify(road.points, RIBBON_STEP)
    const sides = offsetsForPolyline(pts, roadWidth(road.kind) / 2)
    for (let j = 0; j < sides.length - 1; j++) {
      const mx = (pts[j].x + pts[j + 1].x) / 2
      const mz = (pts[j].z + pts[j + 1].z) / 2
      const out = tileBucket(buckets, mx, mz, () => [])
      emitRibbon(out, [sides[j], sides[j + 1]], (v) => y(v))
    }
  }
  const group = new THREE.Group()
  if (!buckets.size) return group
  const mat = new THREE.MeshStandardMaterial({ color, flatShading: true, side: THREE.DoubleSide })
  for (const positions of buckets.values()) {
    const mesh = ribbonMesh(positions, color, mat)
    mesh.userData.tile = true
    mesh.receiveShadow = true // the caller used to flag the single roads mesh
    group.add(mesh)
  }
  return group
}

/** Standard gauge, rail centre to rail centre. */
const GAUGE = 1.435
const RAIL_W = 0.09 // the railhead you can actually see
const BALLAST_W = 3.0 // the stones the sleepers sit in
const SLEEPER_GAP = 0.65 // metres between sleepers
const BALLAST_Y = 0.06
const SLEEPER_Y = 0.11
/** Top of the rail — what a wheel sits on. Trains read this. */
export const RAILHEAD_Y = 0.18

/** The ribbon between two offsets of a line: a rail, rather than the whole track. */
function bandBetween(points: Vec2[], from: number, to: number): RibbonSide[] {
  const outer = offsetsForPolyline(points, Math.max(from, to))
  const inner = offsetsForPolyline(points, Math.min(from, to))
  const left: RibbonSide[] = []
  for (let i = 0; i < outer.length; i++) left.push({ left: outer[i].left, right: inner[i].left })
  return left
}

/** The same, on the other side of the line. */
function bandBetweenRight(points: Vec2[], from: number, to: number): RibbonSide[] {
  const outer = offsetsForPolyline(points, Math.max(from, to))
  const inner = offsetsForPolyline(points, Math.min(from, to))
  const right: RibbonSide[] = []
  for (let i = 0; i < outer.length; i++) right.push({ left: inner[i].right, right: outer[i].right })
  return right
}

/** Points every `gap` metres along a line, with the bearing there. */
function tiesAlong(points: Vec2[], gap: number): { x: number; z: number; angle: number }[] {
  const out: { x: number; z: number; angle: number }[] = []
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]
    const b = points[i]
    const len = Math.hypot(b.x - a.x, b.z - a.z)
    const n = Math.floor(len / gap)
    const angle = Math.atan2(b.z - a.z, b.x - a.x)
    for (let k = 0; k < n; k++) {
      const f = (k * gap) / len
      out.push({ x: a.x + (b.x - a.x) * f, z: a.z + (b.z - a.z) * f, angle })
    }
  }
  return out
}

/**
 * Railway track: ballast, sleepers and two rails at standard gauge.
 *
 * It was one dark ribbon 2.6m wide — the width of a small road, and about as
 * convincing. A track is two 9cm rails 1.435m apart; that is what you see, and
 * the gaps between the sleepers are most of what makes it read as track at all.
 *
 * Tunnels are skipped: they run under the city, and drawing them on the surface
 * lays track through people's front rooms. Monaco's railway is tunnelled end to
 * end — all eleven ways of it.
 */
export function buildRailways(railways: Railway[], provider: ElevationProvider): THREE.Object3D {
  const group = new THREE.Group()
  const ballastBuckets = new Map<string, number[]>()
  const railBuckets = new Map<string, number[]>()
  const ties: { x: number; z: number; angle: number }[] = []

  for (const line of railways) {
    if (line.tunnel) continue
    const pts = densify(line.points, RIBBON_STEP)
    const ballastSides = offsetsForPolyline(pts, BALLAST_W / 2)
    const leftRail = bandBetween(pts, GAUGE / 2 - RAIL_W / 2, GAUGE / 2 + RAIL_W / 2)
    const rightRail = bandBetweenRight(pts, GAUGE / 2 - RAIL_W / 2, GAUGE / 2 + RAIL_W / 2)
    const ballastY = (v: Vec2): number => provider.heightAt(v.x, v.z) + BALLAST_Y
    const railY = (v: Vec2): number => provider.heightAt(v.x, v.z) + RAILHEAD_Y
    for (let j = 0; j < pts.length - 1; j++) {
      const mx = (pts[j].x + pts[j + 1].x) / 2
      const mz = (pts[j].z + pts[j + 1].z) / 2
      emitRibbon(tileBucket(ballastBuckets, mx, mz, () => []), [ballastSides[j], ballastSides[j + 1]], (v) => ballastY(v))
      const railsOut = tileBucket(railBuckets, mx, mz, () => [])
      emitRibbon(railsOut, [leftRail[j], leftRail[j + 1]], (v) => railY(v))
      emitRibbon(railsOut, [rightRail[j], rightRail[j + 1]], (v) => railY(v))
    }
    ties.push(...tiesAlong(pts, SLEEPER_GAP))
  }

  const addRibbonTiles = (buckets: Map<string, number[]>, color: number): void => {
    if (!buckets.size) return
    const mat = new THREE.MeshStandardMaterial({ color, flatShading: true, side: THREE.DoubleSide })
    for (const positions of buckets.values()) {
      const mesh = ribbonMesh(positions, color, mat)
      mesh.userData.tile = true
      group.add(mesh)
    }
  }
  addRibbonTiles(ballastBuckets, 0x6b6259)
  addRibbonTiles(railBuckets, 0x9aa0a8)

  if (ties.length) {
    // One instanced draw per tile for the sleepers, sharing geometry and material.
    const geo = new THREE.BoxGeometry(0.24, 0.1, GAUGE + 0.5)
    const mat = new THREE.MeshStandardMaterial({ color: 0x4a3b2c, flatShading: true })
    const buckets = new Map<string, { x: number; z: number; angle: number }[]>()
    for (const t of ties) tileBucket(buckets, t.x, t.z, () => []).push(t)
    const m = new THREE.Matrix4()
    const q = new THREE.Quaternion()
    const p = new THREE.Vector3()
    const one = new THREE.Vector3(1, 1, 1)
    const up = new THREE.Vector3(0, 1, 0)
    for (const tileTies of buckets.values()) {
      const mesh = new THREE.InstancedMesh(geo, mat, tileTies.length)
      tileTies.forEach((t, i) => {
        q.setFromAxisAngle(up, -t.angle)
        p.set(t.x, provider.heightAt(t.x, t.z) + SLEEPER_Y, t.z)
        mesh.setMatrixAt(i, m.compose(p, q, one))
      })
      mesh.instanceMatrix.needsUpdate = true
      mesh.userData.tile = true
      mesh.computeBoundingSphere()
      group.add(mesh)
    }
  }
  return group
}

/**
 * @param y height for an edge vertex. `i` is the index of the polyline point it
 *   came from — the vertex itself is offset out to the road's edge, so its
 *   coordinates are NOT the polyline point's, and anything keyed on position
 *   will not find it.
 */
export function emitRibbon(out: number[], sides: RibbonSide[], y: (v: Vec2, i: number) => number): void {
  for (let j = 0; j < sides.length - 1; j++) {
    const l0 = sides[j].left, r0 = sides[j].right
    const l1 = sides[j + 1].left, r1 = sides[j + 1].right
    push(out, l0, y(l0, j)); push(out, l1, y(l1, j + 1)); push(out, r1, y(r1, j + 1))
    push(out, l0, y(l0, j)); push(out, r1, y(r1, j + 1)); push(out, r0, y(r0, j))
  }
}

export function ribbonMesh(positions: number[], color: number, material?: THREE.Material): THREE.Mesh {
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geo.computeVertexNormals()
  geo.computeBoundingSphere()
  const mat = material ?? new THREE.MeshStandardMaterial({ color, flatShading: true, side: THREE.DoubleSide })
  return new THREE.Mesh(geo, mat)
}

function push(out: number[], p: Vec2, y: number): void {
  out.push(p.x, y, p.z)
}
