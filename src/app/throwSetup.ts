import type { GeoPoint, ThrowInput, Vec3 } from '../contracts'
import { exactEqjToEcef } from '../trajectory/ephemeris'
import { mulMatT } from '../trajectory/vec'

const DEG = Math.PI / 180
/** Free fall from 1e9 m takes about 20 days; this leaves room for slow, wide throws. */
export const MAX_THROW_DURATION_S = 60 * 86400

export interface ThrowParams {
  /** Ground point directly below the start position. */
  subPoint: GeoPoint
  /** Start distance from the Earth's centre. */
  distanceM: number
  /** Inertial start speed. */
  speedMS: number
  /** Angle between the velocity and the line to the Earth's centre; 0 = straight down. */
  offsetDeg: number
  /** Direction of the offset in the local horizon at the sub-point, clockwise from north. */
  offsetBearingDeg: number
}

/** Start state in the geocentric J2000 frame (EQJ) for the trajectory module. */
export function throwInput(epochMs: number, p: ThrowParams): ThrowInput {
  const lat = p.subPoint.latDeg * DEG
  const lon = p.subPoint.lonDeg * DEG
  const up: Vec3 = [Math.cos(lat) * Math.cos(lon), Math.cos(lat) * Math.sin(lon), Math.sin(lat)]
  const east: Vec3 = [-Math.sin(lon), Math.cos(lon), 0]
  const north: Vec3 = [-Math.sin(lat) * Math.cos(lon), -Math.sin(lat) * Math.sin(lon), Math.cos(lat)]
  const o = p.offsetDeg * DEG
  const b = p.offsetBearingDeg * DEG
  const dirEcef: Vec3 = [0, 1, 2].map(
    (i) => -Math.cos(o) * up[i]! + Math.sin(o) * (Math.cos(b) * north[i]! + Math.sin(b) * east[i]!),
  ) as unknown as Vec3
  const m = exactEqjToEcef(epochMs)
  const posEqj = mulMatT(m, up.map((x) => x * p.distanceM))
  const dirEqj = mulMatT(m, dirEcef)
  return {
    epochMs,
    positionEqjM: posEqj,
    velocityEqjMS: [dirEqj[0] * p.speedMS, dirEqj[1] * p.speedMS, dirEqj[2] * p.speedMS],
    maxDurationS: MAX_THROW_DURATION_S,
  }
}
