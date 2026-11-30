import { afterAll, describe, expect, it } from 'vitest'
import type { ImpactResult } from '../contracts'
import { SOUND_SPEED_MS } from './constants'
import { physics } from './index'
import { liveCases, scenarioOf } from './testing/cases'
import { firstNumeral, printedRelTol, romanRange, tolFor } from './testing/printed'

const cases = liveCases()
const EARTH_RADIUS_MAP_M = 6371e3
const MILE_M = 1609.344

/** Printed fields our model does not reproduce, each with the reason (listed in the report). */
const KNOWN_GAPS: Record<string, string> = {}
for (const f of ['transient_crater_diameter', 'transient_crater_depth', 'final_crater_diameter', 'final_crater_depth', 'breccia_lens_thickness', 'crater_type', 'seismic_magnitude', 'mercalli_intensity_range', 'seismic_arrival', 'map_craterRadii'])
  for (const id of ['ocean_100m_d1000_r100km', 'ocean_100m_d4000_r100km'])
    KNOWN_GAPS[`${id}/${f}`] =
    'live scales a seafloor crater (40 m at 1 km depth, 1 cm at 4 km) from a seafloor speed of 16 m/s or less; we treat speeds below the settling speed in water as no seafloor impact'

interface Stat { compared: number; matched: number; worst: number; worstCase: string }
const stats = new Map<string, Stat>()

function record(field: string, caseId: string, relErr: number, ok: boolean): void {
  const s = stats.get(field) ?? { compared: 0, matched: 0, worst: 0, worstCase: '' }
  s.compared++
  if (ok) s.matched++
  if (relErr > s.worst) {
    s.worst = relErr
    s.worstCase = caseId
  }
  stats.set(field, s)
}

afterAll(() => {
  const rows = [...stats.entries()].sort(([a], [b]) => a.localeCompare(b))
  const lines = rows.map(([f, s]) => `| ${f} | ${s.matched}/${s.compared} | ${(s.worst * 100).toFixed(2)} % (${s.worstCase}) |`)
  console.log(['| field | matched / compared | worst relative error |', '|---|---|---|', ...lines].join('\n'))
})

describe('printed tolerance helper', () => {
  it('derives half a unit of the last significant digit', () => {
    expect(printedRelTol('2.5')).toBeCloseTo(0.02, 10)
    expect(printedRelTol('52728')).toBeCloseTo(0.5 / 52728, 12)
    expect(printedRelTol('150.0')).toBeCloseTo(5 / 150, 10)
    expect(printedRelTol('0.3')).toBeCloseTo(0.05 / 0.3, 10)
    expect(tolFor('30813.207')).toBe(0.01)
  })
})

describe('live EIEP reference cases', () => {
  it.each(cases.map((c) => [c.id, c] as const))('%s', (_id, c) => {
    const result: ImpactResult = physics.computeImpact(scenarioOf(c.input))
    const at = physics.effectsAt(result, c.input.distance_m)
    const o = c.output
    const failures: string[] = []

    const cmp = (field: string, ours: number | null | undefined, ref: number, tol: number): void => {
      const key = `${c.id}/${field}`
      if (ours === null || ours === undefined || !Number.isFinite(ours)) {
        if (KNOWN_GAPS[key]) return
        failures.push(`${field}: not produced (ref ${ref})`)
        record(field, c.id, Infinity, false)
        return
      }
      const err = ref === 0 ? Math.abs(ours) : Math.abs(ours / ref - 1)
      const ok = err <= tol
      if (KNOWN_GAPS[key]) return
      record(field, c.id, err, ok)
      if (!ok) failures.push(`${field}: ours ${ours} ref ${ref} err ${(err * 100).toFixed(2)} % > ${(tol * 100).toFixed(2)} %`)
    }
    const printed = (field: string, ours: number | null | undefined): void => {
      const f = o[field]
      if (!f || typeof f.value !== 'number' || typeof f.raw !== 'string') return
      cmp(field, ours, f.value, tolFor(firstNumeral(f.raw)))
    }
    // Arrival times are printed as whole seconds, truncated.
    const seconds = (field: string, ours: number | null | undefined): void => {
      const f = o[field]
      if (!f || typeof f.value !== 'number') return
      const ref = f.value + 0.5
      cmp(field, ours, ref, Math.max(0.01, 0.5 / ref) * (1 + 1e-9))
    }
    // Speeds: km/s is printed with 2 significant digits, the miles/s figure with 3; compare against miles/s.
    const speed = (field: string, ours: number | null | undefined): void => {
      const f = o[field]
      if (!f || typeof f.raw !== 'string') return
      const m = f.raw.match(/= ([\d.]+) miles\/s/)
      if (!m?.[1]) return
      cmp(field, ours, Number(m[1]) * MILE_M, tolFor(m[1]))
    }
    const megatons = (field: string, ours: number | null | undefined): void => {
      const f = o[field]
      if (!f || typeof f.raw !== 'string') return
      const m = f.raw.match(/= ([\d.]+)(?: x 10\^(-?\d+))? (MegaTons|KiloTons)/)
      if (!m?.[1]) return
      const mt = Number(m[1]) * 10 ** Number(m[2] ?? 0) / (m[3] === 'KiloTons' ? 1000 : 1)
      cmp(`${field}[Mt]`, ours, mt, tolFor(m[1]))
    }
    const lines = (field: string, ours: string[] | undefined): void => {
      const f = o[field]
      if (!f || !Array.isArray(f.raw)) return
      const want = [...(f.raw as string[])].sort()
      const got = [...(ours ?? [])].sort()
      const ok = JSON.stringify(want) === JSON.stringify(got)
      record(field, c.id, ok ? 0 : 1, ok)
      if (!ok) failures.push(`${field}: ours ${JSON.stringify(got)} ref ${JSON.stringify(want)}`)
    }

    printed('energy_before_entry', result.energyJ.value)
    megatons('energy_before_entry', result.energyMt.value)
    printed('recurrence_interval', result.recurrenceYears?.value)
    printed('breakup_altitude', result.entry.breakupAltitudeM?.value)
    printed('airburst_altitude', result.entry.airburstAltitudeM?.value)
    if (o.airburst_altitude) {
      expect(['airburst', 'burnup']).toContain(result.regime)
      speed('residual_velocity_after_burst', result.entry.profile.at(-1)?.velocityMS)
      printed('airburst_energy', result.entry.releasedEnergyJ.value)
      megatons('airburst_energy', result.entry.releasedEnergyJ.value / 4.184e15)
    }
    if (o.entry_crater_formation) expect(result.crater).toBeNull()
    if (o.impact_velocity_surface) {
      expect(result.regime).toBe('ground')
      speed('impact_velocity_surface', result.entry.surfaceVelocityMS?.value)
      printed('atmospheric_energy_loss', result.energyJ.value - result.entry.releasedEnergyJ.value)
      megatons('atmospheric_energy_loss', (result.energyJ.value - result.entry.releasedEnergyJ.value) / 4.184e15)
      printed('impact_energy_surface', result.entry.releasedEnergyJ.value)
    }
    printed('water_transient_crater_diameter', result.water?.cavityDiameterM.value)
    const cr = result.crater
    printed('transient_crater_diameter', cr?.transientDiameterM.value)
    printed('transient_crater_depth', cr?.transientDepthM.value)
    printed('final_crater_diameter', cr?.finalDiameterM.value)
    printed('final_crater_depth', cr?.finalDepthM.value)
    printed('breccia_lens_thickness', cr?.brecciaThicknessM?.value)
    printed('melt_volume', cr?.meltVolumeM3.value)
    printed('melt_sheet_thickness', cr?.meltSheetThicknessM?.value)
    if (o.crater_shock_melting && cr) cmp('crater_shock_melting', cr.meltVolumeM3.value, 0, 0)
    if (o.crater_type && typeof o.crater_type.raw === 'string' && !KNOWN_GAPS[`${c.id}/crater_type`]) {
      const want = o.crater_type.raw.includes('complex') ? 'complex' : 'simple'
      const ok = cr?.morphology === want
      record('crater_type', c.id, ok ? 0 : 1, ok)
      if (!ok) failures.push(`crater_type: ours ${cr?.morphology} ref ${want}`)
    }
    const mc = o.map_craterRadii?.value as number[] | undefined
    if (mc && mc.length === 2 && cr) {
      cmp('map_craterRadii[final]', cr.finalDiameterM.value / 2, (mc[0] ?? 0) * EARTH_RADIUS_MAP_M, 0.01)
      cmp('map_craterRadii[transient]', cr.transientDiameterM.value / 2, (mc[1] ?? 0) * EARTH_RADIUS_MAP_M, 0.01)
    }

    // Thermal
    const th = o.thermal_effect_at_location?.raw
    if (typeof th === 'string' && th.includes('no fireball')) {
      expect(result.fireball).toBeNull()
      expect(at.thermal).toBeNull()
    }
    if (typeof th === 'string' && th.includes('below the horizon')) expect(at.thermal?.visibleFraction).toBe(0)
    printed('thermal_time_of_max_radiation', result.fireball?.maxRadiationTimeS.value)
    printed('thermal_exposure', at.thermal?.exposureJM2.value)
    printed('irradiation_duration', at.thermal?.durationS)
    const dur = o.irradiation_duration
    if (dur && typeof dur.value === 'number' && typeof dur.raw === 'string')
      cmp('irradiation_duration[fireball]', result.fireball?.irradiationDurationS.value, dur.value, tolFor(firstNumeral(dur.raw)))
    lines('thermal_effects', at.thermal?.effects)
    const mf = o.map_fireballRadii?.value as number[] | undefined
    if (mf && result.fireball) cmp('map_fireballRadii[0]', result.fireball.radiusM.value, (mf[0] ?? 0) * EARTH_RADIUS_MAP_M, 0.01)

    // Seismic
    printed('seismic_magnitude', result.seismicMagnitude?.value)
    seconds('seismic_arrival', at.seismic?.arrivalS)
    const mmi = o.mercalli_intensity_range?.value as number[] | undefined
    if (mmi && !KNOWN_GAPS[`${c.id}/mercalli_intensity_range`]) {
      const want = mmi[0] === mmi[1] ? [mmi[0]] : mmi
      const got = at.seismic ? romanRange(at.seismic.mercalli) : null
      const ok = JSON.stringify(got) === JSON.stringify(want)
      record('mercalli_intensity_range', c.id, ok ? 0 : 1, ok)
      if (!ok) failures.push(`mercalli: ours ${JSON.stringify(got)} ref ${JSON.stringify(want)}`)
    }

    // Ejecta
    const ej = o.ejecta_effect_at_location?.raw
    if (typeof ej === 'string' && (ej.includes('blocked') || ej.includes('inside'))) expect(at.ejecta).toBeNull()
    seconds('ejecta_arrival', at.ejecta?.arrivalS)
    printed('ejecta_thickness', at.ejecta?.thicknessM.value)
    printed('ejecta_mean_fragment_diameter', at.ejecta?.meanFragmentDiameterM?.value)

    // Air blast. Ground impacts burst at the surface (owner decision D1): the live code's negative Eq. 18 altitude
    // is not reproduced, so those cases are checked against Eq. 54 with z_b = 0 and arrival r / c0 instead.
    if (result.regime === 'ground') {
      const eSurface = result.entry.releasedEnergyJ.value
      const k = Math.cbrt(Math.max(eSurface, result.energyJ.value - eSurface) / 4.184e12)
      const r1 = c.input.distance_m / k
      const p = ((75_000 * 290) / (4 * r1)) * (1 + 3 * (290 / r1) ** 1.3)
      cmp('peak_overpressure[surface burst]', at.airblast?.overpressurePa.value, p, 1e-9)
      cmp('airblast_arrival[surface burst]', at.airblast?.arrivalS, c.input.distance_m / SOUND_SPEED_MS, 1e-9)
    } else {
      seconds('airblast_arrival', at.airblast?.arrivalS)
      printed('peak_overpressure', at.airblast?.overpressurePa.value)
      printed('max_wind_velocity', at.airblast?.windMS.value)
      lines('airblast_damage', at.airblast?.effects)
    }

    expect(failures).toEqual([])
  })
})
