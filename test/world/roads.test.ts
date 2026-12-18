import { describe, it, expect } from 'vitest'
import * as THREE from 'three'
import { roadWidth, offsetsForPolyline, buildRoads } from '../../src/world/roads'
import { tileIndex } from '../../src/world/tile'
import type { Road } from '../../src/geo/types'

describe('roadWidth', () => {
  it('makes motorways wider than residential streets', () => {
    expect(roadWidth('motorway')).toBeGreaterThan(roadWidth('residential'))
  })
  it('makes paths the narrowest', () => {
    expect(roadWidth('path')).toBeLessThan(roadWidth('service'))
  })
  it('returns a positive width for every kind', () => {
    for (const k of ['motorway', 'primary', 'secondary', 'residential', 'service', 'path', 'other'] as const) {
      expect(roadWidth(k)).toBeGreaterThan(0)
    }
  })
})

describe('offsetsForPolyline (mitered ribbon edges)', () => {
  it('returns nothing for a degenerate polyline', () => {
    expect(offsetsForPolyline([], 2)).toEqual([])
    expect(offsetsForPolyline([{ x: 0, z: 0 }], 2)).toEqual([])
  })

  it('offsets a straight run by exactly half-width on each side', () => {
    const s = offsetsForPolyline([{ x: 0, z: 0 }, { x: 10, z: 0 }, { x: 20, z: 0 }], 2)
    expect(s).toHaveLength(3)
    const mid = s[1]
    expect(mid.left.x).toBeCloseTo(10)
    expect(mid.left.z).toBeCloseTo(2)
    expect(mid.right.z).toBeCloseTo(-2)
    // full ribbon width across the two sides
    expect(mid.left.z - mid.right.z).toBeCloseTo(4)
  })

  it('miters an interior corner so the joint stretches by 1/cos(half-angle)', () => {
    // right-angle turn: +x then +z; half-angle 45°, miter scale = √2
    const s = offsetsForPolyline([{ x: 0, z: 0 }, { x: 10, z: 0 }, { x: 10, z: 10 }], 2)
    const corner = s[1]
    // shared corner points pull inward/outward to close the seam
    expect(corner.left.x).toBeCloseTo(8)
    expect(corner.left.z).toBeCloseTo(2)
    expect(corner.right.x).toBeCloseTo(12)
    expect(corner.right.z).toBeCloseTo(-2)
    const miterLen = Math.hypot(corner.left.x - 10, corner.left.z - 0)
    expect(miterLen).toBeCloseTo(2 * Math.SQRT2) // hw * √2
  })

  it('clamps the miter on very sharp turns instead of spiking to infinity', () => {
    // near-180° hairpin: without a limit the miter would blow up
    const s = offsetsForPolyline([{ x: 0, z: 0 }, { x: 10, z: 0 }, { x: 0, z: 0.5 }], 2)
    const corner = s[1]
    const miterLen = Math.hypot(corner.left.x - 10, corner.left.z - 0)
    expect(miterLen).toBeLessThanOrEqual(2 * 4 + 1e-6) // hw * MITER_LIMIT
  })
})

describe('buildRoads tiling', () => {
  const flat = { heightAt: () => 0 }
  const roadAt = (z: number): Road => ({
    points: [{ x: 0, z }, { x: 100, z }],
    kind: 'residential',
  })

  /** Every tile-tagged mesh under a built layer. */
  function tileMeshes(o: THREE.Object3D): THREE.Mesh[] {
    const out: THREE.Mesh[] = []
    o.traverse((c) => {
      const m = c as THREE.Mesh
      if (m.geometry && m.userData.tile === true) out.push(m)
    })
    return out
  }

  /** The tile a merged mesh sits in, from its computed bounds. */
  function meshTile(m: THREE.Mesh): string {
    const g = m.geometry
    if (!g.boundingSphere) g.computeBoundingSphere()
    const c = g.boundingSphere!.center
    return tileIndex(c.x, c.z)
  }

  function trianglesOf(o: THREE.Object3D): number {
    let n = 0
    for (const m of tileMeshes(o)) {
      const g = m.geometry
      const idx = g.getIndex()
      n += idx ? idx.count / 3 : g.getAttribute('position').count / 3
    }
    return n
  }

  it('splits far-apart roads into tile-tagged meshes in different tiles', () => {
    const far = buildRoads([roadAt(10), roadAt(1210)], flat)
    const meshes = tileMeshes(far)
    expect(meshes.length).toBeGreaterThanOrEqual(2)
    const tiles = new Set(meshes.map(meshTile))
    expect(tiles.size).toBeGreaterThanOrEqual(2)
    expect(tiles.has('0:0')).toBe(true)
    expect(tiles.has('0:2')).toBe(true)
  })

  it('keeps the same triangle count whether roads are tiled apart or together', () => {
    const far = buildRoads([roadAt(10), roadAt(1210)], flat)
    const near = buildRoads([roadAt(10), roadAt(30)], flat)
    expect(trianglesOf(far)).toBeGreaterThan(0)
    expect(trianglesOf(far)).toBe(trianglesOf(near))
  })

  it('shares one material across the road tiles', () => {
    const meshes = tileMeshes(buildRoads([roadAt(10), roadAt(1210)], flat))
    expect(meshes.length).toBeGreaterThanOrEqual(2)
    const mats = new Set(meshes.map((m) => m.material))
    expect(mats.size).toBe(1)
  })
})
