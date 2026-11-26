import type { TsunamiSource } from '../contracts/impact'
import type { GeoGrid } from '../contracts/ocean'
import { EARTH_RADIUS_M } from './constants'
import { cellAreaM2, greatCircleDistanceM, rowLatDeg } from './grid'

const DEG = Math.PI / 180
/** Default widening and filter of cavityInitialEta; src/ocean/dispersion.ts models the same source spectrum. */
export const MIN_RADIUS_CELLS = 5
export const SMOOTHING_PASSES = 8
/** Cell average of the profile from SUBSAMPLES^2 points: a point sample turns the rim step into an azimuth-dependent staircase. */
export const SUBSAMPLES = 8
/** Largest weight of one sub-pass; 1 - 4 w >= -0.5 keeps the 2-cell mode damped. */
const MAX_WEIGHT = 0.375

/** One axis of a smoothing pass: subPasses 1-2-1 steps of weight w, response (1 - 4 w sin^2(k d / 2))^subPasses. */
export interface AxisSmoothing {
  weight: number
  subPasses: number
}

/**
 * Weights that give an axis of spacing d the variance of a 1-2-1 pass over the longer cell side, so the filter is
 * isotropic in metres on cells with dx != dy (lat/lon grid away from the equator).
 */
export function axisSmoothing(spacingM: number, longerSideM: number): AxisSmoothing {
  const total = 0.25 * (longerSideM / spacingM) ** 2
  const subPasses = Math.max(1, Math.ceil(total / MAX_WEIGHT - 1e-9))
  return { weight: total / subPasses, subPasses }
}

/**
 * Impact cavity after Ward & Asphaug (2000, Icarus 145, 64-78):
 * eta(r) = -D_c (1 - r^2 / R_c^2) for r <= R_D = sqrt(2) R_c, else 0.
 * The part R_c < r <= R_D is the raised rim (height D_c at R_D); with R_D = sqrt(2) R_c the
 * profile integrates to zero, so the cavity volume is pushed into the rim.
 * Discrete treatment: eta is clamped to the seafloor (eta >= -h), and the rim is rescaled so
 * the summed volume over wet cells is exactly zero (rim cells on land are lost).
 * A cavity narrower than minRadiusCells cells is widened to that radius with
 * D_c' = D_c (R_c / R_c')^2 and rescaled to the true cavity volume pi D_c R_c^2 / 2.
 * Each cell holds the mean of the profile over the cell (subsamples^2 points).
 * The profile then gets smoothingPasses volume-conserving 1-2-1 passes, isotropic in metres (axisSmoothing): the
 * sharp rim edge and an unresolved cavity otherwise seed short modes the C-grid carries direction-dependently or not
 * at all (noise.test.ts, calibration.test.ts).
 */
export function cavityInitialEta(
  grid: GeoGrid,
  source: TsunamiSource,
  wet: Uint8Array,
  minRadiusCells = MIN_RADIUS_CELLS,
  smoothingPasses = SMOOTHING_PASSES,
  subsamples = SUBSAMPLES,
): Float64Array {
  if (!(Number.isInteger(subsamples) && subsamples >= 1)) throw new RangeError('subsamples must be an integer >= 1')
  const { width, height } = grid
  const eta = new Float64Array(width * height)
  const rTrue = source.cavityRadiusM
  const dTrue = source.cavityDepthM
  if (!(rTrue > 0 && dTrue > 0 && Number.isFinite(rTrue) && Number.isFinite(dTrue))) {
    throw new RangeError('cavity radius and depth must be positive and finite')
  }
  const dLonDeg = (grid.eastDeg - grid.westDeg) / width
  const dLatDeg = (grid.northDeg - grid.southDeg) / height
  const cellM =
    EARTH_RADIUS_M * DEG * Math.max(dLatDeg, dLonDeg * Math.cos(source.center.latDeg * DEG))
  const widened = rTrue < minRadiusCells * cellM
  const rC = widened ? minRadiusCells * cellM : rTrue
  const dC = dTrue * (rTrue / rC) ** 2
  const rD = Math.SQRT2 * rC

  // Rows within reach plus the filter spread; columns are filtered by the exact distance.
  const reachDeg = rD / (EARTH_RADIUS_M * DEG)
  const spread = smoothingPasses * axisSmoothing(EARTH_RADIUS_M * DEG * dLatDeg, cellM).subPasses + 1
  const j0 = Math.max(0, Math.floor((grid.northDeg - (source.center.latDeg + reachDeg)) / dLatDeg) - spread)
  const j1 = Math.min(height - 1, Math.ceil((grid.northDeg - (source.center.latDeg - reachDeg)) / dLatDeg) + spread)
  const profile = (r: number) => (r <= rD ? -dC * (1 - (r * r) / (rC * rC)) : 0)
  const n = subsamples
  const cellDiagM = EARTH_RADIUS_M * DEG * Math.hypot(dLatDeg, dLonDeg)
  for (let j = j0; j <= j1; j++) {
    const lat = rowLatDeg(grid, j)
    for (let i = 0; i < width; i++) {
      const k = j * width + i
      if (!wet[k]) continue
      const r = greatCircleDistanceM(source.center, { latDeg: lat, lonDeg: grid.westDeg + (i + 0.5) * dLonDeg })
      if (r > rD + cellDiagM) continue
      let sum = 0
      for (let b = 0; b < n; b++) {
        const latS = grid.northDeg - (j + (b + 0.5) / n) * dLatDeg
        for (let a = 0; a < n; a++) sum += profile(greatCircleDistanceM(source.center, { latDeg: latS, lonDeg: grid.westDeg + (i + (a + 0.5) / n) * dLonDeg }))
      }
      if (sum !== 0) eta[k] = Math.max(sum / (n * n), grid.data[k]!)
    }
  }
  smoothConservative(grid, eta, wet, smoothingPasses, j0, j1)

  const cells: number[] = []
  const areas: number[] = []
  for (let j = j0; j <= j1; j++) {
    for (let i = 0; i < width; i++) {
      const k = j * width + i
      if (eta[k] === 0) continue
      eta[k] = Math.max(eta[k]!, grid.data[k]!)
      cells.push(k)
      areas.push(cellAreaM2(grid, j))
    }
  }
  const sums = () => {
    let neg = 0
    let pos = 0
    for (let n = 0; n < cells.length; n++) {
      const v = eta[cells[n]!]! * areas[n]!
      if (v < 0) neg += v
      else pos += v
    }
    return { neg, pos }
  }
  if (widened) {
    const s = sums()
    const scale = s.neg < 0 ? -((Math.PI * dTrue * rTrue * rTrue) / 2) / s.neg : 1
    for (const k of cells) if (eta[k]! < 0) eta[k] = Math.max(eta[k]! * scale, grid.data[k]!)
  }
  const s = sums()
  // No rim cell in water: nothing can balance the cavity, leave it unbalanced.
  if (s.pos > 0) {
    const scale = -s.neg / s.pos
    for (const k of cells) if (eta[k]! > 0) eta[k] = eta[k]! * scale
  }
  return eta
}

/**
 * Volume-conserving 1-2-1 (Shapiro) filter over wet cells, rows jA..jB, with the axisSmoothing weights of each row
 * (row pair for the meridional flux): it damps the 2-cell mode, which the C-grid cannot propagate (zero group velocity)
 * and would leave behind.
 */
export function smoothConservative(
  grid: GeoGrid,
  eta: Float64Array,
  wet: Uint8Array,
  passes: number,
  jA = 0,
  jB = grid.height - 1,
): void {
  const { width: w } = grid
  const periodic = Math.abs(grid.eastDeg - grid.westDeg - 360) < 1e-9
  const dLonM = EARTH_RADIUS_M * DEG * ((grid.eastDeg - grid.westDeg) / w)
  const dyM = EARTH_RADIUS_M * DEG * ((grid.northDeg - grid.southDeg) / grid.height)
  const dxM = (j: number) => dLonM * Math.cos(rowLatDeg(grid, Math.min(j, grid.height - 1)) * DEG)
  const area = new Float64Array(grid.height)
  const axes: AxisSmoothing[][] = [[], []]
  for (let j = jA; j <= jB; j++) {
    area[j] = cellAreaM2(grid, j)
    axes[0]![j] = axisSmoothing(dxM(j), Math.max(dxM(j), dyM))
    axes[1]![j] = axisSmoothing(dyM, Math.max(dyM, dxM(j), dxM(j + 1)))
  }
  const delta = new Float64Array(eta.length)
  for (let p = 0; p < passes; p++) {
    for (let dir = 0; dir < 2; dir++) {
      const rows = axes[dir]!
      let subPasses = 1
      for (let j = jA; j <= jB; j++) subPasses = Math.max(subPasses, rows[j]!.subPasses)
      for (let sp = 0; sp < subPasses; sp++) {
        delta.fill(0, jA * w, (jB + 1) * w)
        for (let j = jA; j <= jB; j++) {
          const ax = rows[j]!
          if (sp >= ax.subPasses) continue
          for (let i = 0; i < w; i++) {
            const k = j * w + i
            if (!wet[k]) continue
            let kn: number
            let aN: number
            if (dir === 0) {
              if (i + 1 < w) kn = k + 1
              else if (periodic) kn = j * w
              else continue
              aN = area[j]!
            } else {
              if (j + 1 > jB) continue
              kn = k + w
              aN = area[j + 1]!
            }
            if (!wet[kn]) continue
            const flux = ax.weight * (eta[kn]! - eta[k]!) * Math.min(area[j]!, aN)
            delta[k] = delta[k]! + flux / area[j]!
            delta[kn] = delta[kn]! - flux / aN
          }
        }
        for (let k = jA * w; k < (jB + 1) * w; k++) eta[k] = eta[k]! + delta[k]!
      }
    }
  }
}
