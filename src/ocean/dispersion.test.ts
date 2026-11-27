import { describe, expect, it } from 'vitest'
import {
  besselJ0,
  besselJ1,
  besselJ2,
  cavityWave,
  dispersionCorrection,
  groupVelocity,
  maxCrest,
  peakArrivalS,
  peakWavenumber,
  shoalingFactor,
  solverReference,
  waveOmega,
} from './dispersion'
import { createCpuWaveSolverFactory } from './cpu/solver'
import { ringMeanCrest } from './calibration'
import { makeGrid, makeSource } from './testGrids'

const KMH = 1 / 3.6

describe('Bessel functions (Numerical Recipes 6.5 fits)', () => {
  it('match tabulated values (A&S Table 9.1)', () => {
    expect(besselJ0(1)).toBeCloseTo(0.7651976866, 7)
    expect(besselJ0(10)).toBeCloseTo(-0.2459357645, 7)
    expect(besselJ1(1)).toBeCloseTo(0.4400505857, 7)
    expect(besselJ1(10)).toBeCloseTo(0.04347274617, 7)
    expect(besselJ2(5)).toBeCloseTo(0.04656511628, 7)
    expect(besselJ2(0.01)).toBeCloseTo(1.24998958e-5, 10)
    expect(besselJ1(-2)).toBeCloseTo(-besselJ1(2), 12)
  })
})

describe('linear dispersive cavity wave (Ward & Asphaug 2000, Icarus 145:64-78)', () => {
  it('group velocity and period of WA2000 section 2 for h = 4 km (413, 238, 159 km/h; 123, 81, 57 s)', () => {
    const cases = [
      { lambda: 20_000, u: 413, T: 123 },
      { lambda: 10_000, u: 238, T: 81 },
      { lambda: 5_000, u: 159, T: 57 },
    ]
    for (const c of cases) {
      const k = (2 * Math.PI) / c.lambda
      expect(groupVelocity(k, 4000) / (c.u * KMH)).toBeGreaterThan(0.99)
      expect(groupVelocity(k, 4000) / (c.u * KMH)).toBeLessThan(1.01)
      expect((2 * Math.PI) / waveOmega(k, 4000) / c.T).toBeGreaterThan(0.99)
      expect((2 * Math.PI) / waveOmega(k, 4000) / c.T).toBeLessThan(1.01)
    }
  })

  it('reproduces the parabolic cavity at t = 0 (Eq. 2 from Eqs. 3-4)', () => {
    const cav = { radiusM: 9000, depthM: 4000 }
    // eta = -D_C (1 - r^2 / R_C^2): -3000 m at r = R_C / 2, +2760 m at r = 1.3 R_C.
    const opts = { kMax: 400 / cav.radiusM }
    expect(cavityWave(4500, 0, cav, 4000, opts).etaM / -3000).toBeCloseTo(1, 1)
    expect(cavityWave(1.3 * 9000, 0, cav, 4000, opts).etaM / 2760).toBeCloseTo(1, 1)
    expect(Math.abs(cavityWave(1.6 * 9000, 0, cav, 4000, opts).etaM)).toBeLessThan(80)
  })

  it('peak wave travels at the group velocity of k = 2 pi / (2.11 R_C) (WA2000 Eq. 5a, Fig. 6)', () => {
    const cav = { radiusM: 9450, depthM: 4998 }
    const r = 600_000
    const crest = maxCrest(r, cav, 4998)
    const tPeak = peakArrivalS(r, cav.radiusM, 4998)
    expect(Math.abs(crest.tS / tPeak - 1)).toBeLessThan(0.05)
    // Peak spectral wavelength 1.05 cavity diameters, period 118 s (Ward & Asphaug 2003, GJI 153:F6).
    expect((2 * Math.PI) / peakWavenumber(cav.radiusM) / 18_900).toBeCloseTo(1.05, 1)
    expect((2 * Math.PI) / waveOmega(peakWavenumber(cav.radiusM), 4998)).toBeCloseTo(118, -0.5)
  })

  it('validation: 1950 DA envelope 175 m at T = 1/2 hr (Ward & Asphaug 2003, GJI 153:F6-F10, section 5)', () => {
    // d_C = 18.9 km, D_C capped at the 4998 m water depth; waves with periods under 90 s deleted, as in their Fig. 2.
    const cav = { radiusM: 9450, depthM: 4998 }
    const opts = { maxOmega: (2 * Math.PI) / 90 }
    let peak = 0
    for (let r = 150_000; r <= 400_000; r += 4000) peak = Math.max(peak, cavityWave(r, 1800, cav, 4998, opts).envelopeM)
    expect(Math.abs(peak / 175 - 1)).toBeLessThan(0.05)
  })

  it('decays nearly as 1/r for cavities comparable to the depth, faster than the long wave (WA2000 abstract, Eq. 6)', () => {
    const cav = { radiusM: 9038, depthM: 4000 }
    const a400 = maxCrest(400_000, cav, 4000).etaM
    const a1600 = maxCrest(1_600_000, cav, 4000).etaM
    const slope = Math.log(a1600 / a400) / Math.log(4)
    expect(slope).toBeLessThan(-0.8)
    expect(slope).toBeGreaterThan(-1.2)
    const l400 = maxCrest(400_000, cav, 4000, { dispersive: false }).etaM
    expect(l400).toBeGreaterThan(2 * a400)
  })

  it('shoaling factor reduces to Green law for long waves (WA2000 Eq. 19)', () => {
    const omega = waveOmega(2 * Math.PI / 400_000, 4000)
    expect(shoalingFactor(omega, 4000, 50) / (4000 / 50) ** 0.25).toBeCloseTo(1, 2)
    // A short wave shoals less than Green law predicts: energy flux A^2 u_g is conserved and u_g < sqrt(g h) offshore.
    const short = waveOmega(peakWavenumber(9038), 4000)
    expect(shoalingFactor(short, 4000, 50)).toBeLessThan((4000 / 50) ** 0.25)
  })
})

describe('dispersionCorrection for the global long-wave solver', () => {
  // Scenario of the proof run: 1 km stony at 20 km/s, 45 deg, 36 N 20 W in 4000 m (src/physics: R_C 9039 m, D_C 4000 m).
  const cell = 1 / 15
  const bounds = { westDeg: -32, eastDeg: -8, southDeg: 27, northDeg: 45 }
  const w = Math.round((bounds.eastDeg - bounds.westDeg) / cell)
  const h = Math.round((bounds.northDeg - bounds.southDeg) / cell)
  const grid = makeGrid(w, h, bounds, () => -4000)
  const source = makeSource(36, -20, 9038.6, 4000, 4000)

  it('long-wave reference follows the azimuth-mean CPU solver crest (same scheme as the GPU) in the linear regime within 1 %', () => {
    // A 40 m deep cavity keeps eta << h: the solver's flux depth h + eta (finite-amplitude drift) is negligible.
    const small = makeSource(36, -20, 9038.6, 40, 4000)
    const sim = createCpuWaveSolverFactory({ nonlinear: false, coriolis: false }).create(grid, small, { arrivalThresholdM: 0.001, manningN: 0 })
    const ref = solverReference(small, grid)
    sim.advanceTo(5300)
    const maxEta = sim.readMaxEta()
    const ratio = [300, 600, 900].map((rKm) => ringMeanCrest(maxEta, grid, small.center, rKm * 1000, 3700) / ref.crest(rKm * 1000, sim.dtS))
    for (const q of ratio) expect(Math.abs(q / ratio[0]! - 1)).toBeLessThan(0.01)
    expect(ratio[0]).toBeGreaterThan(0.98)
    expect(ratio[0]).toBeLessThan(1.02)
  }, 60_000)

  it('factor is the dispersive over the reference crest, times the shoaling ratio', () => {
    const corr = dispersionCorrection(source, grid)
    const f = corr.factor(900_000, 4000)
    const cav = { radiusM: 9038.6, depthM: 4000 }
    expect(f).toBeCloseTo(maxCrest(900_000, cav, 4000).etaM / corr.referenceM(900_000), 2)
    expect(f).toBeGreaterThan(0)
    const omega = waveOmega(peakWavenumber(9038.6), 4000)
    expect(corr.factor(900_000, 100) / f).toBeCloseTo(shoalingFactor(omega, 4000, 100) / (4000 / 100) ** 0.25, 2)
    expect(corr.peakArrivalS(900_000)).toBeCloseTo(peakArrivalS(900_000, 9038.6, 4000), 6)
    expect(corr.periodS).toBeCloseTo((2 * Math.PI) / omega, 6)
  })
})
