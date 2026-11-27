import { describe, expect, it } from 'vitest'
import { calibrationTable, cellScale, factorAt, ringMeanCrest } from './calibration'
import { createCpuWaveSolverFactory } from './cpu/solver'
import { makeGrid, makeSource } from './testGrids'
import { collapseWaveAmplitude, rimWaveAmplitude, tsunamiArrivalS } from '../physics/water'
import { greatCircleDistanceM } from './grid'
import { physics } from '../physics'
import { solverReference } from './dispersion'

/** Azimuth-mean crest of the CPU solver (same scheme as the GPU) on a flat ocean, on rings at distance r. */
function solverCrests(cell: number, bounds: { westDeg: number; eastDeg: number; southDeg: number; northDeg: number }, lat: number, lon: number, rKm: number[], tS: number) {
  const w = Math.round((bounds.eastDeg - bounds.westDeg) / cell)
  const h = Math.round((bounds.northDeg - bounds.southDeg) / cell)
  const grid = makeGrid(w, h, bounds, () => -4000)
  // Proof scenario: 1 km stony at 20 km/s, 45 deg in 4000 m (src/physics: D_tc 18077 m, cavity depth capped at 4000 m).
  const source = makeSource(lat, lon, 18077.25 / 2, 4000, 4000)
  const sim = createCpuWaveSolverFactory({ nonlinear: false, coriolis: false }).create(grid, source, { arrivalThresholdM: 0.1, manningN: 0 })
  sim.advanceTo(tS)
  const maxEta = sim.readMaxEta()
  const crests = rKm.map((r) => ({ rM: r * 1000, etaM: ringMeanCrest(maxEta, grid, source.center, r * 1000, cell * 55_000) }))
  return { grid, source, crests, maxEta, halfWidthM: cell * 55_000 }
}

/** Largest deviation of the calibrated crest from its ring mean over 16 azimuth sectors (grid north = 0). */
function azimuthSpread(run: ReturnType<typeof solverCrests>, table: ReturnType<typeof calibrationTable>, rM: number): number {
  const { grid, source, maxEta, halfWidthM } = run
  const dLon = (grid.eastDeg - grid.westDeg) / grid.width
  const dLat = (grid.northDeg - grid.southDeg) / grid.height
  const sum = new Array<number>(16).fill(0)
  const n = new Array<number>(16).fill(0)
  for (let j = 0; j < grid.height; j++) {
    const latDeg = grid.northDeg - (j + 0.5) * dLat
    for (let i = 0; i < grid.width; i++) {
      const p = { latDeg, lonDeg: grid.westDeg + (i + 0.5) * dLon }
      const d = greatCircleDistanceM(source.center, p)
      if (Math.abs(d - rM) > halfWidthM) continue
      const az = Math.atan2((p.lonDeg - source.center.lonDeg) * Math.cos((source.center.latDeg * Math.PI) / 180), p.latDeg - source.center.latDeg)
      const b = Math.floor(((az / (2 * Math.PI) + 1) % 1) * 16) % 16
      sum[b] = sum[b]! + maxEta[j * grid.width + i]! * factorAt(table, d)
      n[b] = n[b]! + 1
    }
  }
  const sector = sum.map((v, b) => v / n[b]!)
  const mean = sector.reduce((a, v) => a + v, 0) / sector.length
  return Math.max(...sector.map((v) => Math.abs(v / mean - 1)))
}

describe('amplitude calibration to Collins et al. 2013 errata Eqs. 11-12', () => {
  it('corrected flat-ocean crest matches the rim-wave law at 300 and 900 km (1/15 deg grid) within 5 %, all azimuths within 5 %', () => {
    const run = solverCrests(1 / 15, { westDeg: -33, eastDeg: -7, southDeg: 27, northDeg: 45 }, 36, -20, [300, 900], 5300)
    const table = calibrationTable(run.source, run.grid)
    for (const c of run.crests) {
      const law = rimWaveAmplitude(2 * run.source.cavityRadiusM, 4000, c.rM)!
      expect(Math.abs((c.etaM * factorAt(table, c.rM)) / law - 1)).toBeLessThan(0.05)
      expect(azimuthSpread(run, table, c.rM)).toBeLessThan(0.05)
    }
  }, 120_000)

  it('corrected flat-ocean crest matches the rim-wave law at 2000 km (1/5 deg grid) within 5 %, all azimuths within 5 %', () => {
    const run = solverCrests(1 / 5, { westDeg: -21, eastDeg: 21, southDeg: -21, northDeg: 21 }, 0, 0, [2000], 12_400)
    const table = calibrationTable(run.source, run.grid)
    const law = rimWaveAmplitude(2 * run.source.cavityRadiusM, 4000, run.crests[0]!.rM)!
    expect(Math.abs((run.crests[0]!.etaM * factorAt(table, run.crests[0]!.rM)) / law - 1)).toBeLessThan(0.05)
    expect(azimuthSpread(run, table, 2000_000)).toBeLessThan(0.05)
  }, 120_000)

  it('calibrated crest at 2000 km (1/5 deg grid, 36 N: cells 0.8 times as wide as tall) varies with azimuth within 5 %', () => {
    const run = solverCrests(1 / 5, { westDeg: -50, eastDeg: 10, southDeg: 13, northDeg: 59 }, 36, -20, [2000], 12_400)
    expect(azimuthSpread(run, calibrationTable(run.source, run.grid), 2000_000)).toBeLessThan(0.05)
  }, 120_000)

  it('arrival on the calibrated eta (0.1 m) plus arrivalDelayS is the long-wave travel time r / sqrt(g h) within 5 % at 300 and 900 km', () => {
    const cell = 1 / 15
    const bounds = { westDeg: -33, eastDeg: -7, southDeg: 27, northDeg: 45 }
    const grid = makeGrid(Math.round(26 / cell), Math.round(18 / cell), bounds, () => -4000)
    const source = makeSource(36, -20, 18077.25 / 2, 4000, 4000)
    const sim = createCpuWaveSolverFactory({ nonlinear: false, coriolis: false }).create(grid, source, { arrivalThresholdM: 0.1, manningN: 0 })
    const table = calibrationTable(source, grid, sim.dtS)
    const dLon = (grid.eastDeg - grid.westDeg) / grid.width
    const dLat = (grid.northDeg - grid.southDeg) / grid.height
    const radii = [300_000, 900_000]
    const rings = radii.map(() => [] as { k: number; f: number; t: number }[])
    for (let j = 0; j < grid.height; j++) {
      for (let i = 0; i < grid.width; i++) {
        const d = greatCircleDistanceM(source.center, { latDeg: grid.northDeg - (j + 0.5) * dLat, lonDeg: grid.westDeg + (i + 0.5) * dLon })
        radii.forEach((r, n) => {
          if (Math.abs(d - r) < cell * 55_000) rings[n]!.push({ k: j * grid.width + i, f: factorAt(table, d), t: Number.NaN })
        })
      }
    }
    while (sim.timeS < 4800) {
      sim.advanceTo(sim.timeS + sim.dtS)
      const eta = sim.readEta()
      for (const ring of rings) for (const c of ring) if (Number.isNaN(c.t) && Math.abs(eta[c.k]! * c.f) > 0.1) c.t = sim.timeS
    }
    radii.forEach((r, n) => {
      const t = rings[n]!.reduce((a, c) => a + c.t, 0) / rings[n]!.length + table.arrivalDelayS
      expect(Math.abs(t / (r / Math.sqrt(9.80665 * 4000)) - 1)).toBeLessThan(0.05)
    })
  }, 120_000)

  it('proof case (app grid shape 732x366 at 1/15 deg, 5243 m): factors and arrival delay stay within 0.5 %', () => {
    const source = physics.computeImpact({
      impactor: { diameterM: 1000, densityKgM3: 3000 },
      entry: { velocityMS: 20000, angleDeg: 45, azimuthDeg: 0 },
      target: { point: { latDeg: 36, lonDeg: -20 }, rock: 'sedimentary', waterDepthM: 5243 },
    }).tsunami!
    const table = calibrationTable(source, { width: 732, height: 366, westDeg: -44.4, eastDeg: 4.4, southDeg: 23.8, northDeg: 48.2 })
    const pinned = [3.4665, 3.10353, 2.77762, 2.48369, 2.22193, 1.98901, 1.77819, 1.58859, 1.4144, 1.25611, 1.11033, 0.974993, 0.852605, 0.745867, 0.656216, 0.584406]
    table.factor.forEach((f, i) => expect(Math.abs(f / pinned[i]! - 1)).toBeLessThan(0.005))
    expect(Math.abs(table.arrivalDelayS / 408.238 - 1)).toBeLessThan(0.005)
  }, 60_000)

  it('solver/reference ratio follows the power law up to 2 rCal and holds its 2 rCal value beyond (proof case)', () => {
    const source = physics.computeImpact({
      impactor: { diameterM: 1000, densityKgM3: 3000 },
      entry: { velocityMS: 20000, angleDeg: 45, azimuthDeg: 0 },
      target: { point: { latDeg: 36, lonDeg: -20 }, rock: 'sedimentary', waterDepthM: 5253 },
    }).tsunami!
    const grid = { width: 732, height: 366, westDeg: -44.4, eastDeg: 4.4, southDeg: 23.8, northDeg: 48.2 }
    const dtS = 9.6636
    const table = calibrationTable(source, grid, dtS)
    const ref = solverReference(source, grid)
    const rCal = table.calibrationRM
    expect(table.rM[table.rM.length - 1]!).toBeGreaterThan(8 * rCal)
    table.rM.forEach((r, i) => {
      if (r < rCal) return
      const implied = rimWaveAmplitude(2 * source.cavityRadiusM, source.waterDepthM, r)! / (table.factor[i]! * ref.crest(r, dtS))
      const expected = table.solverOverReference * (Math.min(r, 2 * rCal) / rCal) ** table.ratioSlope
      expect(Math.abs(implied / expected - 1)).toBeLessThan(1e-9)
    })
  }, 60_000)

  it('rim wave governs: the collapse wave (Eqs. 13-15) never exceeds it, so max(rim, collapse) = rim', () => {
    for (const D of [500, 5000, 18077, 60000]) {
      for (const h of [100, 1000, 4000, 7000]) {
        for (const L of [10, 100, 1000]) {
          for (const r of [2.6 * D, 5 * D, 50 * D, 500 * D]) {
            const cw = collapseWaveAmplitude(D, h, L, r)
            if (cw !== null) expect(cw).toBeLessThanOrEqual(rimWaveAmplitude(D, h, r)!)
          }
        }
      }
    }
  })

  it('period is the errata wavelength 2 D_tc over the phase speed of tsunamiArrivalS', () => {
    const source = makeSource(36, -20, 9038.6, 4000, 4000)
    const grid = makeGrid(360, 270, { westDeg: -32, eastDeg: -8, southDeg: 27, northDeg: 45 }, () => -4000)
    const table = calibrationTable(source, grid)
    const c = 1e6 / tsunamiArrivalS(2 * 9038.6, 4000, 1e6)
    expect(table.wavelengthM).toBeCloseTo(4 * 9038.6, 6)
    expect(table.periodS).toBeCloseTo((4 * 9038.6) / c, 6)
  })

  it('cellScale gives each cell the factor at its distance from the source; ends of the table hold', () => {
    const source = makeSource(36, -20, 9038.6, 4000, 4000)
    const grid = makeGrid(360, 270, { westDeg: -32, eastDeg: -8, southDeg: 27, northDeg: 45 }, () => -4000)
    const table = calibrationTable(source, grid)
    const scale = cellScale(table, source, grid)
    expect(scale.length).toBe(360 * 270)
    const k = 100 * 360 + 50
    const p = { latDeg: 45 - 100.5 / 15, lonDeg: -32 + 50.5 / 15 }
    expect(scale[k]).toBeCloseTo(factorAt(table, greatCircleDistanceM(source.center, p)), 5)
    expect(factorAt(table, 1)).toBeCloseTo(table.factor[0]!, 12)
    expect(factorAt(table, 1e9)).toBeCloseTo(table.factor[table.factor.length - 1]!, 12)
  })
})
