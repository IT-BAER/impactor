import { describe, expect, it } from 'vitest'
import { physics } from '../physics'
import { challengeScenario, challengeSolution, libraryChallenges } from './challengeData'
import { evaluateChallenge } from './challenges'

describe('challenge library', () => {
  it('loads all challenges, each with an exact date or a geological age', () => {
    expect(libraryChallenges.length).toBeGreaterThanOrEqual(8)
    for (const c of libraryChallenges) expect(Number.isFinite(Date.parse(c.epochUtc ?? '')) || Boolean(c.age), c.id).toBe(true)
  })

  it.each(libraryChallenges.map((c) => [c.id, c] as const))('%s can be solved with this physics core', (_id, c) => {
    const result = physics.computeImpact(challengeScenario(c, challengeSolution(c)))
    const outcome = evaluateChallenge(c, result)
    expect(outcome.goals.filter((g) => !g.passed).map((g) => `${g.goal.quantity}: ${String(g.actual)} vs ${String(g.goal.value)}`)).toEqual([])
  })
})
