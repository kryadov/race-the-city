import { describe, it, expect } from 'vitest'
import { BASE_RADIUS, chooseRadius, extentFor, groundSegmentsFor, radiusFromProbe } from '../../src/world/mapSize'

describe('mapSize', () => {
  it('keeps a village at 1000, grows a town to 1500 and a capital to 2000', () => {
    expect(chooseRadius({ buildings: 2, roads: 3 }, { buildings: 0, roads: 0 })).toBe(1000)
    expect(chooseRadius({ buildings: 60, roads: 30 }, { buildings: 5, roads: 2 })).toBe(1500)
    expect(chooseRadius({ buildings: 60, roads: 30 }, { buildings: 200, roads: 90 })).toBe(2000)
  })

  it('falls back to the baseline 1 km radius when the probe failed (null)', () => {
    expect(radiusFromProbe(null)).toBe(BASE_RADIUS)
    expect(BASE_RADIUS).toBe(1000)
  })

  it('picks from a successful probe with the same rules as chooseRadius', () => {
    expect(radiusFromProbe({ ring1500: { buildings: 2, roads: 3 }, ring2000: { buildings: 0, roads: 0 } })).toBe(1000)
    expect(radiusFromProbe({ ring1500: { buildings: 60, roads: 30 }, ring2000: { buildings: 5, roads: 2 } })).toBe(1500)
    expect(radiusFromProbe({ ring1500: { buildings: 60, roads: 30 }, ring2000: { buildings: 200, roads: 90 } })).toBe(2000)
  })

  it('derives edges from radius matching today at 1000', () => {
    expect(extentFor(1000)).toEqual({ radius: 1000, edgeSoft: 965, edgeHard: 990, reachBound: 945, mistHalf: 994 })
    expect(extentFor(2000).edgeHard).toBeCloseTo(1980)
  })

  it('keeps the ground cell size constant across radii', () => {
    expect([groundSegmentsFor(1000), groundSegmentsFor(1500), groundSegmentsFor(2000)]).toEqual([160, 240, 320])
  })
})
