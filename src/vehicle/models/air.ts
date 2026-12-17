import * as THREE from 'three'
import {
  box, glass, light, lens, housingBar,
  REAR_LIGHT_MAT, TURN_LEFT_MAT, TURN_RIGHT_MAT,
} from './parts'

/**
 * A low-poly single-engine plane. The nose prop is its own group tagged `spinX`
 * (with `userData.prop` for speed-driven spin), so the render loop can whirl it
 * at the aircraft's nose. Fuselage along x, wings along z.
 */
export function buildPlane(): THREE.Group {
  const g = new THREE.Group()
  const body = 0xe8e4dc // warm white
  const accent = 0xc0392b // red trim
  const dark = 0x1c1c20

  g.add(box(6.0, 0.88, 1.1, body, 0, 0.9, 0)) // fuselage along x
  g.add(box(4.4, 0.3, 0.96, accent, -0.1, 0.5, 0)) // belly stripe
  g.add(box(1.45, 0.78, 1.02, body, 2.85, 0.92, 0)) // nose cowl
  g.add(glass(1.5, 0.56, 0.88, 0.65, 1.27, 0)) // cockpit canopy
  g.add(glass(0.1, 0.42, 0.76, 1.42, 1.25, 0)) // windscreen
  g.add(box(0.5, 0.85, 0.16, accent, -2.8, 1.65, 0)) // tail fin
  g.add(box(1.0, 0.12, 3.4, body, -2.75, 0.95, 0)) // horizontal tailplane
  g.add(box(1.5, 0.14, 10.4, body, 0.45, 0.95, 0)) // main wing along z
  for (const z of [4.85, -4.85]) g.add(box(1.52, 0.16, 0.5, accent, 0.45, 0.95, z)) // wingtip trim

  // Fixed landing gear — static boxes, deliberately untagged so the loop leaves them be.
  for (const z of [0.55, -0.55]) {
    g.add(box(0.14, 0.46, 0.12, dark, 1.1, 0.3, z)) // main strut
    g.add(box(0.42, 0.32, 0.18, dark, 1.15, 0.17, z)) // main wheel fairing
  }
  g.add(box(0.12, 0.44, 0.12, dark, 2.8, 0.3, 0)) // nose strut
  g.add(box(0.42, 0.28, 0.16, dark, 2.8, 0.16, 0)) // nose wheel fairing

  // Nose prop: crossed blades in the y-z plane, whirling about x.
  const prop = new THREE.Group()
  prop.position.set(3.62, 0.92, 0)
  prop.userData.spinX = true
  prop.userData.prop = true
  prop.add(box(0.2, 0.36, 0.36, dark, 0, 0, 0)) // spinner hub
  prop.add(box(0.08, 2.0, 0.18, 0x2b3542, 0, 0, 0)) // blade along y
  prop.add(box(0.08, 0.18, 2.0, 0x2b3542, 0, 0, 0)) // crossed blade along z
  g.add(prop)

  g.add(light(3.6, 0.64, 0.36), light(3.6, 0.64, -0.36)) // nose lamps, proud of the cowl face (3.575)
  const rx = -3.0
  g.add(housingBar(0.95, 0.28, rx, 1.0, 0, -1))
  g.add(lens(REAR_LIGHT_MAT, 0.3, 0.18, rx, 1.0, 0.28, -1), lens(REAR_LIGHT_MAT, 0.3, 0.18, rx, 1.0, -0.28, -1))
  g.add(lens(TURN_RIGHT_MAT, 0.16, 0.14, rx, 1.0, 0.45, -1), lens(TURN_LEFT_MAT, 0.16, 0.14, rx, 1.0, -0.45, -1))
  return g
}

/**
 * A low-poly helicopter: glazed cabin, tail boom with fin and tail rotor, skids
 * on struts. The main rotor is grouped and tagged `spinY`, the tail rotor
 * `spinZ`, so the render loop whirls both.
 */
export function buildHelicopter(): THREE.Group {
  const g = new THREE.Group()
  const body = 0xc93a2e // rescue red
  const trim = 0xf0ece4 // off-white
  const dark = 0x1c2733

  g.add(box(2.4, 1.25, 1.45, body, 0.2, 1.45, 0)) // cabin tub
  g.add(box(1.2, 0.95, 1.5, body, 1.55, 1.25, 0)) // nose
  g.add(glass(1.3, 0.7, 1.3, 1.25, 1.78, 0)) // glazed canopy front
  g.add(glass(1.1, 0.5, 0.08, 0.35, 1.78, 0.75)) // side window right
  g.add(glass(1.1, 0.5, 0.08, 0.35, 1.78, -0.75)) // side window left

  g.add(box(3.4, 0.32, 0.32, body, -2.3, 1.55, 0)) // tail boom
  g.add(box(0.7, 0.95, 0.16, trim, -3.6, 1.95, 0)) // vertical fin
  g.add(box(0.6, 0.12, 1.5, trim, -3.65, 1.55, 0)) // horizontal stabiliser

  // Skids on struts.
  for (const z of [0.78, -0.78]) {
    g.add(box(2.5, 0.12, 0.14, dark, 0.35, 0.12, z)) // skid runner
    g.add(box(0.12, 0.76, 0.12, dark, 0.95, 0.5, z)) // front strut
    g.add(box(0.12, 0.76, 0.12, dark, -0.25, 0.5, z)) // rear strut
  }
  g.add(box(0.12, 0.12, 1.56, dark, 0.95, 0.56, 0)) // front cross tube
  g.add(box(0.12, 0.12, 1.56, dark, -0.25, 0.56, 0)) // rear cross tube

  // Mast and main rotor: hub plus two crossed blades in the x-z plane.
  g.add(box(0.16, 0.56, 0.16, dark, 0.2, 2.35, 0)) // mast
  const main = new THREE.Group()
  main.position.set(0.2, 2.65, 0)
  main.userData.spinY = true
  main.add(box(0.34, 0.18, 0.34, dark, 0, 0, 0)) // hub
  main.add(box(7.2, 0.05, 0.26, 0x2b3542, 0, 0.02, 0)) // blade along x
  main.add(box(0.26, 0.05, 7.2, 0x2b3542, 0, 0.02, 0)) // crossing blade along z
  g.add(main)

  // Tail rotor: blades in the x-y plane, spinning about z on the boom's flank.
  const tail = new THREE.Group()
  tail.position.set(-4.1, 1.8, 0.22)
  tail.userData.spinZ = true
  tail.add(box(1.1, 0.05, 0.05, 0x2b3542, 0, 0, 0)) // blade along x
  tail.add(box(0.05, 1.1, 0.05, 0x2b3542, 0, 0, 0)) // crossing blade along y
  g.add(tail)

  g.add(light(2.16, 1.15, 0.38), light(2.16, 1.15, -0.38)) // nose lamps
  const rx = -1.0
  g.add(housingBar(0.9, 0.24, rx, 1.45, 0, -1))
  g.add(lens(REAR_LIGHT_MAT, 0.28, 0.16, rx, 1.45, 0.25, -1), lens(REAR_LIGHT_MAT, 0.28, 0.16, rx, 1.45, -0.25, -1))
  g.add(lens(TURN_RIGHT_MAT, 0.16, 0.13, 2.15, 1.2, 0.45, 1), lens(TURN_LEFT_MAT, 0.16, 0.13, 2.15, 1.2, -0.45, 1))
  return g
}
