import type { GeoPoint } from './common'
import type { TsunamiSource } from './impact'

/**
 * Regular lat/lon grid. Row 0 is the north edge, column 0 the west edge, cell centres.
 * Elevation convention: metres relative to mean sea level, negative = below sea level.
 */
export interface GeoGrid {
  width: number
  height: number
  westDeg: number
  southDeg: number
  eastDeg: number
  northDeg: number
  data: Float32Array
}

export interface CoastReport {
  point: GeoPoint
  /** First time the wave exceeds the arrival threshold here; null if never. */
  arrivalS: number | null
  maxAmplitudeM: number
}

export interface WaveSimulation {
  readonly timeS: number
  /** Advance by whole CFL-stable steps up to the given time; timeS stays less than one step behind it. */
  advanceTo(timeS: number): void
  /** Sea surface elevation, same layout as the input grid. */
  readEta(): Float32Array
  /** Running maximum of eta per cell. */
  readMaxEta(): Float32Array
  /** First arrival time per cell, NaN where not reached. */
  readArrival(): Float32Array
  sample(point: GeoPoint): { etaM: number; maxEtaM: number; arrivalS: number | null }
  dispose(): void
}

export interface WaveSolverOptions {
  /** Amplitude above which a cell counts as reached. */
  arrivalThresholdM: number
  /** Manning roughness for bottom friction; 0 disables. */
  manningN: number
}

export interface WaveSolverFactory {
  /** Linear or nonlinear shallow-water solver over the elevation grid. */
  create(grid: GeoGrid, source: TsunamiSource, options: WaveSolverOptions): WaveSimulation
}

/** Fine land flooding for one coast section, nested in the global solution. */
export interface FloodJob {
  id: string
  bounds: { westDeg: number; southDeg: number; eastDeg: number; northDeg: number }
  /** Largest city in the box, for display. */
  label: string
  countryCode: string
  /** Sum of the city populations in the box (not people in flooded cells). */
  population: number
}

export interface FloodResult {
  id: string
  /** Max water depth over land per cell of a fine grid; 0 = dry. */
  depth: GeoGrid
  floodedAreaM2: number
  /** Largest max depth over land (m). */
  maxDepthM: number
  /** Largest sea level imposed at the box boundary (m). */
  peakForcingM: number
  /** People living in flooded cells (GHS-POP 30" grid); absent when no population grid was given. */
  floodedPeople?: number
  /** Nested non-dispersive model on 30" data without buildings or defences: always low. */
  confidence: 'low'
}
