import { describe, expect, it } from 'vitest'
import type { ImpactResult } from '../contracts'
import { fixtureResult } from '../ui/fixtures'
import { framingRangeM, framingView, simulationWindowS } from './director'

const q = (value: number) => ({ value, unit: 'm' as const, source: { id: 't' } })
const variant = (patch: Partial<ImpactResult>): ImpactResult => ({ ...fixtureResult, ...patch })

describe('framingRangeM', () => {
  it('frames a ground impact by its fireball and crater', () => {
    // fixture: fireball 1800 m, crater 2400 m, 45 degree entry -> max(21.6 km, 96 km, 30 km trail)
    expect(framingRangeM(fixtureResult)).toBeCloseTo(96e3, -2)
  })

  it('frames an airburst by its altitude and keeps a shallow trail in view', () => {
    const r = variant({
      regime: 'airburst',
      crater: null,
      fireball: null,
      entry: { ...fixtureResult.entry, airburstAltitudeM: q(8000) },
      scenario: { ...fixtureResult.scenario, entry: { ...fixtureResult.scenario.entry, angleDeg: 10 } },
    })
    expect(framingRangeM(r)).toBeCloseTo(150e3, -2)
  })

  it('uses the whole-Earth view for planet-scale and clamps small events', () => {
    expect(framingRangeM(variant({ regime: 'planetScale' }))).toBe(2.2e7)
    const tiny = variant({
      regime: 'ground',
      fireball: null,
      crater: { ...fixtureResult.crater!, finalDiameterM: q(5) },
      scenario: { ...fixtureResult.scenario, entry: { ...fixtureResult.scenario.entry, angleDeg: 90 } },
    })
    expect(framingRangeM(tiny)).toBe(15e3)
  })
})

describe('simulationWindowS', () => {
  it('starts before the first entry sample and runs a day when a tsunami exists', () => {
    const r = variant({ entry: { ...fixtureResult.entry, profile: [{ tS: -9, altitudeM: 1e5, velocityMS: 2e4, diameterM: 100, energyLossJPerM: 0 }] } })
    expect(simulationWindowS(r)).toEqual({ startS: -11, endS: 86400 })
    expect(simulationWindowS(variant({ tsunami: null })).endS).toBe(21600)
  })
})

describe('framingView', () => {
  it('aims above a low airburst so the incoming trail is in frame', () => {
    const r = variant({ regime: 'airburst', crater: null, fireball: null, entry: { ...fixtureResult.entry, airburstAltitudeM: q(8000) } })
    expect(framingView(r)).toEqual({ headingDeg: 0, pitchDeg: -15, targetHeightM: 15700 })
      const high = variant({ regime: 'airburst', crater: null, fireball: null, entry: { ...fixtureResult.entry, airburstAltitudeM: q(40e3) } })
      expect(framingView(high)!.targetHeightM).toBe(40e3)
  })

  it('has no side view at planet scale and steepens for regional events', () => {
    expect(framingView(variant({ regime: 'planetScale' }))).toBeUndefined()
    const big = variant({ fireball: { ...fixtureResult.fireball!, radiusM: q(200e3) } })
    expect(framingView(big)!.pitchDeg).toBe(-45)
    expect(framingView(big)!.targetHeightM).toBe(20e3)
  })
})