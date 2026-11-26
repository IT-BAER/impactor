// Internal impact model: every number of ImpactResult and the distance functions derive from this.
import type { Regime, Scenario } from '../contracts'
import { machLawDefined, overpressure, type BlastSource } from './airblast'
import {
  FIREBALL_MIN_SPEED_MS,
  J_PER_MT,
  R_EARTH_M,
  RHO_CRYSTALLINE,
  RHO_SEAFLOOR,
  RHO_SEDIMENTARY,
} from './constants'
import { craterModel, transientDiameter, type CraterModel } from './crater'
import { entryModel, strengthFromDensity, type EntryInputs, type EntryModel } from './entry'
import { fireballModel, fireballRadius, type FireballModel } from './thermal'
import { richterMagnitude } from './seismic'
import { waterModel, type WaterModel } from './water'

/** Lowest damage threshold of the live code (glass may shatter, Table 4 family); below it an airburst counts as burn-up. */
export const BURNUP_GROUND_ZERO_PA = 690
/** Collins et al. 2005: above D_tc = 1500 km melt exceeds the crater volume; no final crater is given (global-effects.md §3 C5). */
export const PLANET_SCALE_TRANSIENT_DIAMETER_M = 1500e3
export const EARTH_VOLUME_PAPER_M3 = (4 / 3) * Math.PI * R_EARTH_M ** 3

/** Eq. 46: paraboloid transient crater volume. */
export function transientVolume(diameterM: number): number {
  return (Math.PI * diameterM ** 3) / (16 * Math.SQRT2)
}

export interface Model {
  scenario: Scenario
  inputs: EntryInputs
  thetaRad: number
  massKg: number
  energyJ: number
  strengthFromDensity: boolean
  entry: EntryModel
  regime: Regime
  /** Kinetic energy at the end of entry (at the water surface for water targets). */
  surfaceEnergyJ: number
  atmosphereEnergyJ: number
  water: WaterModel | null
  /** Speed and energy where the crater forms (land surface or seafloor); null without a crater. */
  groundImpact: { velocityMS: number; energyJ: number } | null
  crater: CraterModel | null
  fireball: FireballModel | null
  /** Fireball radius of Eq. 32 even below 15 km/s; the live code uses it for the ejecta-blocking test. */
  fireballRadiusAnyM: number
  magnitude: number | null
  blast: BlastSource | null
  /** The live negative burst altitude made the Mach law undefined; the surface-burst form is used instead. */
  blastSurfaceFallback: boolean
  /** Eq. 21 transient diameter without water layer or crater-field halving; drives the planet-scale test. */
  bareTransientM: number
  /** Collins 2005 Table 5: V_tc / V_E. */
  volumeRatio: number
}

export function validateScenario(s: Scenario): void {
  const { impactor: i, entry: e, target: t } = s
  const bad = (what: string) => {
    throw new RangeError(`Invalid scenario: ${what}`)
  }
  if (!(i.diameterM > 0) || !Number.isFinite(i.diameterM)) bad('impactor diameter must be a positive number')
  if (!(i.densityKgM3 > 0) || !Number.isFinite(i.densityKgM3)) bad('impactor density must be a positive number')
  if (i.strengthPa !== undefined && (!(i.strengthPa > 0) || !Number.isFinite(i.strengthPa))) bad('strength must be a positive number')
  if (!(e.velocityMS > 0) || !Number.isFinite(e.velocityMS)) bad('entry speed must be a positive number')
  if (!(e.angleDeg > 0 && e.angleDeg <= 90)) bad('entry angle must be in (0, 90] degrees')
  if (!(t.waterDepthM >= 0) || !Number.isFinite(t.waterDepthM)) bad('water depth must be zero or positive')
  if (!Number.isFinite(t.point.latDeg) || !Number.isFinite(t.point.lonDeg)) bad('target point must be finite')
}

export function buildModel(scenario: Scenario): Model {
  validateScenario(scenario)
  const { impactor, entry: es, target } = scenario
  const thetaRad = (es.angleDeg * Math.PI) / 180
  const sinTheta = Math.sin(thetaRad)
  const L0 = impactor.diameterM
  const rhoI = impactor.densityKgM3
  const massKg = (Math.PI / 6) * rhoI * L0 ** 3
  const energyJ = 0.5 * massKg * es.velocityMS ** 2 // Eq. 1
  const inputs: EntryInputs = {
    diameterM: L0,
    densityKgM3: rhoI,
    velocityMS: es.velocityMS,
    sinTheta,
    strengthPa: impactor.strengthPa ?? strengthFromDensity(rhoI),
  }
  const entry = entryModel(inputs)
  const surfaceEnergyJ = 0.5 * massKg * entry.endVelocityMS ** 2
  const atmosphereEnergyJ = energyJ - surfaceEnergyJ
  const base = {
    scenario,
    inputs,
    thetaRad,
    massKg,
    energyJ,
    strengthFromDensity: impactor.strengthPa === undefined,
    entry,
    surfaceEnergyJ,
    atmosphereEnergyJ,
    fireballRadiusAnyM: fireballRadius(surfaceEnergyJ),
  }
  const none = { water: null, groundImpact: null, crater: null, fireball: null, magnitude: null }
  const rockDensity = target.waterDepthM > 0 ? RHO_SEAFLOOR : target.rock === 'crystalline' ? RHO_CRYSTALLINE : RHO_SEDIMENTARY
  const bareTransientM = transientDiameter(1.161, rhoI, rockDensity, L0, entry.endVelocityMS, sinTheta)
  const volumeRatio = transientVolume(bareTransientM) / EARTH_VOLUME_PAPER_M3
  const withPlanet = { ...base, bareTransientM, volumeRatio }

  if (bareTransientM > PLANET_SCALE_TRANSIENT_DIAMETER_M || volumeRatio > 0.5) {
    return { ...withPlanet, ...none, regime: 'planetScale', blast: null, blastSurfaceFallback: false }
  }

  // Live code: blast energy max(E_atm, E_surface); burst altitude is the signed Eq. 18 value, 0 when intact.
  let blast: BlastSource = { energyJ: Math.max(atmosphereEnergyJ, surfaceEnergyJ), altitudeM: entry.burstAltSignedM ?? 0 }
  let blastSurfaceFallback = false
  if (!machLawDefined(blast)) {
    blast = { ...blast, altitudeM: 0 }
    blastSurfaceFallback = true
  }

  if (entry.burstAltSignedM !== null && entry.burstAltSignedM > 0) {
    const regime: Regime = overpressure(blast, 0) < BURNUP_GROUND_ZERO_PA ? 'burnup' : 'airburst'
    return { ...withPlanet, ...none, regime, blast, blastSurfaceFallback }
  }

  const vSurface = entry.endVelocityMS
  let water: WaterModel | null = null
  let groundImpact: Model['groundImpact'] = { velocityMS: vSurface, energyJ: surfaceEnergyJ }
  let rhoT = target.rock === 'crystalline' ? RHO_CRYSTALLINE : RHO_SEDIMENTARY
  if (target.waterDepthM > 0) {
    water = waterModel(vSurface, target.waterDepthM, rhoI, L0, sinTheta)
    const vFloor = water.seafloorVelocityMS
    groundImpact = vFloor === null ? null : { velocityMS: vFloor, energyJ: 0.5 * massKg * vFloor * vFloor }
    rhoT = RHO_SEAFLOOR
  }
  const crater = groundImpact
    ? craterModel({
        diameterM: L0,
        densityKgM3: rhoI,
        targetDensityKgM3: rhoT,
        impactVelocityMS: groundImpact.velocityMS,
        impactEnergyJ: groundImpact.energyJ,
        meltGateVelocityMS: vSurface,
        sinTheta,
        dispersionM: entry.dispersionM,
      })
    : null
  const fireball = vSurface >= FIREBALL_MIN_SPEED_MS ? fireballModel(surfaceEnergyJ, vSurface) : null
  const magnitude = groundImpact ? richterMagnitude(groundImpact.energyJ) : null
  return { ...withPlanet, regime: 'ground', water, groundImpact, crater, fireball, magnitude, blast, blastSurfaceFallback }
}

export function energyMt(energyJ: number): number {
  return energyJ / J_PER_MT
}
