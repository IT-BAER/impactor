// Water-covered targets: Collins et al. (2005) §4.6, tsunami estimates of the 2013 errata (tsunami-sources.md §3).
import { CD_WATER, G_E, RHO_WATER } from './constants'
import { formationTime, transientDiameter } from './crater'

export interface WaterModel {
  depthM: number
  cavityDiameterM: number
  cavityDepthM: number
  cavityFormationTimeS: number
  /** Eq. 65 speed at the seafloor; null when the body is slowed below its settling speed in water. */
  seafloorVelocityMS: number | null
}

/** Eq. 65 (drag of a sphere in water, C_D = 0.877). */
export function seafloorVelocity(vSurfaceMS: number, depthM: number, rhoI: number, L0: number, sinTheta: number): number {
  return vSurfaceMS * Math.exp((-3 * RHO_WATER * CD_WATER * depthM) / (2 * rhoI * L0 * sinTheta))
}

/** Settling speed of a sphere in water: drag of Wünnemann et al. 2010 Eq. 1 balanced by buoyant weight. */
export function settlingVelocityInWater(rhoI: number, L0: number): number {
  return rhoI <= RHO_WATER ? 0 : Math.sqrt((2 * L0 * G_E * (rhoI - RHO_WATER)) / (3 * CD_WATER * RHO_WATER))
}

export function waterModel(vSurfaceMS: number, depthM: number, rhoI: number, L0: number, sinTheta: number): WaterModel {
  const Dw = transientDiameter(1.365, rhoI, RHO_WATER, L0, vSurfaceMS, sinTheta)
  const vFloor = seafloorVelocity(vSurfaceMS, depthM, rhoI, L0, sinTheta)
  return {
    depthM,
    cavityDiameterM: Dw,
    cavityDepthM: Dw / (2 * Math.SQRT2),
    cavityFormationTimeS: formationTime(Dw),
    seafloorVelocityMS: vFloor > settlingVelocityInWater(rhoI, L0) ? vFloor : null,
  }
}

/** Errata Eq. 11: maximum rim-wave amplitude, at R_rw = 3 D_tc / 4. */
export function rimWaveMaxAmplitude(cavityDiameterM: number, depthM: number): number {
  return Math.min(cavityDiameterM / 14.1, depthM)
}

/** Errata Eq. 12: rim-wave amplitude at distance r; null inside the wave-generation zone. */
export function rimWaveAmplitude(cavityDiameterM: number, depthM: number, distanceM: number): number | null {
  const R = 0.75 * cavityDiameterM
  return distanceM > R ? (rimWaveMaxAmplitude(cavityDiameterM, depthM) * R) / distanceM : null
}

/** Errata Eqs. 13-15: collapse-wave amplitude, only when the water is deeper than 2 L; null otherwise or inside R_cw. */
export function collapseWaveAmplitude(cavityDiameterM: number, depthM: number, impactorDiameterM: number, distanceM: number): number | null {
  if (!(depthM > 2 * impactorDiameterM)) return null
  const R = 2.5 * cavityDiameterM
  if (!(distanceM > R)) return null
  const aMax = 0.06 * Math.min(cavityDiameterM / 2.828, depthM)
  const qExp = 3 * Math.exp((-0.8 * impactorDiameterM) / depthM)
  return aMax * (R / distanceM) ** qExp
}

/** Errata Eq. 16 phase speed with wavelength 2 D_tc, the form that reproduces the archived legacy outputs. */
export function tsunamiArrivalS(cavityDiameterM: number, depthM: number, distanceM: number): number {
  const lambda = 2 * cavityDiameterM
  const c = Math.sqrt(((G_E * lambda) / (2 * Math.PI)) * Math.tanh((2 * Math.PI * depthM) / lambda))
  return distanceM / c
}
