import type { TimelineEvent } from '../../contracts'
import type { UiClock } from '../clock'
import { h, nextId } from '../dom'
import { formatSimTime, sig3 } from '../format'

export interface TimelineBarApi {
  setEvents(events: TimelineEvent[]): void
  dispose(): void
}

const SLIDER_STEPS = 1000

/**
 * Scrubber axis: log(1 + seconds since range start), so the entry and first minute stay
 * usable on a range of hours.
 */
export function createTimelineBar(container: HTMLElement, clock: UiClock, events: TimelineEvent[] = []): TimelineBarApi {
  let evs = events
  const span = () => Math.max(1e-9, clock.endS - clock.startS)
  const toPos = (tS: number) => Math.log1p(Math.max(0, tS - clock.startS)) / Math.log1p(span())
  const toTime = (pos: number) => clock.startS + Math.expm1(pos * Math.log1p(span()))

  const root = h('div', { class: 'ui-timeline' })
  const play = h('button', { type: 'button', class: 'ui-button' })
  const slow = h('button', { type: 'button', class: 'ui-button', 'aria-pressed': 'false', text: 'Slow 0.1x' })
  const rate = h('output', { class: 'ui-value ui-rate', 'aria-label': 'Playback rate' })
  const scrubId = nextId('scrub')
  const scrub = h('input', { id: scrubId, type: 'range', min: 0, max: SLIDER_STEPS, step: 1, 'aria-label': 'Timeline position' })
  const markers = h('div', { class: 'ui-markers' })
  const label = h('output', { class: 'ui-time-label ui-value', 'aria-live': 'off' })
  const controls = h('div', { class: 'ui-panel ui-fade ui-timeline-controls', role: 'group', 'aria-label': 'Timeline' },
    play, rate, slow, h('div', { class: 'ui-scrub' }, markers, scrub),
  )
  root.append(controls, label)

  play.addEventListener('click', () => (clock.playing ? clock.pause() : clock.play()))
  slow.addEventListener('click', () => clock.setSlowMotion(!clock.slowMotion))
  const onScrub = () => clock.seek(toTime(Number(scrub.value) / SLIDER_STEPS))
  scrub.addEventListener('input', onScrub)

  function renderMarkers() {
    markers.replaceChildren()
    for (const e of evs) {
      const b = h('button', {
        type: 'button', class: 'ui-marker', title: `${e.label} (${formatSimTime(e.tS)})`,
        'aria-label': `${e.label}, ${formatSimTime(e.tS)}`,
      })
      b.style.left = `${Math.min(1, Math.max(0, toPos(e.tS))) * 100}%`
      b.addEventListener('click', () => clock.seek(e.tS))
      markers.append(b)
    }
  }

  function update() {
    play.textContent = clock.playing ? 'Pause' : 'Play'
    play.setAttribute('aria-label', clock.playing ? 'Pause' : 'Play')
    slow.setAttribute('aria-pressed', String(clock.slowMotion))
    rate.textContent = `${sig3(clock.rate)}x`
    scrub.min = '0'
    scrub.value = String(Math.round(toPos(clock.tS) * SLIDER_STEPS))
    scrub.setAttribute('aria-valuetext', formatSimTime(clock.tS))
    label.textContent = formatSimTime(clock.tS)
  }

  let lastRange = ''
  const off = clock.onChange(() => {
    const r = `${clock.startS}:${clock.endS}`
    if (r !== lastRange) {
      lastRange = r
      renderMarkers()
    }
    update()
  })
  lastRange = `${clock.startS}:${clock.endS}`
  renderMarkers()
  update()
  container.append(root)

  return {
    setEvents(e) {
      evs = e
      renderMarkers()
    },
    dispose() {
      off()
      scrub.removeEventListener('input', onScrub)
      root.remove()
    },
  }
}
