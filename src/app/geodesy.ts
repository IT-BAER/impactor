import type { GeoPoint } from '../contracts'
import { EARTH_RADIUS_M } from '../data/geo'

const DEG = Math.PI / 180

/** Point reached from `start` after `distanceM` along the great circle with initial bearing `bearingDeg`. */
export function destinationPoint(start: GeoPoint, bearingDeg: number, distanceM: number): GeoPoint {
  const d = distanceM / EARTH_RADIUS_M
  const b = bearingDeg * DEG
  const lat1 = start.latDeg * DEG
  const lon1 = start.lonDeg * DEG
  const sinLat2 = Math.sin(lat1) * Math.cos(d) + Math.cos(lat1) * Math.sin(d) * Math.cos(b)
  const lat2 = Math.asin(Math.max(-1, Math.min(1, sinLat2)))
  const lon2 = lon1 + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(lat1), Math.cos(d) - Math.sin(lat1) * sinLat2)
  return { latDeg: lat2 / DEG, lonDeg: ((((lon2 / DEG + 180) % 360) + 360) % 360) - 180 }
}

/** Closed ring of `segments` points at `radiusM` around `center`; radius is capped below the antipode. */
export function geodesicRing(center: GeoPoint, radiusM: number, segments: number): GeoPoint[] {
  const r = Math.min(radiusM, Math.PI * EARTH_RADIUS_M * 0.999)
  const out: GeoPoint[] = []
  for (let i = 0; i < segments; i++) out.push(destinationPoint(center, (360 * i) / segments, r))
  return out
}
