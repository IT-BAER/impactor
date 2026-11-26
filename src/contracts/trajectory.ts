import type { GeoPoint, Vec3 } from './common'
import type { EntrySpec } from './scenario'

// Inertial frame for the throw mode: geocentric, equatorial J2000 (EQJ in astronomy-engine), metres.

export interface ThrowInput {
  epochMs: number
  positionEqjM: Vec3
  velocityEqjMS: Vec3
  /** Stop after this much simulated time without a hit. */
  maxDurationS: number
}

export interface PathSample {
  /** Seconds since the throw. */
  tS: number
  positionEqjM: Vec3
  /** Same point in Earth-fixed ECEF at that instant, for drawing on the rotating globe. */
  positionEcefM: Vec3
}

export type ThrowOutcome =
  | {
      kind: 'earth'
      /** Wall-clock time of the crossing of 100 km altitude. */
      entryEpochMs: number
      /** Ground point below the 100 km crossing, projected along the path to the surface. */
      point: GeoPoint
      /** Speed, angle and azimuth relative to the rotating Earth at 100 km. */
      entry: EntrySpec
      path: PathSample[]
    }
  | { kind: 'moon'; hitEpochMs: number; point: GeoPoint; speedMS: number; path: PathSample[] }
  /** closestApproachM is measured to the Earth's centre. */
  | { kind: 'miss'; closestApproachM: number; closestEpochMs: number; path: PathSample[] }

export interface BodyState {
  /** Geocentric EQJ position, metres. */
  moonEqjM: Vec3
  sunEqjM: Vec3
}

export interface TrajectoryApi {
  /** Restricted n-body (Earth, Moon, Sun) propagation until a hit or maxDurationS. */
  propagate(input: ThrowInput): ThrowOutcome
  /** Cheaper path for the aiming preview; same physics, coarser output. */
  preview(input: ThrowInput, maxSamples: number): PathSample[]
  bodies(epochMs: number): BodyState
}
