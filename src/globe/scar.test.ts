import { describe, expect, it } from 'vitest'
import { RIM_FALLOFF_LIMIT, scarInfluenceRadius, scarProfile } from './scar'

const R = 1000
const depth = 200
const rim = 50

describe('scarProfile', () => {
  it('is -depth at the centre and +rim at the rim', () => {
    expect(scarProfile(0, R, depth, rim)).toBe(-depth)
    expect(scarProfile(R, R, depth, rim)).toBeCloseTo(rim, 9)
  })

  it('follows a paraboloid inside the crater', () => {
    expect(scarProfile(R / 2, R, depth, rim)).toBeCloseTo(-depth + (depth + rim) * 0.25, 9)
  })

  it('is continuous at the rim and falls off as (r/R)^-3 outside', () => {
    expect(scarProfile(R * 1.0001, R, depth, rim)).toBeCloseTo(rim, 0)
    const at15 = scarProfile(1.5 * R, R, depth, rim)
    const t = 0.5 / (RIM_FALLOFF_LIMIT - 1)
    expect(at15).toBeCloseTo(rim * 1.5 ** -3 * (1 - t * t * (3 - 2 * t)), 9)
    let prev = scarProfile(R, R, depth, rim)
    for (let q = 1.1; q < RIM_FALLOFF_LIMIT; q += 0.1) {
      const h = scarProfile(q * R, R, depth, rim)
      expect(h).toBeLessThan(prev)
      expect(h).toBeGreaterThanOrEqual(0)
      prev = h
    }
  })

  it('is zero beyond the taper and for a zero radius', () => {
    expect(scarProfile(RIM_FALLOFF_LIMIT * R, R, depth, rim)).toBe(0)
    expect(scarProfile(10 * R, R, depth, rim)).toBe(0)
    expect(scarProfile(0, 0, depth, rim)).toBe(0)
  })

  it('reports the influence radius from the largest feature', () => {
    const base = { point: { latDeg: 0, lonDeg: 0 }, craterDiameterM: 2000, craterDepthM: 300, rimHeightM: 60 }
    expect(scarInfluenceRadius({ ...base, scorchRadiusM: 0, ejectaRadiusM: 0 })).toBe(1000 * RIM_FALLOFF_LIMIT)
    expect(scarInfluenceRadius({ ...base, scorchRadiusM: 20000, ejectaRadiusM: 5000 })).toBe(20000)
  })
})
