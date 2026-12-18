/**
 * Measure map-size frame cost in headless Chrome.
 *
 * Loads the built app with `?perf=1&radius=<radius>&city=<city>`, waits for the
 * probe to write `<pre id="perf-out">` after its frame budget, and prints one
 * table row: radius | avgMs | p95Ms | fps | calls | triangles | loadMs.
 *
 * Usage (after `npm run build`):
 *   node scripts/perf-check.mjs [city|demo] [radius]
 *
 * Defaults: demo (the bundled offline Paris asset — no live Overpass/terrain
 * network needed) and radius 1500. Radius must be 1000, 1500 or 2000.
 * Passing a real city name (e.g. "Paris") uses the live geocoder/Overpass and
 * needs network access.
 */
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { tmpdir } from 'node:os'
import { extname, join } from 'node:path'

const DIST = 'dist'
const PORT = 4320
const VIRTUAL_TIME_BUDGET_MS = 12000
const CHROME_TIMEOUT_MS = 150000
const DEMO_CITY = '—demo—'
const VALID_RADII = new Set([1000, 1500, 2000])

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
}

const cityArg = process.argv[2] ?? 'demo'
const radiusArg = process.argv[3] ?? '1500'
const radius = Number(radiusArg)
if (!VALID_RADII.has(radius) || !/^\d+$/.test(radiusArg)) {
  console.error(`perf-check: radius must be 1000, 1500 or 2000 (got "${radiusArg}")`)
  process.exit(1)
}

const isDemo = cityArg.toLowerCase() === 'demo' || cityArg === DEMO_CITY
const city = isDemo ? DEMO_CITY : cityArg

if (!existsSync(DIST)) {
  console.error('perf-check: no dist/ — run `npm run build` first')
  process.exit(1)
}
const bundle = readdirSync(join(DIST, 'assets')).find((f) => /^index-.*\.js$/.test(f))
if (!bundle) {
  console.error('perf-check: no index bundle in dist/assets — run `npm run build` first')
  process.exit(1)
}
if (isDemo && !existsSync(join(DIST, 'demo', 'paris.json'))) {
  console.error('perf-check: dist/demo/paris.json missing — run `npm run build` first')
  process.exit(1)
}

// Same minimal shell as boot-check (no CSS animations to stall virtual time).
// Errors are surfaced in the DOM so a failed boot is reportable from --dump-dom.
const PAGE = `<!doctype html><html><body>
<div id="app"></div><div id="ui"></div>
<script>
  window.__PERFCHECK = 1
  function __showErr(m) {
    if (document.getElementById('perf-err')) return
    var p = document.createElement('pre')
    p.id = 'perf-err'
    p.textContent = String(m)
    document.body.appendChild(p)
  }
  addEventListener('error', function (e) { __showErr(e.message || e.error) })
  addEventListener('unhandledrejection', function (e) { __showErr(e.reason) })
</script>
<script type="module" src="./assets/${bundle}"></script>
</body></html>`

const server = createServer(async (req, res) => {
  const pathname = (req.url ?? '/').split('?')[0]
  if (pathname === '/perf.html') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    return res.end(PAGE)
  }
  try {
    const rel = decodeURIComponent(pathname).replace(/^\/+/, '')
    const body = await readFile(join(DIST, rel))
    res.writeHead(200, { 'Content-Type': TYPES[extname(rel)] ?? 'application/octet-stream' })
    res.end(body)
  } catch {
    res.writeHead(404).end()
  }
})

const CHROME = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].find((p) => existsSync(p))

if (!CHROME) {
  console.error('perf-check: no Chrome found')
  process.exit(1)
}

const pageUrl = `http://localhost:${PORT}/perf.html?city=${encodeURIComponent(city)}&perf=1&radius=${radius}`

// A throwaway profile keeps the run isolated from any desktop Chrome that may
// already be running with the default profile (and from cached prefs/radius).
const profileDir = mkdtempSync(join(tmpdir(), 'rtc-perf-'))

server.listen(PORT, () => {
  const chrome = spawn(CHROME, [
    '--headless=new',
    `--user-data-dir=${profileDir}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-gpu',
    '--enable-unsafe-swiftshader',
    '--no-sandbox',
    `--virtual-time-budget=${VIRTUAL_TIME_BUDGET_MS}`,
    '--dump-dom',
    pageUrl,
  ])
  let dom = ''
  chrome.stdout.on('data', (d) => (dom += d))
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    chrome.kill()
  }, CHROME_TIMEOUT_MS)
  chrome.on('close', () => {
    clearTimeout(timer)
    server.close()
    try {
      rmSync(profileDir, { recursive: true, force: true })
    } catch {
      /* Chrome may still hold a lock for a moment on Windows — best effort */
    }
    if (timedOut) {
      console.error(`perf-check: Chrome did not finish within ${CHROME_TIMEOUT_MS / 1000}s`)
      process.exit(1)
    }
    const out = /<pre[^>]*id="perf-out"[^>]*>([\s\S]*?)<\/pre>/.exec(dom)?.[1]
    if (!out) {
      const err = /<pre[^>]*id="perf-err"[^>]*>([\s\S]*?)<\/pre>/.exec(dom)?.[1]
      console.error('perf-check: FAILED — no #perf-out in dumped DOM' + (err ? `: ${decodeEntities(err)}` : ' (the app never finished or the probe never ran)'))
      process.exit(1)
    }
    let report
    try {
      report = JSON.parse(decodeEntities(out))
    } catch (e) {
      console.error('perf-check: FAILED — could not parse #perf-out JSON:', e instanceof Error ? e.message : e)
      process.exit(1)
    }
    console.log('radius | avgMs | p95Ms | fps | calls | triangles | loadMs')
    console.log(
      `${report.radius} | ${report.avgMs.toFixed(2)} | ${report.p95Ms.toFixed(2)} | ${report.fps.toFixed(1)} | ${report.calls} | ${report.triangles} | ${Math.round(report.loadMs)}`,
    )
    process.exit(0)
  })
})

function decodeEntities(text) {
  return text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
}
