import { describe, expect, it } from 'vitest'
import { R_EARTH_M, STEFAN_BOLTZMANN } from './constants'
import { ejectaArrival, firstArrival } from './ejecta'
import { vaporAtmosphere } from './global'

describe('rock-vapour atmosphere of a giant impact', () => {
  it('takes its energy from the Citron and Stewart fit and glows at 2300 K until that energy is radiated', () => {
    const E = 1e31
    const v = vaporAtmosphere(E)!
    const eVap = 8.29e-9 * E ** 1.23
    expect(v.energyJ.value / eVap).toBeCloseTo(1, 9)
    expect(v.temperatureK.value).toBe(2300)
    expect(v.glowS.value / (eVap / (STEFAN_BOLTZMANN * 2300 ** 4 * 4 * Math.PI * R_EARTH_M ** 2))).toBeCloseTo(1, 9)
    expect(v.energyJ.source.id).toBe('citron2022')
  })

  it('evaporates one ocean mass at the energy of the paper’s 710 km impactor', () => {
    // 8.7e20 kg at 16.8 km/s (Sec. 4.1.1).
    const v = vaporAtmosphere(0.5 * 8.7e20 * 16.8e3 ** 2)!
    expect(v.oceanShare.value).toBeCloseTo(1, 1)
    expect(vaporAtmosphere(1e33)!.oceanShare.value).toBe(1)
  })

  it('melts the surface locally below the 1500 km run and globally from the 2700 km run', () => {
    const vEsc15 = 1.5 * 11_186
    const earth = 5.972e24
    expect(vaporAtmosphere(0.5 * 0.0012 * earth * vEsc15 ** 2)!.meltShare.value).toBeCloseTo(0, 6)
    expect(vaporAtmosphere(0.5 * 0.006 * earth * vEsc15 ** 2)!.meltShare.value).toBeCloseTo(1, 6)
    const mid = vaporAtmosphere(0.5 * 0.003 * earth * vEsc15 ** 2)!.meltShare.value
    expect(mid).toBeGreaterThan(0.4)
    expect(mid).toBeLessThan(0.7)
  })

  it('does not form when it would radiate away before it reaches the far side of the Earth', () => {
    expect(vaporAtmosphere(1e23)).toBeNull()
    const v = vaporAtmosphere(1e29)!
    expect(v.glowS.value).toBeGreaterThan(firstArrival(Math.PI * R_EARTH_M))
  })
})

describe('first arrival of ejecta', () => {
  it('comes before the 45 degree arrival of Eq. 49 and reaches the antipode after pi sqrt(R/g)', () => {
    for (const d of [1e5, 1e6, 5e6, 1e7]) expect(firstArrival(d)).toBeLessThan(ejectaArrival(d)!)
    expect(firstArrival(Math.PI * R_EARTH_M)).toBeCloseTo(Math.PI * Math.sqrt(R_EARTH_M / 9.8), 6)
    expect(firstArrival(1e9)).toBe(firstArrival(Math.PI * R_EARTH_M))
  })
})
