import { Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { needsRebake, REBAKE_DECLINATION_DEG, sunDeclinationDeg } from './cloudBake'

describe('sunDeclinationDeg', () => {
  it('reads the declination from the ECEF z component', () => {
    expect(sunDeclinationDeg(new Vector3(1, 0, 0))).toBeCloseTo(0)
    const june = new Vector3(Math.cos(23.4 * (Math.PI / 180)), 0, Math.sin(23.4 * (Math.PI / 180)))
    expect(sunDeclinationDeg(june)).toBeCloseTo(23.4)
    expect(sunDeclinationDeg(new Vector3(0, 2, -2))).toBeCloseTo(-45)
  })
})

describe('needsRebake', () => {
  it('bakes when nothing was baked yet', () => {
    expect(needsRebake(null, 10)).toBe(true)
  })

  it('keeps the map while the season moves less than the threshold', () => {
    expect(needsRebake(10, 10)).toBe(false)
    expect(needsRebake(10, 10 + REBAKE_DECLINATION_DEG * 0.9)).toBe(false)
    expect(needsRebake(10, 10 - REBAKE_DECLINATION_DEG * 0.9)).toBe(false)
  })

  it('rebakes once the declination moved past the threshold', () => {
    expect(needsRebake(10, 10 + REBAKE_DECLINATION_DEG * 1.1)).toBe(true)
    expect(needsRebake(-20, 20)).toBe(true)
  })

  it('ignores a non-finite sun direction', () => {
    expect(needsRebake(10, Number.NaN)).toBe(false)
  })
})
