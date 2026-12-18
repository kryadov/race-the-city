import { describe, it, expect } from 'vitest'
import * as THREE from 'three'
import {
  buildRoofClutter,
  roofPropSpots,
  MAX_ROOF_PROPS,
  MAX_PER_ROOF,
  MIN_ROOF_AREA,
  type RoofPropSpot,
} from '../../src/world/roofClutter'
import { tileIndex } from '../../src/world/tile'
import type { Vec2 } from '../../src/geo/types'

/** Axis-aligned square footprint centred on (cx, cz). */
function square(cx: number, cz: number, size: number): Vec2[] {
  const h = size / 2
  return [
    { x: cx - h, z: cz - h },
    { x: cx + h, z: cz - h },
    { x: cx + h, z: cz + h },
    { x: cx - h, z: cz + h },
  ]
}

function distToEdges(p: Vec2, poly: Vec2[]): number {
  let best = Infinity
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[j]
    const b = poly[i]
    const abx = b.x - a.x
    const abz = b.z - a.z
    const len2 = abx * abx + abz * abz || 1
    let t = ((p.x - a.x) * abx + (p.z - a.z) * abz) / len2
    t = Math.max(0, Math.min(1, t))
    const dx = p.x - (a.x + abx * t)
    const dz = p.z - (a.z + abz * t)
    best = Math.min(best, Math.hypot(dx, dz))
  }
  return best
}

function instanced(o: THREE.Object3D): THREE.InstancedMesh[] {
  const out: THREE.InstancedMesh[] = []
  o.traverse((c) => {
    const m = c as THREE.InstancedMesh
    if (m.isInstancedMesh) out.push(m)
  })
  return out
}

describe('roofPropSpots', () => {
  it('is deterministic: same footprint yields identical spots every call', () => {
    const fp = square(12, -30, 20)
    const a = roofPropSpots(fp, 15.5)
    const b = roofPropSpots(fp, 15.5)
    expect(a.length).toBeGreaterThan(0)
    expect(b).toEqual(a)
  })

  it('different roofY shifts y only — layout stays identical', () => {
    const fp = square(4, 9, 22)
    const low = roofPropSpots(fp, 8)
    const high = roofPropSpots(fp, 33.5)
    expect(low.length).toBeGreaterThan(0)
    expect(high.length).toBe(low.length)
    for (let i = 0; i < low.length; i++) {
      expect(high[i].kind).toBe(low[i].kind)
      expect(high[i].x).toBe(low[i].x)
      expect(high[i].z).toBe(low[i].z)
      expect(high[i].rot).toBe(low[i].rot)
      expect(high[i].scale).toBe(low[i].scale)
      expect(high[i].y).toBe(33.5)
      expect(low[i].y).toBe(8)
    }
  })

  it('skips small roofs', () => {
    expect(MIN_ROOF_AREA).toBe(36)
    expect(roofPropSpots(square(0, 0, 5), 10)).toEqual([]) // 25 m² < 36
  })

  it('skips a roof that is long enough in area but too narrow on one axis', () => {
    const narrow: Vec2[] = [
      { x: -15, z: -1 },
      { x: 15, z: -1 },
      { x: 15, z: 1 },
      { x: -15, z: 1 },
    ]
    expect(roofPropSpots(narrow, 10)).toEqual([])
  })

  it('treats a triangle under MIN_ROOF_AREA as too small', () => {
    const tri: Vec2[] = [
      { x: 0, z: 0 },
      { x: 8, z: 0 },
      { x: 0, z: 8 },
    ]
    expect(roofPropSpots(tri, 10)).toEqual([])
  })

  it('places spots strictly inside the footprint with margin from every edge', () => {
    const fp = square(0, 0, 20)
    const spots = roofPropSpots(fp, 12)
    expect(spots.length).toBeGreaterThan(0)
    expect(spots.length).toBeLessThanOrEqual(MAX_PER_ROOF)
    for (const s of spots) {
      expect(s.y).toBe(12)
      expect(distToEdges({ x: s.x, z: s.z }, fp)).toBeGreaterThanOrEqual(0.7 - 1e-9)
      expect(s.x).toBeGreaterThan(-10 + 0.7)
      expect(s.x).toBeLessThan(10 - 0.7)
      expect(s.z).toBeGreaterThan(-10 + 0.7)
      expect(s.z).toBeLessThan(10 - 0.7)
    }
  })

  it('respects the per-roof budget: 1 for <120 m², 2 for <300 m², 2–4 beyond', () => {
    // 10×10 = 100 m² → budget 1
    const small = roofPropSpots(square(0, 0, 10), 10)
    expect(small.length).toBeLessThanOrEqual(1)
    // 17×17 = 289 m² → budget 2
    const mid = roofPropSpots(square(0, 0, 17), 10)
    expect(mid.length).toBeLessThanOrEqual(2)
    // 20×20 = 400 m² → budget 2–4
    const big = roofPropSpots(square(0, 0, 20), 10)
    expect(big.length).toBeGreaterThanOrEqual(2)
    expect(big.length).toBeLessThanOrEqual(MAX_PER_ROOF)
  })

  it('spaces placed props apart and varies kinds/rotation/scale within range', () => {
    const fp = square(0, 0, 30)
    const spots = roofPropSpots(fp, 10)
    expect(spots.length).toBeGreaterThan(0)
    for (let i = 0; i < spots.length; i++) {
      const s = spots[i]
      expect(['ac', 'vent', 'chimney', 'antenna']).toContain(s.kind)
      expect(s.rot).toBeGreaterThanOrEqual(0)
      expect(s.rot).toBeLessThan(Math.PI * 2 + 1e-9)
      expect(s.scale).toBeGreaterThanOrEqual(0.85)
      expect(s.scale).toBeLessThanOrEqual(1.15)
      for (let j = 0; j < i; j++) {
        const d = Math.hypot(spots[j].x - s.x, spots[j].z - s.z)
        expect(d).toBeGreaterThanOrEqual(1.4 - 1e-9)
      }
    }
  })

  it('handles a concave L-shaped roof without placing anything outside it', () => {
    const lShape: Vec2[] = [
      { x: 0, z: 0 },
      { x: 30, z: 0 },
      { x: 30, z: 10 },
      { x: 10, z: 10 },
      { x: 10, z: 30 },
      { x: 0, z: 30 },
    ]
    const spots = roofPropSpots(lShape, 20)
    expect(spots.length).toBeGreaterThan(0)
    for (const s of spots) {
      expect(s.y).toBe(20)
      expect(distToEdges({ x: s.x, z: s.z }, lShape)).toBeGreaterThanOrEqual(0.7 - 1e-9)
    }
  })
})

describe('buildRoofClutter', () => {
  it('returns an empty group for no buildings', () => {
    const g = buildRoofClutter([], [])
    expect(g.children).toHaveLength(0)
  })

  it('builds tiled instanced meshes for far-apart buildings, sharing geometry/material per kind', () => {
    const fps = [square(100, 100, 20), square(650, 100, 20)]
    const tops = [10, 25]
    const spotsByBuilding = fps.map((fp, i) => roofPropSpots(fp, tops[i]))
    const allSpots: RoofPropSpot[] = spotsByBuilding.flat()
    expect(allSpots.length).toBeGreaterThan(0)

    const group = buildRoofClutter(fps, tops)
    const meshes = instanced(group)
    expect(meshes.length).toBeGreaterThan(0)
    expect(meshes.every((m) => m.userData.tile === true)).toBe(true)

    // Total instances equals total spots.
    const total = meshes.reduce((s, m) => s + m.count, 0)
    expect(total).toBe(allSpots.length)

    // Two buildings >500 m apart land in different tiles.
    const tiles = new Set<string>()
    for (const m of meshes) {
      const mat = new THREE.Matrix4()
      m.getMatrixAt(0, mat)
      const p = new THREE.Vector3().setFromMatrixPosition(mat)
      tiles.add(tileIndex(p.x, p.z))
    }
    expect(tiles.has('0:0')).toBe(true)
    expect(tiles.has('1:0')).toBe(true)

    // Shared geometry and material per kind across tiles.
    const byKind = new Map<string, THREE.InstancedMesh[]>()
    for (const m of meshes) {
      const list = byKind.get(m.name) ?? []
      list.push(m)
      byKind.set(m.name, list)
    }
    for (const [name, list] of byKind) {
      expect(name.startsWith('roof-')).toBe(true)
      expect(list[0].geometry).toBe(list[list.length - 1].geometry)
      expect(list[0].material).toBe(list[list.length - 1].material)
      for (const m of list) {
        expect(m.geometry).toBe(list[0].geometry)
        expect(m.material).toBe(list[0].material)
      }
    }

    // Only non-empty kind/tile buckets produce meshes.
    const expectedBuckets = new Set(allSpots.map((s) => `${s.kind}|${tileIndex(s.x, s.z)}`))
    const actualBuckets = new Set<string>()
    for (const m of meshes) {
      const mat = new THREE.Matrix4()
      m.getMatrixAt(0, mat)
      const p = new THREE.Vector3().setFromMatrixPosition(mat)
      const kind = m.name.slice('roof-'.length)
      actualBuckets.add(`${kind}|${tileIndex(p.x, p.z)}`)
    }
    expect(actualBuckets).toEqual(expectedBuckets)
    const kindsUsed = new Set(allSpots.map((s) => s.kind))
    expect(new Set(meshes.map((m) => m.name.slice('roof-'.length)))).toEqual(new Set(kindsUsed))

    // Every instance matrix is set, and bounding spheres are finite and contain instances.
    const pos = new THREE.Vector3()
    for (const m of meshes) {
      expect(m.boundingSphere, 'computed bounding sphere').not.toBeNull()
      const bs = m.boundingSphere!
      expect(Number.isFinite(bs.center.x)).toBe(true)
      expect(Number.isFinite(bs.center.y)).toBe(true)
      expect(Number.isFinite(bs.center.z)).toBe(true)
      expect(Number.isFinite(bs.radius)).toBe(true)
      expect(bs.radius).toBeGreaterThan(0)
      for (let i = 0; i < m.count; i++) {
        const mat = new THREE.Matrix4()
        m.getMatrixAt(i, mat)
        expect(mat.equals(new THREE.Matrix4(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0))).toBe(false)
        pos.setFromMatrixPosition(mat)
        expect(bs.center.distanceTo(pos)).toBeLessThanOrEqual(bs.radius + 1e-3)
        // spots sit on their building's roof height
        const roofY = Math.abs(pos.x) < 300 ? 10 : 25
        expect(pos.y).toBeCloseTo(roofY, 6)
      }
    }
    expect(meshes.every((m) => m.castShadow === false && m.receiveShadow === false)).toBe(true)
  })

  it('caps total instances at MAX_ROOF_PROPS deterministically across many buildings', () => {
    const footprints: Vec2[][] = []
    const tops: number[] = []
    for (let i = 0; i < 40; i++) {
      for (let j = 35; j >= 0; j--) {
        footprints.push(square(i * 30, j * 30, 20))
        tops.push(10 + (i % 5) * 3)
      }
    }
    // 1440 buildings × ≥2 spots each guarantees hitting the cap.
    const uncapped = footprints.reduce((s, fp, i) => s + roofPropSpots(fp, tops[i]).length, 0)
    expect(uncapped).toBeGreaterThan(MAX_ROOF_PROPS)

    const a = buildRoofClutter(footprints, tops)
    const b = buildRoofClutter(footprints, tops)
    const ma = instanced(a)
    const mb = instanced(b)
    const totalA = ma.reduce((s, m) => s + m.count, 0)
    const totalB = mb.reduce((s, m) => s + m.count, 0)
    expect(totalA).toBe(MAX_ROOF_PROPS)
    expect(totalB).toBe(MAX_ROOF_PROPS)
    // Deterministic: same mesh names and counts in the same order.
    expect(ma.map((m) => `${m.name}:${m.count}`)).toEqual(mb.map((m) => `${m.name}:${m.count}`))
  })

  it('ignores mismatched parallel arrays beyond the shorter length', () => {
    const group = buildRoofClutter([square(0, 0, 20)], [])
    expect(instanced(group)).toHaveLength(0)
    const group2 = buildRoofClutter([], [10])
    expect(instanced(group2)).toHaveLength(0)
  })
})
