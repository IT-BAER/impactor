import type { QualityPreset } from '../../contracts'
import { h, nextId } from '../dom'
import type { UnitSystem } from '../format'

export interface TopBarState {
  epochMs: number
  quality: QualityPreset
  units: UnitSystem
  muted: boolean
  reducedFlash: boolean
}

export interface TopBarOptions {
  initial: TopBarState
  onEpochChange(epochMs: number): void
  onQualityChange(quality: QualityPreset): void
  onUnitsChange(units: UnitSystem): void
  onMuteChange(muted: boolean): void
  onReducedFlashChange(on: boolean): void
  /** Returns the URL to copy when Share is pressed. */
  getShareUrl(): string
  onScreenshot(): void
  /** Plain links at the end of the bar (methods page, donation). */
  links?: { text: string; href: string; newTab?: boolean }[]
}

export interface TopBarApi {
  set(state: Partial<TopBarState>): void
  dispose(): void
}

const QUALITIES: QualityPreset[] = ['low', 'medium', 'high', 'ultra']

/** Value for a datetime-local input showing the UTC fields. */
const toUtcInput = (ms: number) => new Date(ms).toISOString().slice(0, 16)

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    const ta = h('textarea', { 'aria-hidden': 'true', readonly: true })
    ta.value = text
    ta.style.position = 'fixed'
    ta.style.opacity = '0'
    document.body.append(ta)
    ta.select()
    const ok = document.execCommand('copy')
    ta.remove()
    return ok
  }
}

export function createTopBar(container: HTMLElement, opts: TopBarOptions): TopBarApi {
  const state: TopBarState = { ...opts.initial }
  const root = h('header', { class: 'ui-panel ui-fade ui-topbar', role: 'toolbar', 'aria-label': 'Settings' })

  const dateId = nextId('date')
  const date = h('input', { id: dateId, type: 'datetime-local', step: 60, min: '1900-01-01T00:00', max: '2200-12-31T23:59' })
  const local = h('span', { class: 'ui-muted ui-local-time', 'aria-live': 'polite' })
  const quality = h('select', { 'aria-label': 'Graphics quality' },
    ...QUALITIES.map((q) => h('option', { value: q, text: q[0]!.toUpperCase() + q.slice(1) })))
  const units = h('button', { type: 'button', class: 'ui-button' })
  const mute = h('button', { type: 'button', class: 'ui-button', 'aria-pressed': 'false', text: 'Mute' })
  const flash = h('button', { type: 'button', class: 'ui-button', 'aria-pressed': 'false', text: 'Reduced flash' })
  const share = h('button', { type: 'button', class: 'ui-button', text: 'Share' })
  const shot = h('button', { type: 'button', class: 'ui-button', text: 'Screenshot' })
  const status = h('span', { class: 'ui-muted ui-status', role: 'status' })

  root.append(
    h('div', { class: 'ui-field' }, h('label', { for: dateId, text: 'Impact date (UTC)' }), date, local),
    quality, units, mute, flash, share, shot,
    ...(opts.links ?? []).map((l) => h('a', { class: 'ui-button ui-link', href: l.href, text: l.text, ...(l.newTab ? { target: '_blank', rel: 'noopener' } : {}) })),
    status,
  )

  function render() {
    date.value = toUtcInput(state.epochMs)
    local.textContent = `Local: ${new Date(state.epochMs).toLocaleString()}`
    quality.value = state.quality
    units.textContent = state.units === 'metric' ? 'Metric' : 'Imperial'
    units.setAttribute('aria-label', `Units: ${state.units}. Press to switch.`)
    mute.setAttribute('aria-pressed', String(state.muted))
    flash.setAttribute('aria-pressed', String(state.reducedFlash))
  }

  const cleanups: (() => void)[] = []
  const on = (t: EventTarget, type: string, fn: () => void) => {
    t.addEventListener(type, fn)
    cleanups.push(() => t.removeEventListener(type, fn))
  }

  on(date, 'change', () => {
    const ms = Date.parse(`${date.value}:00Z`)
    if (!Number.isFinite(ms)) return render()
    state.epochMs = ms
    render()
    opts.onEpochChange(ms)
  })
  on(quality, 'change', () => {
    state.quality = quality.value as QualityPreset
    opts.onQualityChange(state.quality)
  })
  on(units, 'click', () => {
    state.units = state.units === 'metric' ? 'imperial' : 'metric'
    render()
    opts.onUnitsChange(state.units)
  })
  on(mute, 'click', () => {
    state.muted = !state.muted
    render()
    opts.onMuteChange(state.muted)
  })
  on(flash, 'click', () => {
    state.reducedFlash = !state.reducedFlash
    render()
    opts.onReducedFlashChange(state.reducedFlash)
  })
  on(share, 'click', () => {
    void copyText(opts.getShareUrl()).then((ok) => {
      status.textContent = ok ? 'Link copied' : 'Copy failed'
      setTimeout(() => (status.textContent = ''), 2500)
    })
  })
  on(shot, 'click', () => opts.onScreenshot())

  render()
  container.append(root)

  return {
    set(partial) {
      Object.assign(state, partial)
      render()
    },
    dispose() {
      for (const c of cleanups) c()
      root.remove()
    },
  }
}
