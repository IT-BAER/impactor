import { describe, expect, it } from 'vitest'
import { displayUnit } from './parameters'

describe('displayUnit', () => {
  it('shows SI-derived units in metric', () => {
    expect(displayUnit('velocityMS', 'metric')).toEqual({ unit: 'km/s', scale: 1000 })
    expect(displayUnit('strengthPa', 'metric')).toEqual({ unit: 'MPa', scale: 1e6 })
  })

  it('converts to feet, lb/ft³, mi/s and psi in imperial', () => {
    expect(100 / displayUnit('diameterM', 'imperial').scale).toBeCloseTo(328.084, 3)
    expect(3000 / displayUnit('densityKgM3', 'imperial').scale).toBeCloseTo(187.284, 2)
    expect(20000 / displayUnit('velocityMS', 'imperial').scale).toBeCloseTo(12.4274, 3)
    expect(1e6 / displayUnit('strengthPa', 'imperial').scale).toBeCloseTo(145.038, 2)
    expect(displayUnit('angleDeg', 'imperial')).toEqual({ unit: '°', scale: 1 })
  })
})
