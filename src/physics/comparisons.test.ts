import { describe, expect, it } from 'vitest'
import { J_PER_KT, J_PER_MT } from './constants'
import { energyComparisons, HISTORICAL_IMPACTS } from './global'
import { sources } from './sources'

describe('energy comparisons', () => {
  it('counts Hiroshima bombs and Tsar Bombas', () => {
    const c = energyComparisons(50 * J_PER_MT)
    expect(c.hiroshima.value).toBeCloseTo((50 * J_PER_MT) / (15 * J_PER_KT), 6)
    expect(c.tsarBomba.value).toBeCloseTo(1, 9)
    expect(c.hiroshima.source.id).toBe('malik1985')
    expect(c.tsarBomba.source.id).toBe('adamsky1994')
  })

  it('picks the recorded impact nearest in log energy', () => {
    expect(energyComparisons(0.4 * J_PER_MT).nearestEvent.name).toBe('Chelyabinsk')
    expect(energyComparisons(5 * J_PER_MT).nearestEvent.name).toBe('Tunguska')
    expect(energyComparisons(2.5e24).nearestEvent.name).toBe('Chicxulub')
    expect(energyComparisons(1).nearestEvent.name).toBe('Chelyabinsk')
  })

  it('gives the energy ratio to the nearest event with its source', () => {
    const chel = HISTORICAL_IMPACTS.find((e) => e.name === 'Chelyabinsk')!
    const c = energyComparisons(2 * chel.energyJ)
    expect(c.nearestEvent.ratio.value).toBeCloseTo(2, 9)
    expect(c.nearestEvent.energyJ.value).toBe(chel.energyJ)
    expect(c.nearestEvent.energyJ.source.id).toBe('brown2013')
  })

  it('cites only registered sources', () => {
    for (const e of HISTORICAL_IMPACTS) expect(sources[e.sourceId], e.name).toBeDefined()
    expect(sources.malik1985).toBeDefined()
    expect(sources.adamsky1994).toBeDefined()
  })
})
