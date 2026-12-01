import { describe, expect, it } from 'vitest'
import { cloudFades, VOLUMETRIC_FADE_END_M, VOLUMETRIC_FADE_START_M, VOLUMETRIC_OFF_ABOVE_M, VOLUMETRIC_ON_BELOW_M } from './cloudFade'

describe('cloudFades', () => {
  it('uses only volumetric clouds near the ground when available', () => {
    const f = cloudFades(2_000, true, true)
    expect(f.volumetric).toBe(1)
    expect(f.shell).toBe(0)
    expect(f.volumetricActive).toBe(true)
  })

  it('uses only the shell from orbit', () => {
    const f = cloudFades(15e6, true, true)
    expect(f.shell).toBe(1)
    expect(f.volumetric).toBe(0)
    expect(f.volumetricActive).toBe(false)
  })

  it('crossfades in between so the sum covers the transition', () => {
    const f = cloudFades((VOLUMETRIC_FADE_START_M + VOLUMETRIC_FADE_END_M) / 2, true, true)
    expect(f.shell).toBeGreaterThan(0)
    expect(f.shell).toBeLessThan(1)
    expect(f.volumetric).toBeGreaterThan(0)
    expect(f.volumetric).toBeLessThan(1)
    expect(f.shell + f.volumetric).toBeGreaterThanOrEqual(0.99)
  })

  // From about 40 km the volumetric march turns thin cloud edges into pixel grain; at 48 km it covers the view.
  it('leaves the clouds to the shell from 45 km', () => {
    const f = cloudFades(45_000, true, true)
    expect(f.volumetric).toBe(0)
    expect(f.shell).toBe(1)
    expect(cloudFades(30_000, true, true).volumetric).toBeGreaterThan(0.5)
  })

  it('switches volumetric off with hysteresis', () => {
    const mid = (VOLUMETRIC_ON_BELOW_M + VOLUMETRIC_OFF_ABOVE_M) / 2
    expect(cloudFades(mid, true, true).volumetricActive).toBe(true)
    expect(cloudFades(mid, true, false).volumetricActive).toBe(false)
    expect(cloudFades(VOLUMETRIC_OFF_ABOVE_M + 1, true, true).volumetricActive).toBe(false)
    expect(cloudFades(VOLUMETRIC_ON_BELOW_M - 1, true, false).volumetricActive).toBe(true)
  })

  it('without volumetric clouds the shell fades out near the ground', () => {
    expect(cloudFades(3_000, false, false)).toEqual({ shell: 0, volumetric: 0, volumetricActive: false })
    expect(cloudFades(15e6, false, false).shell).toBe(1)
  })
})
