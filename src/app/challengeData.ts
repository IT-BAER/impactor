import type { Scenario } from '../contracts'
import { parseChallenges, type Challenge } from './challenges'
import data from './data/challenges.json'

type Solution = Pick<Challenge['scenario'], 'impactor' | 'entry'>

/** Challenge as published in docs/science/challenges.json; extra research fields are optional. */
export interface LibraryChallenge extends Challenge {
  epochUtc?: string
  /** Whether the published estimate meets the goals in this model. */
  modelCheck?: { passes: boolean }
  /** Nearby inputs that meet every goal when the published estimate does not. */
  referenceSolution?: Solution
}

export const libraryChallenges = parseChallenges(data) as LibraryChallenge[]

/** Inputs known to meet the goals: the published estimate, or the reference solution when that misses. */
export function challengeSolution(c: LibraryChallenge): Solution {
  return c.modelCheck?.passes === false && c.referenceSolution ? c.referenceSolution : c.scenario
}

export function challengeScenario(c: Challenge, s: Solution): Scenario {
  return { impactor: { ...s.impactor }, entry: { ...s.entry }, target: { point: c.point, rock: c.scenario.target.rock, waterDepthM: c.scenario.target.waterDepthM } }
}
