// Crater scaling, Collins et al. (2005) §4 with the 2013 errata depth law and live-code choices.
import { D_COMPLEX_M, EARTH_VOLUME_M3, G_E, MELT_MIN_SPEED_MS } from './constants'

export interface CraterModel {
  transientDiameterM: number
  transientDepthM: number
  finalDiameterM: number
  finalDepthM: number
  rimHeightM: number
  brecciaThicknessM: number | null
  meltVolumeM3: number
  /** Eq. 31, as printed by the live code for complex craters only. */
  meltSheetThicknessM: number | null
  complex: boolean
  /** The swarm was wider than the transient crater; the live code then halves D_tc. */
  craterField: boolean
}

/** Eq. 21: transient crater diameter (m); constant 1.161 for rock, 1.365 for the cavity in water. */
export function transientDiameter(constant: number, rhoI: number, rhoT: number, L0: number, vMS: number, sinTheta: number): number {
  return constant * (rhoI / rhoT) ** (1 / 3) * L0 ** 0.78 * vMS ** 0.44 * G_E ** -0.22 * sinTheta ** (1 / 3)
}

export interface CraterInputs {
  diameterM: number
  densityKgM3: number
  targetDensityKgM3: number
  impactVelocityMS: number
  impactEnergyJ: number
  /** Speed tested against the 12 km/s melt limit; the live code uses the water-surface speed for water targets. */
  meltGateVelocityMS: number
  sinTheta: number
  dispersionM: number
}

export function craterModel(inp: CraterInputs): CraterModel {
  let Dtc = transientDiameter(1.161, inp.densityKgM3, inp.targetDensityKgM3, inp.diameterM, inp.impactVelocityMS, inp.sinTheta)
  const craterField = inp.dispersionM >= Dtc
  if (craterField) Dtc /= 2
  const dtc = Dtc / (2 * Math.SQRT2) // Eq. 25
  const complex = 1.25 * Dtc >= D_COMPLEX_M
  let Dfr: number
  let dfr: number
  let breccia: number | null = null
  let rim: number
  if (!complex) {
    Dfr = 1.25 * Dtc // Eq. 22
    rim = (0.07 * Dtc ** 4) / Dfr ** 3 // Eq. 48
    const Vbr = 0.032 * Dfr ** 3 // Eq. 23
    breccia = 2.8 * Vbr * ((dtc + rim) / (dtc * Dfr * Dfr)) // Eq. 24
    dfr = dtc + rim - breccia // Eq. 26
  } else {
    Dfr = 1000 * ((1.17 * (Dtc / 1000) ** 1.13) / (D_COMPLEX_M / 1000) ** 0.13) // Eq. 27, km
    rim = (0.07 * Dtc ** 4) / Dfr ** 3 // Eq. 48
    dfr = 37 * Dfr ** 0.301 // errata Eq. 28 with the live constant 37 (errata 0.294 km form gives 36.8)
  }
  // Eq. 30, no melt below 12 km/s; capped at the Earth's volume as in the live code.
  const melt = inp.meltGateVelocityMS > MELT_MIN_SPEED_MS ? Math.min(EARTH_VOLUME_M3, 8.9e-12 * inp.impactEnergyJ * inp.sinTheta) : 0
  return {
    transientDiameterM: Dtc,
    transientDepthM: dtc,
    finalDiameterM: Dfr,
    finalDepthM: dfr,
    rimHeightM: rim,
    brecciaThicknessM: breccia,
    meltVolumeM3: melt,
    meltSheetThicknessM: complex && melt > 0 ? (4 * melt) / (Math.PI * Dtc * Dtc) : null,
    complex,
    craterField,
  }
}

/** Transient crater formation time T = 0.8 sqrt(D / g) (Melosh 1989); not an equation of Collins et al. 2005. */
export function formationTime(diameterM: number): number {
  return 0.8 * Math.sqrt(diameterM / G_E)
}
