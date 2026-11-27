import { describe, expect, it } from 'vitest'
import { GRAVITY_M_S2 } from '../constants'
import { breakerHeightM, breakingDepthM, deepWaterWavelengthM, impactRunupM, iribarren, RUNUP_PLATEAU, shoalingCoefficient } from './breaking'

describe('impact-wave breaking and run-up', () => {
  it('Korycansky & Lynett (2007): R/H0 = xi above the plateau, from their 300 m impactor example', () => {
    // LPSC 38 #1227: H0 = 174 (D / 100 km)^-1 m, L0 = 8800 m; at D = 1000 km on s = 0.01, xi = 0.225 (Fig. 2).
    const h0 = 17.4
    expect(iribarren(0.01, h0, 8800)).toBeCloseTo(0.2249, 4)
    expect(impactRunupM(h0, 8800, 0.01) / h0).toBeCloseTo(0.2249, 4)
    // Steeper beach, same wave: run-up grows with xi (Hunt 1959 / Battjes 1974 scaling the paper confirms).
    expect(impactRunupM(h0, 8800, 0.05) / h0).toBeCloseTo(1.1244, 3)
  })

  it('Korycansky & Lynett (2007): R/H0 is constant (0.22) below the break point', () => {
    // D = 100 km: H0 = 174 m, xi = 0.071 < 0.22 (Fig. 2 caption).
    expect(RUNUP_PLATEAU).toBe(0.22)
    expect(impactRunupM(174, 8800, 0.01)).toBeCloseTo(0.22 * 174, 6)
  })

  it('non-breaking waves are bounded by Miche (1944): R/H0 = sqrt(pi / (2 beta))', () => {
    // xi = 0.15 / sqrt(10 / 50 km) = 10.6 (surging); beta = atan 0.15 = 0.14889, sqrt(pi / 0.29778) = 3.2481.
    expect(impactRunupM(10, 50_000, 0.15) / 10).toBeCloseTo(3.2481, 3)
    // HR Wallingford SR1 Table 2: cot(alpha) = 3 gives R/H = 2.2; here xi = 0.3333 / sqrt(1e-4) = 33.3.
    expect(impactRunupM(1, 10_000, 1 / 3)).toBeCloseTo(2.2095, 3)
    // Below the bound xi still rules: s = 0.05 gives xi = 1.12 < sqrt(pi / (2 atan 0.05)) = 5.61.
    expect(impactRunupM(17.4, 8800, 0.05) / 17.4).toBeCloseTo(1.1244, 3)
  })

  it('breaker height (Komar & Gaughan 1972) and breaking depth (McCowan 0.78)', () => {
    const l0 = deepWaterWavelengthM(10)
    expect(l0).toBeCloseTo((GRAVITY_M_S2 * 100) / (2 * Math.PI), 9)
    expect(breakerHeightM(1, l0)).toBeCloseTo(0.56 * l0 ** 0.2, 9)
    expect(breakingDepthM(1, l0)).toBeCloseTo((0.56 * l0 ** 0.2) / 0.78, 9)
  })

  it('linear shoaling coefficient: 1 in deep water, minimum 0.913 near h/L0 = 0.15, Green-law growth in shallow water', () => {
    const t = 10
    const l0 = deepWaterWavelengthM(t)
    expect(shoalingCoefficient(l0, t)).toBeCloseTo(1, 3)
    let min = Infinity
    for (let r = 0.05; r < 0.5; r += 0.001) min = Math.min(min, shoalingCoefficient(r * l0, t))
    expect(min).toBeCloseTo(0.913, 3)
    // Shallow limit: Ks = sqrt(Cg0 / sqrt(g h)), Cg0 = g T / (4 pi).
    const h = 0.001 * l0
    const shallow = Math.sqrt(((GRAVITY_M_S2 * t) / (4 * Math.PI)) / Math.sqrt(GRAVITY_M_S2 * h))
    expect(Math.abs(shoalingCoefficient(h, t) / shallow - 1)).toBeLessThan(0.01)
  })

  it('rejects non-physical input', () => {
    expect(() => impactRunupM(0, 8800, 0.01)).toThrow(RangeError)
    expect(() => shoalingCoefficient(-1, 10)).toThrow(RangeError)
    expect(() => breakerHeightM(1, 0)).toThrow(RangeError)
  })
})
