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

export interface FramingView {
  headingDeg: number
  pitchDeg: number
  targetHeightM: number
}

/** Side view across the entry path, looking slightly down at the main event; planet scale looks straight down. */
export function framingView(result: ImpactResult): FramingView | undefined {
  if (result.regime === 'planetScale') return undefined
  const range = framingRangeM(result)
  const burst = result.entry.airburstAltitudeM?.value ?? 0
  const fireball = result.fireball?.radiusM.value ?? 0
  // Low airbursts aim above the burst so the descending trail enters the frame before the flash.
  const targetHeightM = result.regime === 'airburst' ? burst + 0.35 * Math.max(0, 30e3 - burst) : Math.min(0.3 * fireball, 20e3)
  // Shallow look for local events, steeper once the view covers a region.
  const pitchDeg = -(15 + 30 * smooth((range - 2e5) / 1.8e6))
  return { headingDeg: (result.scenario.entry.azimuthDeg + 90) % 360, pitchDeg, targetHeightM }
}

function smooth(x: number): number {
  const t = clamp(x, 0, 1)
  return t * t * (3 - 2 * t)
}