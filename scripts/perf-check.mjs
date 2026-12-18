/**
 * Measure map-size frame cost in headless Chrome — REAL time, no virtual-time fast-forward.
 *
 * Loads the built app with `?perf=1&radius=<radius>&city=<city>&frames=<frames>`,
 * drives Chrome over the DevTools Protocol, waits for the probe to write
 * `<pre id="perf-out">` after its frame budget, and prints one table row:
 *   radius | avgMs | p95Ms | fps | calls | triangles | loadMs
 *
 * Usage (after `npm run build`):
 *   node scripts/perf-check.mjs [city|demo] [radius] [frames]
 *
 * Defaults: demo (the bundled offline Paris asset — no live Overpass/terrain
 * network needed), radius 1500, frames 180. Radius must be 1000, 1500 or 2000.
 * Passing a real city name (e.g. "Paris") uses the live geocoder/Overpass and
 * terrain services and needs network access; allow a longer wait for it:
 *   PERF_TIMEOUT_MS=600000 node scripts/perf-check.mjs "Paris" 1500 60
 *
 * avgMs/p95Ms are the real wall-clock intervals between completed rendered
 * frames (`performance.now()`, unclamped — NOT the simulation dt). Headless
 * Chrome renders via SwiftShader, so absolute ms are CPU/software-render times,
 * useful for comparing radii on the same machine, not a desktop GPU frame rate.
 *
 * Each run uses a throwaway `--user-data-dir` so it never shares a running
 * desktop Chrome profile or its cached radius/OSM state.
 */
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { tmpdir } from 'node:os'
import { extname, join, resolve, sep } from 'node:path'

const DIST = 'dist'
const DIST_ROOT = resolve(DIST)
const PORT = 4320
const DEFAULT_FRAMES = 180
const DEFAULT_TIMEOUT_MS = 6 * 60 * 1000
const CHROME_TIMEOUT_MS = Number(process.env.PERF_TIMEOUT_MS) || DEFAULT_TIMEOUT_MS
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
const framesArg = process.argv[4] ?? String(DEFAULT_FRAMES)
const radius = Number(radiusArg)
if (!VALID_RADII.has(radius) || !/^\d+$/.test(radiusArg)) {
  console.error(`perf-check: radius must be 1000, 1500 or 2000 (got "${radiusArg}")`)
  process.exit(1)
}
const frames = Number(framesArg)
if (!/^\d+$/.test(framesArg) || !(frames >= 10 && frames <= 1000)) {
  console.error(`perf-check: frames must be an integer 10..1000 (got "${framesArg}")`)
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

// Minimal shell (no CSS animations); errors are surfaced in the DOM so a failed
// boot is reportable over CDP.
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
    let rel
    try {
      rel = decodeURIComponent(pathname).replace(/^\/+/, '')
    } catch {
      res.writeHead(400).end()
      return
    }
    // Serve only files inside dist/: reject traversal segments, NUL bytes and
    // anything that resolves outside the build root (encoded dots, `..\\`, …).
    const target = resolve(DIST_ROOT, rel)
    if (rel.includes('\0') || rel.split(/[\\/]/).includes('..') || !target.startsWith(DIST_ROOT + sep)) {
      res.writeHead(403).end()
      return
    }
    const body = await readFile(target)
    res.writeHead(200, { 'Content-Type': TYPES[extname(target)] ?? 'application/octet-stream' })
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

const pageUrl = `http://127.0.0.1:${PORT}/perf.html?city=${encodeURIComponent(city)}&perf=1&radius=${radius}&frames=${frames}`
const profileDir = mkdtempSync(join(tmpdir(), 'rtc-perf-'))
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const decodeEntities = (text) =>
  text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')

function openCdp(wsUrl) {
  return new Promise((resolve, reject) => {
    let ws
    try {
      ws = new WebSocket(wsUrl)
    } catch (e) {
      return reject(e instanceof Error ? e : new Error(String(e)))
    }
    const pending = new Map()
    let nextId = 0
    ws.addEventListener('error', () => reject(new Error('CDP WebSocket connection failed')))
    ws.addEventListener('close', () => {
      for (const { reject: rej } of pending.values()) rej(new Error('CDP connection closed'))
      pending.clear()
    })
    ws.addEventListener('message', (ev) => {
      let msg
      try {
        msg = JSON.parse(typeof ev.data === 'string' ? ev.data : Buffer.from(ev.data).toString('utf8'))
      } catch {
        return
      }
      if (msg.id && pending.has(msg.id)) {
        const { resolve: res, reject: rej } = pending.get(msg.id)
        pending.delete(msg.id)
        if (msg.error) rej(new Error(msg.error.message || 'CDP error'))
        else res(msg.result)
      }
    })
    ws.addEventListener('open', () => {
      resolve({
        send(method, params = {}) {
          return new Promise((res, rej) => {
            const id = ++nextId
            pending.set(id, { resolve: res, reject: rej })
            ws.send(JSON.stringify({ id, method, params }))
          })
        },
        close() {
          try {
            ws.close()
          } catch {
            /* ignore */
          }
        },
      })
    })
  })
}

async function run() {
  const deadline = Date.now() + CHROME_TIMEOUT_MS
  let chrome = null
  let chromeExited = false
  let spawnError = null
  let cdp = null
  let exitCode = 1
  try {
    chrome = spawn(CHROME, [
      '--headless=new',
      `--user-data-dir=${profileDir}`,
      '--remote-debugging-port=0',
      '--remote-allow-origins=*',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-gpu',
      '--enable-unsafe-swiftshader',
      '--no-sandbox',
      '--disable-background-timer-throttling',
      '--disable-renderer-backgrounding',
      '--disable-backgrounding-occluded-windows',
      pageUrl,
    ])
    chrome.once('exit', () => {
      chromeExited = true
    })
    // Spawn failures arrive as an async 'error' event; without a listener they
    // would crash the process instead of reaching the finally cleanup below.
    chrome.on('error', (e) => {
      spawnError = e
      chromeExited = true
    })
    chrome.stderr?.on('data', () => {}) // drain

    // Chrome writes the chosen debugging port into DevToolsActivePort.
    const portFile = join(profileDir, 'DevToolsActivePort')
    let port = 0
    while (Date.now() < deadline) {
      if (spawnError) throw new Error(`could not start Chrome: ${spawnError.message}`)
      if (chromeExited) throw new Error('Chrome exited before DevTools became available')
      if (existsSync(portFile)) {
        const first = readFileSync(portFile, 'utf8').split(/\r?\n/)[0]
        const p = Number(first)
        if (p > 0) {
          port = p
          break
        }
      }
      await sleep(100)
    }
    if (!port) throw new Error('timed out waiting for Chrome DevTools port')

    let target = null
    while (Date.now() < deadline && !target) {
      if (spawnError) throw new Error(`could not start Chrome: ${spawnError.message}`)
      if (chromeExited) throw new Error('Chrome exited before a page target appeared')
      try {
        const res = await fetch(`http://127.0.0.1:${port}/json/list`)
        if (res.ok) {
          const list = await res.json()
          target = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl) ?? null
        }
      } catch {
        /* DevTools endpoint not up yet */
      }
      if (!target) await sleep(200)
    }
    if (!target) throw new Error('timed out waiting for a Chrome page target')

    cdp = await openCdp(target.webSocketDebuggerUrl)
    const EXPR = `(() => {
      var o = document.getElementById('perf-out')
      if (o && o.textContent) return 'OUT:' + o.textContent
      var e = document.getElementById('perf-err')
      if (e && e.textContent) return 'ERR:' + e.textContent
      return ''
    })()`

    let reportText = ''
    while (Date.now() < deadline) {
      if (spawnError) throw new Error(`could not start Chrome: ${spawnError.message}`)
      if (chromeExited) throw new Error('Chrome exited before the probe finished')
      let value = ''
      try {
        const res = await cdp.send('Runtime.evaluate', { expression: EXPR, returnByValue: true })
        value = res?.result?.value ?? ''
      } catch {
        /* page may still be navigating */
      }
      if (value.startsWith('OUT:')) {
        reportText = value.slice(4)
        break
      }
      if (value.startsWith('ERR:')) throw new Error(decodeEntities(value.slice(4)))
      await sleep(500)
    }
    if (!reportText) {
      throw new Error(
        `no #perf-out after ${Math.round(CHROME_TIMEOUT_MS / 1000)}s (load/fetch may still be pending, or frames are slow — try PERF_TIMEOUT_MS=... or fewer frames)`,
      )
    }
    const report = JSON.parse(decodeEntities(reportText))
    console.log('radius | avgMs | p95Ms | fps | calls | triangles | loadMs')
    console.log(
      `${report.radius} | ${report.avgMs.toFixed(2)} | ${report.p95Ms.toFixed(2)} | ${report.fps.toFixed(1)} | ${report.calls} | ${report.triangles} | ${Math.round(report.loadMs)}`,
    )
    exitCode = 0
  } catch (e) {
    console.error('perf-check: FAILED —', e instanceof Error ? e.message : e)
  } finally {
    try {
      cdp?.close()
    } catch {
      /* ignore */
    }
    try {
      chrome?.kill()
    } catch {
      /* ignore */
    }
    server.close()
    // Give Chrome a moment to exit so its profile files unlock, then remove.
    for (let i = 0; i < 20 && chrome && !chromeExited; i++) await sleep(100)
    try {
      rmSync(profileDir, { recursive: true, force: true })
    } catch {
      /* best effort on Windows */
    }
    process.exit(exitCode)
  }
}

server.on('error', (e) => {
  console.error('perf-check: FAILED —', e instanceof Error ? e.message : e)
  process.exit(1)
})

server.listen(PORT, '127.0.0.1', () => {
  void run()
})
