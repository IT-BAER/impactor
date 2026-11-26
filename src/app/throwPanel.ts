import { h, logScale, nextId } from '../ui/dom'
import { sig3 } from '../ui/format'

export interface ThrowValues {
  distanceM: number
  speedMS: number
  offsetDeg: number
  offsetBearingDeg: number
}

export interface ThrowPanelOptions {
  initial: ThrowValues
  onChange(values: ThrowValues): void
  onRelease(): void
}

export interface ThrowPanelApi {
  setVisible(on: boolean): void
  setOutcome(text: string): void
  dispose(): void
}

interface Row {
  key: keyof ThrowValues
  label: string
  unit: string
  min: number
  max: number
  log: boolean
  scale: number
}

const ROWS: Row[] = [
  { key: 'distanceM', label: 'Start distance', unit: 'km', min: 1e7, max: 1e9, log: true, scale: 1000 },
  { key: 'speedMS', label: 'Start speed', unit: 'km/s', min: 100, max: 40000, log: true, scale: 1000 },
  { key: 'offsetDeg', label: 'Aim offset', unit: '°', min: 0, max: 90, log: false, scale: 1 },
  { key: 'offsetBearingDeg', label: 'Offset direction', unit: '°', min: 0, max: 359, log: false, scale: 1 },
]
const STEPS = 1000

export function createThrowPanel(container: HTMLElement, opts: ThrowPanelOptions): ThrowPanelApi {
  let values = { ...opts.initial }
  const root = h('section', { class: 'ui-panel ui-fade app-throw', 'aria-label': 'Throw from space', hidden: true })
  root.append(h('h2', { text: 'Throw from space' }))
  root.append(h('p', { class: 'ui-muted app-throw-hint', text: 'The start point lies above the selected target. Earth, Moon and Sun gravity bend the path.' }))
  const cleanups: (() => void)[] = []
  const on = (t: EventTarget, type: string, fn: () => void) => {
    t.addEventListener(type, fn)
    cleanups.push(() => t.removeEventListener(type, fn))
  }

  const controls: { row: Row; slider: HTMLInputElement; input: HTMLInputElement }[] = []
  for (const row of ROWS) {
    const id = nextId(row.key)
    const slider = h('input', { type: 'range', min: 0, max: STEPS, step: 1, 'aria-label': `${row.label} slider` })
    const input = h('input', { id, type: 'number', step: 'any', inputmode: 'decimal' })
    controls.push({ row, slider, input })
    const toValue = (p: number) => (row.log ? logScale.toValue(p, row.min, row.max) : row.min + p * (row.max - row.min))
    on(slider, 'input', () => {
      values = { ...values, [row.key]: toValue(Number(slider.value) / STEPS) }
      render(row.key)
      opts.onChange({ ...values })
    })
    on(input, 'change', () => {
      const x = Number(input.value) * row.scale
      if (input.value.trim() === '' || !Number.isFinite(x)) return render()
      values = { ...values, [row.key]: Math.min(row.max, Math.max(row.min, x)) }
      render()
      opts.onChange({ ...values })
    })
    root.append(
      h('div', { class: 'ui-row ui-row-slider' },
        h('label', { for: id, text: row.label }),
        h('span', { class: 'ui-input-unit' }, input, h('span', { class: 'ui-unit', text: row.unit })),
        slider,
      ),
    )
  }

  const outcome = h('p', { class: 'app-throw-outcome', role: 'status' })
  const release = h('button', { type: 'button', class: 'ui-button ui-primary', text: 'Release' })
  on(release, 'click', () => opts.onRelease())
  root.append(outcome, h('div', { class: 'ui-row ui-row-actions' }, release))

  function render(skip?: keyof ThrowValues) {
    for (const { row, slider, input } of controls) {
      const v = values[row.key]
      if (row.key !== skip) {
        const p = row.log ? logScale.toPos(v, row.min, row.max) : (v - row.min) / (row.max - row.min)
        slider.value = String(Math.round(p * STEPS))
      }
      input.value = sig3(v / row.scale)
    }
  }
  render()
  container.append(root)

  return {
    setVisible(v) {
      root.hidden = !v
    },
    setOutcome(text) {
      outcome.textContent = text
    },
    dispose() {
      for (const c of cleanups) c()
      root.remove()
    },
  }
}
