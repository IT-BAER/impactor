import { describe, expect, it } from 'vitest'
import { createCpuWaveSolverFactory } from './solver'
import { cellAreaM2, greatCircleDistanceM } from '../grid'
import { EARTH_RADIUS_M, GRAVITY_M_S2 } from '../constants'
import { makeGrid, makeSource } from '../testGrids'
import { cavityInitialEta } from '../source'
import type { GeoGrid } from '../../contracts/ocean'
import type { TsunamiSource } from '../../contracts/impact'

const noFriction = { arrivalThresholdM: 0.01, manningN: 0 }
const dummySource = makeSource(0, 0, 10_000, 100, 4000)
const metresPerDeg = (EARTH_RADIUS_M * Math.PI) / 180

/** Initial condition depending on longitude only: a plane wave along the equator band. */
function lonHump(amplitudeM: number, lon0Deg: number, sigmaM: number) {
  return (grid: GeoGrid, _s: unknown, wet: Uint8Array) => {
    const eta = new Float64Array(grid.width * grid.height)
    const dLon = (grid.eastDeg - grid.westDeg) / grid.width
    for (let j = 0; j < grid.height; j++) {
      for (let i = 0; i < grid.width; i++) {
        const k = j * grid.width + i
        if (!wet[k]) continue
        const x = (grid.westDeg + (i + 0.5) * dLon - lon0Deg) * metresPerDeg
        eta[k] = amplitudeM * Math.exp((-x * x) / (2 * sigmaM * sigmaM))
      }
    }
    return eta
  }
}

/** Equator band, rows 0 and height-1 are land walls, open at west and east. */
function band(width: number, eastDeg: number, depthM: (lonDeg: number) => number): GeoGrid {
  const height = 6
  return makeGrid(width, height, { westDeg: 0, eastDeg, southDeg: -0.03, northDeg: 0.03 }, (lon, _lat, _i, j) =>
    j === 0 || j === height - 1 ? 10 : -depthM(lon),
  )
}

function rowValues(eta: Float32Array, grid: GeoGrid, row: number): Float32Array {
  return eta.slice(row * grid.width, (row + 1) * grid.width)
}

/** Sub-cell position (fractional column) and value of the maximum within [i0, i1). */
function peak(values: Float32Array, i0: number, i1: number): { col: number; value: number } {
  let best = i0
  for (let i = i0; i < i1; i++) if (values[i]! > values[best]!) best = i
  const a = values[best - 1]!
  const b = values[best]!
  const c = values[best + 1]!
  const denom = a - 2 * b + c
  const shift = denom === 0 ? 0 : (0.5 * (a - c)) / denom
  return { col: best + shift, value: b - 0.25 * (a - c) * shift }
}

describe('CPU shallow-water solver', () => {
  it('propagates a long wave at sqrt(g h) within 2 %', () => {
    const depthM = 4000
    const grid = band(800, 8, () => depthM)
    const sim = createCpuWaveSolverFactory({ initialCondition: lonHump(0.1, 2, 15_000) }).create(
      grid,
      dummySource,
      noFriction,
    )
    const dLonDeg = 8 / 800
    const t1 = 600
    const t2 = 1800
    sim.advanceTo(t1)
    const p1 = peak(rowValues(sim.readEta(), grid, 2), 210, 790)
    sim.advanceTo(t2)
    const p2 = peak(rowValues(sim.readEta(), grid, 2), 210, 790)
    const speed = ((p2.col - p1.col) * dLonDeg * metresPerDeg) / (t2 - t1)
    const expected = Math.sqrt(GRAVITY_M_S2 * depthM)
    expect(Math.abs(speed / expected - 1)).toBeLessThan(0.02)
  })

  it('conserves volume in a closed basin to 1e-6 after 1000 steps', () => {
    const grid = makeGrid(64, 64, { westDeg: 0, eastDeg: 2, southDeg: -1, northDeg: 1 }, (lon, lat, i, j) => {
      if (i === 0 || j === 0 || i === 63 || j === 63) return 20
      const island = Math.hypot(lon - 1.4, lat - 0.3) < 0.12
      return island ? 50 : -3000 + 1000 * lon
    })
    const hump = (g: GeoGrid, _s: unknown, wet: Uint8Array) => {
      const eta = new Float64Array(g.width * g.height)
      for (let j = 0; j < g.height; j++) {
        for (let i = 0; i < g.width; i++) {
          const k = j * g.width + i
          const r2 = (i - 24) ** 2 + (j - 30) ** 2
          if (wet[k]) eta[k] = 10 * Math.exp(-r2 / 18)
        }
      }
      return eta
    }
    const sim = createCpuWaveSolverFactory({ initialCondition: hump }).create(grid, dummySource, noFriction)
    const v0 = sim.volumeM3()
    sim.advanceTo(1000 * sim.dtS)
    expect(sim.stepCount).toBe(1000)
    expect(Math.abs(sim.volumeM3() - v0) / Math.abs(v0)).toBeLessThan(1e-6)
  })

  it('splits a plane wave at a depth step into the analytic transmitted and reflected parts within 5 %', () => {
    const h1 = 4000
    const h2 = 1000
    const grid = band(1600, 16, (lon) => (lon < 8 ? h1 : h2))
    const sim = createCpuWaveSolverFactory({ initialCondition: lonHump(0.1, 5, 15_000) }).create(
      grid,
      dummySource,
      noFriction,
    )
    const c1 = Math.sqrt(GRAVITY_M_S2 * h1)
    const c2 = Math.sqrt(GRAVITY_M_S2 * h2)
    const tHit = (3 * metresPerDeg) / c1
    sim.advanceTo((2 * metresPerDeg) / c1)
    const incident = peak(rowValues(sim.readEta(), grid, 2), 600, 800).value
    sim.advanceTo(tHit + 900)
    const after = rowValues(sim.readEta(), grid, 2)
    const reflected = peak(after, 550, 795).value
    const transmitted = peak(after, 805, 1590).value
    const tExpected = (2 * c1) / (c1 + c2)
    const rExpected = (c1 - c2) / (c1 + c2)
    expect(Math.abs(transmitted / incident / tExpected - 1)).toBeLessThan(0.05)
    expect(Math.abs(reflected / incident / rExpected - 1)).toBeLessThan(0.05)
  })

  it('stays finite with bounded energy over random bathymetry with land for 5000 steps', () => {
    let seed = 12345
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0
      return seed / 2 ** 32
    }
    const grid = makeGrid(96, 48, { westDeg: 0, eastDeg: 4, southDeg: 10, northDeg: 12 }, () => -5000 + 5300 * rand())
    const sim = createCpuWaveSolverFactory().create(grid, makeSource(11, 2, 15_000, 300, 4000), {
      arrivalThresholdM: 0.05,
      manningN: 0.025,
    })
    const e0 = sim.energyM5S2()
    let maxRatio = 0
    for (let n = 1; n <= 50; n++) {
      sim.advanceTo(n * 100 * sim.dtS)
      maxRatio = Math.max(maxRatio, sim.energyM5S2() / e0)
    }
    expect(sim.stepCount).toBe(5000)
    for (const e of sim.readEta()) expect(Number.isFinite(e)).toBe(true)
    for (const e of sim.readMaxEta()) expect(Number.isFinite(e)).toBe(true)
    expect(maxRatio).toBeLessThan(1.05)
  }, 60_000)

  it('stays bounded when advanced to frame-clock times that are not multiples of the step', () => {
    let seed = 777
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0
      return seed / 2 ** 32
    }
    const grid = makeGrid(96, 48, { westDeg: 0, eastDeg: 4, southDeg: 10, northDeg: 12 }, () => -4000 - 1000 * rand())
    const sim = createCpuWaveSolverFactory().create(grid, makeSource(11, 2, 15_000, 300, 4000), { arrivalThresholdM: 0.05, manningN: 0 })
    const e0 = sim.energyM5S2()
    let maxRatio = 0
    let t = 0
    while (t < 3000 * sim.dtS) {
      t += sim.dtS * (0.05 + 0.9 * rand())
      sim.advanceTo(t)
      maxRatio = Math.max(maxRatio, sim.energyM5S2() / e0)
    }
    for (const e of sim.readEta()) expect(Number.isFinite(e)).toBe(true)
    // Whole-step runs of this case peak at 1.11 (initial adjustment) and then radiate out through the open edges.
    expect(maxRatio).toBeLessThan(1.5)
    expect(sim.timeS).toBeLessThanOrEqual(t)
    expect(t - sim.timeS).toBeLessThan(sim.dtS)
  }, 60_000)

  it('reports arrival within one time step of (d - source radius) / sqrt(g h)', () => {
    const depthM = 4000
    const grid = makeGrid(240, 240, { westDeg: 0, eastDeg: 4.8, southDeg: -2.4, northDeg: 2.4 }, () => -depthM)
    const centre = { lonDeg: 120.5 * 0.02, latDeg: 2.4 - 120.5 * 0.02 }
    const rC = 30_000
    // Unsmoothed W&A profile so the source edge is exactly sqrt(2) R_c; threshold near a third
    // of the local leading crest (about 11 m here); see the report.
    const exact = { initialCondition: (g: GeoGrid, s: TsunamiSource, w: Uint8Array) => cavityInitialEta(g, s, w, 5, 0) }
    const sim = createCpuWaveSolverFactory(exact).create(grid, makeSource(centre.latDeg, centre.lonDeg, rC, 100, depthM), {
      arrivalThresholdM: 4,
      manningN: 0,
    })
    const c = Math.sqrt(GRAVITY_M_S2 * depthM)
    const targets = [
      { lonDeg: (120.5 + 110) * 0.02, latDeg: centre.latDeg },
      { lonDeg: centre.lonDeg, latDeg: 2.4 - (120.5 - 110) * 0.02 },
    ]
    const expected = targets.map((t) => (greatCircleDistanceM(centre, t) - Math.SQRT2 * rC) / c)
    sim.advanceTo(Math.max(...expected) + 300)
    targets.forEach((t, n) => {
      const arrival = sim.sample(t).arrivalS
      expect(arrival).not.toBeNull()
      expect(Math.abs(arrival! - expected[n]!)).toBeLessThanOrEqual(sim.dtS)
    })
    // The source region itself counts as reached at t = 0.
    expect(sim.sample(centre).arrivalS).toBe(0)
  })

  it('uses a Courant number of 0.5 on the smallest wet cell by default', () => {
    const grid = makeGrid(20, 10, { westDeg: 0, eastDeg: 2, southDeg: 50, northDeg: 51 }, () => -1000)
    const sim = createCpuWaveSolverFactory({ initialCondition: () => new Float64Array(200) }).create(
      grid,
      dummySource,
      noFriction,
    )
    const dxMin = EARTH_RADIUS_M * Math.cos((50.95 * Math.PI) / 180) * ((0.1 * Math.PI) / 180)
    expect(sim.dtS).toBeCloseTo((0.5 * dxMin) / Math.sqrt(GRAVITY_M_S2 * 1000), 6)
    expect(cellAreaM2(grid, 0)).toBeGreaterThan(0)
  })

  it('rejects a grid whose data length does not match its size', () => {
    const grid = { ...makeGrid(4, 4, { westDeg: 0, eastDeg: 1, southDeg: 0, northDeg: 1 }, () => -10), width: 5 }
    expect(() => createCpuWaveSolverFactory().create(grid, dummySource, noFriction)).toThrow(RangeError)
  })
})
