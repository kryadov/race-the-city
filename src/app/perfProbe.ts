import { BASE_RADIUS, DEFAULT_RADIUS, MAX_RADIUS } from '../world/mapSize'

/**
 * Lightweight frame-time probe for measuring map sizes (`?perf=1`).
 *
 * It collects the wall-clock delta each frame passes to `frame()`, samples the
 * renderer's last-frame info, and once it has {@link PERF_FRAMES} frames writes
 * a compact JSON report into `<pre id="perf-out">` for the headless harness
 * (`scripts/perf-check.mjs`). When disabled every method is a no-op.
 */

export interface PerfSample {
  frames: number[]
  calls: number
  triangles: number
  geometries: number
  loadMs: number
  radius: number
}

export interface PerfSummary {
  avgMs: number
  p95Ms: number
  fps: number
}

export interface PerfReport extends PerfSummary {
  radius: number
  frames: number
  calls: number
  triangles: number
  geometries: number
  loadMs: number
}

export interface PerfRendererInfo {
  info: {
    render: { calls: number; triangles: number }
    memory: { geometries: number }
  }
}

export interface PerfProbe {
  /** Record one running frame's wall-clock delta (ms). Auto-finishes at the frame budget. */
  frame(dtMs: number): void
  /** Record city load time (ms) and the radius that was built. */
  markLoad(ms: number, radius: number): void
  /** Sample the renderer's counts (call right after render). */
  sampleInfo(renderer: PerfRendererInfo): void
  /** Write the JSON report to `<pre id="perf-out">` (idempotent). */
  finish(): void
  /** Whether the report has been written. */
  done(): boolean
}

export const PERF_FRAMES = 180
export const PERF_OUT_ID = 'perf-out'

/**
 * Summarise frame times. `avgMs` is the arithmetic mean, `fps` is `1000 / avgMs`
 * (0 for an empty/zero run). `p95Ms` is the nearest-rank 95th percentile:
 * sort ascending and take the `ceil(0.95 * n)`-th value (1-based), i.e.
 * index `ceil(0.95 * n) - 1`. Pure — does not mutate the sample.
 */
export function summarize(s: PerfSample): PerfSummary {
  const n = s.frames.length
  if (n === 0) return { avgMs: 0, p95Ms: 0, fps: 0 }
  let sum = 0
  for (const f of s.frames) sum += f
  const avgMs = sum / n
  const sorted = [...s.frames].sort((a, b) => a - b)
  const rank = Math.min(n, Math.max(1, Math.ceil(0.95 * n)))
  const p95Ms = sorted[rank - 1]
  const fps = avgMs > 0 ? 1000 / avgMs : 0
  return { avgMs, p95Ms, fps }
}

/** Flatten a sample into the JSON object written to `#perf-out`. */
export function toReport(s: PerfSample): PerfReport {
  const m = summarize(s)
  return {
    radius: s.radius,
    frames: s.frames.length,
    avgMs: m.avgMs,
    p95Ms: m.p95Ms,
    fps: m.fps,
    calls: s.calls,
    triangles: s.triangles,
    geometries: s.geometries,
    loadMs: s.loadMs,
  }
}

const ALLOWED_RADII = new Set([BASE_RADIUS, DEFAULT_RADIUS, MAX_RADIUS])

/**
 * Parse a `?radius=` measurement override. Only the three map sizes are valid;
 * anything else (absent, empty, non-integer, other number) is ignored (`null`)
 * so a typo leaves the adaptive radius selection untouched.
 */
export function parseRadiusOverride(raw: string | null | undefined): number | null {
  if (raw === null || raw === undefined) return null
  const text = raw.trim()
  if (!/^\d+$/.test(text)) return null
  const n = Number(text)
  return ALLOWED_RADII.has(n) ? n : null
}

export function createPerfProbe(enabled: boolean): PerfProbe {
  if (!enabled) {
    return {
      frame() {},
      markLoad() {},
      sampleInfo() {},
      finish() {},
      done: () => false,
    }
  }
  const sample: PerfSample = {
    frames: [],
    calls: 0,
    triangles: 0,
    geometries: 0,
    loadMs: 0,
    radius: 0,
  }
  let written = false
  const finish = (): void => {
    if (written) return
    written = true
    if (typeof document === 'undefined') return
    let el = document.getElementById(PERF_OUT_ID)
    if (!el) {
      el = document.createElement('pre')
      el.id = PERF_OUT_ID
      document.body.appendChild(el)
    }
    el.textContent = JSON.stringify(toReport(sample))
  }
  return {
    frame(dtMs: number): void {
      if (written) return
      if (!Number.isFinite(dtMs) || dtMs < 0) return
      sample.frames.push(dtMs)
      if (sample.frames.length >= PERF_FRAMES) finish()
    },
    markLoad(ms: number, radius: number): void {
      sample.loadMs = ms
      sample.radius = radius
    },
    sampleInfo(renderer: PerfRendererInfo): void {
      sample.calls = renderer.info.render.calls
      sample.triangles = renderer.info.render.triangles
      sample.geometries = renderer.info.memory.geometries
    },
    finish,
    done: () => written,
  }
}
