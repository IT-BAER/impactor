import type { GeoPoint, Quantity, Source } from './common'
import type { Scenario } from './scenario'

/**
 * burnup: object stops or disperses high up, no significant ground effect.
 * airburst: object disperses below the burn-up height; blast and heat at the ground, no crater.
 * ground: object (intact or fragmented swarm) reaches the surface and forms a crater.
 * planetScale: outside the validity of the scaling laws; only energy comparisons are valid.
 */
export type Regime = 'burnup' | 'airburst' | 'ground' | 'planetScale'

/** One point of the entry path, from the top of the atmosphere down to burst or impact. */
export interface EntrySample {
  /** Simulation time; negative, 0 at impact or burst. */
  tS: number
  altitudeM: number
  velocityMS: number
  /** Current diameter: grows after breakup (pancake model). */
  diameterM: number
  /** Kinetic energy lost per metre of path at this point, for trail brightness. */
  energyLossJPerM: number
}

export interface EntryResult {
  strengthPa: Quantity
  /** Altitude where breakup starts; null if the object reaches the surface intact. */
  breakupAltitudeM: Quantity | null
  /** Altitude of the airburst; null if no airburst. */
  airburstAltitudeM: Quantity | null
  /** Speed at the water or ground surface; null for burnup and airburst. */
  surfaceVelocityMS: Quantity | null
  /** Energy released at the burst or delivered to the surface. */
  releasedEnergyJ: Quantity
  profile: EntrySample[]
}

export interface WaterResult {
  depthM: number
  /** Speed at the seafloor after crossing the water column; null if it does not reach it. */
  seafloorVelocityMS: Quantity | null
  /** Transient cavity in the water. */
  cavityDiameterM: Quantity
  cavityDepthM: Quantity
  /** Time to open the transient water cavity. */
  cavityFormationTimeS: Quantity
}

export interface CraterResult {
  transientDiameterM: Quantity
  transientDepthM: Quantity
  finalDiameterM: Quantity
  finalDepthM: Quantity
  rimHeightM: Quantity
  /** Breccia lens thickness for simple craters; null for complex craters. */
  brecciaThicknessM: Quantity | null
  meltVolumeM3: Quantity
  /** Average thickness of the melt sheet on the floor of a complex crater; null for simple craters or without melt. */
  meltSheetThicknessM: Quantity | null
  /** Time to excavate the transient crater. */
  formationTimeS: Quantity
  morphology: 'simple' | 'complex'
  onSeafloor: boolean
}

export interface FireballResult {
  radiusM: Quantity
  /** Time after impact of the thermal radiation maximum. */
  maxRadiationTimeS: Quantity
  irradiationDurationS: Quantity
  /** Thermal energy radiated by the fireball. */
  radiatedEnergyJ: Quantity
  /** Ground distance within which the thermal pulse ignites deciduous trees, the lowest ignition threshold; null if it is not reached. */
  ignitionRadiusM: Quantity | null
}

/** Initial condition for the wave solver, derived by the physics core. */
export interface TsunamiSource {
  center: GeoPoint
  waterDepthM: number
  cavityRadiusM: number
  cavityDepthM: number
  /** Rim wave amplitude at the cavity edge. */
  rimAmplitudeM: Quantity
  source: Source
  /** Tsunami science for impacts is disputed; always shown as low confidence. */
  confidence: 'low'
}

export interface GlobalEffects {
  /** Short class name, e.g. "local", "regional", "continental", "global", "mass extinction". */
  energyClass: string
  description: string
  source: Source
}

/** Hot silicate-vapour atmosphere of a giant impact that envelops the Earth. */
export interface VaporAtmosphere {
  /** Internal energy of the vapour atmosphere. */
  energyJ: Quantity
  /** Effective temperature at which it radiates. */
  temperatureK: Quantity
  /** Time to radiate its energy to space from the whole Earth at that temperature. */
  glowS: Quantity
  /** Share of the present ocean mass its energy would evaporate (at most 1). */
  oceanShare: Quantity
  /** Share of the Earth's surface melted by the impact. */
  meltShare: Quantity
}

export interface EnergyComparisons {
  /** Impact energy in Hiroshima bombs (15 kt). */
  hiroshima: Quantity
  /** Impact energy in Tsar Bombas (50 Mt), the largest nuclear test. */
  tsarBomba: Quantity
  /** Recorded impact nearest in log energy, and the impact energy over its energy. */
  nearestEvent: { name: string; when: string; energyJ: Quantity; ratio: Quantity }
}

export interface ImpactResult {
  scenario: Scenario
  regime: Regime
  massKg: Quantity
  /** Kinetic energy at the top of the atmosphere. */
  energyJ: Quantity
  energyMt: Quantity
  /** Mean interval between impacts of this energy on Earth; null if outside the data. */
  recurrenceYears: Quantity | null
  entry: EntryResult
  water: WaterResult | null
  crater: CraterResult | null
  fireball: FireballResult | null
  seismicMagnitude: Quantity | null
  tsunami: TsunamiSource | null
  global: GlobalEffects
  comparisons: EnergyComparisons
  /** Planet-scale only: comparisons such as "x times the energy to melt the crust". */
  planetScale: { label: string; ratio: Quantity }[] | null
  /** Rock-vapour atmosphere; null when it would radiate away before reaching the far side of the Earth. */
  vapor: VaporAtmosphere | null
  validity: { inModelRange: boolean; warnings: string[] }
}

export interface ThermalAtDistance {
  exposureJM2: Quantity
  /** Fraction of the fireball above the horizon, 0..1. */
  visibleFraction: number
  arrivalS: number
  durationS: number
  /** Plain-English effect lines from the threshold tables, most severe first. */
  effects: string[]
}

export interface SeismicAtDistance {
  effectiveMagnitude: Quantity
  /** Modified Mercalli intensity as Roman numeral range, e.g. "VI-VII". */
  mercalli: string
  arrivalS: number
  effects: string[]
}

export interface EjectaAtDistance {
  thicknessM: Quantity
  meanFragmentDiameterM: Quantity | null
  arrivalS: number
}

export interface AirblastAtDistance {
  overpressurePa: Quantity
  windMS: Quantity
  arrivalS: number
  effects: string[]
}

export interface DistanceEffects {
  distanceM: number
  thermal: ThermalAtDistance | null
  seismic: SeismicAtDistance | null
  ejecta: EjectaAtDistance | null
  airblast: AirblastAtDistance | null
}

export type ZoneKind = 'crater' | 'fireball' | 'thermal' | 'airblast' | 'seismic' | 'ejecta'

/** A ring on the map: everything within radiusM of the target meets the threshold. */
export interface EffectZone {
  id: string
  kind: ZoneKind
  radiusM: number
  label: string
  threshold: Quantity
  /** 1 = mild ... 5 = total destruction; drives zone colour ordering. */
  severity: 1 | 2 | 3 | 4 | 5
}

export type Front = 'thermal' | 'airblast' | 'seismic' | 'ejecta'

export interface TimelineEvent {
  tS: number
  id: string
  label: string
}

export interface PhysicsApi {
  computeImpact(scenario: Scenario): ImpactResult
  effectsAt(result: ImpactResult, distanceM: number): DistanceEffects
  zones(result: ImpactResult): EffectZone[]
  /** Radius of a front at time tS (ground distance from target), or null if absent or not started. */
  frontRadiusM(result: ImpactResult, front: Front, tS: number): number | null
  timeline(result: ImpactResult): TimelineEvent[]
}
