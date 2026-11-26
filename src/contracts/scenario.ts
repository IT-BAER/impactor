import type { GeoPoint } from './common'

export type RockType = 'sedimentary' | 'crystalline'

export interface ImpactorSpec {
  /** Diameter of the sphere with the same volume as the object. */
  diameterM: number
  densityKgM3: number
  /** Yield strength. Omitted: physics derives it from density (Collins et al. 2005). */
  strengthPa?: number
  /** Library object id; descriptive only, never used by the physics. */
  objectId?: string
}

export interface EntrySpec {
  /** Speed relative to the rotating Earth at the top of the atmosphere (100 km). */
  velocityMS: number
  /** Angle above the local horizontal: 90 = vertical. Valid range (0, 90]. */
  angleDeg: number
  /** Direction of travel, degrees clockwise from north. */
  azimuthDeg: number
}

export interface TargetSpec {
  point: GeoPoint
  rock: RockType
  /** Water depth at the target; 0 on land. */
  waterDepthM: number
}

export interface Scenario {
  impactor: ImpactorSpec
  entry: EntrySpec
  target: TargetSpec
}

/** Everything a share link must reproduce. */
export interface SharedState {
  scenario: Scenario
  /** Wall-clock date of the impact, drives lighting. */
  epochMs: number
  camera?: { point: GeoPoint; rangeM: number; headingDeg: number; pitchDeg: number }
}
