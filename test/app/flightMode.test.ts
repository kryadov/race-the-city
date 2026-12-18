import { describe, it, expect } from 'vitest'
import { isFlying, vehicleAfterPick, sessionPose, menuModeLocks } from '../../src/app/flightMode'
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
})
