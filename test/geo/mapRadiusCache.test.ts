import { describe, it, expect } from 'vitest'
import {
  RADIUS_CACHE_TTL_MS,
  createPendingRadiusWrite,
  formatCachedRadius,
  isValidMapRadius,
  parseCachedRadius,
  radiusCacheKey,
  readCachedRadius,
  writeCachedRadius,
  type RadiusStorage,
} from '../../src/geo/mapRadiusCache'
import { radiusFromProbe } from '../../src/world/mapSize'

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

  describe('deferred radius commit', () => {
    const richProbe = {
      ring1500: { buildings: 100, roads: 50 },
      ring2000: { buildings: 500, roads: 300 },
    }

    /** Model a load: probe chooses 1500/2000, then OSM fetch either fails or succeeds. */
    const runLoad = (probe: typeof richProbe | null, osmOk: boolean, store: RadiusStorage): void => {
      const radius = radiusFromProbe(probe)
      const pending = createPendingRadiusWrite(CENTER, probe, radius, NOW, store)
      if (!osmOk) return // OSM fetch threw before the load could commit
      pending?.commit()
    }

    it('does not cache a probed radius when the city fetch fails before commit', () => {
      const store = fakeStorage()
      runLoad(richProbe, false, store) // probe succeeded (2000 chosen), fetch failed
      expect(readCachedRadius(CENTER, NOW, store)).toBeNull()
      expect(store.data.size).toBe(0)
    })

    it('caches the probed radius once the city load commits (idempotently)', () => {
      const store = fakeStorage()
      const pending = createPendingRadiusWrite(CENTER, richProbe, 2000, NOW, store)
      expect(pending).not.toBeNull()
      expect(readCachedRadius(CENTER, NOW, store)).toBeNull()
      pending!.commit()
      pending!.commit() // a second commit is a no-op
      expect(readCachedRadius(CENTER, NOW, store)).toBe(2000)
      expect(store.data.size).toBe(1)
    })

    it('creates no pending write for a failed probe even if a load commits', () => {
      const store = fakeStorage()
      const pending = createPendingRadiusWrite(CENTER, null, 1000, NOW, store)
      expect(pending).toBeNull()
      runLoad(null, true, store)
      expect(store.data.size).toBe(0)
      expect(readCachedRadius(CENTER, NOW, store)).toBeNull()
    })
  })
})
