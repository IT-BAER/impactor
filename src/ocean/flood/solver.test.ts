import { describe, expect, it } from 'vitest'
import { GRAVITY_M_S2 } from '../constants'
import { FloodSolver, OPEN_EAST, OPEN_NORTH, OPEN_SOUTH, OPEN_WEST, type FloodGridSpec } from './solver'

function cartesian(width: number, height: number, dxM: number, bed: (i: number, j: number) => number, manning = 0): FloodGridSpec {
  const bedM = new Float64Array(width * height)
  const depthM = new Float64Array(width * height)
  for (let j = 0; j < height; j++) {
    for (let i = 0; i < width; i++) {
      const z = bed(i, j)
      bedM[j * width + i] = z
      depthM[j * width + i] = Math.max(0, -z)
    }
  }
  return {
    width,
    height,
    bedM,
    depthM,
    dxM: new Float64Array(height).fill(dxM),
    dyM: dxM,
    faceWidthM: new Float64Array(height + 1).fill(dxM),
    manningN: new Float64Array(width * height).fill(manning),
  }
}

/** Max run-up (m above still water) of a solitary wave H/d on a frictionless 1:19.85 beach, 1D, Synolakis (1987) setup. */
function solitaryRunup(d: number, hOverD: number, dx: number, configure?: (spec: FloodGridSpec) => void): number {
  const cot = 19.85
  const x0 = d * cot
  const gamma = Math.sqrt((3 * hOverD) / (4 * d * d))
  const x1 = x0 + Math.acosh(Math.sqrt(20)) / gamma
  const xMax = x1 + 250
  const xMin = -1.5 * d * cot
  const width = Math.round((xMax - xMin) / dx)
  // i = 0 is offshore; xs = distance seaward of the still-water shoreline at the cell centre.
  const xs = (i: number) => xMax - (i + 0.5) * dx
  const spec = cartesian(width, 1, dx, (i) => -Math.min(d, xs(i) / cot))
  const eta = (x: number) => (hOverD * d) / Math.cosh(gamma * (x - x1)) ** 2
  for (let i = 0; i < width; i++) if (xs(i) > x0) spec.depthM[i] = d + eta(xs(i))
  spec.maxDepthM = d * (1 + hOverD)
  configure?.(spec)
  const s = new FloodSolver(spec)
  // Shoreward velocity u = sqrt(g/d) eta (Synolakis 1987, eq. 2.9) at the faces.
  const m = new Float64Array(width + 1)
  for (let f = 1; f < width; f++) {
    const x = xMax - f * dx
    if (x > x0) m[f] = Math.sqrt(GRAVITY_M_S2 / d) * eta(x) * (d + eta(x))
  }
  s.setFluxX(m)
  const tEnd = 100 * Math.sqrt(d / GRAVITY_M_S2)
  let runup = -Infinity
  while (s.timeS < tEnd) {
    s.advance(10)
    for (let i = width - 1; i >= 0; i--) {
      if (s.h[i]! > 1e-3) {
        runup = Math.max(runup, spec.bedM[i]!)
        break
      }
    }
  }
  return runup
}

/** 1D channel, 50 m deep, 100 m cells, open at both ends; returns max |eta| over time per window. */
function channel(width: number, hump: number, westLevel: (tS: number) => number) {
  const spec = cartesian(width, 1, 100, () => -50)
  for (let i = 0; i < width; i++) spec.depthM[i]! += hump * Math.exp(-(((i - width / 2) / 10) ** 2))
  const s = new FloodSolver(spec)
  s.setOpenBoundary(Int32Array.from([0, width - 1]), Int8Array.from([OPEN_WEST, OPEN_EAST]), (tS, out) => {
    out[0] = westLevel(tS)
    out[1] = 0
  })
  const maxEta = (t0: number, t1: number, cell?: number) => {
    let mx = 0
    while (s.timeS < t0) s.advance(1)
    while (s.timeS < t1) {
      s.advance(1)
      if (cell !== undefined) mx = Math.max(mx, Math.abs(s.h[cell]! - 50))
      else for (let i = 0; i < width; i++) mx = Math.max(mx, Math.abs(s.h[i]! - 50))
    }
    return mx
  }
  return { s, maxEta }
}

describe('flood open boundary (Flather 1976)', () => {
  const c = Math.sqrt(GRAVITY_M_S2 * 50)

  it('lets an outgoing wave leave with under 10 % reflection', () => {
    // A 1 m hump at rest splits into two 0.5 m waves; both leave after (300 + 40) cells / c.
    const { maxEta } = channel(600, 1, () => 0)
    const exit = (340 * 100) / c
    const residual = maxEta(exit, exit + (600 * 100) / c)
    console.info(`reflected ${(residual / 0.5 * 100).toFixed(1)} % of the outgoing amplitude`)
    expect(residual / 0.5).toBeLessThan(0.1)
  })

  it('imposes the incoming signal: interior amplitude matches the external level within 5 %', () => {
    const level = (t: number) => 0.5 * Math.exp(-(((t - 600) / 120) ** 2))
    const { maxEta } = channel(300, 0, level)
    const peak = maxEta(0, 600 + (150 * 100) / c + 400, 150)
    console.info(`interior peak ${peak.toFixed(4)} m`)
    expect(Math.abs(peak / 0.5 - 1)).toBeLessThan(0.05)
    // The wave then leaves through the east end.
    const tail = maxEta(600 + (300 * 100) / c + 600, 600 + (600 * 100) / c)
    expect(tail / 0.5).toBeLessThan(0.1)
  })

  it('a plane wave running along the north and south edges is not amplified by them', () => {
    // 160 x 40 box, all edges open with the external level of a 0.5 m plane wave travelling east.
    const w = 160
    const hh = 40
    const s = new FloodSolver(cartesian(w, hh, 100, () => -50))
    const cells: number[] = []
    const sides: number[] = []
    const cosIn: number[] = []
    for (let j = 0; j < hh; j++) {
      for (let i = 0; i < w; i++) {
        const add = (side: number, cos: number) => (cells.push(j * w + i), sides.push(side), cosIn.push(cos))
        if (i === 0) add(OPEN_WEST, 1)
        if (i === w - 1) add(OPEN_EAST, -1)
        if (j === 0) add(OPEN_NORTH, 0)
        if (j === hh - 1) add(OPEN_SOUTH, 0)
      }
    }
    const x = cells.map((k) => (k % w) * 100)
    const level = (t: number) => 0.5 * Math.exp(-(((t - 300) / 100) ** 2))
    s.setOpenBoundary(Int32Array.from(cells), Int8Array.from(sides), (tS, out) => {
      for (let f = 0; f < out.length; f++) out[f] = level(tS - x[f]! / c)
    }, Float64Array.from(cosIn))
    let mx = 0
    while (s.timeS < 300 + (w * 100) / c) {
      s.advance(1)
      for (let k = 0; k < w * hh; k++) mx = Math.max(mx, s.h[k]! - 50)
    }
    console.info(`plane wave max ${mx.toFixed(4)} m`)
    expect(Math.abs(mx / 0.5 - 1)).toBeLessThan(0.1)
  })

  it('with the recorded external velocity, an outgoing wave in the external field leaves without reflection', () => {
    // The west-going half of a 1 m hump leaves through the west edge, where the external field carries the same
    // west-going wave (eta_ext, u_ext = -sqrt(g/h) eta_ext). The fitted direction (east, cos = 1) would push it back in.
    const width = 600
    const spec = cartesian(width, 1, 100, () => -50)
    const x0 = width / 2
    for (let i = 0; i < width; i++) spec.depthM[i]! += Math.exp(-(((i - x0) / 10) ** 2))
    const s = new FloodSolver(spec)
    const west = (t: number) => 0.5 * Math.exp(-(((x0 * 100 - c * t) / 1000) ** 2))
    s.setOpenBoundary(Int32Array.from([0, width - 1]), Int8Array.from([OPEN_WEST, OPEN_EAST]), (tS, out) => {
      out[0] = west(tS)
      out[1] = 0
    }, Float64Array.from([1, -1]), (tS, out) => {
      out[0] = -Math.sqrt(GRAVITY_M_S2 / 50) * west(tS)
      out[1] = 0
    })
    const exit = (340 * 100) / c
    while (s.timeS < exit) s.advance(1)
    let mx = 0
    while (s.timeS < exit + (600 * 100) / c) {
      s.advance(1)
      for (let i = 0; i < width; i++) mx = Math.max(mx, Math.abs(s.h[i]! - 50))
    }
    console.info(`outgoing external wave: residual ${(mx / 0.5 * 100).toFixed(1)} %`)
    expect(mx / 0.5).toBeLessThan(0.1)
  })
})

describe('flood solver', () => {
  it('conserves volume to rounding while a hump floods a sloping beach (closed basin, friction on)', () => {
    // 80 x 60 cells of 100 m; sea 20 m deep in the west, beach rising 1:100 to +10 m in the east.
    const spec = cartesian(80, 60, 100, (i) => Math.min(10, -20 + Math.max(0, i - 40) * 1))
    for (let j = 0; j < 60; j++) {
      for (let i = 0; i < 40; i++) {
        const r2 = ((i - 20) ** 2 + (j - 30) ** 2) / 36
        spec.depthM[j * 80 + i]! += 4 * Math.exp(-r2)
      }
    }
    spec.manningN.fill(0.025)
    const s = new FloodSolver(spec)
    const v0 = s.volumeM3()
    let dryBefore = 0
    for (let k = 0; k < spec.bedM.length; k++) if (spec.bedM[k]! >= 0) dryBefore++
    s.advance(3000)
    const v1 = s.volumeM3()
    expect(Math.abs(v1 - v0) / v0).toBeLessThan(1e-12)
    expect(Math.min(...s.h)).toBeGreaterThanOrEqual(0)
    let wetted = 0
    for (let k = 0; k < spec.bedM.length; k++) if (spec.bedM[k]! >= 0 && s.maxDepth[k]! > 0.01) wetted++
    expect(dryBefore).toBeGreaterThan(0)
    expect(wetted).toBeGreaterThan(0)
  })

  it('solitary wave run-up on a 1:19.85 plane beach matches Synolakis (1987) within 15 %', () => {
    // Synolakis 1987, J. Fluid Mech. 185:523-545: R/d = 2.831 sqrt(cot b) (H/d)^(5/4), non-breaking, H/d = 0.019.
    const d = 10
    const hOverD = 0.019
    const runup = solitaryRunup(d, hOverD, 0.5)
    console.info(`run-up ${runup.toFixed(4)} m`)
    const analytic = 2.831 * Math.sqrt(19.85) * hOverD ** 1.25 * d
    expect(Math.abs(runup - analytic) / analytic).toBeLessThan(0.15)
  })

  it('breaking solitary wave (H/d = 0.3) run-up on 1:19.85 matches the Synolakis (1987) lab data within 20 %', () => {
    // Lab data, NTHMP benchmark BP4 (Lab_runup.txt, Synolakis 1987): H/d 0.294 -> R/d 0.542, 0.298 -> 0.551,
    // 0.322 -> 0.591; R/d = 0.55 at H/d = 0.3, as the breaking run-up law R/d = 1.109 (H/d)^0.582 (Synolakis 1987).
    const d = 10
    const runup = solitaryRunup(d, 0.3, 0.25)
    console.info(`breaking run-up R/d ${(runup / d).toFixed(4)}`)
    expect(Math.abs(runup / d - 0.55) / 0.55).toBeLessThan(0.2)
  })
})
