/**
 * Pure map-size rules: how big the world should be from a coarse OSM count
 * probe, and the derived edge/ground constants every world builder reads.
 *
 * The probe is two Overpass `out count` measurements of the rings outside
 * the baseline map (1000–1500 m and 1500–2000 m). A sparse ring does not
 * justify its mesh cost, so villages stay at 1000 m, towns grow to 1500 m
 * and dense capitals to 2000 m.
 */

export const BASE_RADIUS = 1000
export const DEFAULT_RADIUS = 1500
export const MAX_RADIUS = 2000

export const MIN_BUILDINGS_1500 = 25
export const MIN_ROADS_1500 = 20
export const MIN_BUILDINGS_2000 = 120
export const MIN_ROADS_2000 = 80

/** Way counts from Overpass `out count` for a ring around the origin. */
export interface RingProbe {
  buildings: number
  roads: number
}

/**
 * Pick the map radius from the two ring probes. A ring needs EITHER enough
 * buildings OR enough roads to unlock the radius; leads into the next ring
 * are only considered once the nearer ring was dense enough to include.
 */
export function chooseRadius(ringTo1500: RingProbe, ringTo2000: RingProbe): number {
  const sparse1500 = ringTo1500.buildings < MIN_BUILDINGS_1500 && ringTo1500.roads < MIN_ROADS_1500
  if (sparse1500) return BASE_RADIUS
  const sparse2000 = ringTo2000.buildings < MIN_BUILDINGS_2000 && ringTo2000.roads < MIN_ROADS_2000
  if (sparse2000) return DEFAULT_RADIUS
  return MAX_RADIUS
}

/**
 * Pick a radius from a probe result, with the offline/error fallback baked in:
 * a failed probe (`null`) falls back to the baseline 1 km radius so a city cached
 * under the original 1 km bbox still loads when Overpass is unreachable, rather
 * than demanding a wider bbox's cache.
 */
export function radiusFromProbe(
  probe: { ring1500: RingProbe; ring2000: RingProbe } | null,
): number {
  return probe ? chooseRadius(probe.ring1500, probe.ring2000) : BASE_RADIUS
}

export interface WorldExtent {
  radius: number
  edgeSoft: number
  edgeHard: number
  reachBound: number
  mistHalf: number
}

/** Derived edges for a radius; at 1000 it matches the historic 965/990/945/994. */
export function extentFor(radius: number): WorldExtent {
  const edgeSoft = radius * 0.965
  const edgeHard = radius * 0.99
  return {
    radius,
    edgeSoft,
    edgeHard,
    reachBound: edgeSoft - 20,
    mistHalf: edgeHard + 4,
  }
}

/** Ground plane segments so the cell size stays ~12.5 m regardless of radius. */
export function groundSegmentsFor(radius: number): number {
  return Math.round(radius / 500) * 80
}
