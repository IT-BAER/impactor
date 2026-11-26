import type { ImpactResult } from '../contracts'

const ENTRY_TOP_M = 100e3
const MIN_RANGE_M = 15e3
const MAX_RANGE_M = 6e6
const PLANET_RANGE_M = 2.2e7

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x))

/** Camera distance from the target that frames the main visible event of this result. */
export function framingRangeM(result: ImpactResult): number {
  if (result.regime === 'planetScale') return PLANET_RANGE_M
  const angle = (clamp(result.scenario.entry.angleDeg, 5, 90) * Math.PI) / 180
  // Ground track of the last 30 km of the entry, so the trail is in view before the burst.
  const trailM = Math.min(30e3 / Math.tan(angle), 150e3)
  let eventM: number
  if (result.regime === 'airburst' && result.entry.airburstAltitudeM) {
    eventM = 4 * result.entry.airburstAltitudeM.value
  } else if (result.regime === 'burnup') {
    const last = result.entry.profile[result.entry.profile.length - 1]
    eventM = 3 * (last?.altitudeM ?? ENTRY_TOP_M / 2)
  } else {
    const fireball = result.fireball?.radiusM.value ?? 0
    const crater = result.crater?.finalDiameterM.value ?? 0
    eventM = Math.max(12 * fireball, 40 * crater)
  }
  return clamp(Math.max(eventM, trailM), MIN_RANGE_M, MAX_RANGE_M)
}

/** Simulation window: from the top of the atmosphere to the end of the slowest visible process. */
export function simulationWindowS(result: ImpactResult): { startS: number; endS: number } {
  const first = result.entry.profile[0]?.tS ?? -10
  const startS = Math.min(-3, first - 2)
  const endS = result.tsunami ? 24 * 3600 : 6 * 3600
  return { startS, endS }
}
