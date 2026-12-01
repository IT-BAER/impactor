// computeImpact: assembles ImpactResult from the internal model.
import type { CraterResult, EntryResult, ImpactResult, Scenario, TsunamiSource, WaterResult } from '../contracts'
import { formationTime } from './crater'
import { entryProfile } from './entry'
import { energyComparisons, globalEffects, planetScaleComparisons, vaporAtmosphere } from './global'
import { buildModel, energyMt, type Model } from './model'
import { q, src } from './quantity'
import { J_PER_MT, R_EARTH_PAPER_M } from './constants'
import { IGNITION_THRESHOLD_ID, THERMAL_THRESHOLDS, thresholdRadius } from './thermal'
import { rimWaveMaxAmplitude } from './water'

const LIVE = 'live EIEP code'
const cache = new WeakMap<ImpactResult, Model>()

/** Internal model of a result; rebuilt from the scenario when the result came from elsewhere. */
export function modelOf(result: ImpactResult): Model {
  let m = cache.get(result)
  if (!m) {
    m = buildModel(result.scenario)
    cache.set(result, m)
  }
  return m
}

/** Bland & Artemieva (2006) mass fit as in the live code, then max with 110 E_Mt^0.77 (years). */
export function recurrenceYears(massKg: number, energyJ: number): number {
  const m = massKg
  let t: number
  if (m < 3) t = 10 ** -4.568 * m ** 0.48
  else if (m < 1.7e10) t = 10 ** -4.739 * m ** 0.926
  else if (m < 3.3e12) t = 10 ** 0.922 * m ** 0.373
  else if (m < 8.4e14) t = 10 ** -0.086 * m ** 0.454
  else t = 10 ** -3.352 * m ** 0.672
  return Math.max(t, 110 * (energyJ / J_PER_MT) ** 0.77)
}

function warningsOf(m: Model): string[] {
  const w: string[] = []
  const s = m.scenario
  const rho = s.impactor.densityKgM3
  if (m.regime === 'planetScale') {
    w.push('Outside the validity of the scaling laws (transient crater above 1500 km or Earth disrupted): only energy comparisons are given.')
    return w
  }
  if (m.strengthFromDensity && (rho < 1000 || rho > 8000)) w.push('The strength-from-density fit (Collins et al. 2005, Eq. 9) is valid for 1000-8000 kg/m^3; this density is outside it.')
  if (s.impactor.diameterM > 1000) w.push('The atmospheric entry model is stated for bodies smaller than about 1 km; it is applied here as in the live calculator.')
  if (m.volumeRatio >= 0.1) w.push('The crater volume is over a tenth of the Earth volume: the Earth is strongly disturbed (Collins et al. 2005, Table 5).')
  if (m.regime === 'airburst' || m.regime === 'burnup') w.push('Thermal radiation of airbursts is not modelled by Collins et al. (2005); no fireball or thermal values are given.')
  if (energyMt(m.energyJ) > 1e4) w.push('Air blast is overestimated by a factor of 2-5 above about 10,000 Mt (finite atmosphere).')
  if (m.fireball && m.fireball.radiusM > R_EARTH_PAPER_M)
    w.push('The fireball radius (Collins et al. 2005, Eq. 32) exceeds the Earth radius: the equation is extrapolated far beyond its derivation and the hot plume envelops the planet. Fireball and thermal values are rough upper bounds.')
  if (m.crater) {
    if (s.entry.angleDeg <= 15) w.push('Melt volume is overestimated by about 2x at entry angles of 15 degrees or less.')
    if (rho <= 1000) w.push('For ice impactors the melt volume is about 10x larger than given.')
    if (m.crater.craterField) w.push('The fragments strike as a crater field; crater dimensions are for the largest fragment (live calculator halves the transient diameter).')
  }
  if (s.target.waterDepthM > 0 && m.regime === 'ground') {
    w.push('Impact tsunami estimates are disputed; tsunami values are low confidence.')
    if (!m.groundImpact) w.push('The body is slowed below its settling speed in the water column; no seafloor crater or seismic shaking is given.')
  }
  return w
}

export function computeImpact(scenario: Scenario): ImpactResult {
  const m = buildModel(scenario)
  const e = m.entry
  const c05 = (eq: string, note?: string) => src('collins2005', eq, note)
  const planet = m.regime === 'planetScale'
  const air = m.regime === 'airburst' || m.regime === 'burnup'
  const endAlt = air ? (e.burstAltSignedM as number) : 0

  const entry: EntryResult = {
    strengthPa: q(m.inputs.strengthPa, 'Pa', m.strengthFromDensity ? c05('(9)') : src('collins2005', '(10)', 'user-supplied yield strength')),
    breakupAltitudeM: !planet && e.breakupAltM !== null ? q(e.breakupAltM, 'm', c05('(11)', `${LIVE}: I_f constant 8.155; paper prints 4.07`)) : null,
    airburstAltitudeM: air ? q(endAlt, 'm', c05('(18)')) : null,
    surfaceVelocityMS:
      m.regime === 'ground'
        ? q(e.endVelocityMS, 'm/s', e.breakupAltM === null ? c05('(8)', `${LIVE}: drag factor 3/2 (paper 3/4), floor at terminal speed`) : c05('(17), (20)', 'errata form of Eq. 20'))
        : null,
    releasedEnergyJ:
      m.regime === 'ground'
        ? q(m.surfaceEnergyJ, 'J', c05('(1)', 'kinetic energy at the surface'))
        : q(m.energyJ, 'J', c05('(1)', `${LIVE}: airburst energy is the energy before entry`)),
    profile: entryProfile(m.inputs, e, m.massKg, endAlt),
  }

  let water: WaterResult | null = null
  let tsunami: TsunamiSource | null = null
  if (m.water) {
    const w = m.water
    water = {
      depthM: w.depthM,
      seafloorVelocityMS: w.seafloorVelocityMS === null ? null : q(w.seafloorVelocityMS, 'm/s', c05('(65)')),
      cavityDiameterM: q(w.cavityDiameterM, 'm', c05('(21)', 'constant 1.365, water target')),
      cavityDepthM: q(w.cavityDepthM, 'm', c05('(25)')),
      cavityFormationTimeS: q(w.cavityFormationTimeS, 's', src('melosh1989', 'T = 0.8 sqrt(D/g)', 'not from Collins et al. 2005')),
    }
    tsunami = {
      center: scenario.target.point,
      waterDepthM: w.depthM,
      cavityRadiusM: w.cavityDiameterM / 2,
      cavityDepthM: Math.min(w.cavityDepthM, w.depthM),
      rimAmplitudeM: q(rimWaveMaxAmplitude(w.cavityDiameterM, w.depthM), 'm', src('collins2013', '(11)', 'rim wave maximum at 3 D_tc / 4')),
      source: src('ward2003', '(3)', 'parabolic cavity, depth capped at the water depth'),
      confidence: 'low',
    }
  }

  let crater: CraterResult | null = null
  if (m.crater) {
    const k = m.crater
    crater = {
      transientDiameterM: q(k.transientDiameterM, 'm', c05('(21)', k.craterField ? `${LIVE}: halved for a crater field` : undefined)),
      transientDepthM: q(k.transientDepthM, 'm', c05('(25)')),
      finalDiameterM: q(k.finalDiameterM, 'm', c05(k.complex ? '(27)' : '(22)')),
      finalDepthM: q(k.finalDepthM, 'm', k.complex ? src('collins2013', '(28)', 'live EIEP code 37 D^0.301 m; errata prints 0.294 D^0.301 km') : c05('(26)')),
      rimHeightM: q(k.rimHeightM, 'm', c05('(48)')),
      brecciaThicknessM: k.brecciaThicknessM === null ? null : q(k.brecciaThicknessM, 'm', c05('(24)')),
      meltVolumeM3: q(k.meltVolumeM3, 'm^3', c05('(30)', 'no melt below 12 km/s')),
      meltSheetThicknessM: k.meltSheetThicknessM === null ? null : q(k.meltSheetThicknessM, 'm', c05('(31)', `${LIVE}: printed for complex craters only`)),
      formationTimeS: q(formationTime(k.transientDiameterM), 's', src('melosh1989', 'T = 0.8 sqrt(D/g)', 'not from Collins et al. 2005')),
      morphology: k.complex ? 'complex' : 'simple',
      onSeafloor: m.water !== null,
    }
  }

  const fb = m.fireball
  const ignition = THERMAL_THRESHOLDS.find((t) => t.id === IGNITION_THRESHOLD_ID)
  const ignitionRadius = fb && ignition ? thresholdRadius(fb, ignition) : null
  const res: ImpactResult = {
    scenario,
    regime: m.regime,
    massKg: q(m.massKg, 'kg', c05('(1)', 'sphere of the given diameter')),
    energyJ: q(m.energyJ, 'J', c05('(1)')),
    energyMt: q(energyMt(m.energyJ), 'Mt', src('nist811', undefined, '1 Mt TNT = 4.184e15 J')),
    recurrenceYears: planet ? null : q(recurrenceYears(m.massKg, m.energyJ), 'yr', src('bland2006', undefined, `${LIVE}: replaces Collins Eq. 3; max with 110 E_Mt^0.77`)),
    entry,
    water,
    crater,
    fireball: fb
      ? {
          radiusM: q(fb.radiusM, 'm', c05('(32)')),
          maxRadiationTimeS: q(fb.maxRadiationTimeS, 's', c05('(33)')),
          irradiationDurationS: q(fb.irradiationDurationS, 's', c05('(35)')),
          radiatedEnergyJ: q(fb.radiatedEnergyJ, 'J', c05('(34)', 'luminous efficiency 3e-3 times the impact energy')),
          ignitionRadiusM: ignitionRadius === null ? null : q(ignitionRadius, 'm', c05('(34), (39), Table 1', 'deciduous trees ignite')),
        }
      : null,
    seismicMagnitude: m.magnitude === null ? null : q(m.magnitude, '', c05('(40)')),
    tsunami,
    global: globalEffects(m.energyJ),
    comparisons: energyComparisons(m.energyJ),
    planetScale: planet ? planetScaleComparisons(m.energyJ) : null,
    vapor: vaporAtmosphere(m.energyJ),
    validity: { inModelRange: !planet, warnings: warningsOf(m) },
  }
  cache.set(res, m)
  return res
}
