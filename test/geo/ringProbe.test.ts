import { describe, it, expect, vi, afterEach } from 'vitest'
import { bboxAround } from '../../src/geo/overpass'
import { countQuery, probeRings } from '../../src/geo/ringProbe'

const CENTER = { lat: 41.7151, lon: 44.8271 }
const BOX = { south: 41.71, west: 44.82, north: 41.72, east: 44.83 }
const realFetch = globalThis.fetch

afterEach(() => {
  globalThis.fetch = realFetch
})

const queryOf = (init: unknown): string =>
  decodeURIComponent(String((init as { body: string }).body).replace(/^data=/, ''))

const ok = (elements: unknown[]) => ({
  ok: true,
  json: async () => ({ elements }),
})

const count = (ways: string | number) => ok([{ type: 'count', tags: { ways } }])

describe('countQuery', () => {
  it('asks Overpass to count one tag inside the bbox', () => {
    const q = countQuery(BOX, 'building')
    expect(q).toContain('[out:json]')
    expect(q).toContain('way["building"]')
    expect(q).toContain('41.71,44.82,41.72,44.83')
    expect(q).toContain('out count;')
  })

  it('builds a highway count query with the right tag', () => {
    const q = countQuery(BOX, 'highway')
    expect(q).toContain('way["highway"]')
    expect(q).toContain('out count;')
  })
})

describe('probeRings', () => {
  it('fetches six counts and subtracts nested bboxes into ring probes', async () => {
    const boxes = new Map<string, number>()
    for (const r of [1000, 1500, 2000]) {
      const b = bboxAround(CENTER, r)
      boxes.set(`${b.south},${b.west},${b.north},${b.east}`, r)
    }
    // Counts per radius: buildings/roads grow outward, and the ring probe is the
    // difference between neighbouring bboxes.
    const buildings: Record<number, number> = { 1000: 100, 1500: 180, 2000: 400 }
    const roads: Record<number, number> = { 1000: 50, 1500: 80, 2000: 250 }
    const fetchMock = vi.fn(async (_url: unknown, init: unknown) => {
      const q = queryOf(init)
      const box = q.match(/way\["(building|highway)"\]\(([^)]+)\)/)
      expect(box).not.toBeNull()
      const radius = boxes.get(box![2])
      expect(radius).toBeDefined()
      return count(box![1] === 'building' ? buildings[radius!] : roads[radius!])
    })
    globalThis.fetch = fetchMock as unknown as typeof fetch

    const result = await probeRings(CENTER)

    expect(fetchMock).toHaveBeenCalledTimes(6)
    expect(result).toEqual({
      ring1500: { buildings: 80, roads: 30 },
      ring2000: { buildings: 220, roads: 170 },
    })
  })

  it('treats a zero count as a real zero and clamps inverted rings to zero', async () => {
    const responses: Record<string, number> = {
      'building:1000': 10,
      'highway:1000': 20,
      'building:1500': 0,
      'highway:1500': 5,
      'building:2000': 12,
      'highway:2000': 5,
    }
    const radii = [1000, 1500, 2000]
    // Map each bbox back to its radius by matching the query numbers.
    const boxes = radii.map((r) => ({ r, b: bboxAround(CENTER, r) }))
    globalThis.fetch = vi.fn(async (_url: unknown, init: unknown) => {
      const q = queryOf(init)
      const m = q.match(/way\["(building|highway)"\]\(([^)]+)\)/)
      const tag = m![1]
      const boxText = m![2]
      const entry = boxes.find(
        ({ b }) => `${b.south},${b.west},${b.north},${b.east}` === boxText,
      )!
      return count(responses[`${tag}:${entry.r}`])
    }) as unknown as typeof fetch

    const result = await probeRings(CENTER)
    expect(result).toEqual({
      ring1500: { buildings: 0, roads: 0 }, // 0-10 and 5-20 both clamp to 0
      ring2000: { buildings: 12, roads: 0 },
    })
  })

  it('accepts numeric ways values from a count element', async () => {
    const boxes = [1000, 1500, 2000].map((r) => ({ r, b: bboxAround(CENTER, r) }))
    globalThis.fetch = vi.fn(async (_url: unknown, init: unknown) => {
      const q = queryOf(init)
      const m = q.match(/way\["(building|highway)"\]\(([^)]+)\)/)
      const entry = boxes.find(
        ({ b }) => `${b.south},${b.west},${b.north},${b.east}` === m![2],
      )!
      return count(m![1] === 'building' ? entry.r : entry.r / 2)
    }) as unknown as typeof fetch

    const result = await probeRings(CENTER)
    expect(result).toEqual({
      ring1500: { buildings: 500, roads: 250 },
      ring2000: { buildings: 500, roads: 250 },
    })
  })

  it('returns null when every mirror refuses the request', async () => {
    globalThis.fetch = vi.fn(async () => {
      throw new Error('network down')
    }) as unknown as typeof fetch
    await expect(probeRings(CENTER)).resolves.toBeNull()
  })

  it('returns null when a count response is malformed (missing ways)', async () => {
    let n = 0
    globalThis.fetch = vi.fn(async () => {
      n++
      return n === 1 ? ok([{ type: 'count', tags: { nodes: '1' } }]) : count(5)
    }) as unknown as typeof fetch
    await expect(probeRings(CENTER)).resolves.toBeNull()
  })

  it('returns null when a response has no elements at all', async () => {
    globalThis.fetch = vi.fn(async () => ok([])) as unknown as typeof fetch
    await expect(probeRings(CENTER)).resolves.toBeNull()
  })

  it('returns null on an HTTP error', async () => {
    globalThis.fetch = vi.fn(async () => ({ ok: false, status: 429 })) as unknown as typeof fetch
    await expect(probeRings(CENTER)).resolves.toBeNull()
  })
})
