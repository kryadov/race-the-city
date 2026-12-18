import * as THREE from 'three'
import type { Vec2 } from '../geo/types'

/** Width of one spatial tile in metres. */
export const TILE_SIZE = 500

/** Grid key of the tile containing local world (x, z): `"tileX:tileZ"`. */
export function tileIndex(x: number, z: number, size = TILE_SIZE): string {
  return `${Math.floor(x / size)}:${Math.floor(z / size)}`
}

/**
 * Tile key for a footprint/ring: the tile of the ring's centroid (the average
 * of its points), so a polygon straddling a tile edge stays whole rather than
 * being split or keyed by whichever corner OSM happened to list first.
 */
export function tileKeyOfPoints(points: Vec2[], size = TILE_SIZE): string {
  if (!points.length) return tileIndex(0, 0, size)
  let x = 0
  let z = 0
  for (const p of points) {
    x += p.x
    z += p.z
  }
  return tileIndex(x / points.length, z / points.length, size)
}

/** Get or create the per-tile bucket containing (x, z). */
export function tileBucket<T>(buckets: Map<string, T>, x: number, z: number, create: () => T): T {
  const key = tileIndex(x, z)
  let bucket = buckets.get(key)
  if (bucket === undefined) {
    bucket = create()
    buckets.set(key, bucket)
  }
  return bucket
}

export interface TileCuller {
  /**
   * Per-frame visibility pass: distance-cull tiles and tracked edge overlays
   * past `cullDist`. Frustum culling is left to the renderer per pass (main
   * camera and shadow camera each cull by bounds), so shadow casters behind
   * the camera stay visible to the shadow pass.
   */
  update(camera: THREE.Camera, cullDist?: number): void
  /** Register extra scene-root objects (e.g. neon edge overlays) to distance-cull. */
  track(objects: Iterable<THREE.Object3D>): void
}

interface TileEntry {
  object: THREE.Object3D
  /** World-space bounds, computed once at creation (tiles are static). */
  sphere: THREE.Sphere
}

const _sphere = new THREE.Sphere()
const _worldPos = new THREE.Vector3()

/**
 * Union of a tile's geometry bounds in world space. Handles a plain Mesh, an
 * InstancedMesh (whose own boundingSphere covers every instance), or a Group
 * of meshes. Missing geometry bounding spheres are computed once here.
 */
function boundsOf(object: THREE.Object3D): THREE.Sphere {
  object.updateWorldMatrix(true, true)
  const bounds = new THREE.Sphere()
  let found = false

  object.traverse((o) => {
    const inst = o as THREE.InstancedMesh
    const geo = (o as THREE.Mesh).geometry
    let local: THREE.Sphere | null = null
    if (inst.isInstancedMesh) {
      if (inst.boundingSphere === null) inst.computeBoundingSphere()
      local = inst.boundingSphere
    }
    if (!local && geo) {
      if (!geo.boundingSphere || !Number.isFinite(geo.boundingSphere.radius)) geo.computeBoundingSphere()
      local = geo.boundingSphere
    }
    if (!local || local.radius < 0 || !Number.isFinite(local.radius)) return
    _sphere.copy(local).applyMatrix4(o.matrixWorld)
    if (!found) {
      bounds.copy(_sphere)
      found = true
    } else {
      bounds.union(_sphere)
    }
  })

  if (!found) {
    object.getWorldPosition(_worldPos)
    bounds.set(_worldPos, 0)
  }
  return bounds
}

/**
 * Build a per-frame distance culler. A tile is visible while its nearest edge
 * is within `cullDist` metres of the camera (centre distance minus the bounds
 * radius, so a large tile or a big single-mesh lake stays visible while any
 * part of it is in range). Frustum culling is NOT done here: three.js culls
 * each visible object's bounding sphere separately for the main camera and the
 * shadow camera, so tiles behind the camera can still cast their shadows.
 *
 * Tracked objects flagged `userData.tileEdge` (neon edge outlines) are
 * distance-culled too, and additionally mirror the theme's
 * `userData.edgeOn` flag so neon-off hides them even when near.
 */
export function createTileCuller(tiles: THREE.Object3D[], cullDist = 950): TileCuller {
  const entries: TileEntry[] = []
  const tracked = new Set<THREE.Object3D>()
  const add = (object: THREE.Object3D): void => {
    if (tracked.has(object)) return
    tracked.add(object)
    entries.push({ object, sphere: boundsOf(object) })
  }
  for (const object of tiles) add(object)

  return {
    update(camera: THREE.Camera, dist = cullDist): void {
      const cam = camera.position
      for (const { object, sphere } of entries) {
        const dx = sphere.center.x - cam.x
        const dy = sphere.center.y - cam.y
        const dz = sphere.center.z - cam.z
        // Nearest point of the bounds, not the centre: a 500 m tile or a large
        // single-mesh lake stays visible while its near edge is within range.
        const reach = dist + sphere.radius
        const nearEnough = dx * dx + dy * dy + dz * dz <= reach * reach
        const lit = object.userData.tileEdge !== true || object.userData.edgeOn === true
        object.visible = nearEnough && lit
      }
    },
    track(objects: Iterable<THREE.Object3D>): void {
      for (const object of objects) add(object)
    },
  }
}
