import type { LatLon } from './types'
import { BASE_RADIUS, DEFAULT_RADIUS, MAX_RADIUS } from '../world/mapSize'

/** How long a probed map radius is remembered, in ms (30 days). */
export const RADIUS_CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000

export interface RadiusStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

/** localStorage key remembering one city's chosen map radius; centre rounded to ~100 m. */
export function radiusCacheKey(center: LatLon): string {
  return `rtc.mapRadius:${center.lat.toFixed(3)},${center.lon.toFixed(3)}`
}

/** Only the three real map radii are valid cache values. */
export function isValidMapRadius(r: unknown): r is number {
  return r === BASE_RADIUS || r === DEFAULT_RADIUS || r === MAX_RADIUS
}

/** Parse a stored cache entry; null when malformed, invalid or expired. */
export function parseCachedRadius(raw: string | null, now: number): number | null {
  if (!raw) return null
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') return null
    const { radius, at } = parsed as { radius?: unknown; at?: unknown }
    if (!isValidMapRadius(radius)) return null
    if (typeof at !== 'number' || !Number.isFinite(at)) return null
    const age = now - at
    if (age < 0 || age > RADIUS_CACHE_TTL_MS) return null
    return radius
  } catch {
    return null
  }
}

/** Serialize one cache entry; null for an invalid radius. */
export function formatCachedRadius(radius: number, now: number): string | null {
  return isValidMapRadius(radius) ? JSON.stringify({ radius, at: now }) : null
}

function defaultStorage(): RadiusStorage | null {
  try {
    return typeof globalThis.localStorage === 'undefined' ? null : globalThis.localStorage
  } catch {
    return null
  }
}

/** The remembered radius for this centre, or null on miss/invalid/expired/storage failure. */
export function readCachedRadius(
  center: LatLon,
  now: number = Date.now(),
  storage: RadiusStorage | null = defaultStorage(),
): number | null {
  try {
    if (!storage) return null
    return parseCachedRadius(storage.getItem(radiusCacheKey(center)), now)
  } catch {
    return null
  }
}

/**
 * A radius chosen by a successful probe, remembered only once the city load
 * actually succeeds (`commit()`). Keeping the write deferred prevents a probe
 * from caching 1500/2000 when the OSM fetch later fails and leaves no wider
 * OSM cache behind — which would break the offline 1 km lifeline.
 */
export interface PendingRadiusWrite {
  commit(): void
}

/** Pending cache write for a successful probe; null when the probe failed. */
export function createPendingRadiusWrite(
  center: LatLon,
  probe: unknown,
  radius: number,
  now: number = Date.now(),
  storage: RadiusStorage | null = defaultStorage(),
): PendingRadiusWrite | null {
  if (!probe || !isValidMapRadius(radius)) return null
  let committed = false
  return {
    commit(): void {
      if (committed) return
      committed = true
      writeCachedRadius(center, radius, now, storage)
    },
  }
}

/** Remember a successfully probed radius; invalid values and storage errors are ignored. */
export function writeCachedRadius(
  center: LatLon,
  radius: number,
  now: number = Date.now(),
  storage: RadiusStorage | null = defaultStorage(),
): void {
  try {
    const raw = formatCachedRadius(radius, now)
    if (!raw || !storage) return
    storage.setItem(radiusCacheKey(center), raw)
  } catch {
    /* best-effort */
  }
}
