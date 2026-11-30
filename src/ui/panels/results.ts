import type { DistanceEffects, EffectZone, ImpactResult, Quantity, Regime } from '../../contracts'
import { clear, h, logScale, nextId } from '../dom'
import { formatDuration, formatLength, formatQuantity, formatSource, sig3, type UnitSystem } from '../format'

export interface ResultsPanelOptions {
  units: UnitSystem
  /** Called when the distance slider moves; the host answers with setDistanceEffects. */
  onDistanceChange(distanceM: number): void
  initialDistanceM?: number
}

export interface ResultsPanelApi {
  setResult(result: ImpactResult | null): void
  setDistanceEffects(effects: DistanceEffects | null): void
  setZones(zones: EffectZone[]): void
  /** zoneId to people inside; null while computing; missing id shows a dash. */
  setPopulation(population: Map<string, number | null>): void
  setUnits(units: UnitSystem): void
  setDistance(distanceM: number): void
  dispose(): void
}

const MIN_DISTANCE_M = 100
const MAX_DISTANCE_M = 2e7

const REGIME_HEADLINE: Record<Regime, string> = {
  burnup: 'Burn-up: the object does not reach the ground',
  airburst: 'Airburst: blast and heat at the ground, no crater',
  ground: 'Ground impact: crater forming',
  planetScale: 'Planet-scale event: outside the range of the scaling laws',
}

export function formatPeople(n: number): string {
  if (n >= 1e9) return `~${sig3(n / 1e9)} billion`
  if (n >= 1e6) return `~${sig3(n / 1e6)} million`
  if (n >= 1e3) return `~${sig3(n / 1e3)} thousand`
  return `~${Math.round(n)}`
}

export function createResultsPanel(container: HTMLElement, opts: ResultsPanelOptions): ResultsPanelApi {
  let units = opts.units
  let result: ImpactResult | null = null
  let effects: DistanceEffects | null = null
  let zones: EffectZone[] = []
  let population = new Map<string, number | null>()
  let distanceM = opts.initialDistanceM ?? 10000

  /** A number with its unit; hover or focus shows the source. */
  function valueEl(q: Quantity, text?: string): HTMLElement {
    const tipId = nextId('src')
    const src = formatSource(q.source)
    const el = h('span', { class: 'ui-value ui-sourced', tabindex: 0, 'aria-describedby': tipId },
      text ?? formatQuantity(q, units),
      h('span', { class: 'ui-tip', role: 'tooltip', id: tipId, text: `Source: ${src}` }),
    )
    return el
  }
  const row = (label: string, value: Node | string) =>
    h('div', { class: 'ui-row' }, h('span', { class: 'ui-label', text: label }), typeof value === 'string' ? h('span', { class: 'ui-value', text: value }) : value)
  const qrow = (label: string, q: Quantity | null | undefined) => (q ? row(label, valueEl(q)) : null)
  const list = (lines: string[]) =>
    lines.length ? h('ul', { class: 'ui-effects' }, ...lines.map((l) => h('li', { text: l }))) : null

  const root = h('section', { class: 'ui-panel ui-fade ui-results', 'aria-label': 'Impact results' })
  root.append(h('h2', { text: 'Results' }))
  const summary = h('div', { class: 'ui-summary', 'aria-live': 'polite' })
  const distanceId = nextId('distance')
  const slider = h('input', { id: distanceId, type: 'range', min: 0, max: 1000, step: 1, 'aria-label': 'Distance from impact' })
  const distanceOut = h('output', { for: distanceId, class: 'ui-value' })
  const effectsBody = h('div', { class: 'ui-distance-effects', 'aria-live': 'polite' })
  const zonesBody = h('div', { class: 'ui-zones' })
  root.append(
    summary,
    h('h3', { text: 'At distance' }),
    h('div', { class: 'ui-row ui-row-slider' }, h('label', { for: distanceId, text: 'Distance' }), distanceOut, slider),
    effectsBody,
    h('h3', { text: 'Zones' }),
    zonesBody,
  )

  const onSlider = () => {
    distanceM = logScale.toValue(Number(slider.value) / 1000, MIN_DISTANCE_M, MAX_DISTANCE_M)
    distanceOut.textContent = formatLength(distanceM, units)
    opts.onDistanceChange(distanceM)
  }
  slider.addEventListener('input', onSlider)

  function renderSummary() {
    clear(summary)
    const r = result
    if (!r) {
      summary.append(h('p', { class: 'ui-muted', text: 'No impact computed yet.' }))
      return
    }
    summary.append(h('p', { class: 'ui-headline', text: REGIME_HEADLINE[r.regime] }))
    const rows: (HTMLElement | null)[] = [
      qrow('Mass', r.massKg),
      qrow('Energy', r.energyJ),
      qrow('Energy (TNT)', r.energyMt),
      row('Hiroshima bombs (15 kt)', valueEl(r.comparisons.hiroshima, `${sig3(r.comparisons.hiroshima.value)} ×`)),
      row('Tsar Bombas (50 Mt)', valueEl(r.comparisons.tsarBomba, `${sig3(r.comparisons.tsarBomba.value)} ×`)),
      row(
        'Nearest recorded impact',
        valueEl(r.comparisons.nearestEvent.ratio, `${sig3(r.comparisons.nearestEvent.ratio.value)} × ${r.comparisons.nearestEvent.name} (${r.comparisons.nearestEvent.when})`),
      ),
      qrow('Recurrence', r.recurrenceYears),
      qrow('Breakup altitude', r.entry.breakupAltitudeM),
      qrow('Airburst altitude', r.entry.airburstAltitudeM),
      qrow('Surface speed', r.entry.surfaceVelocityMS),
      qrow('Released energy', r.entry.releasedEnergyJ),
    ]
    if (r.crater) {
      const c = r.crater
      rows.push(
        qrow('Crater diameter (final)', c.finalDiameterM),
        qrow('Crater depth (final)', c.finalDepthM),
        qrow('Rim height', c.rimHeightM),
        qrow('Melt volume', c.meltVolumeM3),
        ...(c.meltSheetThicknessM ? [qrow('Melt sheet thickness', c.meltSheetThicknessM)] : []),
        row('Morphology', `${c.morphology}${c.onSeafloor ? ', on seafloor' : ''}`),
      )
    }
    if (r.fireball) {
      rows.push(qrow('Fireball radius', r.fireball.radiusM), qrow('Peak radiation at', r.fireball.maxRadiationTimeS), qrow('Irradiation duration', r.fireball.irradiationDurationS))
    }
    if (r.seismicMagnitude) rows.push(qrow('Seismic magnitude', r.seismicMagnitude))
    if (r.vapor) {
      const v = r.vapor
      rows.push(
        qrow('Rock-vapour atmosphere', v.energyJ),
        qrow('Glows at', v.temperatureK),
        qrow('Glows for', v.glowS),
        row('Ocean evaporated', valueEl(v.oceanShare, `${sig3(100 * v.oceanShare.value)} %`)),
        row('Surface melted', valueEl(v.meltShare, `${sig3(100 * v.meltShare.value)} %`)),
      )
    }
    if (r.water) {
      rows.push(qrow('Water cavity diameter', r.water.cavityDiameterM), qrow('Water cavity depth', r.water.cavityDepthM))
    }
    for (const x of rows) if (x) summary.append(x)
    if (r.tsunami) {
      summary.append(
        h('div', { class: 'ui-row' },
          h('span', { class: 'ui-label' }, 'Tsunami rim wave ', h('span', { class: 'ui-badge', text: 'low confidence' })),
          valueEl(r.tsunami.rimAmplitudeM),
        ),
      )
    }
    const g = r.global
    const gTip = nextId('src')
    summary.append(
      h('div', { class: 'ui-global' },
        h('span', { class: 'ui-label', text: 'Global class' }),
        h('span', { class: 'ui-value ui-sourced', tabindex: 0, 'aria-describedby': gTip },
          g.energyClass,
          h('span', { class: 'ui-tip', role: 'tooltip', id: gTip, text: `Source: ${formatSource(g.source)}` }),
        ),
        h('p', { class: 'ui-muted', text: g.description }),
      ),
    )
    if (r.planetScale) {
      for (const p of r.planetScale) summary.append(row(p.label, valueEl(p.ratio)))
    }
    if (!r.validity.inModelRange || r.validity.warnings.length) {
      const w = h('ul', { class: 'ui-warnings', role: 'status' })
      if (!r.validity.inModelRange) w.append(h('li', { text: 'Outside the validated range of the models.' }))
      for (const t of r.validity.warnings) w.append(h('li', { text: t }))
      summary.append(w)
    }
  }

  function renderEffects() {
    clear(effectsBody)
    distanceOut.textContent = formatLength(distanceM, units)
    const e = effects
    if (!e) {
      effectsBody.append(h('p', { class: 'ui-muted', text: 'No distance data.' }))
      return
    }
    const sec = (title: string, ...nodes: (Node | null)[]) =>
      effectsBody.append(h('div', { class: 'ui-subsection' }, h('h4', { text: title }), ...nodes))
    const none = () => h('p', { class: 'ui-muted', text: 'No significant effect at this distance.' })
    const t = e.thermal
    sec('Thermal', ...(t ? [
      row('Exposure', valueEl(t.exposureJM2)),
      row('Visible fireball', `${Math.round(t.visibleFraction * 100)} %`),
      row('Arrival', formatDuration(t.arrivalS)),
      row('Duration', formatDuration(t.durationS)),
      list(t.effects),
    ] : [none()]))
    const a = e.airblast
    sec('Air blast', ...(a ? [
      row('Overpressure', valueEl(a.overpressurePa)),
      row('Wind', valueEl(a.windMS)),
      row('Arrival', formatDuration(a.arrivalS)),
      list(a.effects),
    ] : [none()]))
    const s = e.seismic
    sec('Seismic', ...(s ? [
      row('Effective magnitude', valueEl(s.effectiveMagnitude)),
      row('Mercalli intensity', s.mercalli),
      row('Arrival', formatDuration(s.arrivalS)),
      list(s.effects),
    ] : [none()]))
    const j = e.ejecta
    sec('Ejecta', ...(j ? [
      row('Blanket thickness', valueEl(j.thicknessM)),
      j.meanFragmentDiameterM ? row('Mean fragment', valueEl(j.meanFragmentDiameterM)) : null,
      row('Arrival', formatDuration(j.arrivalS)),
    ] : [none()]))
  }

  function renderZones() {
    clear(zonesBody)
    if (!zones.length) {
      zonesBody.append(h('p', { class: 'ui-muted', text: 'No zones.' }))
      return
    }
    const table = h('table', { class: 'ui-table' })
    table.append(
      h('thead', {}, h('tr', {},
        h('th', { scope: 'col', text: 'Zone' }),
        h('th', { scope: 'col', text: 'Radius' }),
        h('th', { scope: 'col', text: 'Threshold' }),
        h('th', { scope: 'col', text: 'People' }),
      )),
    )
    const body = h('tbody')
    for (const z of [...zones].sort((p, q) => p.radiusM - q.radiusM)) {
      const pop = population.get(z.id)
      const popCell =
        pop === null ? h('td', { class: 'ui-muted', text: 'computing…', 'aria-busy': 'true' })
        : pop === undefined ? h('td', { class: 'ui-muted', text: '–' })
        : h('td', { class: 'ui-num', text: formatPeople(pop) })
      body.append(
        h('tr', { 'data-severity': z.severity },
          h('th', { scope: 'row', text: z.label }),
          h('td', { class: 'ui-num', text: formatLength(z.radiusM, units) }),
          h('td', { class: 'ui-num' }, valueEl(z.threshold)),
          popCell,
        ),
      )
    }
    table.append(body)
    zonesBody.append(table)
  }

  const renderAll = () => {
    renderSummary()
    renderEffects()
    renderZones()
  }
  slider.value = String(Math.round(logScale.toPos(Math.min(MAX_DISTANCE_M, Math.max(MIN_DISTANCE_M, distanceM)), MIN_DISTANCE_M, MAX_DISTANCE_M) * 1000))
  renderAll()
  container.append(root)

  return {
    setResult(r) {
      result = r
      renderSummary()
    },
    setDistanceEffects(e) {
      effects = e
      renderEffects()
    },
    setZones(z) {
      zones = z
      renderZones()
    },
    setPopulation(p) {
      population = p
      renderZones()
    },
    setUnits(u) {
      units = u
      renderAll()
    },
    setDistance(m) {
      distanceM = Math.min(MAX_DISTANCE_M, Math.max(MIN_DISTANCE_M, m))
      slider.value = String(Math.round(logScale.toPos(distanceM, MIN_DISTANCE_M, MAX_DISTANCE_M) * 1000))
      distanceOut.textContent = formatLength(distanceM, units)
    },
    dispose() {
      slider.removeEventListener('input', onSlider)
      root.remove()
    },
  }
}
