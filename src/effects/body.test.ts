import { Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import type { EntrySample, ImpactResult } from '../contracts'
import { bodyState, sunlitShare, type BodyState } from './body'
import { effectsFixtures, fixtureFrontRadiusM } from './fixtures'
import { buildSchedule, EARTH_RADIUS_M } from './schedule'

function fixture(id: string): ImpactResult {
  const f = effectsFixtures().find((x) => x.id === id)
  if (!f) throw new Error(`missing fixture ${id}`)
  return f.result
}

const smp = (): EntrySample => ({ tS: 0, altitudeM: 0, velocityMS: 0, diameterM: 0, energyLossJPerM: 0 })
const st = (): BodyState => ({ visible: false, x: 0, y: 0, z: 0 })

describe('impactor body', () => {
  const r = fixture('chicxulub10km')
  const s = buildSchedule(r, fixtureFrontRadiusM(r))
  const prof = r.entry.profile
  const first = prof[0]!

  it('flies in on the straight path before the entry profile starts', () => {
    const a = bodyState(s, prof, first.tS - 2, smp(), st())
    const b = bodyState(s, prof, first.tS, smp(), st())
    expect(a.visible && b.visible).toBe(true)
    const gap = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)
    expect(gap).toBeCloseTo(2 * first.velocityMS, -1)
    expect(a.z).toBeGreaterThan(b.z)
  })

  it('follows the profile altitude during entry', () => {
    const mid = prof[Math.floor(prof.length / 2)]!
    const b = bodyState(s, prof, mid.tS, smp(), st())
    const alt = Math.hypot(b.x, b.y, b.z + EARTH_RADIUS_M) - EARTH_RADIUS_M
    expect(alt).toBeCloseTo(mid.altitudeM, -2)
  })

  it('is gone at impact, and once the fragment cloud has spread to twice the body', () => {
    expect(bodyState(s, prof, 0, smp(), st()).visible).toBe(false)
    const a = fixture('airburst20m')
    const sa = buildSchedule(a, fixtureFrontRadiusM(a))
    const d0 = a.scenario.impactor.diameterM
    const spread = a.entry.profile.find((p) => p.diameterM >= 2 * d0)!
    expect(spread).toBeDefined()
    expect(bodyState(sa, a.entry.profile, spread.tS + 1e-3, smp(), st()).visible).toBe(false)
    expect(bodyState(sa, a.entry.profile, sa.breakupS!, smp(), st()).visible).toBe(spread.tS > sa.breakupS!)
  })

  it('stays whole through a breakup that barely spreads a large body before impact', () => {
    const late = prof.filter((p) => p.tS < 0).at(-1)!
    expect(late.diameterM).toBeLessThan(2 * r.scenario.impactor.diameterM)
    expect(bodyState(s, prof, late.tS, smp(), st()).visible).toBe(true)
  })
})

describe('Earth shadow on the body', () => {
  it('is lit on the day side and dark behind the Earth', () => {
    const sun = new Vector3(0, 0, 1)
    expect(sunlitShare(0, 0, 100_000, sun)).toBe(1)
    const night = new Vector3(0, 0, -1)
    expect(sunlitShare(0, 0, 100_000, night)).toBe(0)
  })

  it('stays lit past the terminator while the sunlight clears the Earth', () => {
    const sun = new Vector3(-1, 0, -0.01).normalize()
    // 1,000 km up the line of sight to the sun passes far above the ground.
    expect(sunlitShare(0, 0, 1_000_000, sun)).toBe(1)
    expect(sunlitShare(0, 0, 100, new Vector3(-1, 0, -0.2).normalize())).toBe(0)
  })
})
