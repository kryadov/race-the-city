import { describe, it, expect } from 'vitest'
import * as THREE from 'three'
import { buildVehicleMesh } from '../../src/vehicle/model'
import { buildPlane, buildHelicopter } from '../../src/vehicle/models/air'
import { HEADLIGHT_MAT } from '../../src/vehicle/models/parts'
import { VEHICLE_TYPES, HOVERS, FLIES } from '../../src/vehicle/vehicles'

/** World-space y of a model's wheel axle (all four sit at the same height here). */
function axleHeight(type: (typeof VEHICLE_TYPES)[number]): number {
  let y = 0
  buildVehicleMesh(type).traverse((o) => {
    if (typeof (o.userData as { wheelRadius?: number }).wheelRadius === 'number') y = o.position.y
  })
  return y
}

describe('buildVehicleMesh', () => {
  it('builds a non-empty group for every vehicle type', () => {
    for (const type of VEHICLE_TYPES) {
      const g = buildVehicleMesh(type)
      expect(g, type).toBeInstanceOf(THREE.Group)
      expect(g.children.length, type).toBeGreaterThan(3) // body + cabin + wheels at least
    }
  })

  it('gives the truck more parts than the car (extra axle)', () => {
    const truck = buildVehicleMesh('truck').children.length
    const car = buildVehicleMesh('car').children.length
    expect(truck).toBeGreaterThan(car)
  })

  it('tags wheels with a radius so the render loop can spin them', () => {
    const g = buildVehicleMesh('car')
    const wheels = g.children.filter((c) => typeof c.userData.wheelRadius === 'number')
    expect(wheels).toHaveLength(4)
  })

  it('registers a builder for every vehicle type', () => {
    for (const type of VEHICLE_TYPES) {
      expect(buildVehicleMesh(type), type).toBeInstanceOf(THREE.Group)
    }
  })

  it('gives the plane a spinning prop', () => {
    let prop = 0
    buildPlane().traverse((o) => {
      if ((o.userData as { spinX?: boolean }).spinX) prop++
    })
    expect(prop, 'one spinning prop group').toBeGreaterThan(0)
  })

  it('stands the plane nose lamps proud of the cowl face', () => {
    // The nose cowl front face is at x = 3.575; a lamp sphere buried inside it
    // leaves the plane with no visible headlights at night.
    let lamps = 0
    buildPlane().traverse((o) => {
      if (!(o instanceof THREE.Mesh) || o.material !== HEADLIGHT_MAT) return
      lamps++
      o.geometry.computeBoundingSphere()
      const r = o.geometry.boundingSphere?.radius ?? 0
      expect(o.position.x + r, 'lamp front clears the cowl').toBeGreaterThan(3.575 + 0.02)
    })
    expect(lamps).toBeGreaterThan(0)
  })

  it('gives the helicopter a spinning main rotor and tail rotor', () => {
    let spinY = 0
    let spinZ = 0
    buildHelicopter().traverse((o) => {
      const d = o.userData as { spinY?: boolean; spinZ?: boolean }
      if (d.spinY) spinY++
      if (d.spinZ) spinZ++
    })
    expect(spinY, 'one main rotor').toBe(1)
    expect(spinZ, 'one tail rotor').toBe(1)
  })

  it('gives every wheeled vehicle spinnable wheels', () => {
    // syncCamera spins anything tagged wheelRadius; without the tag a model looks frozen.
    for (const type of VEHICLE_TYPES) {
      if (HOVERS[type] || FLIES[type]) continue // floats/flies — no wheels by design
      let wheels = 0
      buildVehicleMesh(type).traverse((o) => {
        if ((o.userData as { wheelRadius?: number }).wheelRadius) wheels++
      })
      expect(wheels, type).toBeGreaterThan(0)
    }
  })

  it('gives the wheeled vehicles a steered axle', () => {
    // tracked runs on tracks and the roller articulates its frame; neither yaws a wheel
    const noSteer = new Set(['hover', 'tracked', 'roller'])
    for (const type of VEHICLE_TYPES) {
      if (noSteer.has(type) || FLIES[type]) continue
      let steered = 0
      buildVehicleMesh(type).traverse((o) => {
        if ((o.userData as { steers?: boolean }).steers) steered++
      })
      expect(steered, type).toBeGreaterThan(0)
    }
  })

  it('never steers a wheel it cannot spin', () => {
    // a steered mark on a non-wheel would yaw some random box
    for (const type of VEHICLE_TYPES) {
      buildVehicleMesh(type).traverse((o) => {
        const d = o.userData as { wheelRadius?: number; steers?: boolean }
        if (d.steers) expect(d.wheelRadius, type).toBeGreaterThan(0)
      })
    }
  })

  it('leaves the tracked hull with nothing that steers', () => {
    let steered = 0
    buildVehicleMesh('tracked').traverse((o) => {
      if ((o.userData as { steers?: boolean }).steers) steered++
    })
    expect(steered).toBe(0)
  })

  it('builds the hovercar with no wheels', () => {
    let wheels = 0
    buildVehicleMesh('hover').traverse((o) => {
      if ((o.userData as { wheelRadius?: number }).wheelRadius) wheels++
    })
    expect(wheels).toBe(0)
  })

  it('gives the helicopter a spinnable main rotor and tail rotor', () => {
    // syncCamera whirls anything tagged spinY (main rotor) / spinZ (tail rotor);
    // without the tags the blades would sit dead still and it'd read as a slab.
    let spinY = 0
    let spinZ = 0
    buildVehicleMesh('hover').traverse((o) => {
      const d = o.userData as { spinY?: boolean; spinZ?: boolean }
      if (d.spinY) spinY++
      if (d.spinZ) spinZ++
    })
    expect(spinY, 'one main rotor').toBe(1)
    expect(spinZ, 'one tail rotor').toBe(1)
  })

  it('never tags a rotor spin on a wheeled vehicle', () => {
    // the rotor whirl is the helicopter's alone; a car with a spinning box is a bug
    for (const type of VEHICLE_TYPES) {
      if (HOVERS[type] || FLIES[type]) continue
      buildVehicleMesh(type).traverse((o) => {
        const d = o.userData as { spinY?: boolean; spinZ?: boolean }
        expect(d.spinY, type).toBeFalsy()
        expect(d.spinZ, type).toBeFalsy()
      })
    }
  })

  it('gives the jeep exactly four wheels, the front pair steering', () => {
    // the tailgate spare reuses wheel() for its look but is stripped of the
    // wheelRadius tag, so it must not be counted as a fifth wheel here
    const wheels: THREE.Object3D[] = []
    buildVehicleMesh('jeep').traverse((o) => {
      if ((o.userData as { wheelRadius?: number }).wheelRadius) wheels.push(o)
    })
    expect(wheels).toHaveLength(4)
    const steering = wheels.filter((w) => (w.userData as { steers?: boolean }).steers)
    expect(steering).toHaveLength(2)
  })

  it('sits the jeep higher off the ground than the plain car', () => {
    // the off-roader's whole point is a raised stance with a visible suspension
    // gap under the body — that starts with a taller wheel axle than the car's
    expect(axleHeight('jeep')).toBeGreaterThan(axleHeight('car'))
  })
})
