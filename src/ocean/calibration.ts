import type { TsunamiSource } from '../contracts/impact'
import type { GeoGrid } from '../contracts/ocean'
import { rimWaveAmplitude, tsunamiArrivalS } from '../physics/water'
import { GRAVITY_M_S2 } from './constants'
import { createCpuWaveSolverFactory } from './cpu/solver'
import { farthestM, maxCrest, solverReference, type GridShape } from './dispersion'
import { greatCircleDistanceM } from './grid'

const TABLE_POINTS = 16
const M_PER_DEG = 111_195

/**
 * Scale from the long-wave solver's crest to the rim-wave law the results panel uses (Collins & Melosh 2013 errata
 * Eqs. 11-12: A = min(D_tc / 14.1, H) (3 D_tc / 4) / r). The collapse wave (Eqs. 13-15) never exceeds the rim wave
 * (calibration.test.ts), so the larger of the two is the rim wave. Serializable, for the worker.
 */
export interface CalibrationTable {
  rM: number[]
  factor: number[]
  /** Errata Eq. 16 wavelength 2 D_tc, as in tsunamiArrivalS. */
  wavelengthM: number
  /** Wavelength over the Eq. 16 phase speed (s). */
  periodS: number
  /** Measured solver crest over the linear-theory reference at calibrationRM. */
  solverOverReference: number
  calibrationRM: number
}

/** Mean of maxEta over wet cells whose centre lies within halfWidthM of distance r from the centre (all azimuths). */
export function ringMeanCrest(maxEta: ArrayLike<number>, grid: GeoGrid, center: { latDeg: number; lonDeg: number }, rM: number, halfWidthM: number): number {
  const dLon = (grid.eastDeg - grid.westDeg) / grid.width
  const dLat = (grid.northDeg - grid.southDeg) / grid.height
  let sum = 0
  let n = 0
  for (let j = 0; j < grid.height; j++) {
    const latDeg = grid.northDeg - (j + 0.5) * dLat
    for (let i = 0; i < grid.width; i++) {
      const k = j * grid.width + i
      if (!(grid.data[k]! < 0)) continue
      const d = greatCircleDistanceM(center, { latDeg, lonDeg: grid.westDeg + (i + 0.5) * dLon })
      if (Math.abs(d - rM) > halfWidthM) continue
      sum += maxEta[k]!
      n++
    }
  }
  return n ? sum / n : Number.NaN
}

/**
 * Azimuth-mean crest of the CPU solver (same scheme as the GPU) at distance r on a flat ocean of the impact depth, with
 * the cell size of `grid` and the same source. Linear, no friction or Coriolis.
 */
export function solverRingCrest(source: TsunamiSource, grid: GridShape, rM: number, outerM: number): number {
  const cellLon = (grid.eastDeg - grid.westDeg) / grid.width
  const cellLat = (grid.northDeg - grid.southDeg) / grid.height
  const lat0 = source.center.latDeg
  const halfLat = Math.ceil(outerM / M_PER_DEG / cellLat) + 2
  const cosLat = Math.max(0.1, Math.cos(((Math.abs(lat0) + (halfLat * cellLat)) * Math.PI) / 180))
  const halfLon = Math.ceil(outerM / (M_PER_DEG * cosLat) / cellLon) + 2
  const southDeg = Math.max(-85, lat0 - halfLat * cellLat)
  const northDeg = Math.min(85, lat0 + halfLat * cellLat)
  const height = Math.round((northDeg - southDeg) / cellLat)
  const width = 2 * halfLon
  const westDeg = source.center.lonDeg - halfLon * cellLon
  const flat: GeoGrid = { width, height, westDeg, eastDeg: westDeg + width * cellLon, southDeg, northDeg: southDeg + height * cellLat, data: new Float32Array(width * height).fill(-source.waterDepthM) }
  const sim = createCpuWaveSolverFactory({ nonlinear: false, coriolis: false }).create(flat, source, { arrivalThresholdM: 0.1, manningN: 0 })
  sim.advanceTo(outerM / Math.sqrt(GRAVITY_M_S2 * source.waterDepthM))
  const crest = ringMeanCrest(sim.readMaxEta(), flat, source.center, rM, 0.5 * cellLat * M_PER_DEG)
  sim.dispose()
  return crest
}

/**
 * factor(r) = law(r) / solver crest(r). The solver crest is the linear-theory crest of the solver's own initial condition
 * (dispersion.ts solverReference) times one constant: the measured CPU solver ring crest over that reference at 8 solver
 * cavity radii. The constant carries what the isotropic grid model misses (anisotropic filtering, grid dispersion).
 */
export function calibrationTable(source: TsunamiSource, grid: GridShape): CalibrationTable {
  const h = source.waterDepthM
  const dTc = 2 * source.cavityRadiusM
  const ref = solverReference(source, grid)
  const rW = ref.cavity.radiusM
  const rCal = 8 * rW
  const solverOverReference = solverRingCrest(source, grid, rCal, rCal + 2 * Math.SQRT2 * rW * 1.5) / maxCrest(rCal, ref.cavity, h, ref.options).etaM
  const r0 = Math.max(2 * Math.SQRT2 * rW, 0.75 * dTc * 1.01)
  const r1 = Math.max(2 * r0, farthestM(source, grid))
  const rM: number[] = []
  const factor: number[] = []
  for (let i = 0; i < TABLE_POINTS; i++) {
    const r = r0 * (r1 / r0) ** (i / (TABLE_POINTS - 1))
    const crest = solverOverReference * maxCrest(r, ref.cavity, h, ref.options).etaM
    rM.push(r)
    factor.push(crest > 0 ? rimWaveAmplitude(dTc, h, r)! / crest : 1)
  }
  const wavelengthM = 2 * dTc
  const c = 1e6 / tsunamiArrivalS(dTc, h, 1e6)
  return { rM, factor, wavelengthM, periodS: wavelengthM / c, solverOverReference, calibrationRM: rCal }
}

/** Log-log interpolation in r; the end values hold outside the table (near field and beyond the grid). */
export function factorAt(t: CalibrationTable, rM: number): number {
  const n = t.rM.length
  if (!(rM > t.rM[0]!)) return t.factor[0]!
  if (rM >= t.rM[n - 1]!) return t.factor[n - 1]!
  let i = 0
  while (i < n - 2 && rM > t.rM[i + 1]!) i++
  const f = Math.log(rM / t.rM[i]!) / Math.log(t.rM[i + 1]! / t.rM[i]!)
  return Math.exp(Math.log(t.factor[i]!) + f * (Math.log(t.factor[i + 1]!) - Math.log(t.factor[i]!)))
}

/** factorAt for every cell centre of the grid (row 0 = north), for the GPU display pass. */
export function cellScale(t: CalibrationTable, source: TsunamiSource, grid: GridShape): Float32Array {
  const { width: w, height: h } = grid
  const dLon = (grid.eastDeg - grid.westDeg) / w
  const dLat = (grid.northDeg - grid.southDeg) / h
  const out = new Float32Array(w * h)
  for (let j = 0; j < h; j++) {
    const latDeg = grid.northDeg - (j + 0.5) * dLat
    for (let i = 0; i < w; i++) out[j * w + i] = factorAt(t, greatCircleDistanceM(source.center, { latDeg, lonDeg: grid.westDeg + (i + 0.5) * dLon }))
  }
  return out
}
