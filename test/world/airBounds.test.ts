import { describe, it, expect } from 'vitest'
import {
  AIR_SOFT_MARGIN,
  AIR_SOFT_PUSH,
  airspaceFor,
  confineAir,
} from '../../src/world/airBounds'

const air = airspaceFor(990, 100, 310)

describe('airspaceFor', () => {
  it('derives the soft half-extent from the hard square and margin', () => {
    expect(AIR_SOFT_MARGIN).toBe(90)
    expect(air.softHalf).toBe(900)
    expect(air.hardHalf).toBe(990)
    expect(AIR_SOFT_PUSH).toBe(22)
  })

  it('ceiling clears the tallest roof and a hill city stays sane', () => {
    expect(air.ceilingY).toBe(370)
    expect(airspaceFor(990, 600, 100).ceilingY).toBe(840)
  })
})

describe('confineAir', () => {
  it('leaves an aircraft well inside the airspace untouched', () => {
    const b = { x: 0, z: 0, vx: 40, vz: 0, y: 120, vy: 2 }
    const r = confineAir(b, air, 0.1)
    expect(r.warn).toBe(false)
    expect(r.body).toEqual(b)
  })

  it('does not mutate the input body', () => {
    const b = { x: 950, z: 400, vx: 30, vz: 10, y: 400, vy: 10 }
    const copy = { ...b }
    const r = confineAir(b, air, 0.1)
    expect(b).toEqual(copy)
    expect(r.body).not.toBe(b)
  })

  it('is silent exactly at the soft boundary (Chebyshev distance)', () => {
    const r = confineAir({ x: 900, z: -900, vx: 10, vz: 0, y: 100, vy: 0 }, air, 0.1)
    expect(r.warn).toBe(false)
    expect(r.body).toEqual({ x: 900, z: -900, vx: 10, vz: 0, y: 100, vy: 0 })
  })

  it('warns and pushes inward inside the soft band, keeping tangential speed', () => {
    const b = { x: 950, z: 400, vx: 30, vz: 10, y: 100, vy: 0 } // soft half = 900
    const r = confineAir(b, air, 0.1)
    expect(r.warn).toBe(true)
    expect(r.body.vx).toBeLessThan(30) // pushed inward along -x
    expect(r.body.vz).toBe(10) // tangential untouched
    expect(r.body.x).toBe(950)
    expect(r.body.y).toBe(100)
  })

  it('subtracts the depth-scaled push from the outward component, keeping tangential speed', () => {
    // depth = (945 - 900) / 90 = 0.5, push = 22 * 0.5 * 0.1 = 1.1
    const r = confineAir({ x: 0, z: -945, vx: 5, vz: -20, y: 100, vy: 0 }, air, 0.1)
    expect(r.warn).toBe(true)
    expect(r.body.vz).toBeCloseTo(-20 + 1.1)
    expect(r.body.vx).toBe(5)
    // An aircraft already heading inward is not accelerated by the soft band.
    const inward = confineAir({ x: 950, z: 0, vx: -10, vz: 3, y: 100, vy: 0 }, air, 0.1)
    expect(inward.warn).toBe(true)
    expect(inward.body.vx).toBe(-10)
    expect(inward.body.vz).toBe(3)
  })

  it('flips a small outward speed inward when the depth-scaled push exceeds it', () => {
    // x = 950 => depth = 50/90, push = 22 * (50/90) * 0.1 = 1.2222...
    const r = confineAir({ x: 950, z: 0, vx: 1, vz: 10, y: 100, vy: 0 }, air, 0.1)
    expect(r.warn).toBe(true)
    expect(r.body.vx).toBeCloseTo(1 - 22 * (50 / 90) * 0.1)
    expect(r.body.vx).toBeLessThan(0) // now heading inward
    expect(r.body.vz).toBe(10) // tangential untouched
  })

  it('hard clamps position but keeps tangential velocity (never stops dead)', () => {
    const b = { x: 1200, z: 300, vx: 50, vz: 20, y: 100, vy: 0 }
    const r = confineAir(b, air, 0.1)
    expect(r.warn).toBe(true)
    expect(r.body.x).toBe(990)
    expect(r.body.vx).toBe(0)
    expect(r.body.vz).toBe(20) // still glides along the edge
  })

  it('hard clamps the z axis too, with negative sign and tangential x kept', () => {
    const r = confineAir({ x: -15, z: -1100, vx: 30, vz: -40, y: 100, vy: 0 }, air, 0.1)
    expect(r.warn).toBe(true)
    expect(r.body.z).toBe(-990)
    expect(r.body.vz).toBe(0)
    expect(r.body.vx).toBe(30)
  })

  it('selects the dominant axis at a corner like rectBounds (|x| >= |z| -> x)', () => {
    // |x| = 920 > |z| = 905: x is the soft-band axis even though z is also over soft.
    const r = confineAir({ x: 920, z: 905, vx: 10, vz: 10, y: 100, vy: 0 }, air, 0.1)
    expect(r.body.vx).toBeLessThan(10)
    expect(r.body.vz).toBe(10)
  })

  it('clamps BOTH axes at the hard edge so a corner cannot stay out of bounds', () => {
    const r = confineAir({ x: 1200, z: -1100, vx: 50, vz: -40, y: 100, vy: 0 }, air, 0.1)
    expect(r.warn).toBe(true)
    expect(Math.abs(r.body.x)).toBe(990)
    expect(Math.abs(r.body.z)).toBe(990)
    // A corner impact still leaves a non-zero slide along the wall.
    expect(Math.hypot(r.body.vx, r.body.vz)).toBeGreaterThan(0)
  })

  it('redirects a head-on hard-edge hit into a tangential slide (never stops dead)', () => {
    const r = confineAir({ x: 1200, z: 300, vx: 50, vz: 0, y: 100, vy: 0 }, air, 0.1)
    expect(r.warn).toBe(true)
    expect(r.body.x).toBe(990)
    expect(r.body.vx).toBe(0)
    expect(Math.hypot(r.body.vx, r.body.vz)).toBeGreaterThan(0)
    expect(Math.abs(r.body.vz)).toBeGreaterThan(10)

    const rz = confineAir({ x: 50, z: -1200, vx: 0, vz: -60, y: 100, vy: 0 }, air, 0.1)
    expect(rz.body.z).toBe(-990)
    expect(rz.body.vz).toBe(0)
    expect(Math.hypot(rz.body.vx, rz.body.vz)).toBeGreaterThan(0)
  })

  it('holds the ceiling and kills upward speed only', () => {
    const r = confineAir({ x: 0, z: 0, vx: 0, vz: 0, y: 400, vy: 10 }, air, 0.1)
    expect(r.body.y).toBe(370)
    expect(r.body.vy).toBe(0)
    const below = confineAir({ x: 0, z: 0, vx: 0, vz: 0, y: 50, vy: -5 }, air, 0.1)
    expect(below.body.y).toBe(50)
    expect(below.body.vy).toBe(-5)
    const climbing = confineAir({ x: 0, z: 0, vx: 0, vz: 0, y: 50, vy: 8 }, air, 0.1)
    expect(climbing.body.y).toBe(50)
    expect(climbing.body.vy).toBe(8)
    expect(climbing.warn).toBe(false)
  })

  it('applies both the hard edge and the ceiling in one call', () => {
    const r = confineAir({ x: -1200, z: 50, vx: -50, vz: 12, y: 500, vy: 25 }, air, 0.1)
    expect(r.body.x).toBe(-990)
    expect(r.body.vx).toBe(0)
    expect(r.body.vz).toBe(12)
    expect(r.body.y).toBe(370)
    expect(r.body.vy).toBe(0)
    expect(r.warn).toBe(true)
  })
})
