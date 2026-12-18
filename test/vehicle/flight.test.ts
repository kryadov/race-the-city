import { describe, it, expect } from 'vitest'
import { createCar } from '../../src/vehicle/car'
import {
  stepFlight,
  PLANE_LIFT_SPEED,
  PLANE_CLIMB_RATE,
  PLANE_DESCENT_RATE,
  PLANE_LAND_MAX_VY,
  PLANE_BANK_MAX,
  PLANE_BANK_EASE,
  HELI_CLIMB_RATE,
  HELI_DESCENT_RATE,
  HELI_LAND_MAX_VY,
  HELI_HOVER_SINK,
  GROUND_EPS,
  flightSpawn,
} from '../../src/vehicle/flight'
import { VEHICLES } from '../../src/vehicle/vehicles'
import { SpatialGrid } from '../../src/physics/grid'
import { FlatProvider } from '../../src/terrain/flat'
import type { ElevationProvider } from '../../src/terrain/provider'
import { airspaceFor } from '../../src/world/airBounds'

const grid = new SpatialGrid([], 25)
const flat = new FlatProvider()
const air = airspaceFor(990, 0, 0)
const noInput = { throttle: 0, steer: 0, brake: false, lift: 0 }

describe('flightSpawn', () => {
  it('spawns aircraft clear of a roof', () => {
    expect(flightSpawn('plane', 5, 6, 1, 10, 80)).toEqual({ x: 5, z: 6, y: 140, heading: 1 })
    expect(flightSpawn('helicopter', 5, 6, 1, 10, 80).y).toBe(90)
    expect(flightSpawn('plane', 5, 6, 1, 10, null).y).toBe(70)
  })

  it('clears the terrain when the ground is higher than the roof', () => {
    expect(flightSpawn('helicopter', 0, 0, 0, 50, 20).y).toBe(60)
    expect(flightSpawn('plane', 0, 0, 0, 50, null).y).toBe(110)
  })
})

describe('flight constants', () => {
  it('are pinned to the tuned values', () => {
    expect(PLANE_LIFT_SPEED).toBe(32)
    expect(PLANE_CLIMB_RATE).toBe(14)
    expect(PLANE_DESCENT_RATE).toBe(18)
    expect(PLANE_LAND_MAX_VY).toBe(12)
    expect(PLANE_BANK_MAX).toBe(0.45)
    expect(PLANE_BANK_EASE).toBe(5)
    expect(HELI_CLIMB_RATE).toBe(12)
    expect(HELI_DESCENT_RATE).toBe(12)
    expect(HELI_LAND_MAX_VY).toBe(14)
    expect(HELI_HOVER_SINK).toBe(0)
    expect(GROUND_EPS).toBe(0.05)
  })
})

describe('stepFlight — helicopter', () => {
  it('helicopter hovers in place with no input and holds altitude', () => {
    const c = { ...createCar(), y: 80, vy: 0 }
    const out = stepFlight(c, noInput, 0.5, grid, flat, VEHICLES.helicopter, 'helicopter', air)
    expect(out.x).toBeCloseTo(0)
    expect(out.z).toBeCloseTo(0)
    expect(out.y).toBeCloseTo(80)
  })

  it('helicopter climbs with lift=1 and descends to land with lift=-1', () => {
    let c = { ...createCar(), y: 20 }
    c = stepFlight(c, { ...noInput, lift: 1 }, 0.5, grid, flat, VEHICLES.helicopter, 'helicopter', air)
    expect(c.y).toBeGreaterThan(20.5)
    c = { ...c, y: 2, vy: 0 }
    for (let i = 0; i < 40; i++) {
      c = stepFlight(c, { ...noInput, lift: -1 }, 0.1, grid, flat, VEHICLES.helicopter, 'helicopter', air)
    }
    expect(c.y).toBeCloseTo(0)
    expect(c.vy).toBe(0)
  })

  it('helicopter can yaw on the spot', () => {
    const out = stepFlight(createCar(), { ...noInput, steer: 1 }, 0.5, grid, flat, VEHICLES.helicopter, 'helicopter', air)
    expect(out.heading).toBeGreaterThan(0.5)
  })

  it('helicopter pitches slightly nose-down with forward speed', () => {
    let c = { ...createCar(), y: 50, vx: 0 }
    for (let i = 0; i < 20; i++) {
      c = stepFlight(c, { ...noInput, throttle: 1 }, 0.1, grid, flat, VEHICLES.helicopter, 'helicopter', air)
    }
    expect(c.tumble).toBeLessThan(0)
    expect(c.tumble).toBeGreaterThanOrEqual(-0.26 - 1e-9)
  })

  it('helicopter nose-down pitch caps at −0.26 rad', () => {
    const fast = { ...createCar(), y: 50, vx: 48, vy: 0 }
    const out = stepFlight(fast, noInput, 0.5, grid, flat, VEHICLES.helicopter, 'helicopter', air)
    expect(out.tumble).toBeCloseTo(-0.26, 1)
    expect(out.tumble!).toBeGreaterThanOrEqual(-0.26 - 1e-9)
  })
})

describe('stepFlight — plane', () => {
  it('plane taxis below lift speed and lifts off above it', () => {
    let c = createCar()
    c = stepFlight(c, { ...noInput, throttle: 1 }, 0.5, grid, flat, VEHICLES.plane, 'plane', air)
    expect(c.y).toBeCloseTo(0)
    let fast = { ...createCar(), y: 0, vx: 34, vy: 0 } // 34 m/s along +x
    fast = stepFlight(fast, { ...noInput, throttle: 1, lift: 1 }, 0.2, grid, flat, VEHICLES.plane, 'plane', air)
    expect(fast.y).toBeGreaterThan(0)
    expect(fast.vy).toBeGreaterThan(0)
  })

  it('plane climbs nose-up with climb input while airborne', () => {
    let c = { ...createCar(), y: 100, vx: 45, vy: 0 }
    for (let i = 0; i < 20; i++) {
      c = stepFlight(c, { ...noInput, lift: 1 }, 0.1, grid, flat, VEHICLES.plane, 'plane', air)
    }
    expect(c.tumble).toBeGreaterThan(0)
    expect(c.tumble!).toBeLessThanOrEqual(0.35 + 1e-9)
  })

  it('plane holds speed and altitude at the hard edge under throttle (never stalls)', () => {
    // Head-on into +x, throttle held: the wall must not zero total speed.
    let c = { ...createCar(), x: 985, y: 100, heading: 0, vx: 45, vy: 0 }
    for (let i = 0; i < 180; i++) {
      c = stepFlight(c, { ...noInput, throttle: 1 }, 1 / 60, grid, flat, VEHICLES.plane, 'plane', air)
      expect(Math.hypot(c.vx, c.vz)).toBeGreaterThan(1)
      expect(c.x).toBeLessThanOrEqual(air.hardHalf + 1e-6)
      expect(c.y).toBeGreaterThan(95)
    }
    // Same with steer held: it turns along the wall and stays in bounds.
    let s = { ...createCar(), x: 985, y: 100, heading: 0, vx: 45, vy: 0 }
    for (let i = 0; i < 180; i++) {
      s = stepFlight(s, { ...noInput, throttle: 1, steer: 1, lift: 0.5 }, 1 / 60, grid, flat, VEHICLES.plane, 'plane', air)
      expect(Math.hypot(s.vx, s.vz)).toBeGreaterThan(1)
      expect(Math.abs(s.x)).toBeLessThanOrEqual(air.hardHalf + 1e-6)
      expect(Math.abs(s.z)).toBeLessThanOrEqual(air.hardHalf + 1e-6)
      expect(s.y).toBeGreaterThan(95)
    }
  })

  it('ground taxi pinned at the hard edge keeps moving and can steer off the wall', () => {
    let straight = { ...createCar(), x: air.hardHalf, y: 0, heading: 0 }
    for (let i = 0; i < 120; i++) {
      straight = stepFlight(straight, { ...noInput, throttle: 1 }, 1 / 60, grid, flat, VEHICLES.plane, 'plane', air)
      expect(Math.hypot(straight.vx, straight.vz)).toBeGreaterThan(0)
      expect(straight.x).toBeLessThanOrEqual(air.hardHalf + 1e-6)
    }
    expect(straight.y).toBeCloseTo(0)
    let turned = { ...createCar(), x: air.hardHalf, y: 0, heading: 0 }
    for (let i = 0; i < 360; i++) {
      turned = stepFlight(turned, { ...noInput, throttle: 1, steer: 1, lift: -1 }, 1 / 60, grid, flat, VEHICLES.plane, 'plane', air)
    }
    expect(turned.heading).toBeGreaterThan(0.5)
    expect(turned.x).toBeLessThan(air.hardHalf)
  })

  it('taxiing off a roof edge goes airborne instead of dropping to the street', () => {
    const cliff: ElevationProvider = { heightAt: (x) => (x < 0 ? 30 : 0) }
    // Just short of the edge at 20 m/s, taxi speed below lift.
    const c = { ...createCar(), x: -1, z: 0, y: 30, heading: 0, vx: 20, vy: 0 }
    const out = stepFlight(c, noInput, 0.1, grid, cliff, VEHICLES.plane, 'plane', air)
    expect(out.x).toBeGreaterThan(0)
    expect(out.y).toBeGreaterThan(29) // no 30 m snap to the street below
  })

  it('aircraft flying just under a deck/roof are not snapped up onto it', () => {
    const deck: ElevationProvider = { heightAt: () => 10 }
    // Plane 1.5 m below the deck, inside the car's 2 m roof/deck snap window.
    let p = { ...createCar(), y: 8.5, vx: 30, vy: 0 }
    p = stepFlight(p, noInput, 0.1, grid, deck, VEHICLES.plane, 'plane', air)
    expect(p.y).toBeLessThan(9)
    expect(p.y).toBeGreaterThan(7.5)
    let d = { ...createCar(), y: 8.5, vx: 30, vy: 0 }
    for (let i = 0; i < 10; i++) {
      d = stepFlight(d, { ...noInput, lift: -1 }, 0.1, grid, deck, VEHICLES.plane, 'plane', air)
      expect(d.y).toBeLessThan(8.6)
    }
    const h = stepFlight(
      { ...createCar(), y: 8.5, vy: 0 },
      noInput,
      0.1,
      grid,
      deck,
      VEHICLES.helicopter,
      'helicopter',
      air,
    )
    expect(h.y).toBeLessThan(9)
  })

  it('plane flying level into rising terrain grounds on the slope instead of tunneling', () => {
    // Terrain climbs at 0.2 m per metre; the plane skims level from just above it.
    const rising: ElevationProvider = { heightAt: (x) => 9.8 + Math.max(0, x) * 0.2 }
    let c = { ...createCar(), x: 0, z: 0, y: 10, heading: 0, vx: 30, vy: 0 }
    for (let i = 0; i < 20; i++) {
      c = stepFlight(c, noInput, 0.1, grid, rising, VEHICLES.plane, 'plane', air)
      expect(c.y).toBeGreaterThanOrEqual(rising.heightAt(c.x, c.z) - 1e-6)
    }
  })

  it('helicopter flying level into rising terrain grounds on the slope instead of tunneling', () => {
    const rising: ElevationProvider = { heightAt: (x) => 9.8 + Math.max(0, x) * 0.2 }
    let h = { ...createCar(), x: 0, z: 0, y: 10, heading: 0, vx: 20, vy: 0 }
    for (let i = 0; i < 10; i++) {
      h = stepFlight(h, noInput, 0.1, grid, rising, VEHICLES.helicopter, 'helicopter', air)
      expect(h.y).toBeGreaterThanOrEqual(rising.heightAt(h.x, h.z) - 1e-6)
    }
  })

  it('plane banks and turns with steer in the air', () => {
    let c = { ...createCar(), y: 100, vx: 45, vz: 0 }
    c = stepFlight(c, { ...noInput, steer: 1, throttle: 1 }, 0.2, grid, flat, VEHICLES.plane, 'plane', air)
    expect(c.heading).toBeGreaterThan(0)
    expect(c.bank).toBeGreaterThan(0)
  })

  it('plane bank eases toward the target instead of snapping in one frame', () => {
    const c = { ...createCar(), y: 100, vx: 45, vz: 0 }
    const out = stepFlight(c, { ...noInput, steer: 1, throttle: 1 }, 0.016, grid, flat, VEHICLES.plane, 'plane', air)
    expect(out.bank).toBeGreaterThan(0)
    expect(out.bank!).toBeLessThan(PLANE_BANK_MAX * 0.2)
  })

  it('holding steer converges the bank toward the target without exceeding the max', () => {
    let c = { ...createCar(), y: 100, vx: 45, vz: 0 }
    let prev = 0
    for (let i = 0; i < 120; i++) {
      c = stepFlight(c, { ...noInput, steer: 1, throttle: 1 }, 1 / 60, grid, flat, VEHICLES.plane, 'plane', air)
      expect(c.bank!).toBeGreaterThanOrEqual(prev - 1e-9)
      expect(c.bank!).toBeLessThanOrEqual(PLANE_BANK_MAX + 1e-9)
      prev = c.bank!
    }
    const spd = Math.hypot(c.vx, c.vz)
    const target = PLANE_BANK_MAX * Math.min(1, spd / 40)
    expect(c.bank).toBeCloseTo(target, 2)
    expect(c.bank).toBeGreaterThan(PLANE_BANK_MAX * 0.5)
  })

  it('releasing steer eases the bank back toward zero smoothly', () => {
    let c = { ...createCar(), y: 100, vx: 45, vz: 0 }
    for (let i = 0; i < 120; i++) {
      c = stepFlight(c, { ...noInput, steer: 1, throttle: 1 }, 1 / 60, grid, flat, VEHICLES.plane, 'plane', air)
    }
    const held = c.bank!
    expect(held).toBeGreaterThan(PLANE_BANK_MAX * 0.5)

    // One small frame after release: still banked, but visibly easing down.
    c = stepFlight(c, { ...noInput, throttle: 1 }, 0.016, grid, flat, VEHICLES.plane, 'plane', air)
    expect(c.bank!).toBeGreaterThan(0)
    expect(c.bank!).toBeLessThan(held)

    // Subsequent frames keep decreasing toward zero, never snapping negative.
    let prev = c.bank!
    for (let i = 0; i < 180; i++) {
      c = stepFlight(c, { ...noInput, throttle: 1 }, 1 / 60, grid, flat, VEHICLES.plane, 'plane', air)
      expect(c.bank!).toBeGreaterThan(0)
      expect(c.bank!).toBeLessThanOrEqual(prev + 1e-9)
      prev = c.bank!
    }
    expect(c.bank!).toBeLessThan(0.001)
  })

  it('grounded taxi bank eases back to zero after releasing steer', () => {
    let c = { ...createCar(), y: 0, vx: 20, vz: 0 }
    for (let i = 0; i < 60; i++) {
      c = stepFlight(c, { ...noInput, steer: 1, throttle: 1 }, 1 / 60, grid, flat, VEHICLES.plane, 'plane', air)
    }
    expect(c.bank!).toBeGreaterThan(0.05)
    const held = c.bank!
    c = stepFlight({ ...c, bank: held }, { ...noInput, throttle: 1 }, 0.016, grid, flat, VEHICLES.plane, 'plane', air)
    expect(c.bank!).toBeGreaterThan(0)
    expect(c.bank!).toBeLessThan(held)
    for (let i = 0; i < 180; i++) {
      c = stepFlight(c, { ...noInput, throttle: 1 }, 1 / 60, grid, flat, VEHICLES.plane, 'plane', air)
    }
    expect(c.bank!).toBeLessThan(0.001)
  })

  it('plane lands when descending gently and stays inside the ceiling/edge', () => {
    let c = { ...createCar(), y: 2, vx: 30, vy: 0 }
    for (let i = 0; i < 30; i++) {
      c = stepFlight(c, { ...noInput, lift: -0.3 }, 0.1, grid, flat, VEHICLES.plane, 'plane', air)
    }
    expect(c.y).toBe(0)
    expect(c.vy).toBe(0)
    const edge = stepFlight(
      { ...createCar(), x: 1200, y: 100, vx: 50, vz: 20 },
      noInput,
      0.1,
      grid,
      flat,
      VEHICLES.plane,
      'plane',
      air,
    )
    expect(edge.x).toBe(990)
    expect(Math.abs(edge.vz)).toBeGreaterThan(0)
    const high = stepFlight(
      { ...createCar(), y: 500, vy: 20 },
      { ...noInput, lift: 1 },
      0.1,
      grid,
      flat,
      VEHICLES.plane,
      'plane',
      air,
    )
    expect(high.y).toBeLessThanOrEqual(air.ceilingY)
  })

  it('plane sinks gently when stalled and bounces on a hard touchdown', () => {
    // Below 75% of lift speed with neutral lift → stall sink, not level glide.
    let stalled = { ...createCar(), y: 100, vx: 10, vy: 0 }
    for (let i = 0; i < 10; i++) {
      stalled = stepFlight(stalled, noInput, 0.1, grid, flat, VEHICLES.plane, 'plane', air)
    }
    expect(stalled.vy).toBeLessThan(-0.5)

    // Hard descent past PLANE_LAND_MAX_VY bounces instead of sticking.
    let hard = stepFlight(
      { ...createCar(), y: 0.1, vx: 30, vy: -20 },
      { ...noInput, lift: -1 },
      0.1,
      grid,
      flat,
      VEHICLES.plane,
      'plane',
      air,
    )
    expect(hard.y).toBe(0)
    expect(hard.vy).toBeGreaterThan(0)
    // The bounce survives the next frame (was not discarded by the grounded branch).
    hard = stepFlight(hard, noInput, 0.1, grid, flat, VEHICLES.plane, 'plane', air)
    expect(hard.y).toBeGreaterThan(0)
    expect(hard.vy).toBeGreaterThan(0)
  })
})
