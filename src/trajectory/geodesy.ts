import type { GeoPoint } from '../contracts'
import { WGS84_A_M, WGS84_E2, WGS84_F } from './constants'
import { add, scale, type V3 } from './vec'

const DEG = Math.PI / 180
const B_OVER_A = 1 - WGS84_F

export interface Geodetic extends GeoPoint {
  heightM: number
}

export function geodeticToEcef(latDeg: number, lonDeg: number, heightM: number): V3 {
  const lat = latDeg * DEG
  const lon = lonDeg * DEG
  const s = Math.sin(lat)
  const n = WGS84_A_M / Math.sqrt(1 - WGS84_E2 * s * s)
  const c = (n + heightM) * Math.cos(lat)
  return [c * Math.cos(lon), c * Math.sin(lon), (n * (1 - WGS84_E2) + heightM) * s]
}

/** Geodetic latitude (radians) and height for a point at axis distance rhoM and polar coordinate zM. */
function latHeight(rhoM: number, zM: number): [number, number] {
  let lat = Math.atan2(zM, rhoM * (1 - WGS84_E2))
  let h = 0
  // Fixed-point iteration converges by a factor ~e2 per pass at every height.
  for (let i = 0; i < 6; i++) {
    const s = Math.sin(lat)
    const w = Math.sqrt(1 - WGS84_E2 * s * s)
    const n = WGS84_A_M / w
    h = rhoM * Math.cos(lat) + zM * s - WGS84_A_M * w
    lat = Math.atan2(zM, rhoM * (1 - (WGS84_E2 * n) / (n + h)))
  }
  const s = Math.sin(lat)
  h = rhoM * Math.cos(lat) + zM * s - WGS84_A_M * Math.sqrt(1 - WGS84_E2 * s * s)
  return [lat, h]
}

export function heightAboveEllipsoidM(rhoM: number, zM: number): number {
  return latHeight(rhoM, zM)[1]
}

export function ecefToGeodetic(p: readonly number[]): Geodetic {
  const [lat, heightM] = latHeight(Math.hypot(p[0]!, p[1]!), p[2]!)
  return { latDeg: lat / DEG, lonDeg: Math.atan2(p[1]!, p[0]!) / DEG, heightM }
}

/**
 * First point where the ray origin + t*dir (t >= 0) meets the ellipsoid surface.
 * A ray that misses returns its point closest to the ellipsoid instead.
 */
export function rayToSurface(origin: readonly number[], dir: readonly number[]): V3 {
  const k = 1 / B_OVER_A
  const o: V3 = [origin[0]!, origin[1]!, origin[2]! * k]
  const d: V3 = [dir[0]!, dir[1]!, dir[2]! * k]
  const a = d[0] * d[0] + d[1] * d[1] + d[2] * d[2]
  const b = 2 * (o[0] * d[0] + o[1] * d[1] + o[2] * d[2])
  const c = o[0] * o[0] + o[1] * o[1] + o[2] * o[2] - WGS84_A_M * WGS84_A_M
  const disc = b * b - 4 * a * c
  const tNear = disc >= 0 ? (-b - Math.sqrt(disc)) / (2 * a) : -1
  const t = tNear >= 0 ? tNear : Math.max(0, -b / (2 * a))
  return add(origin, scale(dir, t))
}
