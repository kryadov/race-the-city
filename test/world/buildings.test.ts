import { describe, it, expect, beforeAll } from 'vitest'
import * as THREE from 'three'
import { buildBuildings, groundStats } from '../../src/world/buildings'
import { tileIndex } from '../../src/world/tile'
import type { Building, Vec2 } from '../../src/geo/types'

// buildBuildings draws its facades on a canvas node hasn't got; a tiny stub is
// cheaper than jsdom, and the drawing itself isn't what these tests check.
beforeAll(() => {
  const ctx2d = {
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 0,
    fillRect: () => undefined,
    strokeRect: () => undefined,
  }
  ;(globalThis as unknown as { document: unknown }).document = {
    createElement: () => ({ width: 0, height: 0, getContext: () => ctx2d }),
  }
})

const flat = { heightAt: () => 0 }
const v = (x: number, z: number): Vec2 => ({ x, z })

/** A plain rectangular building of a given class, big enough for a front. */
const box = (kind: Building['kind']): Building => ({
  footprint: [v(0, 0), v(12, 0), v(12, 8), v(0, 8)],
  height: 9,
  kind,
})

/** The city's one shopfront draw, if it has one. */
const shopfront = (root: THREE.Object3D): THREE.InstancedMesh | undefined => {
  let sf: THREE.InstancedMesh | undefined
  root.traverse((c) => {
    if (c.name === 'shopfronts') sf = c as THREE.InstancedMesh
  })
  return sf
}

/** A plain rectangular building of a given class seated at (x, z). */
const boxAt = (x: number, z: number, kind: Building['kind'] = 'house', height = 9): Building => ({
  footprint: [v(x, z), v(x + 12, z), v(x + 12, z + 8), v(x, z + 8)],
  height,
  kind,
})

/** Wall meshes that belong to a spatial tile. */
const tileMeshes = (root: THREE.Object3D): THREE.Mesh[] => {
  const out: THREE.Mesh[] = []
  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh && o.userData.tile === true) out.push(o as THREE.Mesh)
  })
  return out
}

/** Vertices in the merged wall batches (not the instanced doors/signs/fronts). */
const wallVertices = (root: THREE.Object3D): number => {
  let n = 0
  root.traverse((o) => {
    if ((o as THREE.InstancedMesh).isInstancedMesh) return
    const pos = (o as THREE.Mesh).geometry?.attributes?.position
    if (pos) n += pos.count
  })
  return n
}

describe('groundStats', () => {
  it('computes the lowest and highest ground under a footprint', () => {
    const ramp = { heightAt: (x: number) => x } // height rises with x
    const ring: Vec2[] = [
      { x: 0, z: 0 },
      { x: 10, z: 0 },
      { x: 10, z: 10 },
      { x: 0, z: 10 },
    ]
    const s = groundStats(ring, ramp)
    expect(s.min).toBe(0) // lowest corner (x=0)
    expect(s.max).toBe(10) // highest corner (x=10)
  })
})

describe('shopfronts', () => {
  it('glazes a shop with its own instanced band and material', () => {
    const { mesh, facades } = buildBuildings([box('retail')], flat)
    const sf = shopfront(mesh)
    expect(sf, 'a retail building should get a shopfront mesh').toBeDefined()
    expect(sf!.isInstancedMesh).toBe(true)
    expect(sf!.count).toBeGreaterThan(0) // a glazed pane per bay round the ground floor
    // A distinct, glassier material — not the shop's repeating wall facade.
    expect(sf!.material).not.toBe(facades.of('retail'))
  })

  it('glazes civic buildings too, as fellow services', () => {
    expect(shopfront(buildBuildings([box('civic')], flat).mesh)).toBeDefined()
  })

  it('leaves houses with a plain ground floor', () => {
    const { mesh } = buildBuildings([box('house')], flat)
    expect(shopfront(mesh), 'a house should get no shopfront').toBeUndefined()
  })
})

describe('roof snow', () => {
  /** Mean vertex-colour luminance over every coloured volume mesh in the city. */
  const meanLum = (root: THREE.Object3D): number => {
    let sum = 0
    let n = 0
    root.traverse((o) => {
      const m = o as THREE.Mesh
      const col = m.geometry?.getAttribute?.('color') as THREE.BufferAttribute | undefined
      if (!col) return
      for (let i = 0; i < col.count; i++) {
        sum += col.getX(i) + col.getY(i) + col.getZ(i)
        n++
      }
    })
    return n ? sum / n : 0
  }

  it('whitens the roofs in winter and leaves them alone otherwise', () => {
    const bare = buildBuildings([box('house')], flat, 0)
    const snowy = buildBuildings([box('house')], flat, 0.7)
    // The roof caps lift toward white under snow, so the city's mean vertex
    // luminance rises; with snow 0 nothing changes.
    expect(meanLum(snowy.mesh)).toBeGreaterThan(meanLum(bare.mesh))
  })

  it('is identical geometry-wise — snow only recolours, adds no draw', () => {
    // A fixed RNG seed means the two builds differ only in colour, not shape.
    const bare = buildBuildings([box('office')], flat, 0)
    const snowy = buildBuildings([box('office')], flat, 0.6)
    expect(snowy.tops).toEqual(bare.tops)
    expect(snowy.footprints.length).toBe(bare.footprints.length)
  })
})

describe('building tiling', () => {
  it('splits buildings in distant tiles into separately bounded tile meshes', () => {
    const { mesh, facades } = buildBuildings([boxAt(0, 0), boxAt(1200, 0)], flat)
    const tiles = tileMeshes(mesh)
    expect(tiles).toHaveLength(2)

    const keys = tiles.map((m) => {
      expect(m.userData.tile).toBe(true)
      const s = m.geometry.boundingSphere
      expect(s, 'tile geometry should carry a computed bounding sphere').not.toBeNull()
      expect(s!.radius).toBeLessThan(600)
      return tileIndex(s!.center.x, s!.center.z)
    })
    expect(new Set(keys)).toEqual(new Set(['0:0', '2:0']))

    // Both tiles share the same facade material for their class.
    for (const m of tiles) expect(m.material).toBe(facades.of('house'))
  })

  it('loses no geometry when a class is split across tiles', () => {
    // Same two buildings far apart (two batches) vs. stood right next to each
    // other (one batch): the merged vertex count must be the same.
    const apart = buildBuildings([boxAt(0, 0), boxAt(1200, 0)], flat)
    const colocated = buildBuildings([boxAt(0, 0), boxAt(30, 0)], flat)
    expect(tileMeshes(colocated.mesh)).toHaveLength(1)
    expect(wallVertices(apart.mesh)).toBe(wallVertices(colocated.mesh))
  })

  it('keeps each class on its own material across tiles', () => {
    const { mesh, facades } = buildBuildings([boxAt(0, 0, 'house'), boxAt(1200, 0, 'retail')], flat)
    const tiles = tileMeshes(mesh)
    expect(tiles).toHaveLength(2)
    for (const m of tiles) {
      const s = m.geometry.boundingSphere!
      const key = tileIndex(s.center.x, s.center.z)
      expect(m.material).toBe(key === '0:0' ? facades.of('house') : facades.of('retail'))
    }
  })

  it('keeps footprints and tops aligned to input order across tiles', () => {
    const first = boxAt(1200, 0, 'office', 14)
    const second = boxAt(0, 0, 'apartments', 21)
    const { footprints, tops } = buildBuildings([first, second], flat)
    expect(footprints).toHaveLength(2)
    expect(footprints[0]).toBe(first.footprint)
    expect(footprints[1]).toBe(second.footprint)
    expect(tops).toEqual([14, 21])
  })

  it('returns roofs aligned with footprints and tops, carrying kind and height', () => {
    const first = boxAt(1200, 0, 'office', 14)
    const second = boxAt(0, 0, 'apartments', 21)
    const { footprints, tops, roofs } = buildBuildings([first, second], flat)
    expect(roofs).toHaveLength(2)
    expect(roofs[0].footprint).toBe(footprints[0])
    expect(roofs[1].footprint).toBe(footprints[1])
    expect(roofs.map((r) => r.top)).toEqual(tops)
    expect(roofs[0].kind).toBe('office')
    expect(roofs[0].height).toBe(14)
    expect(roofs[1].kind).toBe('apartments')
    expect(roofs[1].height).toBe(21)
  })

  it('skips degenerate footprints in roofs as well as footprints/tops', () => {
    const bad: Building = { footprint: [v(0, 0), v(1, 0)], height: 9, kind: 'house' }
    const good = boxAt(0, 0, 'house', 9)
    const { footprints, tops, roofs } = buildBuildings([bad, good], flat)
    expect(footprints).toHaveLength(1)
    expect(tops).toHaveLength(1)
    expect(roofs).toHaveLength(1)
    expect(roofs[0].footprint).toBe(good.footprint)
  })

  it('tags every wall batch as a tile, even in a single-tile city', () => {
    const { mesh } = buildBuildings([box('house'), box('retail')], flat)
    const tiles = tileMeshes(mesh)
    expect(tiles).toHaveLength(2)
    for (const m of tiles) {
      expect(m.geometry.boundingSphere).not.toBeNull()
      expect(m.geometry.boundingSphere!.radius).toBeGreaterThan(0)
    }
  })
})
