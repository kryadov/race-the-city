import type { LatLon } from './types'
import type { OverpassResponse } from './parse'
import { bboxAround, runQuery, type BBox } from './overpass'
import { BASE_RADIUS, DEFAULT_RADIUS, MAX_RADIUS, type RingProbe } from '../world/mapSize'

/**
 * A single Overpass `out count` query for one tag inside a bbox. Overpass
 * answers with `elements: [{ type: 'count', tags: { ways: '123' } }]`.
 */
export function countQuery(b: BBox, tag: 'building' | 'highway'): string {
  const box = `${b.south},${b.west},${b.north},${b.east}`
  return `[out:json][timeout:90]; way["${tag}"](${box}); out count;`
}

interface CountElement {
  type?: string
  tags?: Record<string, string | number>
}

/** Extract the `ways` count from a count response; null when malformed. */
function parseWays(res: OverpassResponse): number | null {
  const els = (res as unknown as { elements?: CountElement[] }).elements
  if (!Array.isArray(els) || els.length === 0) return null
  const tags = els[0]?.tags
  if (!tags || !('ways' in tags)) return null
  const raw = tags.ways
  if (typeof raw !== 'string' && typeof raw !== 'number') return null
  const text = String(raw).trim()
  if (!text) return null
  const n = Number(text)
  if (!Number.isFinite(n) || n < 0) return null
  return Math.floor(n)
}

async function countWays(b: BBox, tag: 'building' | 'highway', signal?: AbortSignal): Promise<number> {
  const n = parseWays(await runQuery(countQuery(b, tag), signal))
  if (n === null) throw new Error('malformed Overpass count response')
  return n
}

const PROBE_RADII = [BASE_RADIUS, DEFAULT_RADIUS, MAX_RADIUS] as const

/** Total ceiling for the whole six-request probe, ms — a hanging mirror costs this, not 90 s. */
export const PROBE_TIMEOUT_MS = 8_000

/**
 * Measure how much city fabric sits in the rings outside the baseline map:
 * ring1500 = counts(1500 m bbox) − counts(1000 m bbox) and ring2000 =
 * counts(2000 m bbox) − counts(1500 m bbox), for building and highway ways.
 * Six tiny count requests share one controller: the first failure, outer abort
 * or PROBE_TIMEOUT_MS ceiling aborts every sibling still in flight, and any
 * failure or malformed answer returns null (the caller then falls back to
 * BASE_RADIUS via `radiusFromProbe`).
 */
export async function probeRings(
  center: LatLon,
  signal?: AbortSignal,
): Promise<{ ring1500: RingProbe; ring2000: RingProbe } | null> {
  if (signal?.aborted) return null
  const ctrl = new AbortController()
  const onOuterAbort = (): void => ctrl.abort()
  signal?.addEventListener('abort', onOuterAbort)
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      ctrl.abort()
      reject(new Error('ring probe timed out'))
    }, PROBE_TIMEOUT_MS)
  })
  try {
    // All six count requests go out together, like fetchOsm's two halves, so a
    // dead mirror costs one timeout rather than one per ring. One worker failing
    // aborts the shared controller so no sibling request is left in flight.
    const work = Promise.all(
      PROBE_RADII.map(async (radius) => {
        const box = bboxAround(center, radius)
        try {
          const [buildings, roads] = await Promise.all([
            countWays(box, 'building', ctrl.signal),
            countWays(box, 'highway', ctrl.signal),
          ])
          return { buildings, roads }
        } catch (e) {
          ctrl.abort()
          throw e
        }
      }),
    )
    const counts = await Promise.race([work, timeout])
    const ring = (
      outer: { buildings: number; roads: number },
      inner: { buildings: number; roads: number },
    ): RingProbe => ({
      buildings: Math.max(0, outer.buildings - inner.buildings),
      roads: Math.max(0, outer.roads - inner.roads),
    })
    return { ring1500: ring(counts[1], counts[0]), ring2000: ring(counts[2], counts[1]) }
  } catch {
    return null
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', onOuterAbort)
    ctrl.abort() // release anything still in flight (e.g. after the timeout race)
  }
}
