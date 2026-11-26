import type { EntrySample, ImpactResult } from '../contracts'
import { buildSchedule, plumeState, sampleProfile } from '../effects/schedule'

const ENTRY_TOP_M = 100e3
const MIN_RANGE_M = 15e3
const MAX_RANGE_M = 6e6
const PLANET_RANGE_M = 2.2e7

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x))
const DEG = Math.PI / 180
/** Half the vertical field of view of the globe camera (PerspectiveCamera(45, ...) in src/globe). */
const HALF_FOV_V = 22.5 * DEG
/** Narrowest screen the side framing is planned for; wider screens show more at the sides. */
const MIN_ASPECT = 16 / 9
/** The airburst entry is framed from this long before the burst, so the head crosses the frame first. */
const ENTRY_LEAD_S = 4
const FRAME_MARGIN = 1.1

/**
 * Side frame of an airburst that holds, from launch on, the head ENTRY_LEAD_S before the burst, the ground below
 * the burst and the cloud at the end of its rise (top and width), so no camera move is needed while it rises.
 * The view looks across the path, so the path's ground distance is the lateral extent of the frame.
 */
function airburstFrame(result: ImpactResult, pitchDeg: number): { rangeM: number; zHi: number } {
  const burst = result.entry.airburstAltitudeM?.value ?? 0
  let zHi = burst
  let xHi = 0
  const plume = buildSchedule(result, () => null).plume
  if (plume) {
    const end = plumeState(plume, plume.stabS)
    // The volume box (src/effects/volume.ts) reaches 1.3 radii; the noisy outline stays inside it.
    zHi = Math.max(zHi, end.centerZ + 1.3 * end.radiusV)
    xHi = Math.max(xHi, 1.3 * end.radiusH)
  }
  const head: EntrySample = { tS: 0, altitudeM: 0, velocityMS: 0, diameterM: 0, energyLossJPerM: 0 }
  if (sampleProfile(result.entry.profile, -ENTRY_LEAD_S, head)) {
    const angle = clamp(result.scenario.entry.angleDeg, 5, 90) * DEG
    zHi = Math.max(zHi, head.altitudeM)
    xHi = Math.max(xHi, Math.max(0, head.altitudeM - burst) / Math.tan(angle))
  }
  zHi *= FRAME_MARGIN
  xHi *= FRAME_MARGIN
  // Ground a little above the bottom edge.
  const zLo = -0.05 * zHi
  const p = -pitchDeg * DEG
  const up = Math.tan(HALF_FOV_V - p)
  const down = Math.tan(HALF_FOV_V + p)
  // On the target vertical the frame spans R cos p (up + down); the lateral half width at the target is R tan h.
  const rangeV = (zHi - zLo) / (Math.cos(p) * (up + down))
  const rangeL = xHi / (Math.tan(HALF_FOV_V) * MIN_ASPECT)
  const rangeM = Math.max(rangeV, rangeL, 4 * burst)
  return { rangeM, zHi }
}

/** Look-at height that centres the height band [zLo, zHi] above the target in a frame of range R and pitch p (rad, down). */
function centredTarget(zLo: number, zHi: number, rangeM: number, p: number): number {
  const up = Math.tan(HALF_FOV_V - p)
  const down = Math.tan(HALF_FOV_V + p)
  return 0.5 * (zLo + zHi) - rangeM * Math.sin(p) - 0.5 * rangeM * Math.cos(p) * (up - down)
}

function sidePitchDeg(range: number): number {
  // Shallow look for local events, steeper once the view covers a region.
  return -(15 + 30 * smooth((range - 2e5) / 1.8e6))
}

function isAirburst(result: ImpactResult): boolean {
  return result.regime === 'airburst' && result.entry.airburstAltitudeM !== null
}

/** Camera distance from the target that frames the main visible event of this result. */
export function framingRangeM(result: ImpactResult): number {
  if (result.regime === 'planetScale') return PLANET_RANGE_M
  const angle = (clamp(result.scenario.entry.angleDeg, 5, 90) * Math.PI) / 180
  // Ground track of the last 30 km of the entry, so the trail is in view before the burst.
  const trailM = Math.min(30e3 / Math.tan(angle), 150e3)
  let eventM: number
  if (isAirburst(result)) {
    eventM = airburstFrame(result, -15).rangeM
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
  const fireball = result.fireball?.radiusM.value ?? 0
  const pitchDeg = sidePitchDeg(range)
  let targetHeightM = Math.min(0.3 * fireball, 20e3)
  if (isAirburst(result)) {
    // Centre the airburst band for the range actually used (a shallow trail or a steeper pitch can change it).
    const { zHi } = airburstFrame(result, pitchDeg)
    targetHeightM = centredTarget(-0.05 * zHi, zHi, range, -pitchDeg * DEG)
  }
  return { headingDeg: (result.scenario.entry.azimuthDeg + 90) % 360, pitchDeg, targetHeightM }
}

function smooth(x: number): number {
  const t = clamp(x, 0, 1)
  return t * t * (3 - 2 * t)
}