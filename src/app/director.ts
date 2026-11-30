import type { EntrySample, ImpactResult } from '../contracts'
import { buildSchedule, EARTH_RADIUS_M, plumeState, sampleProfile, steamState } from '../effects/schedule'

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
/** Share of the half width left clear by the side panels (app.css grid 320 px | 1fr | 380 px) at 1366 to 1920 px. */
const CLEAR_HALF_WIDTH = 0.45
/** Share of the half height left clear by the top bar and the timeline (about 0.75 at 737 to 1200 px). */
const CLEAR_HALF_HEIGHT = 0.75
/** Eased move from the entry frame in to the cloud after an airburst. */
const POST_BURST_MOVE_S = 4

/** The canvas shape and the shares (0 to 1) of its half width and half height around the centre that are free of UI. */
export interface Frame {
  aspect: number
  clearHalfWidth: number
  clearHalfHeight: number
}

const DEFAULT_FRAME: Frame = { aspect: MIN_ASPECT, clearHalfWidth: CLEAR_HALF_WIDTH, clearHalfHeight: CLEAR_HALF_HEIGHT }

function checkFrame(f: Frame): Frame {
  const share = (x: number) => Number.isFinite(x) && x > 0 && x <= 1
  if (!Number.isFinite(f.aspect) || f.aspect <= 0 || !share(f.clearHalfWidth) || !share(f.clearHalfHeight)) {
    throw new RangeError('frame needs aspect > 0 and clear shares in (0, 1]')
  }
  return f
}

/** Half field of view (rad) of the clear part of the height. */
const clearHalfFov = (f: Frame) => Math.atan(f.clearHalfHeight * Math.tan(HALF_FOV_V))

/**
 * Side frame of an airburst that holds the head ENTRY_LEAD_S before the burst (unless `lead` is false), the ground
 * below the burst and the cloud at the end of its rise (top and width). Lateral extents stay between the side panels.
 * The view looks across the path, so the path's ground distance is the lateral extent of the frame.
 */
function airburstFrame(result: ImpactResult, pitchDeg: number, frame: Frame, lead = true): { rangeM: number; zHi: number } {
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
  if (lead && sampleProfile(result.entry.profile, -ENTRY_LEAD_S, head)) {
    const angle = clamp(result.scenario.entry.angleDeg, 5, 90) * DEG
    zHi = Math.max(zHi, head.altitudeM)
    xHi = Math.max(xHi, Math.max(0, head.altitudeM - burst) / Math.tan(angle))
  }
  zHi *= FRAME_MARGIN
  xHi *= FRAME_MARGIN
  return { rangeM: Math.max(bandRange(zHi, xHi, pitchDeg, frame), 4 * burst), zHi }
}

/** Range that holds the height band [-0.05 zHi, zHi] above the target and the lateral half width xHi in the clear part. */
function bandRange(zHi: number, xHi: number, pitchDeg: number, frame: Frame): number {
  // Ground a little above the bottom edge.
  const zLo = -0.05 * zHi
  const p = -pitchDeg * DEG
  const fov = clearHalfFov(frame)
  const up = Math.tan(fov - p)
  const down = Math.tan(fov + p)
  // On the target vertical the frame spans R cos p (up + down); the lateral half width at the target is R tan h.
  const rangeV = (zHi - zLo) / (Math.cos(p) * (up + down))
  const rangeL = xHi / (Math.tan(HALF_FOV_V) * frame.aspect * frame.clearHalfWidth)
  return Math.max(rangeV, rangeL)
}

/** Whether a point `lateralM` across the view at `heightM` above the target lies between the side panels of a shot. */
function laterallyClear(rangeM: number, v: FramingView, lateralM: number, heightM: number, frame: Frame): boolean {
  const p = -v.pitchDeg * DEG
  const dz = heightM - (v.targetHeightM + rangeM * Math.sin(p))
  const depth = rangeM * Math.cos(p) * Math.cos(p) - dz * Math.sin(p)
  return depth > 0 && Math.abs(lateralM / depth) <= Math.tan(HALF_FOV_V) * frame.aspect * frame.clearHalfWidth
}

/**
 * Ground impact whose cloud (or steam column) would grow wider than the launch frame or over the camera: an eased move
 * out, started before that, to a frame holding the cloud at the end of its rise from outside. Null otherwise.
 */
function groundCloudShot(result: ImpactResult, frame: Frame): Shot | null {
  if (result.regime !== 'ground') return null
  const s = buildSchedule(result, () => null)
  const plume = s.plume
  if (!plume) return null
  const water = s.water
  // Height and half width of the cloud boxes, which reach 1.3 radii (src/effects/volume.ts).
  const box = (tS: number) => {
    const c = plumeState(plume, tS)
    let xHi = 1.3 * c.radiusH
    let zHi = c.centerZ + 1.3 * c.radiusV
    let wideZ = c.centerZ
    const over = (x: number, z: number) => (x / (1.3 * c.radiusH)) ** 2 + ((z - c.centerZ) / (1.3 * c.radiusV)) ** 2 <= 1
    if (water && tS >= water.steamStartS) {
      const w = steamState(water, tS)
      if (1.3 * w.radiusH > xHi) {
        xHi = 1.3 * w.radiusH
        wideZ = w.centerZ
      }
      zHi = Math.max(zHi, w.centerZ + 1.3 * w.radiusV)
    }
    return { xHi, zHi, wideZ, over }
  }
  const end = box(plume.stabS)
  if (water) {
    const w = steamState(water, water.steamStartS + water.steamRiseS)
    end.xHi = Math.max(end.xHi, 1.3 * w.radiusH)
    end.zHi = Math.max(end.zHi, w.centerZ + 1.3 * w.radiusV)
  }
  const zHi = end.zHi * FRAME_MARGIN
  const xHi = end.xHi * FRAME_MARGIN
  const first = bandRange(zHi, xHi, sidePitchDeg(0), frame)
  const pitchDeg = sidePitchDeg(first)
  const rangeM = clamp(Math.max(first, bandRange(zHi, xHi, pitchDeg, frame)), MIN_RANGE_M, MAX_RANGE_M)
  const launchRange = framingRangeM(result, frame)
  const launchView = framingView(result, frame)
  if (!launchView || rangeM <= launchRange) return null
  // First time the growing cloud spills under the side panels or reaches the launch camera.
  const pL = -launchView.pitchDeg * DEG
  const camX = launchRange * Math.cos(pL)
  const camZ = launchView.targetHeightM + launchRange * Math.sin(pL)
  const steps = 400
  let crossS: number | null = null
  for (let i = 0; i <= steps; i++) {
    const t = (i / steps) * plume.stabS
    const b = box(t)
    if (!laterallyClear(launchRange, launchView, b.xHi, b.wideZ, frame) || b.over(camX, camZ)) {
      crossS = t
      break
    }
  }
  if (crossS === null) return null
  return {
    atS: Math.max(0, crossS - POST_BURST_MOVE_S / 2),
    durationS: POST_BURST_MOVE_S,
    rangeM,
    view: { headingDeg: launchView.headingDeg, pitchDeg, targetHeightM: centredTarget(-0.05 * zHi, zHi, rangeM, -pitchDeg * DEG, frame) },
  }
}

/** Look-at height that centres the height band [zLo, zHi] above the target in a frame of range R and pitch p (rad, down). */
function centredTarget(zLo: number, zHi: number, rangeM: number, p: number, frame: Frame): number {
  const fov = clearHalfFov(frame)
  const up = Math.tan(fov - p)
  const down = Math.tan(fov + p)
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
export function framingRangeM(result: ImpactResult, frame: Frame = DEFAULT_FRAME): number {
  checkFrame(frame)
  if (result.regime === 'planetScale') return PLANET_RANGE_M
  const angle = (clamp(result.scenario.entry.angleDeg, 5, 90) * Math.PI) / 180
  // Ground track of the last 30 km of the entry, so the trail is in view before the burst.
  const trailM = Math.min(30e3 / Math.tan(angle), 150e3)
  let eventM: number
  if (isAirburst(result)) {
    eventM = airburstFrame(result, -15, frame).rangeM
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
  const p0 = result.entry.profile[0]
  const first = p0?.tS ?? -10
  // The intact body flies in from space for ten of its diameters, so a large one is seen coming (2 s to 60 s).
  const approachS = p0 && p0.velocityMS > 0 ? clamp((10 * p0.diameterM) / p0.velocityMS, 2, 60) : 2
  const startS = Math.min(-3, first - approachS)
  const endS = result.tsunami ? 24 * 3600 : 6 * 3600
  return { startS, endS }
}

/** Smallest body that gets an approach shot: below this it crosses the frame in well under a second. */
const APPROACH_MIN_DIAMETER_M = 5e3

export interface ApproachShot {
  /** Ground point under the aim point: bearing and great-circle distance from the target. */
  bearingDeg: number
  groundDistanceM: number
  rangeM: number
  view: FramingView
  /** Simulation time at which the camera leaves for the main framing, just before entry. */
  endS: number
}

/**
 * Side view of the intact body flying in, aimed where it is halfway through its approach, at seven diameters so
 * it crosses the frame; null for bodies too small to see.
 */
export function approachShot(result: ImpactResult): ApproachShot | null {
  const p0 = result.entry.profile[0]
  if (!p0 || p0.diameterM < APPROACH_MIN_DIAMETER_M || !(p0.velocityMS > 0)) return null
  const tAim = (simulationWindowS(result).startS + p0.tS) / 2
  const path = buildSchedule(result, () => null).path
  const p = path.point(path.lengthAtAltitude(p0.altitudeM) + p0.velocityMS * (p0.tS - tAim), [0, 0, 0])
  const h = Math.hypot(p[0], p[1])
  const zc = p[2] + EARTH_RADIUS_M
  return {
    bearingDeg: (((Math.atan2(p[0], p[1]) / DEG) % 360) + 360) % 360,
    groundDistanceM: EARTH_RADIUS_M * Math.atan2(h, zc),
    rangeM: clamp(7 * p0.diameterM, MIN_RANGE_M, MAX_RANGE_M),
    view: { headingDeg: (result.scenario.entry.azimuthDeg + 90) % 360, pitchDeg: -8, targetHeightM: Math.hypot(h, zc) - EARTH_RADIUS_M },
    endS: p0.tS - 0.5,
  }
}

export interface FramingView {
  headingDeg: number
  pitchDeg: number
  targetHeightM: number
}

/** Side view across the entry path, looking slightly down at the main event; planet scale looks straight down. */
export function framingView(result: ImpactResult, frame: Frame = DEFAULT_FRAME): FramingView | undefined {
  checkFrame(frame)
  if (result.regime === 'planetScale') return undefined
  const range = framingRangeM(result, frame)
  const fireball = result.fireball?.radiusM.value ?? 0
  const pitchDeg = sidePitchDeg(range)
  let targetHeightM = Math.min(0.3 * fireball, 20e3)
  if (isAirburst(result)) {
    // Centre the airburst band for the range actually used (a shallow trail or a steeper pitch can change it).
    const { zHi } = airburstFrame(result, pitchDeg, frame)
    targetHeightM = centredTarget(-0.05 * zHi, zHi, range, -pitchDeg * DEG, frame)
  }
  return { headingDeg: (result.scenario.entry.azimuthDeg + 90) % 360, pitchDeg, targetHeightM }
}

export interface Shot {
  /** Simulation time at which the camera starts the move. */
  atS: number
  durationS: number
  rangeM: number
  view: FramingView
}

/**
 * Second shot of an airburst: once the head is gone, an eased move in to the cloud frame (ground below the burst,
 * cloud top and width at the end of its rise). A ground impact moves out only when its cloud outgrows the launch frame.
 */
export function postBurstShot(result: ImpactResult, frame: Frame = DEFAULT_FRAME): Shot | null {
  checkFrame(frame)
  if (!isAirburst(result)) return groundCloudShot(result, frame)
  const rangeM = clamp(airburstFrame(result, sidePitchDeg(0), frame, false).rangeM, MIN_RANGE_M, MAX_RANGE_M)
  const pitchDeg = sidePitchDeg(rangeM)
  const { zHi } = airburstFrame(result, pitchDeg, frame, false)
  const atS = Math.max(0, result.entry.profile[result.entry.profile.length - 1]?.tS ?? 0)
  return {
    atS,
    durationS: POST_BURST_MOVE_S,
    rangeM,
    view: { headingDeg: (result.scenario.entry.azimuthDeg + 90) % 360, pitchDeg, targetHeightM: centredTarget(-0.05 * zHi, zHi, rangeM, -pitchDeg * DEG, frame) },
  }
}

function smooth(x: number): number {
  const t = clamp(x, 0, 1)
  return t * t * (3 - 2 * t)
}