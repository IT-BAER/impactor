import { Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { ecefToGeodetic, geodeticToEcef, rayEllipsoid, WGS84_A, WGS84_B } from './ellipsoid'
import { pickSurface } from './picking'

const D = Math.PI / 180

describe('geodetic conversions', () => {
  it('round-trips ECEF and geodetic coordinates', () => {
    for (const [lat, lon, h] of [
      [0, 0, 0],
      [48.2, 16.37, 180],
      [-89.9, 45, 3000],
      [27.98, 86.92, 8848],
      [-33.9, -151.2, -400],
    ] as const) {
      const p = geodeticToEcef(lat * D, lon * D, h)
      const g = ecefToGeodetic(p.x, p.y, p.z)
      expect(g.lat).toBeCloseTo(lat * D, 11)
      expect(g.lon).toBeCloseTo(lon * D, 11)
      expect(g.height).toBeCloseTo(h, 4)
    }
  })

  it('places the poles on the minor axis', () => {
    expect(geodeticToEcef(Math.PI / 2, 0, 0).z).toBeCloseTo(WGS84_B, 6)
  })
})

describe('ray vs ellipsoid', () => {
  it('hits the equator and the pole at the expected distances', () => {
    expect(rayEllipsoid({ x: 2 * WGS84_A, y: 0, z: 0 }, { x: -1, y: 0, z: 0 })).toBeCloseTo(WGS84_A, 6)
    expect(rayEllipsoid({ x: 0, y: 0, z: 1e7 }, { x: 0, y: 0, z: -1 })).toBeCloseTo(1e7 - WGS84_B, 6)
  })

  it('misses when the ray points away or passes beside the Earth', () => {
    expect(rayEllipsoid({ x: 2 * WGS84_A, y: 0, z: 0 }, { x: 1, y: 0, z: 0 })).toBe(-1)
    expect(rayEllipsoid({ x: 2 * WGS84_A, y: 0, z: 0 }, { x: 0, y: 1, z: 0 })).toBe(-1)
  })

  it('returns the exit distance when the origin is inside', () => {
    expect(rayEllipsoid({ x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 })).toBeCloseTo(WGS84_A, 6)
  })

  it('respects the inflation height', () => {
    expect(rayEllipsoid({ x: 2 * WGS84_A, y: 0, z: 0 }, { x: -1, y: 0, z: 0 }, 1000)).toBeCloseTo(WGS84_A - 1000, 6)
  })
})

describe('pickSurface', () => {
  it('returns the point straight below a camera over flat ground', () => {
    const top = geodeticToEcef(45 * D, 10 * D, 20000)
    const ground = geodeticToEcef(45 * D, 10 * D, 0)
    const origin = new Vector3(top.x, top.y, top.z)
    const dir = new Vector3(ground.x - top.x, ground.y - top.y, ground.z - top.z).normalize()
    const hit = pickSurface(origin, dir, () => 0)!
    expect(hit.geo.lat).toBeCloseTo(45 * D, 9)
    expect(hit.geo.lon).toBeCloseTo(10 * D, 9)
  })

  it('converges onto raised terrain for an oblique ray', () => {
    const top = geodeticToEcef(45 * D, 10 * D, 30000)
    const target = geodeticToEcef(45.2 * D, 10.1 * D, 1500)
    const origin = new Vector3(top.x, top.y, top.z)
    const dir = new Vector3(target.x - top.x, target.y - top.y, target.z - top.z).normalize()
    const hit = pickSurface(origin, dir, () => 1500)!
    const g = ecefToGeodetic(hit.point.x, hit.point.y, hit.point.z)
    expect(Math.abs(g.height - 1500)).toBeLessThan(1)
    expect(hit.geo.lat).toBeCloseTo(45.2 * D, 6)
  })

  it('returns null for a ray into space', () => {
    expect(pickSurface(new Vector3(2e7, 0, 0), new Vector3(0, 0, 1), () => 0)).toBeNull()
  })
})
