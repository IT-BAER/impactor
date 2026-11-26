// WGS84 ellipsoid math on plain numbers (doubles). World frame = ECEF metres.

export const WGS84_A = 6378137
export const WGS84_B = 6356752.314245179
const E2 = 1 - (WGS84_B * WGS84_B) / (WGS84_A * WGS84_A)
const EP2 = (WGS84_A * WGS84_A) / (WGS84_B * WGS84_B) - 1

export const DEG = Math.PI / 180

export interface Xyz {
  x: number
  y: number
  z: number
}

export interface Geodetic {
  lat: number // radians
  lon: number // radians
  height: number // metres above the ellipsoid
}

export function geodeticToEcef(lat: number, lon: number, height: number, out: Xyz = { x: 0, y: 0, z: 0 }): Xyz {
  const sinLat = Math.sin(lat)
  const cosLat = Math.cos(lat)
  const n = WGS84_A / Math.sqrt(1 - E2 * sinLat * sinLat)
  out.x = (n + height) * cosLat * Math.cos(lon)
  out.y = (n + height) * cosLat * Math.sin(lon)
  out.z = (n * (1 - E2) + height) * sinLat
  return out
}

/** Bowring's method with two refinement steps; sub-millimetre for terrestrial heights. */
export function ecefToGeodetic(x: number, y: number, z: number, out: Geodetic = { lat: 0, lon: 0, height: 0 }): Geodetic {
  const p = Math.hypot(x, y)
  const lon = Math.atan2(y, x)
  if (p < 1e-9) {
    out.lat = z >= 0 ? Math.PI / 2 : -Math.PI / 2
    out.lon = 0
    out.height = Math.abs(z) - WGS84_B
    return out
  }
  let beta = Math.atan2(z * WGS84_A, p * WGS84_B)
  let lat = 0
  for (let i = 0; i < 3; i++) {
    const sb = Math.sin(beta)
    const cb = Math.cos(beta)
    lat = Math.atan2(z + EP2 * WGS84_B * sb * sb * sb, p - E2 * WGS84_A * cb * cb * cb)
    beta = Math.atan2(WGS84_B * Math.sin(lat), WGS84_A * Math.cos(lat))
  }
  const sinLat = Math.sin(lat)
  const n = WGS84_A / Math.sqrt(1 - E2 * sinLat * sinLat)
  const cosLat = Math.cos(lat)
  out.height = Math.abs(cosLat) > 1e-6 ? p / cosLat - n : Math.abs(z) / Math.abs(sinLat) - n * (1 - E2)
  out.lat = lat
  out.lon = lon
  return out
}

/** Geodetic surface normal (unit "up") at a latitude/longitude. */
export function geodeticNormal(lat: number, lon: number, out: Xyz = { x: 0, y: 0, z: 0 }): Xyz {
  const c = Math.cos(lat)
  out.x = c * Math.cos(lon)
  out.y = c * Math.sin(lon)
  out.z = Math.sin(lat)
  return out
}

/** East, north, up unit vectors at a latitude/longitude. */
export function enuBasis(lat: number, lon: number): { east: Xyz; north: Xyz; up: Xyz } {
  const sl = Math.sin(lat)
  const cl = Math.cos(lat)
  const so = Math.sin(lon)
  const co = Math.cos(lon)
  return {
    east: { x: -so, y: co, z: 0 },
    north: { x: -sl * co, y: -sl * so, z: cl },
    up: { x: cl * co, y: cl * so, z: sl },
  }
}

/**
 * Nearest positive distance along a ray to the ellipsoid inflated by `height`, or -1 on a miss.
 * The direction need not be normalised; the result is in units of the direction length.
 */
export function rayEllipsoid(origin: Xyz, dir: Xyz, height = 0): number {
  const a = WGS84_A + height
  const b = WGS84_B + height
  const ox = origin.x / a
  const oy = origin.y / a
  const oz = origin.z / b
  const dx = dir.x / a
  const dy = dir.y / a
  const dz = dir.z / b
  const qa = dx * dx + dy * dy + dz * dz
  const qb = 2 * (ox * dx + oy * dy + oz * dz)
  const qc = ox * ox + oy * oy + oz * oz - 1
  const disc = qb * qb - 4 * qa * qc
  if (disc < 0 || qa === 0) return -1
  const s = Math.sqrt(disc)
  const t0 = (-qb - s) / (2 * qa)
  const t1 = (-qb + s) / (2 * qa)
  if (t0 > 0) return t0
  if (t1 > 0) return t1
  return -1
}
