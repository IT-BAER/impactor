import type { GeoPoint, ImpactResult, Regime, RockType } from '../contracts'

export type GoalQuantity =
  | 'airburstAltitudeM'
  | 'energyMt'
  | 'finalCraterDiameterM'
  | 'transientCraterDiameterM'
  | 'breakupAltitudeM'
  | 'regime'

export type Tolerance = { relative: number } | { absolute: number }

export interface ChallengeGoal {
  quantity: GoalQuantity
  /** Number for measured quantities, a regime name for 'regime'. */
  value: number | Regime
  tolerance?: Tolerance
  note?: string
}

export interface Challenge {
  id: string
  name: string
  date?: string
  /** Geological age for prehistoric events, e.g. "49 +- 3 ka". */
  age?: string
  point: GeoPoint
  description: string
  scenario: {
    impactor: { diameterM: number; densityKgM3: number; strengthPa?: number }
    entry: { velocityMS: number; angleDeg: number; azimuthDeg: number }
    target: { rock: RockType; waterDepthM: number }
  }
  goals: ChallengeGoal[]
  sources: { citation: string; doi?: string; url?: string; supports: string }[]
}

export interface GoalOutcome {
  goal: ChallengeGoal
  /** Simulated value; null when the result has no such quantity (e.g. no crater for an airburst). */
  actual: number | Regime | null
  passed: boolean
}

export interface ChallengeOutcome {
  challengeId: string
  passed: boolean
  goals: GoalOutcome[]
}

function measured(result: ImpactResult, q: Exclude<GoalQuantity, 'regime'>): number | null {
  switch (q) {
    case 'airburstAltitudeM':
      return result.entry.airburstAltitudeM?.value ?? null
    case 'breakupAltitudeM':
      return result.entry.breakupAltitudeM?.value ?? null
    case 'energyMt':
      return result.energyMt.value
    case 'finalCraterDiameterM':
      return result.crater?.finalDiameterM.value ?? null
    case 'transientCraterDiameterM':
      return result.crater?.transientDiameterM.value ?? null
  }
}

export function withinTolerance(actual: number, expected: number, tol: Tolerance | undefined): boolean {
  if (!Number.isFinite(actual)) return false
  if (!tol) return actual === expected
  if ('relative' in tol) return Math.abs(actual - expected) <= tol.relative * Math.abs(expected)
  return Math.abs(actual - expected) <= tol.absolute
}

/** A challenge passes when every goal is met by the physics result. */
export function evaluateChallenge(challenge: Challenge, result: ImpactResult): ChallengeOutcome {
  const goals = challenge.goals.map((goal): GoalOutcome => {
    if (goal.quantity === 'regime') return { goal, actual: result.regime, passed: result.regime === goal.value }
    const actual = measured(result, goal.quantity)
    const passed = actual !== null && typeof goal.value === 'number' && withinTolerance(actual, goal.value, goal.tolerance)
    return { goal, actual, passed }
  })
  return { challengeId: challenge.id, passed: goals.length > 0 && goals.every((g) => g.passed), goals }
}

/** Rejects malformed challenge files at load time instead of failing during play. */
export function parseChallenges(json: unknown): Challenge[] {
  const root = json as { version?: unknown; challenges?: unknown }
  if (root?.version !== 1 || !Array.isArray(root.challenges)) throw new Error('challenges: expected {version: 1, challenges: [...]}')
  const quantities: GoalQuantity[] = ['airburstAltitudeM', 'energyMt', 'finalCraterDiameterM', 'transientCraterDiameterM', 'breakupAltitudeM', 'regime']
  return root.challenges.map((c: Challenge, i: number) => {
    const where = `challenges[${i}] (${String(c?.id)})`
    const finite = (x: unknown) => typeof x === 'number' && Number.isFinite(x)
    if (typeof c?.id !== 'string' || typeof c.name !== 'string') throw new Error(`${where}: id and name are required`)
    if (!finite(c.point?.latDeg) || !finite(c.point?.lonDeg)) throw new Error(`${where}: point is invalid`)
    const s = c.scenario
    for (const x of [s?.impactor?.diameterM, s?.impactor?.densityKgM3, s?.entry?.velocityMS, s?.entry?.angleDeg, s?.entry?.azimuthDeg, s?.target?.waterDepthM]) {
      if (!finite(x)) throw new Error(`${where}: scenario has a missing or non-numeric value`)
    }
    if (s.target.rock !== 'sedimentary' && s.target.rock !== 'crystalline') throw new Error(`${where}: rock must be sedimentary or crystalline`)
    if (!Array.isArray(c.goals) || c.goals.length === 0) throw new Error(`${where}: at least one goal is required`)
    for (const g of c.goals) {
      if (!quantities.includes(g.quantity)) throw new Error(`${where}: unknown goal quantity ${String(g.quantity)}`)
      if (g.quantity !== 'regime' && !finite(g.value)) throw new Error(`${where}: goal ${g.quantity} needs a numeric value`)
    }
    return c
  })
}

const STORAGE_KEY = 'impactor.challenges.v1'

export interface ChallengeProgress {
  /** challengeId -> ISO time of the first pass. */
  completed: Record<string, string>
}

export function loadProgress(storage: Pick<Storage, 'getItem'>): ChallengeProgress {
  try {
    const raw = storage.getItem(STORAGE_KEY)
    const parsed = raw ? (JSON.parse(raw) as ChallengeProgress) : null
    if (parsed && typeof parsed.completed === 'object' && parsed.completed !== null) return { completed: { ...parsed.completed } }
  } catch {
    // Corrupt or blocked storage: start fresh rather than break the game.
  }
  return { completed: {} }
}

export function recordPass(storage: Pick<Storage, 'getItem' | 'setItem'>, challengeId: string, now = new Date()): ChallengeProgress {
  const p = loadProgress(storage)
  if (!p.completed[challengeId]) p.completed[challengeId] = now.toISOString()
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(p))
  } catch {
    // Storage full or disabled: progress stays for this page only.
  }
  return p
}
