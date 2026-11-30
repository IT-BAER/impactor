// Fireball and thermal radiation, Collins et al. (2005) §5, Eqs. 32-39 and Table 1.
import { FIREBALL_T_K, J_PER_MT, LUMINOUS_EFFICIENCY, R_EARTH_PAPER_M, STEFAN_BOLTZMANN } from './constants'
import { bisectDown } from './quantity'

export interface FireballModel {
  radiusM: number
  maxRadiationTimeS: number
  irradiationDurationS: number
  energyJ: number
  /** eta E, the numerator of Eq. 34. */
  radiatedEnergyJ: number
}

/** Eq. 32: fireball radius at the time of maximum radiation. */
export function fireballRadius(energyJ: number): number {
  return 0.002 * energyJ ** (1 / 3)
}

export function fireballModel(energyJ: number, impactVelocityMS: number): FireballModel {
  const R = fireballRadius(energyJ)
  return {
    radiusM: R,
    maxRadiationTimeS: R / impactVelocityMS, // Eq. 33
    irradiationDurationS: (LUMINOUS_EFFICIENCY * energyJ) / (2 * Math.PI * R * R * STEFAN_BOLTZMANN * FIREBALL_T_K ** 4), // Eq. 35
    energyJ,
    radiatedEnergyJ: LUMINOUS_EFFICIENCY * energyJ,
  }
}

/** Eqs. 36-37: fraction of the fireball above the horizon at ground distance r. */
export function visibleFraction(radiusM: number, distanceM: number): number {
  const h = (1 - Math.cos(distanceM / R_EARTH_PAPER_M)) * R_EARTH_PAPER_M
  if (h >= radiusM) return 0
  const delta = Math.acos(h / radiusM)
  return Math.min(1, (2 / Math.PI) * (delta - (h / radiusM) * Math.sin(delta)))
}

/** Largest ground distance where part of the fireball is above the horizon (h = R_f in Eq. 37). */
export function horizonDistance(radiusM: number): number {
  const c = 1 - radiusM / R_EARTH_PAPER_M
  return R_EARTH_PAPER_M * (c <= -1 ? Math.PI : Math.acos(c))
}

/** Eq. 34 times the horizon fraction: thermal exposure in J/m^2. */
export function thermalExposure(fb: FireballModel, distanceM: number): number {
  return (visibleFraction(fb.radiusM, distanceM) * LUMINOUS_EFFICIENCY * fb.energyJ) / (2 * Math.PI * distanceM * distanceM)
}

export interface ThermalThreshold {
  id: string
  /** Table 1 exposure for a 1 Mt explosion, J/m^2. */
  exposure1MtJM2: number
  line: string
  burn: boolean
  severity: 1 | 2 | 3 | 4 | 5
}

/** Table 1 (Glasstone & Dolan 1977 via Collins et al. 2005), most severe first. */
export const THERMAL_THRESHOLDS: readonly ThermalThreshold[] = [
  { id: 'clothing', exposure1MtJM2: 1.0e6, line: 'Clothing ignites', burn: false, severity: 4 },
  { id: 'plywood', exposure1MtJM2: 0.67e6, line: 'Plywood flames', burn: false, severity: 4 },
  { id: 'burn3', exposure1MtJM2: 0.42e6, line: 'Much of the body suffers third degree burns', burn: true, severity: 4 },
  { id: 'grass', exposure1MtJM2: 0.38e6, line: 'Grass ignites', burn: false, severity: 3 },
  { id: 'newspaper', exposure1MtJM2: 0.33e6, line: 'Newspaper ignites', burn: false, severity: 3 },
  { id: 'trees', exposure1MtJM2: 0.25e6, line: 'Deciduous trees ignite', burn: false, severity: 3 },
  { id: 'burn2', exposure1MtJM2: 0.25e6, line: 'Much of the body suffers second degree burns', burn: true, severity: 2 },
  { id: 'burn1', exposure1MtJM2: 0.13e6, line: 'Much of the body suffers first degree burns', burn: true, severity: 1 },
]

/** Eq. 39: ignition and burn thresholds scale with E_Mt^(1/6). */
export function scaledThreshold(t: ThermalThreshold, energyJ: number): number {
  return t.exposure1MtJM2 * (energyJ / J_PER_MT) ** (1 / 6)
}

/** Effect lines for an exposure, most severe first; only the most severe burn line is given. */
export function thermalEffectLines(exposureJM2: number, energyJ: number): string[] {
  const lines: string[] = []
  let burn = false
  for (const t of THERMAL_THRESHOLDS) {
    if (exposureJM2 < scaledThreshold(t, energyJ)) continue
    if (t.burn) {
      if (burn) continue
      burn = true
    }
    lines.push(t.line)
  }
  return lines
}

/** Outermost ground distance where the exposure still reaches the scaled threshold; null if it is never reached. */
export function thresholdRadius(fb: FireballModel, t: ThermalThreshold): number | null {
  const thr = scaledThreshold(t, fb.energyJ)
  if (thermalExposure(fb, 1) < thr) return null
  // The exposure falls with distance: 1/r^2 times a visible fraction that only shrinks.
  return bisectDown((d) => thermalExposure(fb, d), thr, 1, horizonDistance(fb.radiusM))
}

/** Lowest ignition threshold of Table 1. */
export const IGNITION_THRESHOLD_ID = 'trees'
