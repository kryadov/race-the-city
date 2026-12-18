import { describe, it, expect } from 'vitest'
import * as THREE from 'three'
import { buildGround, snowed, SURFACE_COLORS } from '../../src/world/ground'
import { FlatProvider } from '../../src/terrain/flat'
import type { Surface, Vec2 } from '../../src/geo/types'

const provider = new FlatProvider()
const HALF = 100
const SEGMENTS = 20 // 21×21 grid, one vertex every 10m across [-100, 100]

/** A closed axis-aligned rectangle ring covering [x0,x1] × [z0,z1]. */
function rect(x0: number, z0: number, x1: number, z1: number): Vec2[] {
  return [
    { x: x0, z: z0 },
    { x: x1, z: z0 },
    { x: x1, z: z1 },
    { x: x0, z: z1 },
  ]
}

const colorOf = (mesh: THREE.Mesh): THREE.BufferAttribute =>
  mesh.geometry.getAttribute('color') as THREE.BufferAttribute

/** Every distinct vertex colour in the ground mesh, as float-triple keys. */
function distinctColors(mesh: THREE.Mesh): Set<string> {
  const col = colorOf(mesh)
  const seen = new Set<string>()
  for (let i = 0; i < col.count; i++) {
    seen.add(`${col.getX(i).toFixed(4)},${col.getY(i).toFixed(4)},${col.getZ(i).toFixed(4)}`)
  }
  return seen
}

/** True when some vertex carries exactly this colour (Float32 tolerance). */
function hasColor(mesh: THREE.Mesh, c: THREE.Color): boolean {
  const col = colorOf(mesh)
  const near = (a: number, b: number): boolean => Math.abs(a - b) < 1e-4
  for (let i = 0; i < col.count; i++) {
    if (near(col.getX(i), c.r) && near(col.getY(i), c.g) && near(col.getZ(i), c.b)) return true
  }
  return false
}

describe('buildGround land-use surfaces', () => {
  it('paints each land-use kind as its own distinct tint', () => {
    // Four non-overlapping vertical bands, one per surface kind, with bare ground
    // in the gaps between them.
    const surfaces: Surface[] = [
      { kind: 'farmland', ring: rect(-90, -90, -60, 90) },
      { kind: 'meadow', ring: rect(-40, -90, -20, 90) },
      { kind: 'orchard', ring: rect(10, -90, 30, 90) },
      { kind: 'residential', ring: rect(60, -90, 90, 90) },
    ]
    const mesh = buildGround(provider, HALF, [], surfaces, SEGMENTS)

    for (const kind of ['farmland', 'meadow', 'orchard', 'residential'] as const) {
      expect(hasColor(mesh, SURFACE_COLORS[kind])).toBe(true)
    }
    // base ground + four surface tints = five distinct colours, all separate.
    expect(distinctColors(mesh).size).toBe(5)
  })

  it('lets a surface tint override the park green where they overlap', () => {
    const ring = rect(-90, -90, 90, 90) // one region, tagged both ways
    const green: Vec2[][] = [ring]
    const surfaces: Surface[] = [{ kind: 'orchard', ring }]
    const mesh = buildGround(provider, HALF, green, surfaces, SEGMENTS)

    // Surfaces are tested before green, so the more specific orchard tint wins and
    // the generic park GREEN never lands on a vertex the orchard already claimed.
    expect(hasColor(mesh, SURFACE_COLORS.orchard)).toBe(true)
    const green4c42 = new THREE.Color(0x4c7a42)
    expect(hasColor(mesh, green4c42)).toBe(false)
  })

  it('is bare single-colour ground when given no green and no surfaces', () => {
    // Also pins the default: surfaces is optional, so the day-one call still works.
    const mesh = buildGround(provider, HALF, [], [], SEGMENTS)
    expect(distinctColors(mesh).size).toBe(1)
    for (const c of Object.values(SURFACE_COLORS)) expect(hasColor(mesh, c)).toBe(false)
  })

  it('overrides only the surface kinds it is handed, leaving the rest at their base tint', () => {
    const surfaces: Surface[] = [
      { kind: 'farmland', ring: rect(-90, -90, -40, 90) },
      { kind: 'meadow', ring: rect(-20, -90, 20, 90) },
      { kind: 'orchard', ring: rect(50, -90, 90, 90) },
    ]
    const winterFarm = new THREE.Color(0x9c8d6e) // season.ts winter crop
    const winterMeadow = new THREE.Color(0x83836e) // season.ts winter pasture
    const mesh = buildGround(provider, HALF, [], surfaces, SEGMENTS, new THREE.Color(0x4c7a42), {
      farmland: winterFarm,
      meadow: winterMeadow,
    })
    // farmland & meadow wear the winter overrides...
    expect(hasColor(mesh, winterFarm)).toBe(true)
    expect(hasColor(mesh, winterMeadow)).toBe(true)
    expect(hasColor(mesh, SURFACE_COLORS.farmland)).toBe(false) // base summer khaki gone
    expect(hasColor(mesh, SURFACE_COLORS.meadow)).toBe(false)
    // ...but orchard, not overridden, keeps its year-round tint.
    expect(hasColor(mesh, SURFACE_COLORS.orchard)).toBe(true)
  })

  it('paints park lawns the seasonal grass colour it is given', () => {
    const green: Vec2[][] = [rect(-90, -90, 90, 90)]
    const summer = new THREE.Color(0x4c7a42) // the default (summer) park green
    const autumn = new THREE.Color(0x7d7a45) // season.ts autumn grass

    // Default: no grass argument → the year-round summer green, unchanged.
    const dflt = buildGround(provider, HALF, green, [], SEGMENTS)
    expect(hasColor(dflt, summer)).toBe(true)
    expect(hasColor(dflt, autumn)).toBe(false)

    // Given autumn's grass, the park wears it instead of the summer green.
    const fall = buildGround(provider, HALF, green, [], SEGMENTS, autumn)
    expect(hasColor(fall, autumn)).toBe(true)
    expect(hasColor(fall, summer)).toBe(false)
  })

  it('adds no extra draw — every tint rides the one ground mesh', () => {
    // The whole point of vertex-colour tinting: still a single mesh, one draw,
    // whatever land-use areas are painted on it.
    const surfaces: Surface[] = [
      { kind: 'farmland', ring: rect(-90, -90, -60, 90) },
      { kind: 'residential', ring: rect(60, -90, 90, 90) },
    ]
    const mesh = buildGround(provider, HALF, [rect(-40, -90, -20, 90)], surfaces, SEGMENTS)
    expect(mesh).toBeInstanceOf(THREE.Mesh)
    expect((mesh.material as THREE.MeshStandardMaterial).vertexColors).toBe(true)
  })
})

/** The colour painted on the ground vertex at world (x, z). */
function colorAt(mesh: THREE.Mesh, x: number, z: number): { r: number; g: number; b: number } {
  const pos = mesh.geometry.getAttribute('position') as THREE.BufferAttribute
  const col = colorOf(mesh)
  for (let i = 0; i < pos.count; i++) {
    if (Math.abs(pos.getX(i) - x) < 1e-3 && Math.abs(pos.getZ(i) - z) < 1e-3) {
      return { r: col.getX(i), g: col.getY(i), b: col.getZ(i) }
    }
  }
  throw new Error(`no vertex at (${x}, ${z})`)
}

const nearColor = (a: { r: number; g: number; b: number }, c: THREE.Color): boolean =>
  Math.abs(a.r - c.r) < 1e-4 && Math.abs(a.g - c.g) < 1e-4 && Math.abs(a.b - c.b) < 1e-4

describe('buildGround spatial indexing', () => {
  it('keeps surface priority when two surfaces overlap: earlier wins, outer still tints, bare stays bare', () => {
    // Small meadow nested inside a large farmland ring. Listed first = higher
    // priority, so the overlap wears meadow; farmland keeps the rest of its ring;
    // outside both is bare ground.
    const surfaces: Surface[] = [
      { kind: 'meadow', ring: rect(-30, -30, 30, 30) },
      { kind: 'farmland', ring: rect(-80, -80, 80, 80) },
    ]
    const mesh = buildGround(provider, HALF, [], surfaces, SEGMENTS)
    const bare = new THREE.Color(0x5a7d4f)

    expect(nearColor(colorAt(mesh, 0, 0), SURFACE_COLORS.meadow)).toBe(true) // inside both
    expect(nearColor(colorAt(mesh, 50, 50), SURFACE_COLORS.farmland)).toBe(true) // outer only
    expect(nearColor(colorAt(mesh, 90, 90), bare)).toBe(true) // outside both
  })

  it('colors a polygon whose bbox straddles grid-cell borders on both sides', () => {
    // HALF=100, SEGMENTS=20 → cell = max(40, 200/20*4) = 40, so borders sit at
    // -60, -20, 20, 60. This ring spans the border at 20 and has inside vertices
    // at x=0 (cell [-20,20)) and x=30 (cell [20,60)) — both must be tinted.
    const surfaces: Surface[] = [{ kind: 'residential', ring: rect(-15, -15, 35, 35) }]
    const mesh = buildGround(provider, HALF, [], surfaces, SEGMENTS)

    expect(nearColor(colorAt(mesh, -10, -10), SURFACE_COLORS.residential)).toBe(true)
    expect(nearColor(colorAt(mesh, 0, 0), SURFACE_COLORS.residential)).toBe(true)
    expect(nearColor(colorAt(mesh, 30, 30), SURFACE_COLORS.residential)).toBe(true)
    expect(nearColor(colorAt(mesh, 50, 50), new THREE.Color(0x5a7d4f))).toBe(true)
  })

  it('colors vertices far from a polygon bbox corner across many cells', () => {
    // Guards an index that only registers a polygon in one cell (e.g. its bbox
    // min-corner cell): this ring's inside vertices reach (90, 90), many cells
    // away from its bbox min corner at (10, 10).
    const surfaces: Surface[] = [{ kind: 'meadow', ring: rect(10, 10, 95, 95) }]
    const mesh = buildGround(provider, HALF, [], surfaces, SEGMENTS)

    expect(nearColor(colorAt(mesh, 20, 20), SURFACE_COLORS.meadow)).toBe(true)
    expect(nearColor(colorAt(mesh, 60, 70), SURFACE_COLORS.meadow)).toBe(true)
    expect(nearColor(colorAt(mesh, 90, 90), SURFACE_COLORS.meadow)).toBe(true)
    expect(nearColor(colorAt(mesh, 0, 90), new THREE.Color(0x5a7d4f))).toBe(true)
  })
})

describe('snowed', () => {
  it('leaves a colour untouched at amount 0, whitens it at 1', () => {
    const grass = new THREE.Color(0x4c7a42)
    expect(snowed(grass, 0).getHex()).toBe(grass.getHex())
    const full = snowed(grass, 1)
    // At full cover it is (near) the cool snow white — bright on every channel.
    // (three stores colour linearly, so the sRGB white ~0xf2f4f8 reads ~0.87.)
    expect(full.r).toBeGreaterThan(0.8)
    expect(full.g).toBeGreaterThan(0.8)
    expect(full.b).toBeGreaterThan(0.8)
  })

  it('does not mutate the input colour', () => {
    const base = new THREE.Color(0x4c7a42)
    const hex = base.getHex()
    snowed(base, 1)
    expect(base.getHex()).toBe(hex) // the module constants must never be clobbered
  })

  it('rises monotonically toward white with more snow', () => {
    const grass = new THREE.Color(0x4c7a42)
    const light = snowed(grass, 0.3)
    const heavy = snowed(grass, 0.8)
    expect(heavy.r).toBeGreaterThan(light.r)
    expect(heavy.g).toBeGreaterThan(light.g)
    expect(heavy.b).toBeGreaterThan(light.b)
  })
})

describe('buildGround snow cover', () => {
  it('dusts the whole ground toward white when snow is on', () => {
    const green: Vec2[][] = [rect(-90, -90, 0, 90)]
    const surfaces: Surface[] = [{ kind: 'farmland', ring: rect(10, -90, 90, 90) }]
    const bare = buildGround(provider, HALF, green, surfaces, SEGMENTS)
    const snowy = buildGround(provider, HALF, green, surfaces, SEGMENTS, new THREE.Color(0x4c7a42), {}, 0.7)

    // None of the bare (summer) tints survive under a heavy snow — base ground,
    // lawn and field are all lerped toward white.
    expect(hasColor(snowy, new THREE.Color(0x5a7d4f)), 'bare ground tint gone').toBe(false)
    expect(hasColor(snowy, new THREE.Color(0x4c7a42)), 'summer grass gone').toBe(false)
    expect(hasColor(snowy, SURFACE_COLORS.farmland), 'summer farmland gone').toBe(false)
    // Every snowed colour is brighter than its bare original: overall the mesh
    // lightened. Compare the mean luminance across all vertices.
    const meanLum = (m: THREE.Mesh): number => {
      const col = colorOf(m)
      let s = 0
      for (let i = 0; i < col.count; i++) s += col.getX(i) + col.getY(i) + col.getZ(i)
      return s / col.count
    }
    expect(meanLum(snowy)).toBeGreaterThan(meanLum(bare))
  })

  it('is exactly the bare ground at snow 0 (summer leaves it untouched)', () => {
    const green: Vec2[][] = [rect(-90, -90, 90, 90)]
    const a = buildGround(provider, HALF, green, [], SEGMENTS)
    const b = buildGround(provider, HALF, green, [], SEGMENTS, new THREE.Color(0x4c7a42), {}, 0)
    expect(distinctColors(a)).toEqual(distinctColors(b))
    expect(hasColor(b, new THREE.Color(0x4c7a42))).toBe(true) // summer grass intact
  })
})
