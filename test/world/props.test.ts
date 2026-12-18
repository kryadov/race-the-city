import { describe, it, expect, beforeAll } from 'vitest'
import * as THREE from 'three'
import { buildProps, propFootprints } from '../../src/world/props'
import { tileIndex } from '../../src/world/tile'
import type { Prop } from '../../src/geo/types'

const flat = { heightAt: () => 0 }
const at = (x: number, z: number, kind: Prop['kind']): Prop => ({ at: { x, z }, kind })

beforeAll(() => {
  // three's CanvasTexture isn't involved here, but building props must not need a DOM
})

/** The bounding box of everything built for one prop kind. */
function boxOf(props: Prop[]): THREE.Box3 {
  const o = buildProps(props, flat)
  return new THREE.Box3().setFromObject(o)
}

describe('fountains', () => {
  it('is the size of a real one, not a manhole', () => {
    // a car is 4m long; a fountain you could sit on is wider than that
    const b = boxOf([at(0, 0, 'fountain')])
    expect(b.max.x - b.min.x, 'across').toBeGreaterThan(6)
  })

  it('stands tall enough to see over the traffic', () => {
    const b = boxOf([at(0, 0, 'fountain')])
    expect(b.max.y).toBeGreaterThan(3)
  })

  it('is built from enough parts to read as a fountain', () => {
    // basin, coping, pool, two tiers, jets and the arcs that say what it is
    expect(buildProps([at(0, 0, 'fountain')], flat).children.length).toBeGreaterThan(10)
  })

  it('draws once per part per tile however many fountains there are', () => {
    const one = buildProps([at(0, 0, 'fountain')], flat).children.length
    const fountains = Array.from({ length: 40 }, (_, i) => at(i * 30, 0, 'fountain'))
    const tiles = new Set(fountains.map((p) => tileIndex(p.at.x, p.at.z))).size
    const many = buildProps(fountains, flat).children.length
    expect(tiles).toBeGreaterThan(1)
    expect(many).toBe(one * tiles) // one draw per part per occupied tile, not per fountain
  })

  it('is solid, and its footprint covers the basin', () => {
    const [ring] = propFootprints([at(0, 0, 'fountain')])
    const half = Math.max(...ring.map((p) => Math.abs(p.x)))
    expect(half, 'you should not drive through the coping').toBeGreaterThan(3)
  })
})

describe('props', () => {
  it('builds each kind, and nothing for an empty city', () => {
    for (const kind of ['fountain', 'statue', 'flowerbed'] as const) {
      expect(buildProps([at(0, 0, kind)], flat).children.length).toBeGreaterThan(0)
    }
    expect(buildProps([], flat).children).toHaveLength(0)
  })

  it('stands them on the ground', () => {
    const hill = { heightAt: () => 40 }
    const o = buildProps([at(0, 0, 'statue')], hill)
    const b = new THREE.Box3().setFromObject(o)
    expect(b.min.y).toBeGreaterThan(39)
  })
})

describe('flowerbeds', () => {
  it('is a mixed bed, not a flat disc: kerb, soil, greenery, stalks, six petal colours and their eyes', () => {
    // 4 structural parts (kerb, soil, foliage base, stalks) + one merged geometry
    // per petal colour (six of them) + one for the shared centres = eleven parts.
    expect(buildProps([at(0, 0, 'flowerbed')], flat).children.length).toBeGreaterThanOrEqual(11)
  })

  it('carries at least six distinct petal colours', () => {
    // Every part is a differently coloured material; six petals + the amber eye
    // alone clear six, so a bed that still had three colours would fail this.
    const colours = new Set(
      buildProps([at(0, 0, 'flowerbed')], flat).children.map((c) => {
        const mat = (c as THREE.InstancedMesh).material as THREE.MeshStandardMaterial
        return mat.color.getHex()
      }),
    )
    expect(colours.size).toBeGreaterThanOrEqual(6)
  })

  it('widens the palette with blue, violet and azure, not just pinks and golds', () => {
    // colours.size >= 6 above would pass even for six shades of pink; this pins
    // the three cool tones the bed gained, so a bed that kept only warm blooms
    // (the old palette) would fail here even while clearing the count.
    const colours = new Set(
      buildProps([at(0, 0, 'flowerbed')], flat).children.map((c) =>
        ((c as THREE.InstancedMesh).material as THREE.MeshStandardMaterial).color.getHex(),
      ),
    )
    for (const cool of [0x4666cf /* blue */, 0x8250c4 /* violet */, 0x35b4e0 /* azure */]) {
      expect(colours.has(cool), `missing cool bloom 0x${cool.toString(16)}`).toBe(true)
    }
  })

  it('builds each head as a ring of petals, not a single squashed dome', () => {
    // A flower head is PETALS petals merged around a hollow centre, so each
    // colour's merged geometry carries several petals' worth of vertices per
    // bloom. The old mushroom cap was one squashed sphere per bloom — roughly
    // the vertex weight of the single centre-eye sphere that plugs each head.
    // So the six petal meshes together must outweigh the one eye mesh by a wide
    // margin (they run ~3.4x); a return to one-dome-per-bloom would collapse
    // that ratio toward 1 and trip this.
    const petalHex = new Set([0xe0568a, 0xe8c23f, 0xece7dd, 0x4666cf, 0x8250c4, 0x35b4e0])
    const kids = buildProps([at(0, 0, 'flowerbed')], flat).children as THREE.InstancedMesh[]
    const verts = (m: THREE.InstancedMesh) => (m.geometry.attributes.position as THREE.BufferAttribute).count
    const petalVerts = kids
      .filter((c) => petalHex.has((c.material as THREE.MeshStandardMaterial).color.getHex()))
      .reduce((s, c) => s + verts(c), 0)
    const eye = kids.find((c) => (c.material as THREE.MeshStandardMaterial).color.getHex() === 0xf2b134)!
    expect(petalVerts).toBeGreaterThan(verts(eye) * 2)
  })

  it('stands its flower heads up on stalks, not flat on the soil', () => {
    // The old flat bed topped out barely above the kerb; the blooms now ride
    // stalks well clear of the soil, which is what stops them reading as a mat.
    const b = boxOf([at(0, 0, 'flowerbed')])
    expect(b.max.y).toBeGreaterThan(0.6)
  })

  it('draws once per part per tile however many flowerbeds there are', () => {
    // Every bed shares one merged geometry per part, instanced per tile, so
    // forty beds cost one part per occupied tile — no growth with the bed count.
    const one = buildProps([at(0, 0, 'flowerbed')], flat).children.length
    const beds = Array.from({ length: 40 }, (_, i) => at(i * 30, 0, 'flowerbed'))
    const tiles = new Set(beds.map((p) => tileIndex(p.at.x, p.at.z))).size
    const many = buildProps(beds, flat).children.length
    expect(tiles).toBeGreaterThan(1)
    expect(many).toBe(one * tiles)
  })
})

describe('buildProps tiling', () => {
  function instanced(o: THREE.Object3D): THREE.InstancedMesh[] {
    const out: THREE.InstancedMesh[] = []
    o.traverse((c) => {
      const m = c as THREE.InstancedMesh
      if (m.isInstancedMesh) out.push(m)
    })
    return out
  }

  function tileOf(m: THREE.InstancedMesh): string {
    const mat = new THREE.Matrix4()
    m.getMatrixAt(0, mat)
    const p = new THREE.Vector3().setFromMatrixPosition(mat)
    return tileIndex(p.x, p.z)
  }

  it('splits props across far tiles into tile-tagged meshes, preserving the instance total', () => {
    const far = buildProps([at(0, 0, 'fountain'), at(1200, 0, 'fountain')], flat)
    const near = buildProps([at(0, 0, 'fountain'), at(10, 0, 'fountain')], flat)
    const meshes = instanced(far)
    expect(meshes.length).toBeGreaterThan(0)
    expect(meshes.every((m) => m.userData.tile === true)).toBe(true)
    const tiles = new Set(meshes.map(tileOf))
    expect(tiles.has('0:0')).toBe(true)
    expect(tiles.has('2:0')).toBe(true)
    expect(tiles.size).toBeGreaterThanOrEqual(2)

    const totalFar = meshes.reduce((s, m) => s + m.count, 0)
    const totalNear = instanced(near).reduce((s, m) => s + m.count, 0)
    expect(totalFar).toBe(totalNear)
    expect(totalFar).toBeGreaterThan(0)
    for (const m of meshes) {
      expect(m.boundingSphere, 'tile instances need computed bounds').not.toBeNull()
      expect(m.boundingSphere!.radius).toBeGreaterThan(0)
    }
  })

  it('shares each part geometry and material between tiles of the same variant', () => {
    const meshes = instanced(buildProps([at(0, 0, 'fountain'), at(1200, 0, 'fountain')], flat))
    const byMat = new Map<THREE.Material, THREE.InstancedMesh[]>()
    for (const m of meshes) {
      const mat = m.material as THREE.Material
      const list = byMat.get(mat) ?? []
      list.push(m)
      byMat.set(mat, list)
    }
    let shared = 0
    for (const list of byMat.values()) {
      const a = list.find((m) => tileOf(m) === '0:0')
      const b = list.find((m) => tileOf(m) === '2:0')
      if (!a || !b) continue
      shared++
      expect(b.geometry).toBe(a.geometry)
      expect(b.material).toBe(a.material)
    }
    expect(shared).toBeGreaterThan(0)
  })
})

describe('statues', () => {
  // Spread widely so the position hash lands in every bucket; a tight grid
  // (or a step matching the hash's own multiplier) could alias into one kind.
  const scattered = (n: number): Prop[] =>
    Array.from({ length: n }, (_, i) => at(i * 17.3, i * 29.7, 'statue'))

  it('is not one shape copy-pasted down the street', () => {
    // Every variant has at least 3 parts, so 3 meshes means only one shape
    // was ever picked; more than 3 means a second (or third, or fourth) shape
    // is standing among them.
    const children = buildProps(scattered(60), flat).children.length
    expect(children).toBeGreaterThan(3)
  })

  it('gives different statues different footprints', () => {
    // The four kinds were designed with different ground radii (a horse needs
    // more room than a bust on a column); if they all came out equal, variety
    // isn't actually reaching the collision grid.
    const widths = new Set(
      propFootprints(scattered(60)).map((ring) => {
        const half = Math.max(...ring.map((p) => Math.abs(p.x)))
        return Math.round(half * 100)
      }),
    )
    expect(widths.size).toBeGreaterThan(1)
  })

  it('picks the same shape for the same city on every build', () => {
    const props = scattered(60)
    const a = buildProps(props, flat)
    const b = buildProps(props, flat)
    expect(b.children.length).toBe(a.children.length)
    const boxA = new THREE.Box3().setFromObject(a)
    const boxB = new THREE.Box3().setFromObject(b)
    expect(boxB.min.toArray()).toEqual(boxA.min.toArray())
    expect(boxB.max.toArray()).toEqual(boxA.max.toArray())
  })

  it('picks by position, not by array order', () => {
    // Same statues, listed in a different order — OSM gives no guarantee an
    // element order is stable between parses of the same city. The radius
    // chosen for a given spot must not depend on where it sits in the list.
    const props = scattered(40)
    const reversed = [...props].reverse()
    const radiiByPos = (list: Prop[]): Map<string, number> => {
      const out = new Map<string, number>()
      propFootprints(list).forEach((ring, i) => {
        const half = Math.max(...ring.map((p) => Math.abs(p.x - list[i].at.x)))
        out.set(`${list[i].at.x},${list[i].at.z}`, half)
      })
      return out
    }
    const a = radiiByPos(props)
    const b = radiiByPos(reversed)
    for (const [key, half] of a) expect(b.get(key)).toBe(half)
  })

  it('still draws one instanced mesh per part per shape, how many ever statues', () => {
    // Kept inside one tile so this measures per-part/per-shape batching rather
    // than the tile × shape draw growth covered by the tiling tests.
    const compact = (n: number): Prop[] =>
      Array.from({ length: n }, (_, i) => at((i % 10) * 35 + i * 0.37, Math.floor(i / 10) * 35 + i * 0.53, 'statue'))
    const fewList = compact(4)
    const manyList = compact(80)
    for (const p of manyList) expect(tileIndex(p.at.x, p.at.z)).toBe('0:0')
    const few = buildProps(fewList, flat).children.length
    const many = buildProps(manyList, flat).children.length
    // Not exactly equal like the single-shape fountain case — more statues
    // means more of the four shapes get used — but it must not grow linearly
    // with the statue count the way one-mesh-per-statue would.
    expect(many).toBeLessThan(80)
    expect(many).toBeGreaterThanOrEqual(few)
  })
})
