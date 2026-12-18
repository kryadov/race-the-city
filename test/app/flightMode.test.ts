import { describe, it, expect } from 'vitest'
import {
  isFlying,
  vehicleAfterPick,
  sessionPose,
  menuModeLocks,
  restoreAircraftY,
  shouldSaveSession,
  sessionForLoad,
} from '../../src/app/flightMode'
import { createCar } from '../../src/vehicle/car'

describe('flight mode helpers', () => {
  it('knows which vehicles are aircraft', () => {
    expect(isFlying('plane')).toBe(true)
    expect(isFlying('helicopter')).toBe(true)
    expect(isFlying('car')).toBe(false)
    expect(isFlying('hover')).toBe(false)
  })

  it('picking an aircraft forces Free mode; picking a car keeps the mode', () => {
    expect(vehicleAfterPick('car', 'plane', 'race')).toEqual({ vehicle: 'plane', mode: 'free' })
    expect(vehicleAfterPick('car', 'helicopter', 'taxi')).toEqual({ vehicle: 'helicopter', mode: 'free' })
    expect(vehicleAfterPick('plane', 'car', 'free')).toEqual({ vehicle: 'car', mode: 'free' })
    expect(vehicleAfterPick('car', 'sports', 'race')).toEqual({ vehicle: 'sports', mode: 'race' })
  })

  it('locks mode buttons only while an aircraft is selected', () => {
    expect(menuModeLocks('helicopter')).toBe(true)
    expect(menuModeLocks('plane')).toBe(true)
    expect(menuModeLocks('car')).toBe(false)
  })

  it('session pose stores altitude only for aircraft', () => {
    const c = { ...createCar(), y: 80, vy: 3 }
    expect(sessionPose('plane', c)).toEqual({ y: 80, vy: 3 })
    expect(sessionPose('car', c)).toEqual({})
  })

  it('session pose omits zero vertical speed', () => {
    const c = { ...createCar(), y: 40, vy: 0 }
    expect(sessionPose('helicopter', c)).toEqual({ y: 40 })
  })

  it('restored altitude keeps an aircraft under an overpass off the deck', () => {
    // Saved flying 5 m above terrain, while a bridge deck sits 20 m overhead.
    expect(restoreAircraftY(15, 90, 10, 30, 370, 2)).toBe(15)
    // Saved at/above the deck snaps onto it, never below terrain, capped at ceiling.
    expect(restoreAircraftY(31, 90, 10, 30, 370, 2)).toBe(31)
    expect(restoreAircraftY(29, 90, 10, 30, 370, 2)).toBe(30)
    expect(restoreAircraftY(5, 90, 10, null, 370, 2)).toBe(10)
    expect(restoreAircraftY(500, 90, 10, 30, 370, 2)).toBe(370)
    expect(restoreAircraftY(undefined, 90, 10, 30, 370, 2)).toBe(90)
  })

  it('blocks session saves during attract and during a city load', () => {
    expect(shouldSaveSession(false, false)).toBe(true)
    expect(shouldSaveSession(true, false)).toBe(false) // attract backdrop car
    expect(shouldSaveSession(false, true)).toBe(false) // Continue load in flight
    expect(shouldSaveSession(true, true)).toBe(false)
  })

  it('restores a Continue snapshot for the requested city even if storage changed', () => {
    const snap = { city: 'Paris', x: -12, vehicle: 'plane' as const, y: 140 }
    expect(sessionForLoad(snap, 'Paris')).toBe(snap)
    expect(sessionForLoad(snap, 'Tokyo')).toBeNull()
    expect(sessionForLoad(null, 'Paris')).toBeNull()
  })
})
