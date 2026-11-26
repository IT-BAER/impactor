import type { GeoPoint } from '../contracts/common'
import type { TsunamiSource } from '../contracts/impact'
import type { GeoGrid, WaveSolverOptions } from '../contracts/ocean'
import { EARTH_RADIUS_M, EARTH_ROTATION_RAD_S, GRAVITY_M_S2 } from './constants'
import { cavityInitialEta } from './source'

const DEG = Math.PI / 180

/** Sea surface elevation per cell at t = 0, grid layout; must be 0 on non-wet cells. */
export type InitialCondition = (grid: GeoGrid, source: TsunamiSource, wet: Uint8Array) => Float64Array

export interface SolverConfig {
  /** c dt / min(dx, dy) with c = sqrt(g (h_max + max eta0)); default 0.5. */
  courantNumber?: number
  /** Cells poleward of this latitude are walls; default 80. */
  latitudeLimitDeg?: number
  initialCondition?: InitialCondition
  /** Faces with total depth at or below this carry no flux; default 0.01 m. */
  dryDepthM?: number
  /** Include the upwind advection terms; default true. */
  nonlinear?: boolean
  coriolis?: boolean
}

/** Everything both solvers precompute from the grid; identical inputs keep CPU and GPU comparable. */
export interface SolverSetup {
  width: number
  height: number
  periodic: boolean
  dLonRad: number
  dLatRad: number
  /** Still-water depth per cell, 0 on walls. */
  depthM: Float64Array
  wet: Uint8Array
  cosCell: Float64Array
  /** cos(lat) at the north face of row j, j = 0..height. */
  cosFace: Float64Array
  coriolisCellRadS: Float64Array
  coriolisFaceRadS: Float64Array
  dtS: number
  eta0: Float64Array
  arrivalThresholdM: number
  manningN: number
  dryDepthM: number
  nonlinear: boolean
}

export function validateGrid(grid: GeoGrid): void {
  const { width, height } = grid
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 2 || height < 2) {
    throw new RangeError(`grid size ${width}x${height} must be integers >= 2`)
  }
  if (grid.data.length !== width * height) {
    throw new RangeError(`grid data length ${grid.data.length} != ${width}x${height}`)
  }
  const ok = [grid.westDeg, grid.eastDeg, grid.southDeg, grid.northDeg].every(Number.isFinite)
  if (!ok || grid.eastDeg <= grid.westDeg || grid.northDeg <= grid.southDeg) {
    throw new RangeError('grid bounds must be finite with east > west and north > south')
  }
  if (grid.eastDeg - grid.westDeg > 360 + 1e-9 || grid.southDeg < -90 || grid.northDeg > 90) {
    throw new RangeError('grid bounds exceed the globe')
  }
}

export function isPeriodic(grid: GeoGrid): boolean {
  return Math.abs(grid.eastDeg - grid.westDeg - 360) < 1e-9
}

export function rowLatDeg(grid: GeoGrid, row: number): number {
  return grid.northDeg - ((row + 0.5) * (grid.northDeg - grid.southDeg)) / grid.height
}

/** Wet = below sea level, finite and within the latitude limit (pole treatment: walls beyond it). */
export function wetMask(grid: GeoGrid, latitudeLimitDeg: number): Uint8Array {
  const wet = new Uint8Array(grid.width * grid.height)
  for (let j = 0; j < grid.height; j++) {
    if (Math.abs(rowLatDeg(grid, j)) > latitudeLimitDeg) continue
    for (let i = 0; i < grid.width; i++) {
      const k = j * grid.width + i
      const z = grid.data[k]!
      if (Number.isFinite(z) && z < 0) wet[k] = 1
    }
  }
  return wet
}

/** Cell area in the scheme's metric, R^2 cos(lat) dlon dlat; the discrete volume uses it. */
export function cellAreaM2(grid: GeoGrid, row: number): number {
  const dLon = ((grid.eastDeg - grid.westDeg) / grid.width) * DEG
  const dLat = ((grid.northDeg - grid.southDeg) / grid.height) * DEG
  return EARTH_RADIUS_M * EARTH_RADIUS_M * Math.cos(rowLatDeg(grid, row) * DEG) * dLon * dLat
}

export function greatCircleDistanceM(a: GeoPoint, b: GeoPoint): number {
  const p1 = a.latDeg * DEG
  const p2 = b.latDeg * DEG
  const s1 = Math.sin((p2 - p1) / 2)
  const s2 = Math.sin(((b.lonDeg - a.lonDeg) * DEG) / 2)
  const h = s1 * s1 + Math.cos(p1) * Math.cos(p2) * s2 * s2
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)))
}

/** Index of the cell containing the point, -1 outside the grid. Edges are inclusive. */
export function cellIndexOf(grid: GeoGrid, point: GeoPoint): number {
  const dLon = (grid.eastDeg - grid.westDeg) / grid.width
  const dLat = (grid.northDeg - grid.southDeg) / grid.height
  if (!(point.latDeg >= grid.southDeg && point.latDeg <= grid.northDeg)) return -1
  let lon = point.lonDeg - grid.westDeg
  if (isPeriodic(grid)) lon = ((lon % 360) + 360) % 360
  else if (!(lon >= 0 && lon <= grid.eastDeg - grid.westDeg)) return -1
  const i = Math.min(grid.width - 1, Math.floor(lon / dLon))
  const j = Math.min(grid.height - 1, Math.floor((grid.northDeg - point.latDeg) / dLat))
  return j * grid.width + i
}

export function prepareSolver(
  grid: GeoGrid,
  source: TsunamiSource,
  options: WaveSolverOptions,
  config: SolverConfig = {},
): SolverSetup {
  validateGrid(grid)
  const courant = config.courantNumber ?? 0.5
  const latLimit = config.latitudeLimitDeg ?? 80
  const dryDepthM = config.dryDepthM ?? 0.01
  if (!(courant > 0 && courant <= 0.7)) throw new RangeError(`courantNumber ${courant} outside (0, 0.7]`)
  if (!(latLimit > 0 && latLimit <= 89)) throw new RangeError(`latitudeLimitDeg ${latLimit} outside (0, 89]`)
  if (!(dryDepthM > 0 && Number.isFinite(dryDepthM))) throw new RangeError('dryDepthM must be > 0')
  if (!(options.arrivalThresholdM > 0 && Number.isFinite(options.arrivalThresholdM))) {
    throw new RangeError('arrivalThresholdM must be a positive finite number')
  }
  if (!(options.manningN >= 0 && Number.isFinite(options.manningN))) {
    throw new RangeError('manningN must be a finite number >= 0')
  }

  const { width, height } = grid
  const dLonRad = ((grid.eastDeg - grid.westDeg) / width) * DEG
  const dLatRad = ((grid.northDeg - grid.southDeg) / height) * DEG
  const wet = wetMask(grid, latLimit)
  const depthM = new Float64Array(width * height)
  let maxDepthM = 0
  let minDxM = Infinity
  for (let j = 0; j < height; j++) {
    let rowWet = false
    for (let i = 0; i < width; i++) {
      const k = j * width + i
      if (!wet[k]) continue
      rowWet = true
      depthM[k] = -grid.data[k]!
      maxDepthM = Math.max(maxDepthM, depthM[k]!)
    }
    if (rowWet) {
      const dx = EARTH_RADIUS_M * Math.cos(rowLatDeg(grid, j) * DEG) * dLonRad
      minDxM = Math.min(minDxM, dx, EARTH_RADIUS_M * dLatRad)
    }
  }
  if (maxDepthM === 0) throw new RangeError('grid has no wet cells inside the latitude limit')

  const cosCell = new Float64Array(height)
  const coriolisCellRadS = new Float64Array(height)
  const cosFace = new Float64Array(height + 1)
  const coriolisFaceRadS = new Float64Array(height + 1)
  const useCoriolis = config.coriolis ?? true
  for (let j = 0; j <= height; j++) {
    const faceLat = (grid.northDeg - (j * (grid.northDeg - grid.southDeg)) / height) * DEG
    cosFace[j] = Math.cos(faceLat)
    coriolisFaceRadS[j] = useCoriolis ? 2 * EARTH_ROTATION_RAD_S * Math.sin(faceLat) : 0
    if (j < height) {
      const lat = rowLatDeg(grid, j) * DEG
      cosCell[j] = Math.cos(lat)
      coriolisCellRadS[j] = useCoriolis ? 2 * EARTH_ROTATION_RAD_S * Math.sin(lat) : 0
    }
  }

  const eta0 = (config.initialCondition ?? cavityInitialEta)(grid, source, wet)
  if (eta0.length !== width * height) throw new RangeError('initial condition has the wrong length')
  let maxEta0 = 0
  for (let k = 0; k < eta0.length; k++) {
    if (!wet[k]) eta0[k] = 0
    else if (!Number.isFinite(eta0[k]!)) throw new RangeError('initial condition is not finite')
    else maxEta0 = Math.max(maxEta0, eta0[k]!)
  }

  const dtS = (courant * minDxM) / Math.sqrt(GRAVITY_M_S2 * (maxDepthM + maxEta0))
  return {
    width,
    height,
    periodic: isPeriodic(grid),
    dLonRad,
    dLatRad,
    depthM,
    wet,
    cosCell,
    cosFace,
    coriolisCellRadS,
    coriolisFaceRadS,
    dtS,
    eta0,
    arrivalThresholdM: options.arrivalThresholdM,
    manningN: options.manningN,
    dryDepthM,
    nonlinear: config.nonlinear ?? true,
  }
}
