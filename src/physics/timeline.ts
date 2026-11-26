// Fronts and event timeline.
import type { Front, ImpactResult, TimelineEvent } from '../contracts'
import { blastArrival, blastDistanceAt } from './airblast'
import { EJECTA_BLOCKED_BELOW_MT, EJECTA_MAX_RANGE_M, SEISMIC_WAVE_SPEED_MS, SPEED_OF_LIGHT_MS } from './constants'
import { ejectaArrival, ejectaDistanceAt } from './ejecta'
import { modelOf } from './impact'
import { energyMt, type Model } from './model'
import { seismicArrival } from './seismic'
import { horizonDistance } from './thermal'
import { tsunamiArrivalS } from './water'

/** Outer edge of the ejecta deposit: the fireball radius when the atmosphere blocks ejecta, else the Eq. 49 limit. */
function ejectaReachM(m: Model): number {
  return energyMt(m.surfaceEnergyJ) < EJECTA_BLOCKED_BELOW_MT ? Math.min(m.fireballRadiusAnyM, EJECTA_MAX_RANGE_M) : EJECTA_MAX_RANGE_M
}

/**
 * Front radius at time tS. Thermal: light speed, capped at the largest distance where the fireball is above the
 * horizon (Eq. 37 with h = R_f). Air blast, seismic and ejecta: inverses of Eqs. 64, 42 and 49.
 */
export function frontRadiusM(result: ImpactResult, front: Front, tS: number): number | null {
  if (!(tS > 0)) return null
  const m = modelOf(result)
  switch (front) {
    case 'thermal':
      return m.fireball ? Math.min(SPEED_OF_LIGHT_MS * tS, horizonDistance(m.fireball.radiusM)) : null
    case 'airblast':
      return m.blast ? blastDistanceAt(m.blast, tS) : null
    case 'seismic':
      return m.magnitude === null ? null : SEISMIC_WAVE_SPEED_MS * tS
    case 'ejecta': {
      const c = m.crater
      if (!c) return null
      const r = ejectaDistanceAt(tS)
      if (r === null || r > ejectaReachM(m)) return null
      return Math.max(r, c.finalDiameterM / 2)
    }
  }
}

const REF_DISTANCES_M = [10e3, 100e3, 1000e3]
const km = (d: number) => `${d / 1000} km`

export function timeline(result: ImpactResult): TimelineEvent[] {
  const m = modelOf(result)
  const ev: TimelineEvent[] = []
  const prof = result.entry.profile
  const first = prof[0]
  if (first) ev.push({ tS: first.tS, id: 'entry', label: 'Enters the atmosphere (100 km)' })
  const bu = result.entry.breakupAltitudeM?.value
  if (bu !== undefined) {
    const s = prof.find((p) => p.altitudeM <= bu)
    if (s) ev.push({ tS: s.tS, id: 'breakup', label: 'Breakup begins' })
  }
  if (m.regime === 'airburst') ev.push({ tS: 0, id: 'airburst', label: 'Airburst' })
  else if (m.regime === 'burnup') ev.push({ tS: 0, id: 'burnup', label: 'Disperses high in the atmosphere' })
  else ev.push({ tS: 0, id: 'impact', label: m.regime === 'planetScale' ? 'Planet-scale impact' : 'Impact' })
  if (m.fireball) ev.push({ tS: m.fireball.maxRadiationTimeS, id: 'fireball-max', label: 'Fireball radiation maximum' })
  if (result.water) ev.push({ tS: result.water.cavityFormationTimeS.value, id: 'water-cavity', label: 'Water cavity fully open' })
  if (result.crater) ev.push({ tS: result.crater.formationTimeS.value, id: 'crater', label: 'Transient crater formed' })
  for (const d of REF_DISTANCES_M) {
    if (m.blast) ev.push({ tS: blastArrival(m.blast, d), id: `airblast-${d / 1000}km`, label: `Air blast reaches ${km(d)}` })
    if (m.magnitude !== null) ev.push({ tS: seismicArrival(d), id: `seismic-${d / 1000}km`, label: `Seismic shaking reaches ${km(d)}` })
    if (m.crater && d <= ejectaReachM(m) && d > m.crater.finalDiameterM / 2) {
      const t = ejectaArrival(d)
      if (t !== null) ev.push({ tS: t, id: `ejecta-${d / 1000}km`, label: `Ejecta reaches ${km(d)}` })
    }
    if (result.water && result.tsunami) ev.push({ tS: tsunamiArrivalS(result.water.cavityDiameterM.value, result.water.depthM, d), id: `tsunami-${d / 1000}km`, label: `Tsunami reaches ${km(d)} (low confidence)` })
  }
  if (m.crater) {
    const t = ejectaArrival(ejectaReachM(m))
    if (t !== null) ev.push({ tS: t, id: 'ejecta-end', label: 'Ballistic ejecta fallout ends' })
  }
  return ev.sort((a, b) => a.tS - b.tS)
}
