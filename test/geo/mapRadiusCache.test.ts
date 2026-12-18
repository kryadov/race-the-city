import { describe, it, expect } from 'vitest'
import {
  RADIUS_CACHE_TTL_MS,
  formatCachedRadius,
  isValidMapRadius,
  parseCachedRadius,
  radiusCacheKey,
  readCachedRadius,
  writeCachedRadius,
  type RadiusStorage,
} from '../../src/geo/mapRadiusCache'

const CENTER = { lat: 41.7151, lon: 44.8271 }
const NOW = 1_700_000_000_000

function fakeStorage(): RadiusStorage & { data: Map<string, string> } {
  const data = new Map<string, string>()
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => {
      data.set(k, v)
    },
  }
}

describe('mapRadiusCache', () => {
  it('keys by the center rounded to ~100 m', () => {
    expect(radiusCacheKey(CENTER)).toBe('rtc.mapRadius:41.715,44.827')
    expect(radiusCacheKey({ lat: 41.7154, lon: 44.8274 })).toBe(radiusCacheKey(CENTER))
  })

  it('round-trips a valid radius and expiry within 30 days', () => {
    const store = fakeStorage()
    writeCachedRadius(CENTER, 1500, NOW, store)
    expect(readCachedRadius(CENTER, NOW, store)).toBe(1500)
    expect(readCachedRadius(CENTER, NOW + RADIUS_CACHE_TTL_MS - 1, store)).toBe(1500)
    expect(readCachedRadius(CENTER, NOW + RADIUS_CACHE_TTL_MS + 1, store)).toBeNull()
  })

  it('accepts exactly 1000, 1500 and 2000 as radii', () => {
    expect(isValidMapRadius(1000)).toBe(true)
    expect(isValidMapRadius(1500)).toBe(true)
    expect(isValidMapRadius(2000)).toBe(true)
    for (const bad of [0, 999, 1200, 1750, '1500', null, undefined, NaN]) {
      expect(isValidMapRadius(bad), `radius ${String(bad)}`).toBe(false)
    }
    const store = fakeStorage()
    for (const r of [1000, 1500, 2000]) {
      writeCachedRadius(CENTER, r, NOW, store)
      expect(readCachedRadius(CENTER, NOW, store)).toBe(r)
    }
  })

  it('refuses to write or accept invalid or malformed entries', () => {
    const store = fakeStorage()
    writeCachedRadius(CENTER, 1200, NOW, store)
    expect(store.data.size).toBe(0)
    expect(formatCachedRadius(1200, NOW)).toBeNull()
    expect(formatCachedRadius(2000, NOW)).toBe(JSON.stringify({ radius: 2000, at: NOW }))

    expect(parseCachedRadius(null, NOW)).toBeNull()
    expect(parseCachedRadius('not json', NOW)).toBeNull()
    expect(parseCachedRadius('null', NOW)).toBeNull()
    expect(parseCachedRadius('[]', NOW)).toBeNull()
    expect(parseCachedRadius(JSON.stringify({ radius: 1200, at: NOW }), NOW)).toBeNull()
    expect(parseCachedRadius(JSON.stringify({ radius: '1500', at: NOW }), NOW)).toBeNull()
    expect(parseCachedRadius(JSON.stringify({ radius: 1500 }), NOW)).toBeNull()
    expect(parseCachedRadius(JSON.stringify({ radius: 1500, at: 'now' }), NOW)).toBeNull()
    expect(parseCachedRadius(JSON.stringify({ radius: 1500, at: NOW }), NOW + RADIUS_CACHE_TTL_MS + 1)).toBeNull()
    expect(parseCachedRadius(JSON.stringify({ radius: 1500, at: NOW + 1000 }), NOW)).toBeNull()
  })

  it('survives throwing or absent storage', () => {
    const throwing: RadiusStorage = {
      getItem: () => {
        throw new Error('blocked')
      },
      setItem: () => {
        throw new Error('blocked')
      },
    }
    expect(readCachedRadius(CENTER, NOW, throwing)).toBeNull()
    expect(() => writeCachedRadius(CENTER, 1500, NOW, throwing)).not.toThrow()
    expect(readCachedRadius(CENTER, NOW, null)).toBeNull()
    expect(() => writeCachedRadius(CENTER, 1500, NOW, null)).not.toThrow()
  })
})
