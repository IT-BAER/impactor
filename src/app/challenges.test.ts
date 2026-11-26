import { describe, expect, it } from 'vitest'
import { fixtureResult } from '../ui/fixtures'
import { evaluateChallenge, loadProgress, parseChallenges, recordPass, withinTolerance, type Challenge } from './challenges'

const base: Challenge = {
  id: 'test',
  name: 'Test crater',
  point: { latDeg: 35, lonDeg: -111 },
  description: 'fixture',
  scenario: {
    impactor: { diameterM: 50, densityKgM3: 7800 },
    entry: { velocityMS: 12000, angleDeg: 45, azimuthDeg: 0 },
    target: { rock: 'sedimentary', waterDepthM: 0 },
  },
  goals: [{ quantity: 'finalCraterDiameterM', value: 2000, tolerance: { relative: 0.25 } }],
  sources: [{ citation: 'fixture', supports: 'all' }],
}

describe('withinTolerance', () => {
  it('handles relative, absolute and exact tolerances', () => {
    expect(withinTolerance(1.2, 1, { relative: 0.2 })).toBe(true)
    expect(withinTolerance(1.21, 1, { relative: 0.2 })).toBe(false)
    expect(withinTolerance(105, 100, { absolute: 5 })).toBe(true)
    expect(withinTolerance(NaN, 100, { absolute: 5 })).toBe(false)
    expect(withinTolerance(3, 3, undefined)).toBe(true)
  })
})

describe('evaluateChallenge', () => {
  it('passes when every goal is inside its tolerance', () => {
    // fixture crater 2400 m vs goal 2000 m +-25 %
    const out = evaluateChallenge(base, fixtureResult)
    expect(out.passed).toBe(true)
    expect(out.goals[0]!.actual).toBe(2400)
  })

  it('fails a goal the result does not have and checks the regime', () => {
    const c: Challenge = { ...base, goals: [{ quantity: 'airburstAltitudeM', value: 25000, tolerance: { relative: 0.3 } }, { quantity: 'regime', value: 'ground' }] }
    const out = evaluateChallenge(c, fixtureResult)
    expect(out.goals.map((g) => g.passed)).toEqual([false, true])
    expect(out.goals[0]!.actual).toBeNull()
    expect(out.passed).toBe(false)
  })
})

describe('parseChallenges', () => {
  it('accepts a valid file and rejects bad values with the challenge id in the message', () => {
    expect(parseChallenges({ version: 1, challenges: [base] })).toHaveLength(1)
    const bad = { ...base, scenario: { ...base.scenario, entry: { ...base.scenario.entry, velocityMS: 'fast' } } }
    expect(() => parseChallenges({ version: 1, challenges: [bad] })).toThrow(/test/)
    expect(() => parseChallenges({ version: 2, challenges: [] })).toThrow()
    expect(() => parseChallenges({ version: 1, challenges: [{ ...base, goals: [{ quantity: 'speed', value: 1 }] }] })).toThrow(/unknown goal/)
  })
})

describe('progress storage', () => {
  const memory = () => {
    const m = new Map<string, string>()
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) }
  }

  it('keeps the first pass time and survives corrupt data', () => {
    const s = memory()
    recordPass(s, 'a', new Date('2026-01-01T00:00:00Z'))
    recordPass(s, 'a', new Date('2026-02-01T00:00:00Z'))
    expect(loadProgress(s).completed).toEqual({ a: '2026-01-01T00:00:00.000Z' })
    const broken = { getItem: () => '{not json', setItem: () => undefined }
    expect(loadProgress(broken).completed).toEqual({})
    const full = { getItem: () => null, setItem: () => { throw new Error('quota') } }
    expect(recordPass(full, 'b').completed.b).toBeDefined()
  })
})
