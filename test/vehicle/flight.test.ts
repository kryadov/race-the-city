import { describe, it, expect } from 'vitest'
import { createCar } from '../../src/vehicle/car'
import {
  stepFlight,
  PLANE_LIFT_SPEED,
  PLANE_CLIMB_RATE,
  PLANE_DESCENT_RATE,
  PLANE_LAND_MAX_VY,
  PLANE_BANK_MAX,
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
    expect(c.tumble).toBeGreaterThanOrEqual(-0.26)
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

  it('plane banks and turns with steer in the air', () => {
    let c = { ...createCar(), y: 100, vx: 45, vz: 0 }
    c = stepFlight(c, { ...noInput, steer: 1, throttle: 1 }, 0.2, grid, flat, VEHICLES.plane, 'plane', air)
    expect(c.heading).toBeGreaterThan(0)
    expect(c.bank).toBeGreaterThan(0)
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
