import { Body, GeoMoonState, KM_PER_AU, RotationAxis } from 'astronomy-engine'
import type { EntrySpec, GeoPoint } from '../contracts'
import { OMEGA_EARTH_RAD_S } from './constants'
import { exactEqjToEcef } from './ephemeris'
import { ecefToGeodetic, rayToSurface } from './geodesy'
import { dot, mulMat, norm, sub, type V3 } from './vec'

const DEG = Math.PI / 180
const AU_PER_DAY_TO_MS = (KM_PER_AU * 1000) / 86400

export interface EarthEntry {
  point: GeoPoint
  entry: EntrySpec
}

/** Velocity relative to the rotating Earth: v_ecef - omega x r_ecef, omega along the true pole. */
function relativeVelocityEcef(rEcef: V3, vEcefInertial: V3): V3 {
  return [
    vEcefInertial[0] + OMEGA_EARTH_RAD_S * rEcef[1],
    vEcefInertial[1] - OMEGA_EARTH_RAD_S * rEcef[0],
    vEcefInertial[2],
  ]
}

/**
 * Entry conditions at the 100 km crossing. The ground point continues the crossing velocity
 * in a straight line (rotating frame) to the ellipsoid: atmospheric drag and path curvature are ignored.
 */
export function earthEntry(epochMs: number, rEqj: V3, vEqj: V3): EarthEntry {
  const m = exactEqjToEcef(epochMs)
  const rEcef = mulMat(m, rEqj)
  const vRel = relativeVelocityEcef(rEcef, mulMat(m, vEqj))
  const geo = ecefToGeodetic(rEcef)
  const lat = geo.latDeg * DEG
  const lon = geo.lonDeg * DEG
  const east: V3 = [-Math.sin(lon), Math.cos(lon), 0]
  const north: V3 = [-Math.sin(lat) * Math.cos(lon), -Math.sin(lat) * Math.sin(lon), Math.cos(lat)]
  const up: V3 = [Math.cos(lat) * Math.cos(lon), Math.cos(lat) * Math.sin(lon), Math.sin(lat)]
  const velocityMS = norm(vRel)
  const angleDeg = Math.asin(-dot(vRel, up) / velocityMS) / DEG
  const azimuthDeg = ((Math.atan2(dot(vRel, east), dot(vRel, north)) / DEG) % 360 + 360) % 360
  const ground = ecefToGeodetic(rayToSurface(rEcef, vRel))
  return { point: { latDeg: ground.latDeg, lonDeg: ground.lonDeg }, entry: { velocityMS, angleDeg, azimuthDeg } }
}

const rotZ = (v: V3, a: number): V3 => [Math.cos(a) * v[0] + Math.sin(a) * v[1], -Math.sin(a) * v[0] + Math.cos(a) * v[1], v[2]]
const rotX = (v: V3, a: number): V3 => [v[0], Math.cos(a) * v[1] + Math.sin(a) * v[2], -Math.sin(a) * v[1] + Math.cos(a) * v[2]]

/**
 * Selenographic point (IAU WGCCRE 2015 frame) and speed relative to the Moon centre at a hit.
 * The Moon's own rotation (under 5 m/s at its surface) is not subtracted from the speed.
 */
export function moonImpact(epochMs: number, rEqj: V3, vEqj: V3, moonEqjM: V3): { point: GeoPoint; speedMS: number } {
  const date = new Date(epochMs)
  const s = GeoMoonState(date)
  const vMoon: V3 = [s.vx * AU_PER_DAY_TO_MS, s.vy * AU_PER_DAY_TO_MS, s.vz * AU_PER_DAY_TO_MS]
  const axis = RotationAxis(Body.Moon, date)
  const rel = sub(rEqj, moonEqjM)
  const fixed = rotZ(rotX(rotZ(rel, (90 + axis.ra * 15) * DEG), (90 - axis.dec) * DEG), axis.spin * DEG)
  const lonDeg = ((((Math.atan2(fixed[1], fixed[0]) / DEG + 180) % 360) + 360) % 360) - 180
  return {
    point: { latDeg: Math.asin(fixed[2] / norm(fixed)) / DEG, lonDeg },
    speedMS: norm(sub(vEqj, vMoon)),
  }
}
