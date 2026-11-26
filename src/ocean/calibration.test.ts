import { describe, expect, it } from 'vitest'
import { calibrationTable, cellScale, factorAt, ringMeanCrest } from './calibration'
import { createCpuWaveSolverFactory } from './cpu/solver'
import { makeGrid, makeSource } from './testGrids'
import { collapseWaveAmplitude, rimWaveAmplitude, tsunamiArrivalS } from '../physics/water'
import { greatCircleDistanceM } from './grid'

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
  return { grid, source, crests }
}

describe('amplitude calibration to Collins et al. 2013 errata Eqs. 11-12', () => {
  it('corrected flat-ocean crest matches the rim-wave law at 300 and 900 km (1/15 deg grid) within 10 %', () => {
    const { grid, source, crests } = solverCrests(1 / 15, { westDeg: -33, eastDeg: -7, southDeg: 27, northDeg: 45 }, 36, -20, [300, 900], 5300)
    const table = calibrationTable(source, grid)
    for (const c of crests) {
      const law = rimWaveAmplitude(2 * source.cavityRadiusM, 4000, c.rM)!
      expect(Math.abs((c.etaM * factorAt(table, c.rM)) / law - 1)).toBeLessThan(0.1)
    }
  }, 120_000)

  it('corrected flat-ocean crest matches the rim-wave law at 2000 km (1/5 deg grid) within 10 %', () => {
    const { grid, source, crests } = solverCrests(1 / 5, { westDeg: -21, eastDeg: 21, southDeg: -21, northDeg: 21 }, 0, 0, [2000], 12_400)
    const table = calibrationTable(source, grid)
    const law = rimWaveAmplitude(2 * source.cavityRadiusM, 4000, crests[0]!.rM)!
    expect(Math.abs((crests[0]!.etaM * factorAt(table, crests[0]!.rM)) / law - 1)).toBeLessThan(0.1)
  }, 120_000)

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
