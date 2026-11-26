import type { TsunamiSource } from '../contracts/impact'
import type { GeoGrid } from '../contracts/ocean'
import { EARTH_RADIUS_M } from './constants'
import { cellAreaM2, greatCircleDistanceM, rowLatDeg } from './grid'

const DEG = Math.PI / 180
/** Default widening and filter of cavityInitialEta; src/ocean/dispersion.ts models the same source spectrum. */
export const MIN_RADIUS_CELLS = 5
export const SMOOTHING_PASSES = 4

/**
 * Impact cavity after Ward & Asphaug (2000, Icarus 145, 64-78):
 * eta(r) = -D_c (1 - r^2 / R_c^2) for r <= R_D = sqrt(2) R_c, else 0.
 * The part R_c < r <= R_D is the raised rim (height D_c at R_D); with R_D = sqrt(2) R_c the
 * profile integrates to zero, so the cavity volume is pushed into the rim.
 * Discrete treatment: eta is clamped to the seafloor (eta >= -h), and the rim is rescaled so
 * the summed volume over wet cells is exactly zero (rim cells on land are lost).
 * A cavity narrower than minRadiusCells cells is widened to that radius with
 * D_c' = D_c (R_c / R_c')^2 and rescaled to the true cavity volume pi D_c R_c^2 / 2.
 * The profile then gets smoothingPasses volume-conserving 1-2-1 passes: the sharp rim edge and an
 * unresolved cavity otherwise seed 2-cell modes the C-grid cannot carry away (see noise.test.ts).
 */
export function cavityInitialEta(
  grid: GeoGrid,
  source: TsunamiSource,
  wet: Uint8Array,
  minRadiusCells = MIN_RADIUS_CELLS,
  smoothingPasses = SMOOTHING_PASSES,
): Float64Array {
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
  const j0 = Math.max(0, Math.floor((grid.northDeg - (source.center.latDeg + reachDeg)) / dLatDeg) - smoothingPasses)
  const j1 = Math.min(
    height - 1,
    Math.ceil((grid.northDeg - (source.center.latDeg - reachDeg)) / dLatDeg) + smoothingPasses,
  )
  for (let j = j0; j <= j1; j++) {
    const lat = rowLatDeg(grid, j)
    for (let i = 0; i < width; i++) {
      const k = j * width + i
      if (!wet[k]) continue
      const r = greatCircleDistanceM(source.center, { latDeg: lat, lonDeg: grid.westDeg + (i + 0.5) * dLonDeg })
      if (r <= rD) eta[k] = Math.max(-dC * (1 - (r * r) / (rC * rC)), grid.data[k]!)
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
 * Volume-conserving 1-2-1 (Shapiro) filter over wet cells, rows jA..jB: each pass zeroes the
 * 2-cell mode, which the C-grid cannot propagate (zero group velocity) and would leave behind.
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
  const area = new Float64Array(grid.height)
  for (let j = jA; j <= jB; j++) area[j] = cellAreaM2(grid, j)
  const delta = new Float64Array(eta.length)
  for (let p = 0; p < passes; p++) {
    for (let dir = 0; dir < 2; dir++) {
      delta.fill(0, jA * w, (jB + 1) * w)
      for (let j = jA; j <= jB; j++) {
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
          const flux = 0.25 * (eta[kn]! - eta[k]!) * Math.min(area[j]!, aN)
          delta[k] = delta[k]! + flux / area[j]!
          delta[kn] = delta[kn]! - flux / aN
        }
      }
      for (let k = jA * w; k < (jB + 1) * w; k++) eta[k] = eta[k]! + delta[k]!
    }
  }
}
