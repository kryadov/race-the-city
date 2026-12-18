import { describe, it, expect, beforeEach } from 'vitest'
import { createHud, rpmFraction, HUD_STACK } from '../../src/ui/hud'
import { t } from '../../src/i18n/i18n'

// The suite runs under vitest's `node` environment (no jsdom), so createHud's DOM
// is served by this compact stub — just enough of Element / document for the
// dials and the two flight readouts.
class El {
  tagName: string
  children: El[] = []
  style: Record<string, string> = { cssText: '', display: '' }
  dataset: Record<string, string> = {}
  attrs: Record<string, string> = {}
  textContent = ''
  constructor(tag: string) {
    this.tagName = tag.toUpperCase()
  }
  appendChild(c: El): El {
    this.children.push(c)
    return c
  }
  append(...cs: El[]): void {
    for (const c of cs) this.appendChild(c)
  }
  setAttribute(k: string, v: string): void {
    this.attrs[k] = v
  }
  getAttribute(k: string): string | null {
    return this.attrs[k] ?? null
  }
}

beforeEach(() => {
  ;(globalThis as unknown as { document: unknown }).document = {
    createElement: (tag: string) => new El(tag),
    createElementNS: (_ns: string, tag: string) => new El(tag),
  }
})

function findAll(root: El, pred: (el: El) => boolean): El[] {
  const out: El[] = []
  const rec = (n: El): void => {
    if (pred(n)) out.push(n)
    for (const c of n.children) rec(c)
  }
  rec(root)
  return out
}
const byRole = (root: El, role: string): El => {
  const hit = findAll(root, (el) => el.dataset.role === role)[0]
  if (!hit) throw new Error(`no element with data-role "${role}"`)
  return hit
}

describe('altitude readout', () => {
  it('shows the altitude when set and hides it when cleared', () => {
    const root = new El('div')
    const hud = createHud(root as unknown as HTMLElement, 'km')
    const alt = byRole(root, 'altitude')

    expect(alt.style.display).toBe('none')
    hud.setAltitude(120)
    expect(alt.style.display).not.toBe('none')
    expect(alt.textContent).toContain('120')
    hud.setAltitude(null)
    expect(alt.style.display).toBe('none')
  })

  it('labels the readout with the translated altitude word', () => {
    const root = new El('div')
    const hud = createHud(root as unknown as HTMLElement, 'km')
    hud.setAltitude(45)
    const alt = byRole(root, 'altitude')
    expect(alt.textContent).toContain(t('hud.altitude'))
  })
})

describe('air warning banner', () => {
  it('shows the translated turn-back warning and hides when cleared', () => {
    const root = new El('div')
    const hud = createHud(root as unknown as HTMLElement, 'km')
    const banner = byRole(root, 'airWarning')

    expect(banner.style.display).toBe('none')
    hud.setAirWarning(true)
    expect(banner.style.display).not.toBe('none')
    expect(banner.textContent).toContain(t('air.turnBack'))
    hud.setAirWarning(false)
    expect(banner.style.display).toBe('none')
  })

  it('is hidden by setVisible(false) and restored on setVisible(true) if active', () => {
    const root = new El('div')
    const hud = createHud(root as unknown as HTMLElement, 'km')
    const banner = byRole(root, 'airWarning')

    hud.setAirWarning(true)
    expect(banner.style.display).not.toBe('none')
    hud.setVisible(false)
    expect(banner.style.display).toBe('none')
    hud.setVisible(true)
    expect(banner.style.display).not.toBe('none')

    // Off stays off through a visibility round-trip.
    hud.setAirWarning(false)
    hud.setVisible(false)
    hud.setVisible(true)
    expect(banner.style.display).toBe('none')
  })

  it('does not appear while the HUD is hidden even if the warning is switched on', () => {
    const root = new El('div')
    const hud = createHud(root as unknown as HTMLElement, 'km')
    const banner = byRole(root, 'airWarning')

    hud.setVisible(false)
    hud.setAirWarning(true)
    expect(banner.style.display).toBe('none')
    hud.setVisible(true)
    expect(banner.style.display).not.toBe('none')
  })
})

describe('rpmFraction', () => {
  it('idles at the bottom of the sweep', () => {
    expect(rpmFraction(0)).toBe(0)
  })
  it('climbs as the engine revs, moving the needle', () => {
    expect(rpmFraction(4000)).toBeGreaterThan(rpmFraction(1000))
  })
  it('pins at full scale past redline', () => {
    expect(rpmFraction(99999)).toBe(1)
  })
  it('never points below idle', () => {
    expect(rpmFraction(-500)).toBe(0)
  })
})

describe('HUD_STACK order', () => {
  it('puts the city name under the speedometer', () => {
    expect(HUD_STACK.indexOf('city')).toBeGreaterThan(HUD_STACK.indexOf('speedo'))
  })

  it('keeps the tacho above the speedo (one instrument cluster)', () => {
    expect(HUD_STACK.indexOf('tacho')).toBeLessThan(HUD_STACK.indexOf('speedo'))
  })

  it('tucks the pause-only debug readout at the very bottom', () => {
    expect(HUD_STACK.indexOf('debug')).toBe(HUD_STACK.length - 1)
  })

  it('places the altitude readout under the city label and above debug', () => {
    expect(HUD_STACK.indexOf('altitude')).toBeGreaterThan(HUD_STACK.indexOf('city'))
    expect(HUD_STACK.indexOf('altitude')).toBeLessThan(HUD_STACK.indexOf('debug'))
  })
})
