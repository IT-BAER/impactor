import type { GeoPoint } from '../../contracts/common'
import type { FloodResult, GeoGrid } from '../../contracts/ocean'
import { EARTH_RADIUS_M, GRAVITY_M_S2 } from '../constants'
import { greatCircleDistanceM, isPeriodic } from '../grid'
import { breakingDepthM, deepWaterWavelengthM, impactRunupM, iribarren, shoalingCoefficient } from './breaking'
import { FloodSolver, OPEN_EAST, OPEN_NORTH, OPEN_SOUTH, OPEN_WEST } from './solver'

const DEG = Math.PI / 180
/** Manning n for open sea and shelf (Imamura et al. 2006, TUNAMI-N2 manual). */
export const MANNING_SEA = 0.025
/** Manning n for land, low-density residential (Kotani, Imamura & Shuto 1998, Proc. Coastal Eng. JSCE 45: 356-360). */
export const MANNING_LAND = 0.04
/** Land counts as flooded where the max depth exceeds this (m); thinner films are below the model's skill. */
export const FLOODED_MIN_DEPTH_M = 0.1
/** Cells this deep seed the sea besides the wet boundary ring (m); deeper than any coastal lagoon in the band. */
const SEA_SEED_DEPTH_M = 20
/** Boundary cells take inverse-distance weights over this many nearest probes. */
const PROBE_NEIGHBOURS = 3
/** Runs per box at most when the run-up is capped, and the accepted run-up error against the cap. */
const MAX_PASSES = 3
const RUNUP_TOLERANCE = 0.1
/** The outer shelf slope is measured on the global grid over the box bounds widened by this on each side (deg). */
const OUTER_MARGIN_DEG = 2
/** A shelf narrower than this many global-grid cells is not resolved there (numerical choice): no outer slope. */
const OUTER_MIN_CELLS = 3

/** Global sea surface at probe points: etaM[step * probes.length + p] at timesS[step] (ascending). */
export interface FloodForcing {
  probes: GeoPoint[]
  timesS: Float64Array
  etaM: Float32Array
  /** Global depth-mean velocity east / north at the probes (m/s), same layout as etaM; replaces waveDirection when set. */
  uEastMS?: Float32Array
  uNorthMS?: Float32Array
}

/** Impact wave reaching the box: period (s) and deep-water height H0, crest to trough (m). */
export interface FloodWave {
  periodS: number
  deepHeightM: number
  /** Shelf slope around the box on the global grid (outerShelfSlope); the cap uses the smaller of it and the box slope. */
  outerSlope?: number
}

/** Breaking-limited run-up of a box (breaking.ts) and its inputs; capM is Infinity when the slope is unknown. */
export interface RunupCap {
  l0M: number
  breakingDepthM: number
  boxSlope: number
  slope: number
  xi: number
  capM: number
}

/** Run-up of one pass: max over flooded land, 95th percentile and median over inundation-limit cells (runupStats). */
export interface FloodPass {
  scale: number
  maxM: number
  p95M: number
  medianM: number
}

export interface FloodRunReport {
  cap: RunupCap | null
  passes: FloodPass[]
}

export interface FloodRunInput {
  id: string
  /** Fine elevation grid (negative = below sea level). */
  elevation: GeoGrid
  forcing: FloodForcing
  /** Simulated window in global simulation time (s). */
  startS: number
  endS: number
  /** People per cell of the elevation grid (same layout); the result then counts people in flooded cells. */
  people?: Float32Array
  /** With the impact wave, the forcing is scaled so that the run-up stays within the breaking law (breaking.ts). */
  wave?: FloodWave
}

interface Metric {
  dxM: Float64Array
  dyM: number
  faceWidthM: Float64Array
}

function metric(g: GeoGrid): Metric {
  const { width: w, height: h } = g
  const dLon = ((g.eastDeg - g.westDeg) / w) * DEG
  const dxM = new Float64Array(h)
  const faceWidthM = new Float64Array(h + 1)
  for (let j = 0; j <= h; j++) {
    faceWidthM[j] = EARTH_RADIUS_M * Math.cos((g.northDeg - (j * (g.northDeg - g.southDeg)) / h) * DEG) * dLon
    if (j < h) dxM[j] = EARTH_RADIUS_M * Math.cos((g.northDeg - ((j + 0.5) * (g.northDeg - g.southDeg)) / h) * DEG) * dLon
  }
  return { dxM, dyM: EARTH_RADIUS_M * ((g.northDeg - g.southDeg) / h) * DEG, faceWidthM }
}

/**
 * Mean slope from the shoreline down to depthM: depthM over the mean width of the sea band no deeper than depthM (its
 * area over the sea-land shoreline length). Infinity when there is no such band or no shoreline.
 */
export function shelfSlope(g: GeoGrid, sea: Uint8Array, depthM: number): number {
  const { width: w, height: h, data } = g
  const { dxM, dyM, faceWidthM } = metric(g)
  let area = 0
  let shore = 0
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const k = j * w + i
      if (!sea[k]) continue
      if (-data[k]! <= depthM) area += dxM[j]! * dyM
      if (i > 0 && !sea[k - 1]) shore += dyM
      if (i < w - 1 && !sea[k + 1]) shore += dyM
      if (j > 0 && !sea[k - w]) shore += faceWidthM[j]!
      if (j < h - 1 && !sea[k + w]) shore += faceWidthM[j + 1]!
    }
  }
  return area > 0 && shore > 0 ? depthM / (area / shore) : Number.POSITIVE_INFINITY
}

/**
 * shelfSlope on the global grid cropped to the box bounds widened by OUTER_MARGIN_DEG, so a shelf that continues past
 * the box edge counts in full. The crop is clamped to the grid; on a periodic grid it wraps around the seam.
 * Infinity when the mean shelf width is below OUTER_MIN_CELLS cells of the global grid.
 */
export function outerShelfSlope(grid: GeoGrid, bounds: { westDeg: number; southDeg: number; eastDeg: number; northDeg: number }, depthM: number): number {
  const dLon = (grid.eastDeg - grid.westDeg) / grid.width
  const dLat = (grid.northDeg - grid.southDeg) / grid.height
  const periodic = isPeriodic(grid)
  let west = bounds.westDeg - grid.westDeg
  if (periodic) west = ((west % 360) + 360) % 360
  const span = bounds.eastDeg - bounds.westDeg
  const clamp = (v: number, n: number) => Math.min(n, Math.max(0, v))
  let i0 = Math.floor((west - OUTER_MARGIN_DEG) / dLon + 1e-9)
  let i1 = Math.ceil((west + span + OUTER_MARGIN_DEG) / dLon - 1e-9)
  if (periodic) i1 = Math.min(i1, i0 + grid.width)
  else {
    i0 = clamp(i0, grid.width)
    i1 = clamp(i1, grid.width)
  }
  const j0 = clamp(Math.floor((grid.northDeg - bounds.northDeg - OUTER_MARGIN_DEG) / dLat + 1e-9), grid.height)
  const j1 = clamp(Math.ceil((grid.northDeg - bounds.southDeg + OUTER_MARGIN_DEG) / dLat - 1e-9), grid.height)
  const w = i1 - i0
  const h = j1 - j0
  if (w < 1 || h < 1) return Number.POSITIVE_INFINITY
  const data = new Float32Array(w * h)
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) data[j * w + i] = grid.data[(j0 + j) * grid.width + ((((i0 + i) % grid.width) + grid.width) % grid.width)]!
  const crop: GeoGrid = { width: w, height: h, westDeg: grid.westDeg + i0 * dLon, eastDeg: grid.westDeg + i1 * dLon, northDeg: grid.northDeg - j0 * dLat, southDeg: grid.northDeg - j1 * dLat, data }
  const slope = shelfSlope(crop, seaMask(crop), depthM)
  const cellM = EARTH_RADIUS_M * DEG * Math.max(dLat, dLon * Math.cos(0.5 * (crop.northDeg + crop.southDeg) * DEG))
  return depthM / slope >= OUTER_MIN_CELLS * cellM ? slope : Number.POSITIVE_INFINITY
}

/** Run-up cap of the impact wave on this box: impactRunupM on the smaller of the box and the outer shelf slope. */
export function runupCap(g: GeoGrid, sea: Uint8Array, wave: FloodWave): RunupCap {
  const l0M = deepWaterWavelengthM(wave.periodS)
  const depthM = breakingDepthM(wave.deepHeightM, l0M)
  const boxSlope = shelfSlope(g, sea, depthM)
  const slope = Math.min(boxSlope, wave.outerSlope ?? Number.POSITIVE_INFINITY)
  const known = Number.isFinite(slope)
  return {
    l0M,
    breakingDepthM: depthM,
    boxSlope,
    slope,
    xi: known ? iribarren(slope, wave.deepHeightM, l0M) : Number.POSITIVE_INFINITY,
    capM: known ? impactRunupM(wave.deepHeightM, l0M, slope) : Number.POSITIVE_INFINITY,
  }
}

/**
 * Height of the wave that holds the largest value of a series: that crest minus the deeper of its two neighbouring
 * troughs, with zero crossings as the bounds of the wave. A crest with no trough beside it counts alone; 0 without a crest.
 */
function crestToTrough(n: number, at: (s: number) => number): number {
  let c = 0
  for (let s = 1; s < n; s++) if (at(s) > at(c)) c = s
  const crest = n ? at(c) : 0
  if (!(crest > 0)) return 0
  const trough = (step: 1 | -1) => {
    let s = c
    while (s >= 0 && s < n && at(s) > 0) s += step
    let lo = 0
    for (; s >= 0 && s < n && at(s) <= 0; s += step) lo = Math.min(lo, at(s))
    return lo
  }
  return crest - Math.min(trough(1), trough(-1))
}

/**
 * Deep-water height H0 (crest to trough) of the recorded wave: the largest probe wave height (crestToTrough), linearly
 * de-shoaled at the probe's still depth and times the probe's `spreading` factor (spreadingToCoast; 1 without).
 * totalM uses eta; incidentM the wave travelling along dir only, eta_in = (eta + sqrt(h/g) u.d)/2 (linear long-wave
 * characteristic; Flather 1976, Blayo & Debreu 2005), so a coast-reflected part does not count.
 * incidentM = totalM without recorded velocity or direction; probes without a positive finite depth are skipped.
 */
export function incidentWaveHeight(forcing: FloodForcing, depthM: ArrayLike<number>, periodS: number, dir: { east: number; north: number } | null, spreading?: ArrayLike<number>): { totalM: number; incidentM: number } {
  const { probes, timesS, etaM, uEastMS: uE, uNorthMS: uN } = forcing
  const p = probes.length
  const n = timesS.length
  const split = !!(dir && uE && uN)
  let total = 0
  let incident = 0
  for (let q = 0; q < p; q++) {
    const h = depthM[q]!
    if (!(h > 0 && Number.isFinite(h))) continue
    const scale = (spreading?.[q] ?? 1) / shoalingCoefficient(h, periodS)
    const r = Math.sqrt(h / GRAVITY_M_S2)
    const height = crestToTrough(n, (s) => etaM[s * p + q]!)
    total = Math.max(total, height * scale)
    incident = Math.max(incident, (split ? crestToTrough(n, (s) => 0.5 * (etaM[s * p + q]! + r * (uE![s * p + q]! * dir!.east + uN![s * p + q]! * dir!.north))) : height) * scale)
  }
  return { totalM: total, incidentM: incident }
}

/**
 * Geometric decay of the wave from each probe to the coast of the box, min(1, r_probe / r_coast): the amplitude falls
 * as 1 / r from the impact (Collins & Melosh 2013 errata Eq. 12). r_coast is the distance from the impact to the nearest
 * land cell of the global grid inside the box bounds; all 1 when the grid has no land there.
 */
export function spreadingToCoast(grid: GeoGrid, bounds: { westDeg: number; southDeg: number; eastDeg: number; northDeg: number }, center: GeoPoint, probes: readonly GeoPoint[]): number[] {
  const dLon = (grid.eastDeg - grid.westDeg) / grid.width
  const dLat = (grid.northDeg - grid.southDeg) / grid.height
  const span = bounds.eastDeg - bounds.westDeg
  let coastM = Number.POSITIVE_INFINITY
  for (let j = 0; j < grid.height; j++) {
    const latDeg = grid.northDeg - (j + 0.5) * dLat
    if (latDeg < bounds.southDeg || latDeg > bounds.northDeg) continue
    for (let i = 0; i < grid.width; i++) {
      if (grid.data[j * grid.width + i]! < 0) continue
      const lonDeg = grid.westDeg + (i + 0.5) * dLon
      if ((((lonDeg - bounds.westDeg) % 360) + 360) % 360 > span) continue
      coastM = Math.min(coastM, greatCircleDistanceM(center, { latDeg, lonDeg }))
    }
  }
  return probes.map((q) => (Number.isFinite(coastM) && coastM > 0 ? Math.min(1, greatCircleDistanceM(center, q) / coastM) : 1))
}

/**
 * Run-up statistics of the max water surface (bed + max depth) on initially dry cells flooded deeper than
 * FLOODED_MIN_DEPTH_M: the max over all of them; nearest-rank 95th percentile and median over inundation-limit cells
 * (those with a dry land 4-neighbour). All 0 when nothing is flooded.
 */
export function runupStats(maxDepth: ArrayLike<number>, bedM: ArrayLike<number>, sea: Uint8Array, w: number, h: number): { maxM: number; p95M: number; medianM: number } {
  const wet = (k: number) => !sea[k] && maxDepth[k]! > FLOODED_MIN_DEPTH_M
  let maxM = 0
  const limit: number[] = []
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const k = j * w + i
      if (!wet(k)) continue
      const r = bedM[k]! + maxDepth[k]!
      maxM = Math.max(maxM, r)
      const dryLand = (n: number) => !sea[n] && !wet(n)
      if ((i > 0 && dryLand(k - 1)) || (i < w - 1 && dryLand(k + 1)) || (j > 0 && dryLand(k - w)) || (j < h - 1 && dryLand(k + w))) limit.push(r)
    }
  }
  if (!limit.length) return { maxM, p95M: 0, medianM: 0 }
  limit.sort((a, b) => a - b)
  const rank = (f: number) => limit[Math.max(0, Math.ceil(f * limit.length) - 1)]!
  return { maxM, p95M: rank(0.95), medianM: rank(0.5) }
}

/** Sea = below sea level and 4-connected to the wet boundary ring or to water deeper than SEA_SEED_DEPTH_M. */
export function seaMask(g: GeoGrid): Uint8Array {
  const { width: w, height: h, data } = g
  const sea = new Uint8Array(w * h)
  const stack: number[] = []
  for (let k = 0; k < w * h; k++) {
    const i = k % w
    const j = (k - i) / w
    const ring = i === 0 || j === 0 || i === w - 1 || j === h - 1
    if (data[k]! < 0 && (ring || data[k]! <= -SEA_SEED_DEPTH_M)) {
      sea[k] = 1
      stack.push(k)
    }
  }
  while (stack.length) {
    const k = stack.pop()!
    const i = k % w
    for (const nb of [i > 0 ? k - 1 : -1, i < w - 1 ? k + 1 : -1, k - w, k + w]) {
      if (nb < 0 || nb >= w * h || sea[nb] || !(data[nb]! < 0)) continue
      sea[nb] = 1
      stack.push(nb)
    }
  }
  return sea
}

/** Max water surface elevation (m) per cell: bed + max depth where flooded, 0 on dry cells. */
export function floodSurfaceM(bedM: ArrayLike<number>, depthM: ArrayLike<number>): Float32Array {
  if (bedM.length !== depthM.length) throw new RangeError('bed and depth grids differ in size')
  const s = new Float32Array(depthM.length)
  for (let k = 0; k < s.length; k++) if (depthM[k]! > 0) s[k] = bedM[k]! + depthM[k]!
  return s
}

/**
 * Travel direction of the leading wave over the probes: unit vector along the gradient of a least-squares plane
 * fitted to the probe arrival times (first |eta| above 10 % of the peak). Null when fewer than 3 probes arrive or they
 * do not span a plane.
 */
export function waveDirection(forcing: FloodForcing): { east: number; north: number } | null {
  const { probes, timesS, etaM } = forcing
  const p = probes.length
  let peak = 0
  for (let k = 0; k < etaM.length; k++) peak = Math.max(peak, Math.abs(etaM[k]!))
  if (!(peak > 0)) return null
  const lat0 = probes.reduce((s, q) => s + q.latDeg, 0) / p
  const lon0 = probes.reduce((s, q) => s + q.lonDeg, 0) / p
  const cos0 = Math.cos(lat0 * DEG)
  // Normal equations of t = a + b x + c y.
  let n = 0, sx = 0, sy = 0, sxx = 0, sxy = 0, syy = 0, st = 0, sxt = 0, syt = 0
  for (let q = 0; q < p; q++) {
    let t = NaN
    for (let s = 0; s < timesS.length; s++) {
      if (Math.abs(etaM[s * p + q]!) > 0.1 * peak) {
        t = timesS[s]!
        break
      }
    }
    if (Number.isNaN(t)) continue
    const x = (probes[q]!.lonDeg - lon0) * cos0 * DEG * EARTH_RADIUS_M
    const y = (probes[q]!.latDeg - lat0) * DEG * EARTH_RADIUS_M
    n++
    sx += x
    sy += y
    sxx += x * x
    sxy += x * y
    syy += y * y
    st += t
    sxt += x * t
    syt += y * t
  }
  if (n < 3) return null
  // Centre the sums, then solve the 2 x 2 system for the slowness (b, c).
  const cxx = sxx - (sx * sx) / n
  const cxy = sxy - (sx * sy) / n
  const cyy = syy - (sy * sy) / n
  const cxt = sxt - (sx * st) / n
  const cyt = syt - (sy * st) / n
  const det = cxx * cyy - cxy * cxy
  if (!(det > 1e-9 * (cxx + cyy) ** 2)) return null
  const b = (cxt * cyy - cyt * cxy) / det
  const c = (cyt * cxx - cxt * cxy) / det
  const len = Math.hypot(b, c)
  return len > 0 ? { east: b / len, north: c / len } : null
}

/** onReport receives the run-up cap and the run-up of every pass once the run is done. */
export function runFlood(input: FloodRunInput, onProgress?: (fraction: number) => void, onReport?: (report: FloodRunReport) => void): FloodResult {
  const g = input.elevation
  const { width: w, height: h } = g
  const { probes, timesS, etaM, uEastMS, uNorthMS } = input.forcing
  const p = probes.length
  if (p === 0 || timesS.length === 0 || etaM.length !== p * timesS.length) throw new RangeError('flood forcing is empty or malformed')
  const uE = uEastMS ?? null
  const uN = uNorthMS ?? null
  if ((uE || uN) && !(uE && uN && uE.length === etaM.length && uN.length === etaM.length)) {
    throw new RangeError('flood forcing velocity differs from eta in size')
  }
  if (!(input.endS > input.startS)) throw new RangeError('flood window must have endS > startS')
  if (input.people && input.people.length !== w * h) throw new RangeError('flood people grid differs from the elevation grid')
  const latC = (j: number) => (g.northDeg - (j + 0.5) * (g.northDeg - g.southDeg) / h) * DEG
  const { dxM, dyM, faceWidthM } = metric(g)
  const sea = seaMask(g)
  const bedM = new Float64Array(w * h)
  const depthM = new Float64Array(w * h)
  const manningN = new Float64Array(w * h)
  for (let k = 0; k < w * h; k++) {
    const z = g.data[k]!
    if (!Number.isFinite(z)) throw new RangeError('flood elevation is not finite')
    bedM[k] = z
    depthM[k] = sea[k] ? -z : 0
    manningN[k] = sea[k] ? MANNING_SEA : MANNING_LAND
  }

  // Domain-edge faces of wet ring cells are open; their external level is the global sea level, inverse-distance
  // weighted over the nearest probes (a corner cell has two faces).
  // The external velocity is the recorded global one, else that of the leading wave's direction (normal if unknown).
  const dir = uE && uN ? null : waveDirection(input.forcing)
  const forced: number[] = []
  const sides: number[] = []
  const cosIn: number[] = []
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const k = j * w + i
      if (!sea[k]) continue
      const edges = [
        [i === 0, OPEN_WEST, dir ? dir.east : 1],
        [i === w - 1, OPEN_EAST, dir ? -dir.east : 1],
        [j === 0, OPEN_NORTH, dir ? -dir.north : 1],
        [j === h - 1, OPEN_SOUTH, dir ? dir.north : 1],
      ] as const
      for (const [edge, side, cos] of edges) {
        if (!edge) continue
        forced.push(k)
        sides.push(side)
        cosIn.push(cos)
      }
    }
  }
  const nb = Math.min(PROBE_NEIGHBOURS, p)
  const idx = new Int32Array(forced.length * nb)
  const wgt = new Float64Array(forced.length * nb)
  forced.forEach((k, c) => {
    const i = k % w
    const j = (k - i) / w
    const lat = latC(j) / DEG
    const lon = g.westDeg + ((i + 0.5) * (g.eastDeg - g.westDeg)) / w
    const cos = Math.cos(lat * DEG)
    const d2 = probes.map((q, n) => [((q.lonDeg - lon) * cos) ** 2 + (q.latDeg - lat) ** 2, n] as const).sort((a, b) => a[0] - b[0])
    let sum = 0
    for (let e = 0; e < nb; e++) {
      const wv = 1 / Math.max(d2[e]![0], 1e-12)
      idx[c * nb + e] = d2[e]![1]
      wgt[c * nb + e] = wv
      sum += wv
    }
    for (let e = 0; e < nb; e++) wgt[c * nb + e]! /= sum
  })
  // Inward normal of each open face as (east, north).
  const inEast = Float64Array.from(sides, (sd) => (sd === OPEN_WEST ? 1 : sd === OPEN_EAST ? -1 : 0))
  const inNorth = Float64Array.from(sides, (sd) => (sd === OPEN_SOUTH ? 1 : sd === OPEN_NORTH ? -1 : 0))

  /** Runs the window with the external level and velocity times scale. */
  const simulate = (scale: number, progress: (fraction: number) => void) => {
    const solver = new FloodSolver({ width: w, height: h, bedM, depthM, dxM, dyM, faceWidthM, manningN })
    const atEta = new Float64Array(p)
    const atU = new Float64Array(p)
    const atV = new Float64Array(p)
    let cursor = 0
    let at = Number.NaN
    let peakForcingM = 0
    // Probe values at global time t, linear in time; before the first record the sea is at rest.
    const prepare = (t: number) => {
      if (t === at) return
      at = t
      const last = timesS.length - 1
      while (cursor < last && timesS[cursor + 1]! <= t) cursor++
      const next = Math.min(cursor + 1, last)
      const span = timesS[next]! - timesS[cursor]!
      const f = span > 0 ? Math.min(1, Math.max(0, (t - timesS[cursor]!) / span)) : 0
      const s0 = t < timesS[0]! ? 0 : scale * (1 - f)
      const s1 = t < timesS[0]! ? 0 : scale * f
      for (let q = 0; q < p; q++) {
        const a = cursor * p + q
        const b = next * p + q
        atEta[q] = etaM[a]! * s0 + etaM[b]! * s1
        if (uE && uN) {
          atU[q] = uE[a]! * s0 + uE[b]! * s1
          atV[q] = uN[a]! * s0 + uN[b]! * s1
        }
      }
    }
    const level = (tS: number, out: Float64Array) => {
      prepare(input.startS + tS)
      for (let c = 0; c < out.length; c++) {
        let v = 0
        for (let e = 0; e < nb; e++) v += wgt[c * nb + e]! * atEta[idx[c * nb + e]!]!
        out[c] = v
        if (v > peakForcingM) peakForcingM = v
      }
    }
    const velocity = (tS: number, out: Float64Array) => {
      prepare(input.startS + tS)
      for (let c = 0; c < out.length; c++) {
        let u = 0
        let v = 0
        for (let e = 0; e < nb; e++) {
          u += wgt[c * nb + e]! * atU[idx[c * nb + e]!]!
          v += wgt[c * nb + e]! * atV[idx[c * nb + e]!]!
        }
        out[c] = u * inEast[c]! + v * inNorth[c]!
      }
    }
    solver.setOpenBoundary(Int32Array.from(forced), Int8Array.from(sides), level, Float64Array.from(cosIn), uE && uN ? velocity : undefined)
    const steps = Math.ceil((input.endS - input.startS) / solver.dtS)
    const chunk = Math.max(1, Math.floor(steps / 100))
    for (let s = 0; s < steps; s += chunk) {
      solver.advance(Math.min(chunk, steps - s))
      progress(Math.min(1, (s + chunk) / steps))
    }
    return { solver, peakForcingM }
  }

  // Breaking-limited run-up of the impact wave: above it the forcing is scaled down and rerun, R ~ scale^b with b from
  // the last two runs (first guess 5/4, Synolakis 1987), until the max run-up is within RUNUP_TOLERANCE of the cap.
  const cap = input.wave ? runupCap(g, sea, input.wave) : null
  const capM = cap ? cap.capM : Number.POSITIVE_INFINITY
  const passes = Number.isFinite(capM) ? MAX_PASSES : 1
  const share = (pass: number) => (f: number) => onProgress?.((pass + f) / passes)
  const log: FloodPass[] = []
  const measure = (scale: number) => {
    const st = runupStats(run.solver.maxDepth, bedM, sea, w, h)
    log.push({ scale, ...st })
    return st.maxM
  }
  let run = simulate(1, share(0))
  let scale = 1
  let runupM = measure(scale)
  let high: { scale: number; runupM: number } | null = null
  const near = (r: number) => Math.abs(Math.log(r / capM)) <= Math.log(1 + RUNUP_TOLERANCE)
  for (let pass = 1; pass < passes && !near(runupM) && (pass > 1 || runupM > capM); pass++) {
    let next: number
    if (runupM > 0) {
      const b = high && high.scale !== scale ? Math.log(high.runupM / runupM) / Math.log(high.scale / scale) : 1.25
      next = scale * (capM / runupM) ** (1 / Math.min(4, Math.max(1, b)))
    } else {
      // Nothing flooded: back off halfway (geometric) towards the last run above the cap.
      next = Math.sqrt(scale * high!.scale)
    }
    if (runupM > capM) high = { scale, runupM }
    scale = next
    run = simulate(scale, share(pass))
    runupM = measure(scale)
  }
  onProgress?.(1)
  onReport?.({ cap, passes: log })
  const { solver, peakForcingM } = run

  const depth = new Float32Array(w * h)
  let floodedAreaM2 = 0
  let maxDepthM = 0
  let floodedPeople = 0
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const k = j * w + i
      const d = solver.maxDepth[k]!
      if (sea[k] || !(d > FLOODED_MIN_DEPTH_M)) continue
      depth[k] = d
      floodedAreaM2 += solver.cellAreaM2(j)
      if (input.people) floodedPeople += input.people[k]!
      maxDepthM = Math.max(maxDepthM, d)
    }
  }
  return {
    id: input.id,
    depth: { width: w, height: h, westDeg: g.westDeg, southDeg: g.southDeg, eastDeg: g.eastDeg, northDeg: g.northDeg, data: depth },
    floodedAreaM2,
    maxDepthM,
    peakForcingM,
    ...(input.people ? { floodedPeople } : {}),
    confidence: 'low',
  }
}
