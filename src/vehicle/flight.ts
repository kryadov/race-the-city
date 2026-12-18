import type { CarState, CarInput } from './car'
import type { SpatialGrid } from '../physics/grid'
import { resolveCircle } from '../physics/collide'
import type { ElevationProvider } from '../terrain/provider'
import type { VehicleSpec, FlightKind } from './vehicles'
import { confineAir, type Airspace } from '../world/airBounds'

/** Forward speed (m/s) at which the plane lifts off the runway. */
export const PLANE_LIFT_SPEED = 32
/** Climb rate at full lift, m/s. */
export const PLANE_CLIMB_RATE = 14
/** Descent rate at full nose-down, m/s. */
export const PLANE_DESCENT_RATE = 18
/** Fastest descent (m/s) the plane still lands from; harder hits bounce. */
export const PLANE_LAND_MAX_VY = 12
/** Maximum visual bank (radians) at full steer. */
export const PLANE_BANK_MAX = 0.45
/** Exponential ease rate (1/s) for the plane's visual bank toward its target. */
export const PLANE_BANK_EASE = 5
/** Helicopter climb rate at full lift, m/s. */
export const HELI_CLIMB_RATE = 12
/** Helicopter descent rate at full descent input, m/s. */
export const HELI_DESCENT_RATE = 12
/** Fastest descent (m/s) the helicopter still lands from. */
export const HELI_LAND_MAX_VY = 14
/** Auto-hover sink rate with neutral input (m/s). */
export const HELI_HOVER_SINK = 0
/** Altitude tolerance (m) for resting on a surface. */
export const GROUND_EPS = 0.05

/** Wall graze keeps this much tangential speed (same as the car's WALL_SLIDE). */
const WALL_SLIDE = 0.9
/** Steepest ground slope a taxiing frame follows before it counts as a drop. */
const MAX_TAXI_SLOPE = 0.6
/** Minimum drop tolerance for stepping off a surface, in metres. */
const MIN_TAXI_DROP = 0.25
/** Minimum upward step treated as terrain rising ahead (not an overhead roof/deck). */
const MIN_SURFACE_RISE = 0.25
/** Ground-taxi steering authority while pinned against the hard edge. */
const EDGE_TAXI_STEER = 0.35

/**
 * Whether a surface at `surfaceY` can be landed on / followed from `carY`,
 * given the surface at the previous position (`oldSurfaceY`) and the horizontal
 * distance travelled this frame. Natural terrain rising ahead is reachable up
 * to the steepest slope a frame can climb; a roof or bridge deck that was
 * already above the aircraft (or sits many metres overhead) is not terrain and
 * must not pull it upward.
 */
function surfaceReachable(
  carY: number,
  oldSurfaceY: number,
  surfaceY: number,
  travel: number,
): boolean {
  if (oldSurfaceY > carY + GROUND_EPS) return false
  const rise = surfaceY - carY
  return rise <= Math.max(MIN_SURFACE_RISE, travel * MAX_TAXI_SLOPE)
}
/** Vertical ease rates (1/s) for helicopter collective and plane pitch. */
const HELI_VY_EASE = 4
const PLANE_VY_EASE = 2.5
const PLANE_PITCH_EASE = 6
/** Stall sink target (m/s) when the plane drops below 75% of lift speed. */
const STALL_SINK = -4
/** Helicopter nose-down with forward speed: max angle and gain. */
const HELI_PITCH_MAX = 0.26
const HELI_PITCH_GAIN = 0.012
/** Plane visual pitch target gain and clamp. */
const PLANE_PITCH_GAIN = 0.22
const PLANE_PITCH_DOWN_GAIN = 0.3
const PLANE_PITCH_MAX = 0.35
/** Speed (m/s) at which the plane's visual bank is at full authority. */
const PLANE_BANK_SPEED_REF = 40

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v)

/** World pose an aircraft spawns at: position, altitude and heading (radians). */
export interface FlightSpawn {
  x: number
  z: number
  y: number
  heading: number
}

/** Clearance above the surface for a hovering helicopter spawn, in metres. */
const HELI_SPAWN_CLEARANCE = 10
/** Clearance above the surface for a plane spawn in clear air, in metres. */
const PLANE_SPAWN_CLEARANCE = 60

/**
 * Spawn pose for an aircraft at (x, z, heading), guaranteed clear of both the
 * terrain and any roof under the spot: the helicopter hovers 10 m up, the plane
 * starts in clear air 60 m up. `roofY` is null when nothing stands on the spot.
 */
export function flightSpawn(
  kind: FlightKind,
  x: number,
  z: number,
  heading: number,
  terrainY: number,
  roofY: number | null,
): FlightSpawn {
  const base = Math.max(terrainY, roofY ?? -Infinity)
  const y = base + (kind === 'helicopter' ? HELI_SPAWN_CLEARANCE : PLANE_SPAWN_CLEARANCE)
  return { x, z, y, heading }
}

/**
 * Slide the velocity along any wall the horizontal position was pushed out of,
 * mirroring the car's collision response: remove only the into-wall component.
 */
function resolveHorizontal(
  nx: number,
  nz: number,
  vx: number,
  vz: number,
  radius: number,
  grid: SpatialGrid,
  y: number,
): { x: number; z: number; vx: number; vz: number } {
  const r = resolveCircle(nx, nz, radius, grid, y)
  let svx = vx
  let svz = vz
  if (r.x !== nx || r.z !== nz) {
    const px = r.x - nx
    const pz = r.z - nz
    const pl = Math.hypot(px, pz)
    if (pl > 1e-6) {
      const wnx = px / pl
      const wnz = pz / pl
      const into = svx * wnx + svz * wnz
      if (into < 0) {
        svx -= into * wnx
        svz -= into * wnz
        svx *= WALL_SLIDE
        svz *= WALL_SLIDE
      }
    }
  }
  return { x: r.x, z: r.z, vx: svx, vz: svz }
}

/**
 * Pure arcade flight step for the plane and the helicopter. Replaces `stepCar`
 * for aircraft; horizontal collision uses the same height-gated spatial grid,
 * vertical motion is eased toward climb/descent targets, and both are confined
 * to the city airspace (soft/hard edge and ceiling) afterwards.
 */
export function stepFlight(
  car: CarState,
  input: CarInput,
  dt: number,
  grid: SpatialGrid,
  provider: ElevationProvider,
  spec: VehicleSpec,
  kind: FlightKind,
  air: Airspace,
): CarState {
  const lift = input.lift ?? 0
  const prevSpeed = Math.hypot(car.vx, car.vz)
  const result =
    kind === 'helicopter'
      ? stepHeli(car, input, lift, dt, grid, provider, spec)
      : stepPlane(car, input, lift, dt, grid, provider, spec, air)

  const confined = confineAir(
    { x: result.x, z: result.z, vx: result.vx, vz: result.vz, y: result.y, vy: result.vy },
    air,
    dt,
  ).body

  // At the hard edge confineAir keeps only the tangential component. Lateral
  // grip in stepPlane would bleed that slide away frame by frame (heading is
  // still nose-out), dropping the plane below lift speed so it stalls at the
  // wall. Hold the arrival speed on the confined direction: it glides along the
  // edge and keeps steering authority until it turns inward. If the edge ate no
  // speed (turning away already), leave it untouched.
  let vx = confined.vx
  let vz = confined.vz
  const hardX = result.x !== confined.x
  const hardZ = result.z !== confined.z
  if ((hardX || hardZ) && prevSpeed > 1e-6) {
    const after = Math.hypot(vx, vz)
    if (after > 1e-6 && after < prevSpeed) {
      const k = prevSpeed / after
      vx *= k
      vz *= k
    } else if (after <= 1e-6) {
      // Defensive: a boundary must never hand back zero horizontal speed. Slide
      // along the clamped axis toward the middle of the other axis.
      if (hardX && !hardZ) {
        vz = (confined.z !== 0 ? -Math.sign(confined.z) : 1) * prevSpeed
      } else if (hardZ && !hardX) {
        vx = (confined.x !== 0 ? -Math.sign(confined.x) : 1) * prevSpeed
      } else if (Math.abs(confined.x) >= Math.abs(confined.z)) {
        vz = (confined.z !== 0 ? -Math.sign(confined.z) : 1) * prevSpeed
      } else {
        vx = (confined.x !== 0 ? -Math.sign(confined.x) : 1) * prevSpeed
      }
    }
  }

  return {
    ...result,
    x: confined.x,
    z: confined.z,
    y: confined.y,
    vx,
    vz,
    vy: confined.vy,
    tumbleRate: 0,
  }
}

function stepHeli(
  car: CarState,
  input: CarInput,
  lift: number,
  dt: number,
  grid: SpatialGrid,
  provider: ElevationProvider,
  spec: VehicleSpec,
): CarState {
  // Yaw freely, even while hovering in place.
  const heading = car.heading + input.steer * spec.turnRate * dt
  const fx = Math.cos(heading)
  const fz = Math.sin(heading)
  const rx = -fz
  const rz = fx

  let vF = car.vx * fx + car.vz * fz
  let vL = car.vx * rx + car.vz * rz

  vF += input.throttle * spec.accel * dt
  if (input.brake) {
    const b = spec.brakeAccel * dt
    vF = vF > 0 ? Math.max(0, vF - b) : Math.min(0, vF + b)
  }
  vF *= Math.exp(-spec.dragForward * dt)
  if (Math.abs(vF) < 0.001) vF = 0
  vF = clamp(vF, -spec.maxReverse, spec.maxSpeed)
  vL *= Math.exp(-spec.gripLateral * dt)

  const vx = vF * fx + vL * rx
  const vz = vF * fz + vL * rz
  const moved = resolveHorizontal(
    car.x + vx * dt,
    car.z + vz * dt,
    vx,
    vz,
    spec.radius,
    grid,
    car.y,
  )

  const groundHere = provider.heightAt(car.x, car.z)
  const surfaceY = provider.heightAt(moved.x, moved.z)
  const travel = Math.hypot(moved.x - car.x, moved.z - car.z)
  const reachable = surfaceReachable(car.y, groundHere, surfaceY, travel)
  const target = lift * (lift >= 0 ? HELI_CLIMB_RATE : HELI_DESCENT_RATE)
  let y = car.y
  let vy = car.vy
  // Resting on this surface, not merely below it (a roof or deck overhead is
  // not the ground, and must not pull the helicopter up onto it).
  const onSurface = Math.abs(y - surfaceY) <= GROUND_EPS
  if (onSurface && target <= 0) {
    y = surfaceY
    vy = 0
  } else {
    if (onSurface) y = surfaceY
    vy += (target - vy) * (1 - Math.exp(-HELI_VY_EASE * dt))
    y += vy * dt
    if (y <= surfaceY && reachable) {
      // Landing is always accepted: the descent rate never exceeds the limit.
      y = surfaceY
      vy = 0
    }
  }

  const tumble = -Math.min(HELI_PITCH_MAX, Math.abs(vF) * HELI_PITCH_GAIN)
  return {
    x: moved.x,
    z: moved.z,
    y,
    heading,
    vx: moved.vx,
    vz: moved.vz,
    vy,
    tumble,
    tumbleRate: 0,
    bank: 0,
  }
}

function stepPlane(
  car: CarState,
  input: CarInput,
  lift: number,
  dt: number,
  grid: SpatialGrid,
  provider: ElevationProvider,
  spec: VehicleSpec,
  air: Airspace,
): CarState {
  const fx0 = Math.cos(car.heading)
  const fz0 = Math.sin(car.heading)
  const vFwd0 = car.vx * fx0 + car.vz * fz0
  const groundHere = provider.heightAt(car.x, car.z)
  // A positive vy at the surface is a bounce still lifting off, not a second
  // grounding: keep it in the air phase so the kick is not zeroed next frame.
  // Also require the surface to be at the aircraft's altitude, not metres above
  // it: a bridge deck/roof whose snap window covers a plane flying under it is
  // not ground, and must never hoist it upward.
  const wasGrounded =
    car.y >= groundHere - GROUND_EPS && car.y <= groundHere + GROUND_EPS && car.vy <= 0

  let heading: number
  if (wasGrounded) {
    // Ground taxi: steer scaled by speed (reversed when backing), grip like a car.
    // At the hard edge the wall eats forward speed, so a plane pinned nose-out
    // with throttle held would otherwise keep zero steering authority and never
    // turn along the wall; give it a little taxi steering there.
    const atHardEdge =
      Math.abs(car.x) >= air.hardHalf - 1e-6 || Math.abs(car.z) >= air.hardHalf - 1e-6
    const speedFactor = Math.min(1, Math.abs(vFwd0) / spec.turnSpeedRef)
    const authority =
      atHardEdge && input.throttle !== 0 ? Math.max(speedFactor, EDGE_TAXI_STEER) : speedFactor
    const dir = vFwd0 < 0 ? -1 : 1
    heading = car.heading + input.steer * spec.turnRate * authority * dir * dt
  } else {
    // Air phase: steering authority scales with speed, velocity turns with heading.
    const speed0 = Math.hypot(car.vx, car.vz)
    heading =
      car.heading +
      input.steer * spec.turnRate * Math.min(1, speed0 / spec.turnSpeedRef) * dt
  }

  // Shared velocity update for both phases, in the new heading's basis.
  const fx = Math.cos(heading)
  const fz = Math.sin(heading)
  const rx = -fz
  const rz = fx
  let vF = car.vx * fx + car.vz * fz
  let vL = car.vx * rx + car.vz * rz
  vF += input.throttle * spec.accel * dt
  if (input.brake) {
    const b = spec.brakeAccel * dt
    vF = vF > 0 ? Math.max(0, vF - b) : Math.min(0, vF + b)
  }
  vF *= Math.exp(-spec.dragForward * dt)
  if (Math.abs(vF) < 0.001) vF = 0
  vF = clamp(vF, -spec.maxReverse, spec.maxSpeed)
  vL *= Math.exp(-spec.gripLateral * dt)
  const vx = vF * fx + vL * rx
  const vz = vF * fz + vL * rz

  const moved = resolveHorizontal(
    car.x + vx * dt,
    car.z + vz * dt,
    vx,
    vz,
    spec.radius,
    grid,
    car.y,
  )
  const surfaceY = provider.heightAt(moved.x, moved.z)
  const spd = Math.hypot(moved.vx, moved.vz)

  let y = car.y
  let vy = car.vy
  let tumble = car.tumble ?? 0
  let airborne = !wasGrounded

  // Taxiing off a roof or bridge edge: the surface under the new spot drops far
  // more than a slope could in one frame. Snap down to it and the plane
  // teleports the whole height; treat it as leaving the surface and let the air
  // phase carry the drop instead.
  const stepDist = Math.hypot(moved.x - car.x, moved.z - car.z)
  const maxStepDrop = Math.max(MIN_TAXI_DROP, stepDist * MAX_TAXI_SLOPE)
  if (wasGrounded && surfaceY >= car.y - maxStepDrop) {
    const vfNow = moved.vx * fx + moved.vz * fz
    if (vfNow >= PLANE_LIFT_SPEED && lift >= 0) {
      // Lift off: a kick of at least 2 m/s, stronger with climb input.
      vy = Math.max(2, lift * PLANE_CLIMB_RATE)
      y = surfaceY + vy * dt
      airborne = true
    } else {
      y = surfaceY
      vy = 0
      airborne = false
    }
  } else {
    airborne = true
    let target = lift >= 0 ? lift * PLANE_CLIMB_RATE : lift * PLANE_DESCENT_RATE
    if (spd < PLANE_LIFT_SPEED * 0.75) target = Math.min(target, STALL_SINK)
    vy += (target - vy) * (1 - Math.exp(-PLANE_VY_EASE * dt))
    y = car.y + vy * dt
    // Only land on a surface that was at or below where we came from, or
    // natural terrain rising within a slope's reach: an elevated deck/roof
    // overhead is not ground to snap up onto.
    const fromAbove = surfaceReachable(car.y, groundHere, surfaceY, stepDist)
    if (fromAbove && y <= surfaceY) {
      if (vy >= -PLANE_LAND_MAX_VY) {
        y = surfaceY
        vy = 0
        airborne = false
      } else {
        y = surfaceY
        vy = -vy * 0.25
      }
    }
  }

  const pitchTarget = airborne
    ? lift < 0
      ? clamp(lift * PLANE_PITCH_DOWN_GAIN, -PLANE_PITCH_MAX, PLANE_PITCH_MAX)
      : clamp(lift * PLANE_PITCH_GAIN, -PLANE_PITCH_MAX, PLANE_PITCH_MAX)
    : 0
  tumble += (pitchTarget - tumble) * (1 - Math.exp(-PLANE_PITCH_EASE * dt))
  const bankTarget = input.steer * PLANE_BANK_MAX * Math.min(1, spd / PLANE_BANK_SPEED_REF)
  const prevBank = car.bank ?? 0
  const bank = prevBank + (bankTarget - prevBank) * (1 - Math.exp(-PLANE_BANK_EASE * dt))

  return {
    x: moved.x,
    z: moved.z,
    y,
    heading,
    vx: moved.vx,
    vz: moved.vz,
    vy,
    tumble,
    tumbleRate: 0,
    bank,
  }
}
