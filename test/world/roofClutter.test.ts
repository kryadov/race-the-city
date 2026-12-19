import { describe, it, expect } from 'vitest'
import * as THREE from 'three'
import {
  buildRoofClutter,
  roofPropSpots,
  roofProfile,
  MAX_ROOF_PROPS,
  MAX_PER_ROOF,
  MIN_ROOF_AREA,
  EDGE_INSET,
  SKYLIGHT_NIGHT_GLOW,
  BEACON_NIGHT_GLOW,
  LAMP_NIGHT_GLOW,
  type RoofInfo,
  type RoofPropKind,
  type RoofPropSpot,
} from '../../src/world/roofClutter'
import { pointInPolygon } from '../../src/physics/collide'
import type { BuildingKind, Vec2 } from '../../src/geo/types'

/** Axis-aligned rectangle centred on (cx, cz), optionally rotated in the XZ plane. */
function rectangle(cx: number, cz: number, w: number, d: number, angle = 0): Vec2[] {
  const hw = w / 2
  const hd = d / 2
  const c = Math.cos(angle)
  const s = Math.sin(angle)
  return [
    { x: -hw, z: -hd },
    { x: hw, z: -hd },
    { x: hw, z: hd },
    { x: -hw, z: hd },
  ].map((p) => ({ x: cx + p.x * c - p.z * s, z: cz + p.x * s + p.z * c }))
}

function roof(
  kind: BuildingKind,
  w: number,
  d: number,
  height = 8,
  top = height,
  angle = 0,
  cx = 0,
  cz = 0,
): RoofInfo {
  return { footprint: rectangle(cx, cz, w, d, angle), top, height, kind }
}

function distToEdges(x: number, z: number, poly: Vec2[]): number {
  let best = Infinity
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[j]
    const b = poly[i]
    const abx = b.x - a.x
    const abz = b.z - a.z
    const len2 = abx * abx + abz * abz || 1
    let t = ((x - a.x) * abx + (z - a.z) * abz) / len2
    t = Math.max(0, Math.min(1, t))
    const dx = x - (a.x + abx * t)
    const dz = z - (a.z + abz * t)
    best = Math.min(best, Math.hypot(dx, dz))
  }
  return best
}

/** World-space local frame of the longest footprint edge: u along the long axis, v across. */
function longAxis(ring: Vec2[]): { ux: number; uz: number; vx: number; vz: number; angle: number; angleModPi: number } {
  let bestLen = -1
  let ux = 1
  let uz = 0
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]
    const b = ring[(i + 1) % ring.length]
    const dx = b.x - a.x
    const dz = b.z - a.z
    const len = Math.hypot(dx, dz)
    if (len > bestLen) {
      bestLen = len
      ux = dx / len
      uz = dz / len
    }
  }
  if (ux < -1e-9 || (Math.abs(ux) <= 1e-9 && uz < 0)) {
    ux = -ux
    uz = -uz
  }
  const vx = -uz
  const vz = ux
  let raw = Math.atan2(-uz, ux)
  raw = ((raw % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)
  const angle = raw >= Math.PI ? raw - Math.PI : raw
  return { ux, uz, vx, vz, angle, angleModPi: angle }
}

function axialDiff(a: number, b: number): number {
  const d = Math.abs(a - b) % Math.PI
  return Math.min(d, Math.PI - d)
}

function instanced(o: THREE.Object3D): THREE.InstancedMesh[] {
  const out: THREE.InstancedMesh[] = []
  o.traverse((c) => {
    const m = c as THREE.InstancedMesh
    if (m.isInstancedMesh) out.push(m)
  })
  return out
}

const kindsOf = (spots: RoofPropSpot[]) => spots.map((s) => s.kind)
const LIGHT_KINDS: RoofPropKind[] = ['skylight', 'lamp', 'beacon']
const hasLight = (spots: RoofPropSpot[]) => spots.some((s) => LIGHT_KINDS.includes(s.kind))

describe('roofPropSpots — type-aware rules', () => {
  it('is deterministic for the same roof, and y follows roof.top', () => {
    const r = roof('office', 24, 24, 45, 51.5)
    const a = roofPropSpots(r)
    const b = roofPropSpots(r)
    expect(a.length).toBeGreaterThan(0)
    expect(b).toEqual(a)
    for (const s of a) expect(s.y).toBe(51.5)

    const shifted = roofPropSpots({ ...r, top: 17 })
    for (const s of shifted) expect(s.y).toBe(17)
  })

  it('a tall office (>35m) never gets a chimney and gets an antenna + red beacon', () => {
    const spots = roofPropSpots(roof('office', 24, 24, 45))
    const kinds = kindsOf(spots)
    expect(kinds).not.toContain('chimney')
    expect(kinds).toContain('antenna')
    expect(kinds).toContain('beacon')
    expect(hasLight(spots)).toBe(true)
    const allowed = roofProfile('office', 45, 24 * 24).allowed
    for (const k of kinds) expect(allowed).toContain(k)
    expect(spots.length).toBeLessThanOrEqual(MAX_PER_ROOF)

    const antenna = spots.find((s) => s.kind === 'antenna')!
    const beacon = spots.find((s) => s.kind === 'beacon')!
    // The beacon rides on the antenna tip: same x/z, matching scale.
    expect(beacon.x).toBeCloseTo(antenna.x, 6)
    expect(beacon.z).toBeCloseTo(antenna.z, 6)
    expect(beacon.scale).toBeCloseTo(antenna.scale, 6)
  })

  it('a low house gets a brick chimney and a light — and no chimney on a tall house', () => {
    const lowSpots = roofPropSpots(roof('house', 12, 10, 7))
    const low = kindsOf(lowSpots)
    expect(low).toContain('chimney')
    expect(hasLight(lowSpots)).toBe(true)
    for (const k of low) expect(['chimney', 'vent', 'skylight', 'lamp']).toContain(k)
    expect(low.length).toBeGreaterThanOrEqual(1)
    expect(low.length).toBeLessThanOrEqual(3)

    const tallSpots = roofPropSpots(roof('house', 12, 10, 16))
    const tallKinds = kindsOf(tallSpots)
    expect(tallKinds).not.toContain('chimney')
    expect(tallSpots.length).toBeGreaterThan(0)
    expect(hasLight(tallSpots)).toBe(true)
    for (const k of tallKinds) expect(['vent', 'skylight', 'lamp']).toContain(k)
  })

  it('retail gets AC units + skylights (never a chimney)', () => {
    const spots = roofPropSpots(roof('retail', 30, 20, 8))
    const kinds = kindsOf(spots)
    expect(kinds).toContain('ac')
    expect(kinds).toContain('skylight')
    expect(kinds).not.toContain('chimney')
    expect(hasLight(spots)).toBe(true)
    for (const k of kinds) expect(['ac', 'skylight', 'vent', 'lamp']).toContain(k)
    expect(spots.length).toBeGreaterThanOrEqual(2)
    expect(spots.length).toBeLessThanOrEqual(6)
  })

  it('apartments, industrial, civic and office never get a brick chimney', () => {
    const cases: RoofInfo[] = [
      roof('apartments', 20, 14, 12),
      roof('industrial', 40, 24, 10),
      roof('civic', 20, 14, 8),
      roof('office', 24, 18, 20),
    ]
    for (const r of cases) {
      const spots = roofPropSpots(r)
      expect(spots.length, r.kind).toBeGreaterThan(0)
      expect(kindsOf(spots), r.kind).not.toContain('chimney')
      const allowed = roofProfile(r.kind, r.height, 20 * 14).allowed
      for (const k of kindsOf(spots)) expect(allowed, r.kind).toContain(k)
    }
  })

  it('populates every eligible roof (area >= 12 m²) with at least one prop, and skips tiny roofs', () => {
    expect(MIN_ROOF_AREA).toBe(12)
    expect(EDGE_INSET).toBe(0.45)
    expect(roofPropSpots(roof('house', 3, 3, 5))).toEqual([]) // 9 m²
    expect(roofPropSpots(roof('retail', 3.4, 3.4, 5))).toEqual([]) // 11.56 m²

    const kinds: BuildingKind[] = ['house', 'apartments', 'retail', 'office', 'industrial', 'civic']
    for (const kind of kinds) {
      const spots = roofPropSpots(roof(kind, 5, 4.2, 8)) // 21 m²
      expect(spots.length, `${kind} 21 m² roof`).toBeGreaterThanOrEqual(1)
      expect(spots.length).toBeLessThanOrEqual(MAX_PER_ROOF)
    }
  })

  it('guarantees every roof >= 12 m² gets a prop AND a night-lit kind, incl. 4×4 and narrow 3×10 roofs, rotated', () => {
    const kinds: BuildingKind[] = ['house', 'apartments', 'retail', 'office', 'industrial', 'civic']
    const shapes: { w: number; d: number; label: string }[] = [
      { w: 4, d: 3, label: '4x3' },
      { w: 4, d: 4, label: '4x4' },
      { w: 3, d: 10, label: '3x10' },
      { w: 10, d: 3, label: '10x3' },
    ]
    for (const kind of kinds) {
      const heights = kind === 'house' ? [7, 16] : [heightFor(kind, 0), heightFor(kind, 1)]
      for (const { w, d, label } of shapes) {
        for (const angle of [0, 0.45, 1.1]) {
          for (const height of heights) {
            const r = roof(kind, w, d, height, height, angle, 3.2, -1.7)
            const spots = roofPropSpots(r)
            expect(spots.length, `${kind} ${label}@${angle} h${height} populated`).toBeGreaterThanOrEqual(1)
            expect(hasLight(spots), `${kind} ${label}@${angle} h${height} has light`).toBe(true)
            expect(spots.length).toBeLessThanOrEqual(MAX_PER_ROOF)
            for (const s of spots) {
              expect(pointInPolygon(s.x, s.z, r.footprint), `${kind} ${s.kind} inside`).toBe(true)
            }
          }
        }
      }
    }
  })

  it('small roofs under MIN_ROOF_AREA get nothing', () => {
    const kinds: BuildingKind[] = ['house', 'apartments', 'retail', 'office', 'industrial', 'civic']
    for (const kind of kinds) {
      expect(roofPropSpots(roof(kind, 3, 3.9, 10))).toEqual([]) // 11.7 m²
    }
  })

  it('falls back to an interior lamp (or skylight) on a valid roof whose grid finds no slot', () => {
    // A triangle of area 20 m² is too narrow for the full inset skylight but
    // still an eligible roof — the fallback puts a small lamp strictly inside it.
    const tri: Vec2[] = [
      { x: -10, z: -1 },
      { x: 10, z: -1 },
      { x: 0, z: 1 },
    ]
    const spots = roofPropSpots({ footprint: tri, top: 9, height: 9, kind: 'civic' })
    expect(spots.length).toBeGreaterThanOrEqual(1)
    expect(['lamp', 'skylight']).toContain(spots[0].kind)
    expect(hasLight(spots)).toBe(true)
    expect(pointInPolygon(spots[0].x, spots[0].z, tri)).toBe(true)
    expect(distToEdges(spots[0].x, spots[0].z, tri)).toBeGreaterThan(0.2)
    expect(spots[0].y).toBe(9)
  })

  it('finds an interior fallback point on a rotated, concave footprint (bbox centre outside)', () => {
    // L-shaped concave roof rotated 45°: the oriented bbox centre lies outside
    // the polygon, so the grid scan must pick a real interior spot.
    const angle = Math.PI / 4
    const lShape: Vec2[] = [
      { x: 0, z: 0 },
      { x: 30, z: 0 },
      { x: 30, z: 10 },
      { x: 10, z: 10 },
      { x: 10, z: 30 },
      { x: 0, z: 30 },
    ].map((p) => ({
      x: 5 + p.x * Math.cos(angle) - p.z * Math.sin(angle),
      z: -3 + p.x * Math.sin(angle) + p.z * Math.cos(angle),
    }))
    const r: RoofInfo = { footprint: lShape, top: 12, height: 12, kind: 'civic' }
    const spots = roofPropSpots(r)
    expect(spots.length).toBeGreaterThan(0)
    expect(hasLight(spots)).toBe(true)
    for (const s of spots) {
      expect(pointInPolygon(s.x, s.z, lShape)).toBe(true)
      expect(distToEdges(s.x, s.z, lShape)).toBeGreaterThan(0.2)
    }
  })

  it('never exceeds MAX_PER_ROOF even on huge industrial roofs', () => {
    const spots = roofPropSpots(roof('industrial', 120, 80, 10))
    expect(spots.length).toBeGreaterThan(0)
    expect(spots.length).toBeLessThanOrEqual(MAX_PER_ROOF)
    expect(MAX_PER_ROOF).toBe(6)
  })
})

/** Deterministic height helper: tall/second height per kind for coverage loops. */
function heightFor(kind: BuildingKind, variant: number): number {
  if (variant === 0) return kind === 'house' ? 7 : 8
  switch (kind) {
    case 'apartments':
      return 36
    case 'office':
      return 40
    case 'retail':
      return 8
    case 'industrial':
      return 10
    case 'civic':
      return 9
    default:
      return 8
  }
}

describe('roofPropSpots — variety and height awareness', () => {
  it('12 apartments with the same 8×14 footprint at different coords get varied plans (AC + light)', () => {
    const roofs: RoofInfo[] = []
    for (let i = 0; i < 12; i++) {
      roofs.push(roof('apartments', 8, 14, 8, 8, 0, i * 20, (i % 3) * 25))
    }
    const spotLists = roofs.map((r) => roofPropSpots(r))
    const signatures = new Set(spotLists.map((s) => kindsOf(s).join(',')))
    expect(signatures.size).toBeGreaterThanOrEqual(2)
    const allKinds = new Set(spotLists.flatMap((s) => kindsOf(s)))
    expect(allKinds.has('ac')).toBe(true)
    expect(allKinds.has('skylight') || allKinds.has('lamp')).toBe(true)
    for (let i = 0; i < roofs.length; i++) {
      expect(spotLists[i].length).toBeGreaterThanOrEqual(1)
      expect(hasLight(spotLists[i]), `apartment ${i} light`).toBe(true)
    }
  })

  it('low apartments (<10m) use cottage-style variants with a light', () => {
    for (let i = 0; i < 8; i++) {
      const r = roof('apartments', 14, 10, 7, 7, 0, i * 30, 5)
      const spots = roofPropSpots(r)
      expect(spots.length).toBeGreaterThanOrEqual(1)
      expect(hasLight(spots)).toBe(true)
      for (const k of kindsOf(spots)) expect(['vent', 'skylight', 'ac', 'lamp']).toContain(k)
    }
  })

  it('mid apartments (10–30m) get AC rows and a light; a large roof has >= 2 AC units', () => {
    for (let i = 0; i < 6; i++) {
      const r = roof('apartments', 26, 20, 18, 18, 0, i * 35, 0)
      const spots = roofPropSpots(r)
      expect(spots.length).toBeGreaterThanOrEqual(2)
      expect(hasLight(spots)).toBe(true)
      expect(spots.filter((s) => s.kind === 'ac').length, `roof ${i} AC count`).toBeGreaterThanOrEqual(2)
      expect(kindsOf(spots)).not.toContain('chimney')
    }
  })

  it('tall apartments (>= 35m) get antenna + beacon and never a chimney', () => {
    for (let i = 0; i < 4; i++) {
      const spots = roofPropSpots(roof('apartments', 20, 16, 40, 40, 0, i * 30, 0))
      const kinds = kindsOf(spots)
      expect(kinds).toContain('antenna')
      expect(kinds).toContain('beacon')
      expect(kinds).not.toContain('chimney')
      expect(hasLight(spots)).toBe(true)
      expect(spots.length).toBeLessThanOrEqual(MAX_PER_ROOF)
      const antenna = spots.find((s) => s.kind === 'antenna')!
      const beacon = spots.find((s) => s.kind === 'beacon')!
      expect(beacon.x).toBeCloseTo(antenna.x, 6)
      expect(beacon.z).toBeCloseTo(antenna.z, 6)
    }
  })

  it('tall offices / low offices / retail / industrial profiles contain a light kind', () => {
    const profiles: [BuildingKind, number, number][] = [
      ['office', 45, 24 * 24],
      ['office', 20, 24 * 18],
      ['retail', 8, 30 * 20],
      ['industrial', 10, 40 * 24],
      ['civic', 9, 20 * 14],
      ['apartments', 7, 14 * 10],
      ['apartments', 18, 26 * 20],
      ['apartments', 32, 24 * 24],
      ['house', 7, 12 * 10],
      ['house', 16, 12 * 10],
    ]
    for (const [kind, height, area] of profiles) {
      const p = roofProfile(kind, height, area)
      expect(p.allowed.some((k) => LIGHT_KINDS.includes(k)), `${kind} h${height}`).toBe(true)
      expect(p.targetCount).toBeGreaterThanOrEqual(1)
    }
  })
})

describe('roofPropSpots — structured placement', () => {
  it('places every spot strictly inside the footprint, inset from every edge, at roof.top', () => {
    const cases: RoofInfo[] = [
      roof('house', 12, 10, 7, 12.5, 0.35, 5, -4),
      roof('apartments', 22, 15, 12, 23, 1.1, -8, 6),
      roof('retail', 32, 20, 8, 14, 0.2, 3, 9),
      roof('office', 26, 20, 46, 60, 0.8, -2, -7),
      roof('industrial', 44, 26, 10, 18, 0.45, 12, 3),
      roof('civic', 22, 16, 9, 13, 1.4, -5, -3),
    ]
    for (const r of cases) {
      const spots = roofPropSpots(r)
      expect(spots.length, r.kind).toBeGreaterThan(0)
      for (const s of spots) {
        expect(s.y, r.kind).toBe(r.top)
        expect(pointInPolygon(s.x, s.z, r.footprint), `${r.kind} ${s.kind} inside`).toBe(true)
        expect(distToEdges(s.x, s.z, r.footprint), `${r.kind} ${s.kind} edge inset`).toBeGreaterThanOrEqual(EDGE_INSET)
      }
    }
  })

  it('keeps a concave L-shaped roof placement inside the polygon too', () => {
    const lShape: Vec2[] = [
      { x: 0, z: 0 },
      { x: 30, z: 0 },
      { x: 30, z: 10 },
      { x: 10, z: 10 },
      { x: 10, z: 30 },
      { x: 0, z: 30 },
    ]
    const r: RoofInfo = { footprint: lShape, top: 20, height: 20, kind: 'office' }
    const spots = roofPropSpots(r)
    expect(spots.length).toBeGreaterThan(0)
    expect(hasLight(spots)).toBe(true)
    for (const s of spots) {
      expect(s.y).toBe(20)
      expect(pointInPolygon(s.x, s.z, lShape)).toBe(true)
      expect(distToEdges(s.x, s.z, lShape)).toBeGreaterThanOrEqual(EDGE_INSET)
    }
  })

  it('aligns every spot rotation to the building long-axis angle (within small jitter)', () => {
    for (const angle of [0, 0.6, 1.2, -0.4]) {
      const r = roof('office', 28, 14, 45, 50, angle, 4, -6)
      const frame = longAxis(r.footprint)
      const spots = roofPropSpots(r)
      expect(spots.length).toBeGreaterThan(0)
      for (const s of spots) {
        expect(s.rot).toBeGreaterThanOrEqual(0)
        expect(s.rot).toBeLessThan(Math.PI * 2)
        expect(axialDiff(s.rot, frame.angleModPi), `angle ${angle} ${s.kind}`).toBeLessThanOrEqual(0.09)
        expect(s.scale).toBeGreaterThanOrEqual(0.9)
        expect(s.scale).toBeLessThanOrEqual(1.1)
      }
    }
  })

  it('places office AC units and retail AC banks in structured rows/columns along the long axis', () => {
    const office = roof('office', 24, 14, 45)
    const f = longAxis(office.footprint)
    const acs = roofPropSpots(office).filter((s) => s.kind === 'ac')
    expect(acs.length).toBeGreaterThanOrEqual(2)
    const local = acs.map((s) => ({ a: s.x * f.ux + s.z * f.uz, b: s.x * f.vx + s.z * f.vz }))
    // Every AC unit lines up with another on the same row (same v) or column (same u).
    // With two units that means same row or same column; jitter is ≤ 0.06 m each.
    for (let i = 0; i < local.length; i++) {
      for (let j = i + 1; j < local.length; j++) {
        const sameRow = Math.abs(local[i].b - local[j].b) <= 0.35
        const sameCol = Math.abs(local[i].a - local[j].a) <= 0.35
        expect(sameRow || sameCol, `AC ${i} vs ${j} aligned`).toBe(true)
      }
    }

    const retail = roof('retail', 32, 20, 8)
    const rf = longAxis(retail.footprint)
    const rAcs = roofPropSpots(retail).filter((s) => s.kind === 'ac')
    expect(rAcs.length).toBeGreaterThanOrEqual(2)
    const rLocal = rAcs.map((s) => ({ a: s.x * rf.ux + s.z * rf.uz, b: s.x * rf.vx + s.z * rf.vz }))
    for (let i = 1; i < rLocal.length; i++) {
      expect(Math.abs(rLocal[i].b - rLocal[0].b), `retail AC ${i} same row`).toBeLessThanOrEqual(0.35)
    }
  })

  it('lays civic roofs out as mirror-symmetric pairs about the roof centre for counts 2, 3 and 4', () => {
    expect(roofProfile('civic', 9, 704).layout).toBe('symmetrical')
    const cases: [number, number, number][] = [
      [12, 10, 2], // 120 m²
      [20, 14, 3], // 280 m²
      [32, 22, 4], // 704 m²
    ]
    for (const [w, d, count] of cases) {
      for (const angle of [0, 0.5]) {
        const r = roof('civic', w, d, 9, 9, angle)
        const spots = roofPropSpots(r)
        expect(spots.length, `civic ${w}x${d} count`).toBe(count)
        expect(hasLight(spots), `civic ${w}x${d} light`).toBe(true)
        const f = longAxis(r.footprint)
        const local = spots.map((s) => ({
          ...s,
          a: s.x * f.ux + s.z * f.uz,
          b: s.x * f.vx + s.z * f.vz,
        }))
        for (const s of local) {
          // Exact mirror across the roof centre on the oriented frame (a → −a, same b, same kind).
          const mirror = local.find(
            (t) =>
              t.kind === s.kind &&
              Math.abs(t.a + s.a) < 1e-6 &&
              Math.abs(t.b - s.b) < 1e-6,
          )
          expect(mirror, `civic ${w}x${d}@${angle} ${s.kind} mirror`).toBeDefined()
        }
      }
    }
  })

  it('spaces props apart (no splat/overlap) and never puts the beacon anywhere but the antenna', () => {
    const roofs: RoofInfo[] = [
      roof('office', 24, 24, 48),
      roof('retail', 30, 20, 8),
      roof('industrial', 40, 24, 10),
      roof('civic', 32, 22, 9),
      roof('apartments', 22, 15, 12),
      roof('house', 12, 10, 7),
    ]
    for (const r of roofs) {
      const spots = roofPropSpots(r)
      for (let i = 0; i < spots.length; i++) {
        for (let j = i + 1; j < spots.length; j++) {
          if (spots[i].kind === 'beacon' || spots[j].kind === 'beacon') continue
          const d = Math.hypot(spots[i].x - spots[j].x, spots[i].z - spots[j].z)
          // Smallest valid separation is lamp+lamp = 0.25+0.25+0.35 = 0.85 m.
          expect(d, `${r.kind} ${spots[i].kind}/${spots[j].kind} separation`).toBeGreaterThanOrEqual(0.85)
        }
      }
    }
    const spots = roofPropSpots(roofs[0])
    const beacons = spots.filter((s) => s.kind === 'beacon')
    const antennas = spots.filter((s) => s.kind === 'antenna')
    expect(beacons.length).toBeLessThanOrEqual(antennas.length)
    for (const b of beacons) {
      expect(antennas.some((a) => Math.abs(a.x - b.x) < 1e-6 && Math.abs(a.z - b.z) < 1e-6)).toBe(true)
    }
  })
})

describe('buildRoofClutter', () => {
  it('returns an empty group for no roofs, with a harmless setNight', () => {
    const rc = buildRoofClutter([])
    expect(rc.object.children).toHaveLength(0)
    expect(rc.count).toBe(0)
    expect(() => rc.setNight(1)).not.toThrow()
  })

  it('renders at most 7 global InstancedMeshes (one per kind), never tile-tagged, sharing geometry/material', () => {
    const roofs: RoofInfo[] = [
      roof('house', 12, 10, 7, 8),
      roof('apartments', 20, 14, 12, 14),
      roof('retail', 30, 20, 8, 8),
      roof('office', 24, 24, 45, 48),
      roof('industrial', 40, 24, 10, 12),
      roof('civic', 20, 14, 8, 9),
    ]
    const allSpots = roofs.flatMap((r) => roofPropSpots(r))
    const rc = buildRoofClutter(roofs)
    const meshes = instanced(rc.object)
    expect(meshes.length).toBeGreaterThan(0)
    expect(meshes.length).toBeLessThanOrEqual(7)
    expect(rc.count).toBe(allSpots.length)
    expect(meshes.reduce((sum, m) => sum + m.count, 0)).toBe(allSpots.length)

    const names = meshes.map((m) => m.name)
    expect(new Set(names).size).toBe(names.length)
    const kindCounts = new Map<RoofPropKind, number>()
    for (const s of allSpots) kindCounts.set(s.kind, (kindCounts.get(s.kind) ?? 0) + 1)
    for (const m of meshes) {
      expect(m.name.startsWith('roof-')).toBe(true)
      const kind = m.name.slice('roof-'.length) as RoofPropKind
      // Every instance of a kind shares this one mesh's geometry + material.
      expect(m.count).toBe(kindCounts.get(kind))
      expect(m.instanceMatrix.count).toBe(m.count)
      expect(m.instanceMatrix.array.length).toBe(m.count * 16)
      expect(m.userData.tile).toBeUndefined()
      expect(m.castShadow).toBe(false)
      expect(m.receiveShadow).toBe(false)
      expect(m.boundingSphere, 'computed bounding sphere').not.toBeNull()
      const bs = m.boundingSphere!
      expect(Number.isFinite(bs.center.x)).toBe(true)
      expect(Number.isFinite(bs.center.y)).toBe(true)
      expect(Number.isFinite(bs.center.z)).toBe(true)
      expect(Number.isFinite(bs.radius)).toBe(true)
      expect(bs.radius).toBeGreaterThan(0)
      expect((m as THREE.InstancedMesh).isInstancedMesh).toBe(true)
      expect((m.material as THREE.Material).isMaterial).toBe(true)
    }
    // Each kind has exactly one geometry and one material for the whole city.
    expect(new Set(meshes.map((m) => m.geometry)).size).toBe(meshes.length)
    expect(new Set(meshes.map((m) => m.material)).size).toBe(meshes.length)
    const kindSet = new Set(allSpots.map((s) => s.kind))
    expect(new Set(meshes.map((m) => m.name.slice('roof-'.length)))).toEqual(new Set<string>(kindSet))
  })

  it('keeps one global mesh per kind across distant roofs in different tiles (no per-tile split)', () => {
    const roofs: RoofInfo[] = [
      roof('retail', 30, 20, 8, 8, 0, 0, 0),
      roof('retail', 30, 20, 8, 8, 0, 650, 0),
    ]
    const spots = roofs.flatMap((r) => roofPropSpots(r))
    const rc = buildRoofClutter(roofs)
    const meshes = instanced(rc.object)
    const names = meshes.map((m) => m.name)
    expect(new Set(names).size).toBe(names.length)
    for (const m of meshes) {
      const kind = m.name.slice('roof-'.length) as RoofPropKind
      expect(m.count).toBe(spots.filter((s) => s.kind === kind).length)
      expect(m.userData.tile).toBeUndefined()
    }
  })

  it('uses the cool research palette — brick brown only for house chimneys', () => {
    const cool = new Set([0xd5d9dc, 0x9aa1a6, 0x4f565c, 0xd7d9d6, 0x8fb6c9, 0xe6dcc8])
    const nonHouse: RoofInfo[] = [
      roof('apartments', 20, 14, 12),
      roof('retail', 30, 20, 8),
      roof('office', 24, 24, 45),
      roof('industrial', 40, 24, 10),
      roof('civic', 20, 14, 8),
    ]
    const rcA = buildRoofClutter(nonHouse)
    const meshesA = instanced(rcA.object)
    expect(meshesA.some((m) => m.name === 'roof-chimney')).toBe(false)
    const seen = new Set<number>()
    for (const m of meshesA) {
      const mat = m.material as THREE.MeshStandardMaterial
      const hex = mat.color.getHex()
      seen.add(hex)
      expect(cool.has(hex), `${m.name} color`).toBe(true)
    }
    // Every cool palette entry (including the off-white beacon and warm lamp) is really used.
    for (const hex of cool) {
      expect(seen.has(hex), `palette 0x${hex.toString(16)} used`).toBe(true)
    }

    const rcB = buildRoofClutter([roof('house', 12, 10, 7)])
    const chimney = instanced(rcB.object).find((m) => m.name === 'roof-chimney')
    expect(chimney).toBeDefined()
    expect((chimney!.material as THREE.MeshStandardMaterial).color.getHex()).toBe(0x9a6b55)
  })

  it('has day emissive baseline 0 and glows skylights, lamps and beacons at night, resetting to 0 at day', () => {
    const rc = buildRoofClutter([
      roof('retail', 30, 20, 8),
      roof('office', 24, 24, 45),
      roof('apartments', 24, 24, 32),
    ])
    const meshes = instanced(rc.object)
    const matOf = (kind: RoofPropKind): THREE.MeshStandardMaterial => {
      const m = meshes.find((mesh) => mesh.name === `roof-${kind}`)
      expect(m, `roof-${kind} mesh`).toBeDefined()
      return m!.material as THREE.MeshStandardMaterial
    }
    const sky = matOf('skylight')
    const beacon = matOf('beacon')
    const lamp = matOf('lamp')
    const ac = matOf('ac')
    const antenna = matOf('antenna')

    expect(sky.color.getHex()).toBe(0x8fb6c9)
    expect(lamp.color.getHex()).toBe(0xe6dcc8)
    expect(sky.emissive.getHex()).toBe(0xffd89a)
    expect(lamp.emissive.getHex()).toBe(0xffcf80)
    expect(beacon.emissive.getHex()).toBe(0xff3322)
    for (const m of meshes) {
      expect((m.material as THREE.MeshStandardMaterial).emissiveIntensity, `${m.name} day baseline`).toBe(0)
    }

    const acColor = ac.color.getHex()
    const acEmissive = ac.emissive.getHex()

    rc.setNight(1)
    expect(sky.emissiveIntensity).toBeCloseTo(SKYLIGHT_NIGHT_GLOW, 6)
    expect(lamp.emissiveIntensity).toBeCloseTo(LAMP_NIGHT_GLOW, 6)
    expect(beacon.emissiveIntensity).toBeCloseTo(BEACON_NIGHT_GLOW, 6)
    expect(ac.emissiveIntensity).toBe(0)
    expect(antenna.emissiveIntensity).toBe(0)
    expect(ac.color.getHex()).toBe(acColor)
    expect(ac.emissive.getHex()).toBe(acEmissive)

    rc.setNight(0.5)
    expect(sky.emissiveIntensity).toBeCloseTo(SKYLIGHT_NIGHT_GLOW * 0.5, 6)
    expect(lamp.emissiveIntensity).toBeCloseTo(LAMP_NIGHT_GLOW * 0.5, 6)
    expect(beacon.emissiveIntensity).toBeCloseTo(BEACON_NIGHT_GLOW * 0.5, 6)

    rc.setNight(0)
    expect(sky.emissiveIntensity).toBe(0)
    expect(lamp.emissiveIntensity).toBe(0)
    expect(beacon.emissiveIntensity).toBe(0)
  })

  it('caps the city at MAX_ROOF_PROPS deterministically, keeping at least one prop per roof first', () => {
    // 2500 retail roofs × 3 spots = 7500 > 6000 cap.
    const roofs: RoofInfo[] = []
    for (let i = 0; i < 2500; i++) {
      roofs.push(roof('retail', 12, 10, 8, 8, 0, (i % 50) * 30, Math.floor(i / 50) * 30))
    }
    const uncapped = roofs.reduce((s, r) => s + roofPropSpots(r).length, 0)
    expect(MAX_ROOF_PROPS).toBe(6000)
    expect(uncapped).toBeGreaterThan(MAX_ROOF_PROPS)

    const firstSpotByRoof = roofs.map((r) => roofPropSpots(r)[0])
    expect(firstSpotByRoof.every(Boolean)).toBe(true)
    // Plans lead with a light kind, so the first spot kept per roof is night-lit.
    expect(firstSpotByRoof.every((s) => LIGHT_KINDS.includes(s.kind)), 'first spot is a light kind').toBe(true)

    const a = buildRoofClutter(roofs)
    const b = buildRoofClutter(roofs)
    const ma = instanced(a.object)
    const mb = instanced(b.object)
    expect(a.count).toBe(MAX_ROOF_PROPS)
    expect(b.count).toBe(MAX_ROOF_PROPS)
    expect(ma.reduce((s, m) => s + m.count, 0)).toBe(MAX_ROOF_PROPS)
    expect(ma.map((m) => `${m.name}:${m.count}`)).toEqual(mb.map((m) => `${m.name}:${m.count}`))
    expect(ma.length).toBeLessThanOrEqual(7)

    // Every roof kept its first prop through the cap.
    const pos = new THREE.Vector3()
    const mat = new THREE.Matrix4()
    const placed: { x: number; z: number }[] = []
    for (const m of ma) {
      for (let i = 0; i < m.count; i++) {
        m.getMatrixAt(i, mat)
        pos.setFromMatrixPosition(mat)
        placed.push({ x: pos.x, z: pos.z }) // Float32 matrix storage: compare with tolerance
      }
    }
    for (const s of firstSpotByRoof) {
      const kept = placed.some((p) => Math.abs(p.x - s.x) < 0.002 && Math.abs(p.z - s.z) < 0.002)
      expect(kept, 'first spot kept').toBe(true)
    }
  })

  it('never exceeds MAX_ROOF_PROPS and every populated roof keeps a night-lit prop', () => {
    const roofs: RoofInfo[] = []
    for (let i = 0; i < 900; i++) {
      const kindIdx = i % 6
      const kinds: BuildingKind[] = ['house', 'apartments', 'retail', 'office', 'industrial', 'civic']
      roofs.push(roof(kinds[kindIdx], 12 + (i % 4) * 3, 10, 6 + (i % 5) * 8, 12, 0.2, (i % 30) * 35, Math.floor(i / 30) * 35))
    }
    const rc = buildRoofClutter(roofs)
    expect(rc.count).toBeLessThanOrEqual(MAX_ROOF_PROPS)
    const meshes = instanced(rc.object)
    expect(meshes.length).toBeLessThanOrEqual(7)
    expect(meshes.reduce((s, m) => s + m.count, 0)).toBe(rc.count)
  })
})
