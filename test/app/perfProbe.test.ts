import { describe, it, expect } from 'vitest'
import {
  summarize,
  toReport,
  parseFrameBudget,
  parseRadiusOverride,
  describePerfLoadError,
  reportPerfError,
  createPerfProbe,
  PERF_FRAMES,
  type PerfSample,
} from '../../src/app/perfProbe'

const sample = (frames: number[], extra: Partial<PerfSample> = {}): PerfSample => ({
  frames,
  calls: 0,
  triangles: 0,
  geometries: 0,
  loadMs: 0,
  radius: 1000,
  ...extra,
})

describe('summarize', () => {
  it('computes the mean frame time and fps from the mean', () => {
    const s = summarize(sample([10, 20, 30, 40, 50]))
    expect(s.avgMs).toBeCloseTo(30, 6)
    expect(s.fps).toBeCloseTo(1000 / 30, 6)
  })

  it('uses nearest-rank p95: ceil(0.95*n)-th smallest frame, not the max', () => {
    // 20 frames 1..20: rank = ceil(19) = 19 -> 19th smallest = 19.
    const frames = Array.from({ length: 20 }, (_, i) => i + 1)
    expect(summarize(sample(frames)).p95Ms).toBe(19)
    // n=5: rank = ceil(4.75) = 5 -> the largest (50).
    expect(summarize(sample([10, 20, 30, 40, 50])).p95Ms).toBe(50)
    // Input order does not matter.
    expect(summarize(sample([50, 10, 40, 20, 30])).p95Ms).toBe(50)
  })

  it('turns an all-60fps run into ~60 fps', () => {
    const s = summarize(sample(Array.from({ length: 180 }, () => 1000 / 60)))
    expect(s.avgMs).toBeCloseTo(1000 / 60, 6)
    expect(s.fps).toBeCloseTo(60, 6)
    expect(s.p95Ms).toBeCloseTo(1000 / 60, 6)
  })

  it('is zeroed for an empty frame list', () => {
    expect(summarize(sample([]))).toEqual({ avgMs: 0, p95Ms: 0, fps: 0 })
  })

  it('does not divide by zero for zero-length frames', () => {
    expect(summarize(sample([0, 0])).fps).toBe(0)
  })
})

describe('parseFrameBudget', () => {
  it('accepts an integer budget in 10..1000', () => {
    expect(parseFrameBudget('10')).toBe(10)
    expect(parseFrameBudget('60')).toBe(60)
    expect(parseFrameBudget('180')).toBe(180)
    expect(parseFrameBudget('1000')).toBe(1000)
  })

  it('falls back to the default 180 frames for invalid or absent values', () => {
    for (const raw of [null, undefined, '', '5', '1001', '1e2', '60ms', 'abc', '-20']) {
      expect(parseFrameBudget(raw as string | null | undefined)).toBe(PERF_FRAMES)
    }
  })
})

describe('parseRadiusOverride', () => {
  it('accepts only the three measured radii', () => {
    expect(parseRadiusOverride('1000')).toBe(1000)
    expect(parseRadiusOverride('1500')).toBe(1500)
    expect(parseRadiusOverride('2000')).toBe(2000)
  })

  it('ignores invalid or absent values', () => {
    for (const raw of [null, undefined, '', '0', '1200', '1e3', '1500m', 'abc', 'NaN', '1000.5']) {
      expect(parseRadiusOverride(raw as string | null | undefined)).toBeNull()
    }
  })
})

describe('toReport', () => {
  it('flattens summary plus renderer/load metadata for the JSON output', () => {
    const report = toReport(sample([10, 20, 30], { calls: 42, triangles: 900, geometries: 7, loadMs: 1234, radius: 1500 }))
    expect(report.radius).toBe(1500)
    expect(report.frames).toBe(3)
    expect(report.avgMs).toBeCloseTo(20, 6)
    expect(report.p95Ms).toBe(30)
    expect(report.fps).toBeCloseTo(50, 6)
    expect(report.calls).toBe(42)
    expect(report.triangles).toBe(900)
    expect(report.geometries).toBe(7)
    expect(report.loadMs).toBe(1234)
  })
})

describe('perf load-error sentinel helpers', () => {
  it('describes a failed city load with the query and error message', () => {
    expect(describePerfLoadError('Atlantis', new Error('city not found'))).toBe('load failed for "Atlantis": city not found')
    expect(describePerfLoadError('Paris', 'Overpass error 429')).toBe('load failed for "Paris": Overpass error 429')
  })

  it('reportPerfError is safe without a DOM (Node test environment)', () => {
    expect(() => reportPerfError('boom')).not.toThrow()
  })
})

describe('createPerfProbe', () => {
  it('is inert when disabled', () => {
    const probe = createPerfProbe(false)
    expect(() => {
      probe.frame(16)
      probe.markLoad(10, 1000)
      probe.sampleInfo({ info: { render: { calls: 1, triangles: 2 }, memory: { geometries: 3 } } })
      probe.finish()
    }).not.toThrow()
    expect(probe.done()).toBe(false)
  })

  it('finishes automatically once the frame budget is collected', () => {
    const probe = createPerfProbe(true)
    for (let i = 0; i < PERF_FRAMES - 1; i++) probe.frame(16)
    expect(probe.done()).toBe(false)
    probe.frame(16)
    expect(probe.done()).toBe(true)
    // Further frames are ignored after finishing (no runaway collection).
    expect(() => probe.frame(16)).not.toThrow()
  })

  it('honours a custom frame budget', () => {
    const probe = createPerfProbe(true, 25)
    for (let i = 0; i < 24; i++) probe.frame(16)
    expect(probe.done()).toBe(false)
    probe.frame(16)
    expect(probe.done()).toBe(true)
  })
})
