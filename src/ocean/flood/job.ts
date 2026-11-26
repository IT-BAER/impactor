import type { GeoPoint } from '../../contracts/common'
import type { FloodResult, GeoGrid } from '../../contracts/ocean'
import { EARTH_RADIUS_M } from '../constants'
import { FloodSolver } from './solver'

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

/** Global sea surface at probe points: etaM[step * probes.length + p] at timesS[step] (ascending). */
export interface FloodForcing {
  probes: GeoPoint[]
  timesS: Float64Array
  etaM: Float32Array
}

export interface FloodRunInput {
  id: string
  /** Fine elevation grid (negative = below sea level). */
  elevation: GeoGrid
  forcing: FloodForcing
  /** Simulated window in global simulation time (s). */
  startS: number
  endS: number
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

export function runFlood(input: FloodRunInput, onProgress?: (fraction: number) => void): FloodResult {
  const g = input.elevation
  const { width: w, height: h } = g
  const { probes, timesS, etaM } = input.forcing
  const p = probes.length
  if (p === 0 || timesS.length === 0 || etaM.length !== p * timesS.length) throw new RangeError('flood forcing is empty or malformed')
  if (!(input.endS > input.startS)) throw new RangeError('flood window must have endS > startS')
  const dLon = ((g.eastDeg - g.westDeg) / w) * DEG
  const dLat = ((g.northDeg - g.southDeg) / h) * DEG
  const latC = (j: number) => (g.northDeg - (j + 0.5) * (g.northDeg - g.southDeg) / h) * DEG
  const dxM = new Float64Array(h)
  const faceWidthM = new Float64Array(h + 1)
  for (let j = 0; j <= h; j++) {
    faceWidthM[j] = EARTH_RADIUS_M * Math.cos((g.northDeg - (j * (g.northDeg - g.southDeg)) / h) * DEG) * dLon
    if (j < h) dxM[j] = EARTH_RADIUS_M * Math.cos(latC(j)) * dLon
  }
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
  const solver = new FloodSolver({ width: w, height: h, bedM, depthM, dxM, dyM: EARTH_RADIUS_M * dLat, faceWidthM, manningN })

  // Wet ring cells take the global sea level, inverse-distance weighted over the nearest probes.
  const forced: number[] = []
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) if ((i === 0 || j === 0 || i === w - 1 || j === h - 1) && sea[j * w + i]) forced.push(j * w + i)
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
  const atTime = new Float64Array(p)
  let cursor = 0
  let peakForcingM = 0
  solver.setForcing(Int32Array.from(forced), (tS, out) => {
    const t = input.startS + tS
    const last = timesS.length - 1
    while (cursor < last && timesS[cursor + 1]! <= t) cursor++
    const next = Math.min(cursor + 1, last)
    const span = timesS[next]! - timesS[cursor]!
    const f = span > 0 ? Math.min(1, Math.max(0, (t - timesS[cursor]!) / span)) : 0
    // Before the first record the sea is at rest.
    const rest = t < timesS[0]!
    for (let q = 0; q < p; q++) atTime[q] = rest ? 0 : etaM[cursor * p + q]! * (1 - f) + etaM[next * p + q]! * f
    for (let c = 0; c < out.length; c++) {
      let v = 0
      for (let e = 0; e < nb; e++) v += wgt[c * nb + e]! * atTime[idx[c * nb + e]!]!
      out[c] = v
      if (v > peakForcingM) peakForcingM = v
    }
  })

  const steps = Math.ceil((input.endS - input.startS) / solver.dtS)
  const chunk = Math.max(1, Math.floor(steps / 100))
  for (let s = 0; s < steps; s += chunk) {
    solver.advance(Math.min(chunk, steps - s))
    onProgress?.(Math.min(1, (s + chunk) / steps))
  }

  const depth = new Float32Array(w * h)
  let floodedAreaM2 = 0
  let maxDepthM = 0
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const k = j * w + i
      const d = solver.maxDepth[k]!
      if (sea[k] || !(d > FLOODED_MIN_DEPTH_M)) continue
      depth[k] = d
      floodedAreaM2 += solver.cellAreaM2(j)
      maxDepthM = Math.max(maxDepthM, d)
    }
  }
  return {
    id: input.id,
    depth: { width: w, height: h, westDeg: g.westDeg, southDeg: g.southDeg, eastDeg: g.eastDeg, northDeg: g.northDeg, data: depth },
    floodedAreaM2,
    maxDepthM,
    peakForcingM,
    confidence: 'low',
  }
}
