/**
 * Pure airspace boundary and ceiling for aircraft.
 *
 * Same square world as `bounds.ts`: the soft band starts `AIR_SOFT_MARGIN`
 * metres inside the hard square, and the aircraft's outward velocity is pushed
 * inward by a depth-scaled acceleration while its tangential velocity is kept.
 * Past the hard edge the position is clamped and the outward velocity zeroed,
 * so the aircraft glides along the edge rather than stopping dead. There is
 * also a per-city ceiling above the tallest roof and terrain.
 *
 * Pure and non-mutating: `confineAir` returns a new body and a warning flag.
 */
export const AIR_SOFT_MARGIN = 90
export const AIR_SOFT_PUSH = 22

export interface Airspace {
  /** Half-extent of the soft square (metres). */
  softHalf: number
  /** Half-extent of the hard square (metres). */
  hardHalf: number
  /** Maximum flight altitude (world Y, metres). */
  ceilingY: number
}

export interface AirBody {
  x: number
  z: number
  vx: number
  vz: number
  y: number
  vy: number
}

/** Derive the airspace for a city from its hard half-extent and heights. */
export function airspaceFor(hardHalf: number, terrainMax: number, tallestRoof: number): Airspace {
  return {
    softHalf: hardHalf - AIR_SOFT_MARGIN,
    hardHalf,
    ceilingY: Math.max(terrainMax + 220, tallestRoof + 40) + 20,
  }
}

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v)

/**
 * Confine an aircraft body to the airspace, returning a new body (the input is
 * never mutated) and whether it crossed into the soft band or beyond.
 *
 * Axis selection matches `rectBounds`: the dominant horizontal axis
 * (`|x| >= |z|` -> x) is the one confined.
 */
export function confineAir(
  b: AirBody,
  air: Airspace,
  dt: number,
): { body: AirBody; warn: boolean } {
  const body: AirBody = { ...b }
  const ax = Math.abs(body.x)
  const az = Math.abs(body.z)
  const onX = ax >= az
  const cheb = onX ? ax : az
  const sign = onX ? Math.sign(body.x) || 1 : Math.sign(body.z) || 1
  const outV = onX ? body.vx : body.vz
  let warn = false

  if (cheb > air.softHalf) {
    warn = true
    const band = air.hardHalf - air.softHalf
    const depth = band > 0 ? clamp01((cheb - air.softHalf) / band) : 1
    // Subtract the depth-scaled inward push from the outward component.
    // A small outward speed can flip to inward; tangential speed is kept.
    const outward = outV * sign
    if (outward > 0) {
      const push = AIR_SOFT_PUSH * depth * dt
      if (onX) body.vx = outV - push * sign
      else body.vz = outV - push * sign
    }
    if (cheb > air.hardHalf) {
      if (onX) {
        body.x = sign * air.hardHalf
        if (body.vx * sign > 0) body.vx = 0
      } else {
        body.z = sign * air.hardHalf
        if (body.vz * sign > 0) body.vz = 0
      }
    }
  }

  if (body.y > air.ceilingY) {
    body.y = air.ceilingY
    if (body.vy > 0) body.vy = 0
  }

  return { body, warn }
}
