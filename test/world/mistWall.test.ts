import { describe, it, expect } from 'vitest'
import { mistDims } from '../../src/world/mistWall'

describe('mistDims', () => {
  it('matches the original ground-level wall for the default top (90)', () => {
    expect(mistDims(90)).toEqual({ veilBottom: -30, veilTop: 90, bandBottom: -12, bandTop: 46 })
  })

  it('raises the veil to the ceiling and extends the amber band into flight altitude', () => {
    const d = mistDims(370)
    expect(d.veilTop).toBe(370)
    expect(d.bandTop).toBeGreaterThan(46)
    expect(d.bandTop).toBeLessThanOrEqual(370)
    expect(d.veilBottom).toBe(-30)
    expect(d.bandBottom).toBe(-12)
  })

  it('keeps the band below the raised veil when the ceiling is modest', () => {
    const d = mistDims(100)
    expect(d.veilTop).toBe(100)
    expect(d.bandTop).toBeGreaterThan(46)
    expect(d.bandTop).toBeLessThanOrEqual(100)
  })
})
