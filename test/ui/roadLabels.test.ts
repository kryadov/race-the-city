import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import * as THREE from 'three'
import { labelHeight, createRoadLabels } from '../../src/ui/roadLabels'
import type { Road } from '../../src/geo/types'
import type { DeckIndex } from '../../src/world/bridge'

const road = (bridge: boolean): Road => ({ kind: 'primary', points: [{ x: 0, z: 0 }, { x: 10, z: 0 }], bridge })
const ground = { heightAt: () => 3 } // terrain sits at 3m
const deckAt = (y: number | null): DeckIndex => ({ heightAt: () => y })

describe('labelHeight', () => {
  it('sits a normal road name on the terrain', () => {
    expect(labelHeight(road(false), 5, 0, ground, deckAt(20))).toBe(3 + 1) // deck ignored off a bridge
  })

  it('rides a bridge road name on its deck, not the ground far below', () => {
    expect(labelHeight(road(true), 5, 0, ground, deckAt(20))).toBe(20 + 1)
  })

  it('falls back to the ground when a bridge road has no deck over the point', () => {
    expect(labelHeight(road(true), 5, 0, ground, deckAt(null))).toBe(3 + 1)
  })

  it('falls back to the ground when no deck index is given', () => {
    expect(labelHeight(road(true), 5, 0, ground)).toBe(3 + 1)
  })
})

// The test env is 'node' (no DOM), so stand up a minimal canvas + window and
// capture the text the overlay draws.
interface Drawn {
  fills: string[]
  strokes: string[]
}

function stubDom(): { root: HTMLElement; drawn: Drawn } {
  const drawn: Drawn = { fills: [], strokes: [] }
  const ctx = {
    clearRect: () => {},
    strokeText: (text: string) => void drawn.strokes.push(text),
    fillText: (text: string) => void drawn.fills.push(text),
  }
  const canvas = { style: { cssText: '' }, width: 0, height: 0, getContext: () => ctx }
  vi.stubGlobal('document', { createElement: () => canvas })
  vi.stubGlobal('window', { innerWidth: 800, innerHeight: 600, addEventListener: () => {} })
  const root = { appendChild: () => {} } as unknown as HTMLElement
  return { root, drawn }
}

/** A named road whose midpoint (the label anchor) is at (x, z). */
function namedRoad(name: string, x: number, z: number): Road {
  return { kind: 'residential', name, points: [{ x, z }, { x, z }] }
}

const flat = { heightAt: () => 0 }

/**
 * Camera looking straight down over (50, 50) from 600m up, wide enough to see
 * ±460m of ground across and ±345m along — so a label 300m from the car is
 * still on-screen and must be culled by distance, not by the frustum.
 */
function topCamera(): THREE.PerspectiveCamera {
  const cam = new THREE.PerspectiveCamera(60, 800 / 600, 0.1, 10000)
  cam.position.set(50, 600, 50.01)
  cam.up.set(0, 0, -1)
  cam.lookAt(50, 0, 50)
  cam.updateMatrixWorld()
  return cam
}

/** True when the ground point (x, 1, z) projects inside the camera's NDC view. */
function onScreen(cam: THREE.Camera, x: number, z: number): boolean {
  const ndc = new THREE.Vector3(x, 1, z).project(cam)
  return ndc.z <= 1 && Math.abs(ndc.x) <= 1 && Math.abs(ndc.y) <= 1
}

describe('createRoadLabels spatial culling', () => {
  let drawn: Drawn
  let root: HTMLElement

  beforeEach(() => {
    ;({ root, drawn } = stubDom())
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('draws only the near named road and not a far one beyond MAX_DIST, even when the far one is on-screen', () => {
    const cam = topCamera()
    // Far St is 300m from the car (> 220m MAX_DIST) but on-screen: if the
    // distance/spatial filter were dropped it would be projected and drawn.
    expect(onScreen(cam, 100, 50)).toBe(true)
    expect(onScreen(cam, 350, 50)).toBe(true)

    const labels = createRoadLabels(root)
    labels.setWorld([namedRoad('Near St', 100, 50), namedRoad('Far St', 350, 50)], flat)
    labels.setEnabled(true)
    labels.update(cam, 50, 50)

    expect(drawn.fills).toEqual(['Near St'])
    expect(drawn.strokes).toEqual(['Near St'])
  })

  it('draws the same nearest labels, in the same order, as a distance scan within MAX_DIST', () => {
    // 20 roads with distances 5..195m (permuted relative to insertion order so
    // dropping the distance sort would change the output), plus one far away.
    // The old per-frame scan sorted every label by distance, kept those under
    // 220m and capped the draw at 14.
    const roads: Road[] = []
    const entries: { name: string; d: number; order: number }[] = []
    for (let i = 0; i < 20; i++) {
      const d = 5 + ((i * 7) % 20) * 10
      const name = `Road ${i}`
      roads.push(namedRoad(name, 50 + d, 50))
      entries.push({ name, d, order: i })
    }
    roads.push(namedRoad('Very Far', 5050, 50))
    const expected = entries
      .filter((e) => e.d < 220)
      .sort((a, b) => a.d - b.d || a.order - b.order)
      .slice(0, 14)
      .map((e) => e.name)
    // Sanity: insertion order is not nearest-first, so the sort is exercised.
    expect(expected).not.toEqual(entries.slice(0, 14).map((e) => e.name))

    const labels = createRoadLabels(root)
    labels.setWorld(roads, flat)
    labels.setEnabled(true)
    labels.update(topCamera(), 50, 50)

    expect(drawn.fills).toEqual(expected)
    expect(drawn.fills.length).toBe(14)
    expect(drawn.strokes).toEqual(expected)
    expect(drawn.fills).not.toContain('Very Far')
  })

  it('sees labels in neighbouring cells across positive and negative cell boundaries', () => {
    const labels = createRoadLabels(root)
    const cam = topCamera()
    labels.setEnabled(true)

    // Car at x=10 is in cell 0; the far-side label at x=-10 is in cell -1.
    labels.setWorld([namedRoad('Neg Cell', -10, 50), namedRoad('Same Cell', 25, 50)], flat)
    labels.update(cam, 10, 50)
    expect(drawn.fills).toEqual(['Same Cell', 'Neg Cell']) // 15m then 20m

    // Car at x=240 is in cell 0; the label at x=255 is in cell 1.
    drawn.fills.length = 0
    drawn.strokes.length = 0
    labels.setWorld([namedRoad('Across +', 255, 50), namedRoad('Near -', 230, 50)], flat)
    labels.update(cam, 240, 50)
    expect(drawn.fills).toEqual(['Near -', 'Across +']) // 10m then 15m
  })

  it('keeps insertion order for equal-distance labels in different cells', () => {
    const cam = topCamera()
    // Car at x=240 (cell 0), both labels 15m away: Right St in cell 1, Left St
    // in cell 0. Bucket traversal finds Left St first, but insertion order
    // (Right St first) must win the tie as the old stable sort did.
    const labels = createRoadLabels(root)
    labels.setWorld([namedRoad('Right St', 255, 0), namedRoad('Left St', 225, 0)], flat)
    labels.setEnabled(true)
    labels.update(cam, 240, 0)

    expect(drawn.fills).toEqual(['Right St', 'Left St'])
    expect(drawn.strokes).toEqual(['Right St', 'Left St'])
  })

  it('replaces old labels and water names on setWorld (no stale labels after city switch)', () => {
    const labels = createRoadLabels(root)
    const camera = topCamera()
    labels.setEnabled(true)

    labels.setWorld([namedRoad('Old St', 100, 0)], flat, undefined, [
      { name: 'Old River', at: { x: 100, z: 10 } },
    ])
    labels.update(camera, 50, 50)
    expect(drawn.fills).toContain('Old St')
    expect(drawn.fills).toContain('Old River')

    drawn.fills.length = 0
    drawn.strokes.length = 0
    labels.setWorld([namedRoad('New St', 100, 0)], flat)
    labels.update(camera, 50, 50)
    expect(drawn.fills).toEqual(['New St'])
    expect(drawn.strokes).toEqual(['New St'])

    // Switching to a world with no labels draws nothing at all.
    drawn.fills.length = 0
    drawn.strokes.length = 0
    labels.setWorld([], flat)
    labels.update(camera, 50, 50)
    expect(drawn.fills).toEqual([])
    expect(drawn.strokes).toEqual([])
  })
})
