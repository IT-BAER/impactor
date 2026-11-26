// effectsAt: thermal, seismic, ejecta and air blast at a ground distance.
import type { AirblastAtDistance, DistanceEffects, EjectaAtDistance, ImpactResult, SeismicAtDistance, ThermalAtDistance } from '../contracts'
import { blastArrival, blastDamageLines, overpressure, peakWind } from './airblast'
import { EJECTA_BLOCKED_BELOW_MT, SPEED_OF_LIGHT_MS } from './constants'
import { ejectaArrival, ejectaThickness, meanFragmentDiameter } from './ejecta'
import { modelOf } from './impact'
import { energyMt, type Model } from './model'
import { q, src } from './quantity'
import { effectiveMagnitude, mercalliLabel, mercalliLines, mercalliRange, seismicArrival } from './seismic'
import { thermalEffectLines, thermalExposure, visibleFraction } from './thermal'

/** Distances below 1 m are evaluated at 1 m to avoid the r = 0 singularity of Eqs. 34, 47 and 54. */
const MIN_DISTANCE_M = 1

export function thermalAt(m: Model, r: number): ThermalAtDistance | null {
  const fb = m.fireball
  if (!fb) return null
  const phi = thermalExposure(fb, r)
  return {
    exposureJM2: q(phi, 'J/m^2', src('collins2005', '(34), (36), (37)')),
    visibleFraction: visibleFraction(fb.radiusM, r),
    arrivalS: r / SPEED_OF_LIGHT_MS,
    durationS: fb.irradiationDurationS,
    effects: phi > 0 ? thermalEffectLines(phi, fb.energyJ) : [],
  }
}

export function seismicAt(m: Model, r: number): SeismicAtDistance | null {
  if (m.magnitude === null) return null
  const me = effectiveMagnitude(m.magnitude, r)
  const range = mercalliRange(me)
  return {
    effectiveMagnitude: q(me, '', src('collins2005', '(41)', 'live EIEP code constants: 41a 0.00238 r + 0.0658 (paper 0.0238 r), 41c -3.599 (paper -6.399)')),
    mercalli: mercalliLabel(range),
    arrivalS: seismicArrival(r),
    effects: mercalliLines(range),
  }
}

/** Ejecta deposit outside the final crater rim; null when blocked by the atmosphere (E < 200 Mt beyond the fireball). */
export function ejectaAt(m: Model, r: number): EjectaAtDistance | null {
  const c = m.crater
  if (!c || r <= c.finalDiameterM / 2) return null
  if (energyMt(m.surfaceEnergyJ) < EJECTA_BLOCKED_BELOW_MT && r > m.fireballRadiusAnyM) return null
  const arrival = ejectaArrival(r)
  if (arrival === null) return null
  return {
    thicknessM: q(ejectaThickness(c.transientDiameterM, r), 'm', src('collins2005', '(47)')),
    meanFragmentDiameterM: q(meanFragmentDiameter(c.finalDiameterM, r), 'm', src('collins2005', '(53)', 'paper: uncertain within 2 crater radii; live code computes it')),
    arrivalS: arrival,
  }
}

export function airblastAt(m: Model, r: number): AirblastAtDistance | null {
  const b = m.blast
  if (!b) return null
  const p = overpressure(b, r)
  const u = peakWind(p)
  const note =
    b.altitudeM > 0 && r < 3 * b.altitudeM ? 'within 3 burst altitudes the peak may reach 2p (Collins et al. 2017)' : b.altitudeM > 0 ? 'Eq. 18 burst altitude, energy max(E_atm, E_surface) as in the live EIEP code' : 'surface burst (Collins 2005 §8); the live EIEP code uses a negative Eq. 18 altitude here'
  return {
    overpressurePa: q(p, 'Pa', src('collins2017', '(7); Collins 2005 (54), (57), (58)', note)),
    windMS: q(u, 'm/s', src('collins2005', '(59)')),
    arrivalS: blastArrival(b, r),
    effects: blastDamageLines(p, u),
  }
}

export function effectsAt(result: ImpactResult, distanceM: number): DistanceEffects {
  if (!(distanceM >= 0)) throw new RangeError('distance must be zero or positive')
  const m = modelOf(result)
  const r = Math.max(MIN_DISTANCE_M, distanceM)
  return { distanceM, thermal: thermalAt(m, r), seismic: seismicAt(m, r), ejecta: ejectaAt(m, r), airblast: airblastAt(m, r) }
}
