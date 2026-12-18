import type { Mode } from '../ui/menu'
import type { CarState } from '../vehicle/car'
import { FLIES, type VehicleType } from '../vehicle/vehicles'

/** Whether this vehicle flies instead of driving on the ground. */
export function isFlying(v: VehicleType): boolean {
  return !!FLIES[v]
}

/**
 * Apply a vehicle pick to the current vehicle/mode pair. Aircraft are
 * free-roam only: picking one forces `free`; picking a ground vehicle keeps the
 * mode it was in (the old ground mode is not resurrected by an aircraft pick).
 */
export function vehicleAfterPick(
  _current: VehicleType,
  picked: VehicleType,
  mode: Mode,
): { vehicle: VehicleType; mode: Mode } {
  return isFlying(picked) ? { vehicle: picked, mode: 'free' } : { vehicle: picked, mode }
}

/**
 * The session fields that belong to the vehicle: altitude (and vertical speed
 * when moving vertically) for aircraft, nothing for ground vehicles.
 */
export function sessionPose(vehicle: VehicleType, car: CarState): { y?: number; vy?: number } {
  if (!isFlying(vehicle)) return {}
  const pose: { y?: number; vy?: number } = { y: car.y }
  if (car.vy !== 0) pose.vy = car.vy
  return pose
}

/** Non-free modes are ground-only, so the menu locks them while an aircraft is picked. */
export function menuModeLocks(vehicle: VehicleType): boolean {
  return isFlying(vehicle)
}

/**
 * Clamp a restored aircraft altitude into the city's airspace. Terrain is
 * always a floor and the ceiling a hard cap; a roof/bridge deck only acts as a
 * floor when the saved altitude was at or near it (so an aircraft saved flying
 * under an overpass keeps its altitude instead of popping onto the deck). With
 * no saved altitude, the fresh-spawn fallback is used.
 */
export function restoreAircraftY(
  savedY: number | undefined,
  fallbackY: number,
  terrainY: number,
  roofY: number | null,
  ceilingY: number,
  roofSnap: number,
): number {
  const y = savedY ?? fallbackY
  const roofFloor = roofY !== null && y >= roofY - roofSnap ? roofY : -Infinity
  return Math.min(ceilingY, Math.max(terrainY, roofFloor, y))
}
