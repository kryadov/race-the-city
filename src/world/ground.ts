import * as THREE from 'three'
import type { ElevationProvider } from '../terrain/provider'
import type { Surface, SurfaceKind, Vec2 } from '../geo/types'
import { pointInPolygon } from '../physics/collide'

const GROUND = new THREE.Color(0x5a7d4f)
const GREEN = new THREE.Color(0x4c7a42)
const SNOW = new THREE.Color(0xf2f4f8) // a faintly cool white, not a pure 0xffffff glare

/**
 * A colour under `amount` (0..1) of snow: the base lerped toward a cool white, so
 * winter dusts a lawn or a field pale and a full cover buries it. Pure and returns
 * a fresh colour (the inputs are module constants — never mutate them). `amount` 0
 * is the colour untouched, so a snow-free season leaves every ground tint as it was.
 */
export function snowed(base: THREE.Color, amount: number): THREE.Color {
  const a = Math.max(0, Math.min(1, amount))
  return base.clone().lerp(SNOW, a)
}

/**
 * Flat land-use tints, each a single vertex colour painted over the base ground —
 * no extra geometry and no extra draw (they ride the one ground mesh), and (like
 * GREEN) they pass through the neon-mode ground multiply in theme.ts unchanged.
 * Farmland warm khaki, meadow light green, orchard mid green, built-up warm grey —
 * all kept clear of GROUND and GREEN so each area reads as its own colour.
 */
export const SURFACE_COLORS: Record<SurfaceKind, THREE.Color> = {
  farmland: new THREE.Color(0xbdaa6a),
  meadow: new THREE.Color(0x83b25c),
  orchard: new THREE.Color(0x5c8a44),
  residential: new THREE.Color(0x8f877b),
  paved: new THREE.Color(0xa8a49d), // a pale stone grey for pedestrian plazas
}

interface Box {
  ring: Vec2[]
  minX: number
  minZ: number
  maxX: number
  maxZ: number
  color: THREE.Color
}

/** A ring plus its axis-aligned bounds and paint colour — the bounds are a cheap
 * reject before the per-vertex point-in-polygon test. */
function boundBox(ring: Vec2[], color: THREE.Color): Box {
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity
  for (const p of ring) {
    if (p.x < minX) minX = p.x
    if (p.x > maxX) maxX = p.x
    if (p.z < minZ) minZ = p.z
    if (p.z > maxZ) maxZ = p.z
  }
  return { ring, minX, minZ, maxX, maxZ, color }
}

/**
 * A halfSize*2 square ground mesh centered at the origin, displaced in Y by the
 * elevation provider. Vertices inside a land-use `surface` (farmland, meadow,
 * orchard, built-up land) or a green (park) polygon are tinted via vertex colors,
 * so every area follows the terrain exactly with no extra geometry or draw calls.
 *
 * Surfaces are tested before green so their distinct tint wins where one overlaps
 * a park lawn — a scrub is both greenery and an orchard-tinted surface, and the
 * more specific land-use colour is the one to keep.
 *
 * @param grass the colour park/green lawns wear — the season paints this (spring's
 *   fresh green, autumn's ochre, winter's frost-grey; see world/season.ts). It
 *   defaults to the summer green {@link GREEN}, so a caller that doesn't care about
 *   the date gets the year-round park colour and nothing changes.
 * @param surfaceOverrides seasonal tints for land-use kinds (farmland, meadow),
 *   merged over the year-round {@link SURFACE_COLORS}. Only the kinds given change;
 *   the rest keep their base colour. Omitted → every surface uses its base tint.
 * @param snow 0..1 winter snow cover: every ground colour — bare earth, lawns,
 *   fields — is lerped toward a cool white by this much, so a northern city in
 *   winter comes up dusted (the roads laid over the top stay dark, plowed). 0 (the
 *   default) leaves the ground exactly as the season painted it.
 */
export function buildGround(
  provider: ElevationProvider,
  halfSize: number,
  green: Vec2[][],
  surfaces: Surface[] = [],
  segments = 128,
  grass: THREE.Color = GREEN,
  surfaceOverrides: Partial<Record<SurfaceKind, THREE.Color>> = {},
  snow = 0,
): THREE.Mesh {
  const surfaceColor = (kind: SurfaceKind): THREE.Color =>
    snowed(surfaceOverrides[kind] ?? SURFACE_COLORS[kind], snow)
  const geo = new THREE.PlaneGeometry(halfSize * 2, halfSize * 2, segments, segments)
  geo.rotateX(-Math.PI / 2) // XY plane -> XZ ground plane
  const pos = geo.attributes.position as THREE.BufferAttribute

  // Surfaces first, park green after: first match wins, so the order is the
  // priority. Both fold into the one boxes list — a single per-vertex scan. Snow
  // dusts the lawns along with everything else.
  const snowyGrass = snowed(grass, snow)
  const boxes: Box[] = [
    ...surfaces.map((s) => boundBox(s.ring, surfaceColor(s.kind))),
    ...green.map((ring) => boundBox(ring, snowyGrass)),
  ]
  // The bare-earth base under it all, dusted the same.
  const baseGround = snowed(GROUND, snow)

  // Uniform grid over the boxes so each vertex only tests polygons near it
  // instead of scanning every surface and park. A box is registered in every
  // cell its bounding box overlaps, so a polygon straddling a cell border is
  // still found from vertices on either side. Boxes are pushed in priority
  // order, so each cell's list keeps the same first-match-wins order as the
  // full scan; the resulting colours are identical.
  const cellSize = Math.max(40, ((halfSize * 2) / segments) * 4)
  const n = Math.max(1, Math.ceil((halfSize * 2) / cellSize))
  const grid: Box[][] = Array.from({ length: n * n }, () => [])
  const cellOf = (v: number): number => {
    const c = Math.floor((v + halfSize) / cellSize)
    return c < 0 ? 0 : c >= n ? n - 1 : c
  }
  for (const b of boxes) {
    if (b.maxX < -halfSize || b.minX > halfSize || b.maxZ < -halfSize || b.minZ > halfSize) continue
    const x0 = cellOf(b.minX)
    const x1 = cellOf(b.maxX)
    const z0 = cellOf(b.minZ)
    const z1 = cellOf(b.maxZ)
    for (let cz = z0; cz <= z1; cz++) {
      for (let cx = x0; cx <= x1; cx++) grid[cz * n + cx].push(b)
    }
  }

  const colors = new Float32Array(pos.count * 3)
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i)
    const z = pos.getZ(i)
    pos.setY(i, provider.heightAt(x, z))
    let c = baseGround
    for (const b of grid[cellOf(z) * n + cellOf(x)]) {
      if (x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ && pointInPolygon(x, z, b.ring)) {
        c = b.color
        break
      }
    }
    colors[i * 3] = c.r
    colors[i * 3 + 1] = c.g
    colors[i * 3 + 2] = c.b
  }
  pos.needsUpdate = true
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  geo.computeVertexNormals()
  return new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true }))
}
