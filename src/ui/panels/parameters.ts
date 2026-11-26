import type { EntrySpec, ImpactorSpec, RockType, TargetSpec } from '../../contracts'
import { h, logScale, nextId } from '../dom'
import { formatLength, sig3, type UnitSystem } from '../format'

export type ParameterValues = ImpactorSpec & EntrySpec & { rock: RockType }

export interface Preset {
  id: string
  name: string
  category: string
  scenarioPatch: { impactor?: Partial<ImpactorSpec>; entry?: Partial<EntrySpec>; target?: Partial<TargetSpec> }
}

export interface ParameterPanelOptions {
  initial: ParameterValues
  presets: Preset[]
  /** Strength the model uses when the player leaves the field empty. */
  autoStrengthPa(densityKgM3: number): number
  units?: UnitSystem
  onChange(values: ParameterValues): void
  onLaunch(): void
}

export interface ParameterPanelApi {
  /** Set the controls without emitting onChange. */
  setValues(values: ParameterValues): void
  setUnits(units: UnitSystem): void
  /** Read-only water depth at the target; null hides the row. */
  setWaterDepth(depthM: number | null, units?: UnitSystem): void
  dispose(): void
}

type NumKey = 'diameterM' | 'densityKgM3' | 'strengthPa' | 'velocityMS' | 'angleDeg'

interface NumRow {
  key: NumKey
  label: string
  min: number
  max: number
  log: boolean
  /** Empty input means undefined (model default). */
  optional?: boolean
}

/** Displayed value = SI value / scale. */
export interface DisplayUnit {
  unit: string
  scale: number
}

const UNITS: Record<NumKey, Record<UnitSystem, DisplayUnit>> = {
  diameterM: { metric: { unit: 'm', scale: 1 }, imperial: { unit: 'ft', scale: 0.3048 } },
  densityKgM3: { metric: { unit: 'kg/m³', scale: 1 }, imperial: { unit: 'lb/ft³', scale: 16.018463 } },
  strengthPa: { metric: { unit: 'MPa', scale: 1e6 }, imperial: { unit: 'psi', scale: 6894.757 } },
  velocityMS: { metric: { unit: 'km/s', scale: 1000 }, imperial: { unit: 'mi/s', scale: 1609.344 } },
  angleDeg: { metric: { unit: '°', scale: 1 }, imperial: { unit: '°', scale: 1 } },
}

export function displayUnit(key: NumKey, system: UnitSystem): DisplayUnit {
  return UNITS[key][system]
}

const ROWS: NumRow[] = [
  { key: 'diameterM', label: 'Diameter', min: 0.01, max: 1e7, log: true },
  { key: 'densityKgM3', label: 'Density', min: 100, max: 25000, log: true },
  { key: 'strengthPa', label: 'Strength', min: 1, max: 1e10, log: true, optional: true },
  { key: 'velocityMS', label: 'Speed', min: 1000, max: 80000, log: false },
  { key: 'angleDeg', label: 'Entry angle', min: 0.1, max: 90, log: false },
]

const SLIDER_STEPS = 1000

export function createParameterPanel(container: HTMLElement, opts: ParameterPanelOptions): ParameterPanelApi {
  let values: ParameterValues = { ...opts.initial }
  let units: UnitSystem = opts.units ?? 'metric'
  const controls = new Map<NumKey, { slider: HTMLInputElement; input: HTMLInputElement; unit: HTMLElement }>()
  const cleanups: (() => void)[] = []

  const emit = () => opts.onChange({ ...values })

  function on<T extends EventTarget>(t: T, type: string, fn: (e: Event) => void) {
    t.addEventListener(type, fn)
    cleanups.push(() => t.removeEventListener(type, fn))
  }

  const root = h('section', { class: 'ui-panel ui-fade ui-params', 'aria-label': 'Impactor parameters' })
  root.append(h('h2', { text: 'Impactor' }))

  const presetSelect = h('select', { id: nextId('preset'), 'aria-label': 'Preset' })
  presetSelect.append(h('option', { value: '', text: 'Custom' }))
  const groups = new Map<string, HTMLOptGroupElement>()
  for (const p of opts.presets) {
    let g = groups.get(p.category)
    if (!g) {
      g = h('optgroup', { label: p.category }) as HTMLOptGroupElement
      groups.set(p.category, g)
      presetSelect.append(g)
    }
    g.append(h('option', { value: p.id, text: p.name }))
  }
  root.append(h('div', { class: 'ui-row' }, h('label', { for: presetSelect.id, text: 'Preset' }), presetSelect))
  on(presetSelect, 'change', () => {
    const p = opts.presets.find((x) => x.id === presetSelect.value)
    if (!p) return
    const { impactor, entry, target } = p.scenarioPatch
    values = { ...values, ...impactor, ...entry, ...(target?.rock ? { rock: target.rock } : {}) }
    render()
    emit()
  })

  const unset = () => {
    presetSelect.value = ''
  }

  for (const row of ROWS) {
    const id = nextId(row.key)
    const slider = h('input', {
      type: 'range', min: 0, max: SLIDER_STEPS, step: 1, 'aria-label': `${row.label} slider`,
    })
    const input = h('input', { id, type: 'number', step: 'any', inputmode: 'decimal', ...(row.optional ? { placeholder: 'auto' } : {}) })
    const unit = h('span', { class: 'ui-unit' })
    controls.set(row.key, { slider, input, unit })
    const pos = () => Number(slider.value) / SLIDER_STEPS
    on(slider, 'input', () => {
      const v = row.log ? logScale.toValue(pos(), row.min, row.max) : row.min + pos() * (row.max - row.min)
      values = { ...values, [row.key]: v }
      unset()
      render(row.key)
      emit()
    })
    on(input, 'change', () => {
      if (row.optional && input.value.trim() === '') {
        const { [row.key]: _cleared, ...rest } = values
        values = rest as ParameterValues
      } else {
        const x = Number(input.value) * displayUnit(row.key, units).scale
        if (!Number.isFinite(x) || input.value.trim() === '') return render()
        values = { ...values, [row.key]: Math.min(row.max, Math.max(row.min, x)) }
      }
      unset()
      render()
      emit()
    })
    root.append(
      h('div', { class: 'ui-row ui-row-slider' },
        h('label', { for: id, text: row.label, ...(row.optional ? { title: 'Leave empty to derive it from the density (Collins et al. 2005, Eq. 9).' } : {}) }),
        h('span', { class: 'ui-input-unit' }, input, unit),
        slider,
      ),
    )
  }

  // Compass dial for the azimuth (degrees clockwise from north).
  const needle = h('div', { class: 'ui-dial-needle' })
  const dial = h('div', {
    class: 'ui-dial', role: 'slider', tabindex: 0, 'aria-label': 'Azimuth, degrees clockwise from north',
    'aria-valuemin': 0, 'aria-valuemax': 359, 'aria-valuenow': 0,
  }, h('span', { class: 'ui-dial-n', text: 'N' }), needle)
  const azText = h('output', { class: 'ui-dial-value' })
  const setAz = (deg: number) => {
    values = { ...values, azimuthDeg: ((deg % 360) + 360) % 360 }
    unset()
    render()
    emit()
  }
  const fromPointer = (e: PointerEvent) => {
    const r = dial.getBoundingClientRect()
    const dx = e.clientX - (r.left + r.width / 2)
    const dy = e.clientY - (r.top + r.height / 2)
    setAz((Math.atan2(dx, -dy) * 180) / Math.PI)
  }
  on(dial, 'pointerdown', (e) => {
    dial.setPointerCapture((e as PointerEvent).pointerId)
    fromPointer(e as PointerEvent)
  })
  on(dial, 'pointermove', (e) => {
    if (dial.hasPointerCapture((e as PointerEvent).pointerId)) fromPointer(e as PointerEvent)
  })
  on(dial, 'keydown', (e) => {
    const k = e as KeyboardEvent
    const big = k.shiftKey || k.key === 'PageUp' || k.key === 'PageDown'
    const step = big ? 15 : 1
    if (k.key === 'ArrowRight' || k.key === 'ArrowUp' || k.key === 'PageUp') setAz(Math.round(values.azimuthDeg) + step)
    else if (k.key === 'ArrowLeft' || k.key === 'ArrowDown' || k.key === 'PageDown') setAz(Math.round(values.azimuthDeg) - step)
    else return
    k.preventDefault()
  })
  root.append(h('div', { class: 'ui-row ui-row-dial' }, h('span', { class: 'ui-label', text: 'Azimuth' }), dial, azText))

  const rockSelect = h('select', { id: nextId('rock') },
    h('option', { value: 'sedimentary', text: 'Sedimentary' }),
    h('option', { value: 'crystalline', text: 'Crystalline' }),
  )
  on(rockSelect, 'change', () => {
    values = { ...values, rock: rockSelect.value as RockType }
    unset()
    emit()
  })
  root.append(h('div', { class: 'ui-row' }, h('label', { for: rockSelect.id, text: 'Target rock' }), rockSelect))

  const waterValue = h('span', { class: 'ui-value' })
  const waterRow = h('div', { class: 'ui-row', hidden: true }, h('span', { class: 'ui-label', text: 'Water depth' }), waterValue)
  root.append(waterRow)

  const launch = h('button', { type: 'button', class: 'ui-button ui-primary', text: 'Launch' })
  on(launch, 'click', () => opts.onLaunch())
  root.append(h('div', { class: 'ui-row ui-row-actions' }, launch))

  function render(skip?: NumKey) {
    for (const row of ROWS) {
      const c = controls.get(row.key)!
      const set = values[row.key]
      const v = set ?? opts.autoStrengthPa(values.densityKgM3)
      const du = displayUnit(row.key, units)
      // The slider being dragged keeps its own position.
      if (row.key !== skip) {
        const p = row.log ? logScale.toPos(v, row.min, row.max) : (v - row.min) / (row.max - row.min)
        c.slider.value = String(Math.round(Math.min(1, Math.max(0, p)) * SLIDER_STEPS))
      }
      c.input.value = set === undefined ? '' : sig3(set / du.scale)
      if (row.optional) c.input.placeholder = `auto ${sig3(v / du.scale)}`
      c.unit.textContent = du.unit
    }
    azText.textContent = `${Math.round(values.azimuthDeg)}°`
    dial.setAttribute('aria-valuenow', String(Math.round(values.azimuthDeg) % 360))
    needle.style.transform = `rotate(${values.azimuthDeg}deg)`
    rockSelect.value = values.rock
  }

  render()
  container.append(root)

  return {
    setValues(v) {
      values = { ...v }
      render()
    },
    setUnits(u) {
      units = u
      render()
    },
    setWaterDepth(depthM, units = 'metric') {
      waterRow.hidden = depthM === null
      waterValue.textContent = depthM === null ? '' : formatLength(depthM, units)
    },
    dispose() {
      for (const c of cleanups) c()
      root.remove()
    },
  }
}
