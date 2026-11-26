// Hand-made scenarios and a constant-speed front model for the audio tests and harness. Not physics output.
import type { EntrySample, Front, ImpactResult, Regime } from '../contracts'
import { fixtureResult } from '../ui/fixtures'

/** Constant-speed fronts in m/s (airblast, seismic, ejecta, thermal). */
export const FRONT_SPEEDS: Record<Front, number> = { airblast: 340, seismic: 5000, ejecta: 300, thermal: 3e8 }

export function constantSpeedFronts(speeds: Record<Front, number> = FRONT_SPEEDS) {
  return (front: Front, tS: number): number | null => (tS < 0 ? null : speeds[front] * tS)
}

/** Linear descent from 100 km to endAltM over durationS with a bell-shaped energy loss. */
export function entryProfile(endAltM: number, durationS = 12, n = 25): EntrySample[] {
  const out: EntrySample[] = []
  for (let i = 0; i < n; i++) {
    const u = i / (n - 1)
    out.push({
      tS: -durationS * (1 - u),
      altitudeM: 100_000 + (endAltM - 100_000) * u,
      velocityMS: 19_000,
      diameterM: 150,
      energyLossJPerM: 1e9 * Math.exp(-(((u - 0.8) / 0.2) ** 2)) + 1e6,
    })
  }
  return out
}

export function scenarioResult(regime: Regime): ImpactResult {
  const base = fixtureResult
  const endAlt = regime === 'airburst' ? 18_000 : 0
  const entry = { ...base.entry, profile: entryProfile(endAlt) }
  if (regime === 'airburst') {
    return { ...base, regime, entry, crater: null, seismicMagnitude: null, tsunami: null,
      energyMt: { ...base.energyMt, value: 0.5 } }
  }
  if (regime === 'planetScale') {
    return { ...base, regime, entry, crater: null, energyMt: { ...base.energyMt, value: 1e9 },
      planetScale: [{ label: 'x crust melt', ratio: { ...base.energyMt, value: 3 } }] }
  }
  return { ...base, regime, entry }
}
