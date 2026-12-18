import { describe, it, expect } from 'vitest'
import * as THREE from 'three'
import { TILE_SIZE, tileIndex, tileKeyOfPoints, createTileCuller } from '../../src/world/tile'

describe('tileIndex', () => {
  it('slices the world into 500 m tiles', () => {
    expect(TILE_SIZE).toBe(500)
    expect(tileIndex(10, 10)).toBe('0:0')
    expect(tileIndex(600, -10)).toBe('1:-1')
    expect(tileIndex(-1, -501)).toBe('-1:-2')
  })

  it('honours a custom tile size', () => {
    expect(tileIndex(600, -10, 1000)).toBe('0:-1')
  })
})

describe('tileKeyOfPoints', () => {
  it('keys a ring by the tile of its centroid, not its first point', () => {
    const straddling = [
      { x: 0, z: 0 },
      { x: 1200, z: 0 },
      { x: 1200, z: 10 },
      { x: 0, z: 10 },
    ]
    // First point is in 0:0, but the average x is 600 in tile 1.
    expect(tileKeyOfPoints(straddling)).toBe('1:0')

    const small = [
      { x: 0, z: 0 },
      { x: 10, z: 0 },
      { x: 10, z: 10 },
      { x: 0, z: 10 },
    ]
    expect(tileKeyOfPoints(small)).toBe('0:0')
    expect(tileKeyOfPoints(small, 100)).toBe('0:0')
  })

  it('falls back to the origin tile for an empty ring', () => {
    expect(tileKeyOfPoints([])).toBe('0:0')
  })
})

/** A small mesh browsing at a point; geometry sized so the sphere sits there. */
function meshAt(x: number, y: number, z: number, size = 20): THREE.Mesh {
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(size, size, size),
    new THREE.MeshBasicMaterial(),
  )
  mesh.position.set(x, y, z)
  return mesh
}

/** A camera at the origin looking down +z (three's default looks down -z). */
function cameraLookingPlusZ(): THREE.PerspectiveCamera {
  const cam = new THREE.PerspectiveCamera(60, 1, 0.1, 5000)
  cam.position.set(0, 0, 0)
  cam.lookAt(0, 0, 1)
  cam.updateMatrixWorld()
  return cam
}

describe('createTileCuller', () => {
  it('shows a tile in front of the camera within cullDist', () => {
    const near = meshAt(0, 0, 100)
    const culler = createTileCuller([near])
    culler.update(cameraLookingPlusZ())
    expect(near.visible).toBe(true)
  })

  it('keeps a tile behind the camera visible within cullDist so the shadow pass can see it', () => {
    // The culler only distance-culls; the renderer frustum-culls each pass
    // separately (main camera and shadow camera), so a behind-camera tile must
    // stay visible for the shadow pass.
    const behind = meshAt(0, 0, -100)
    const culler = createTileCuller([behind])
    culler.update(cameraLookingPlusZ())
    expect(behind.visible).toBe(true)
  })

  it('hides a tile in front but beyond cullDist (through the far plane)', () => {
    const far = meshAt(0, 0, 2000) // inside the 5000 m far plane, outside 950 m cull
    const culler = createTileCuller([far])
    culler.update(cameraLookingPlusZ())
    expect(far.visible).toBe(false)
  })

  it('keeps a large tile visible while its near edge is within cullDist', () => {
    // 600 m wide: radius ~520 m, so the centre at z=1100 is beyond the 950 m
    // cull distance but the near edge (~580 m) is well inside it.
    const large = meshAt(0, 0, 1100, 600)
    const culler = createTileCuller([large])
    culler.update(cameraLookingPlusZ())
    expect(large.visible).toBe(true)
  })

  it('hides a large tile whose near edge is also beyond cullDist', () => {
    // Centre 1600, radius ~520 → near edge ~1080 m, past the 950 m cull.
    const large = meshAt(0, 0, 1600, 600)
    const culler = createTileCuller([large])
    culler.update(cameraLookingPlusZ())
    expect(large.visible).toBe(false)
  })

  it('re-shows a tile when the camera moves closer', () => {
    const mesh = meshAt(0, 0, 100)
    const cam = cameraLookingPlusZ()
    const culler = createTileCuller([mesh, meshAt(0, 0, -150)])

    cam.position.set(0, 0, -1200) // 1300 m from the mesh, past cullDist
    cam.updateMatrixWorld()
    culler.update(cam)
    expect(mesh.visible).toBe(false)

    cam.position.set(0, 0, 0)
    cam.updateMatrixWorld()
    culler.update(cam)
    expect(mesh.visible).toBe(true)
  })

  it('accepts a per-call cull distance override', () => {
    const mid = meshAt(0, 0, 300)
    const culler = createTileCuller([mid], 950)
    const cam = cameraLookingPlusZ()

    culler.update(cam)
    expect(mid.visible).toBe(true)

    culler.update(cam, 200)
    expect(mid.visible).toBe(false)
  })

  it('computes a missing geometry bounding sphere once, not every frame', () => {
    const mesh = meshAt(0, 0, 100)
    mesh.geometry.boundingSphere = null
    const culler = createTileCuller([mesh])
    expect(mesh.geometry.boundingSphere).not.toBeNull()
    const sphere = mesh.geometry.boundingSphere
    culler.update(cameraLookingPlusZ())
    expect(mesh.geometry.boundingSphere).toBe(sphere)
  })

  it('distance-culls a Group by the combined bounds of its children', () => {
    const nearGroup = new THREE.Group()
    nearGroup.add(meshAt(0, 0, 100))
    const farGroup = new THREE.Group()
    farGroup.add(meshAt(0, 0, 2000))
    const culler = createTileCuller([nearGroup, farGroup])
    culler.update(cameraLookingPlusZ())
    expect(nearGroup.visible).toBe(true)
    expect(farGroup.visible).toBe(false)
  })

  it('uses an InstancedMesh instance spread, not the base geometry at the origin', () => {
    const mesh = new THREE.InstancedMesh(
      new THREE.BoxGeometry(10, 10, 10),
      new THREE.MeshBasicMaterial(),
      1,
    )
    const m = new THREE.Matrix4().makeTranslation(0, 0, -800) // 800 m away
    mesh.setMatrixAt(0, m)
    mesh.instanceMatrix.needsUpdate = true
    const culler = createTileCuller([mesh])
    culler.update(cameraLookingPlusZ())
    expect(mesh.visible).toBe(true) // within cullDist: frustum culling is the renderer's job
  })

  it('distance-culls tracked edge overlays and respects the theme edgeOn flag', () => {
    const lineAt = (z: number): THREE.LineSegments => {
      const geom = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(-1, 1, z),
        new THREE.Vector3(1, 1, z),
      ])
      const line = new THREE.LineSegments(geom, new THREE.LineBasicMaterial())
      line.userData.tileEdge = true
      line.userData.edgeOn = true
      return line
    }
    const nearEdge = lineAt(100)
    const farEdge = lineAt(2000)
    const culler = createTileCuller([])
    culler.track([nearEdge, farEdge])

    culler.update(cameraLookingPlusZ())
    expect(nearEdge.visible).toBe(true)
    expect(farEdge.visible).toBe(false)

    // Theme turns neon off: even a near edge within cullDist is hidden.
    nearEdge.userData.edgeOn = false
    culler.update(cameraLookingPlusZ())
    expect(nearEdge.visible).toBe(false)
  })
})
