import { describe, expect, it } from 'vitest'
import {
  ancestorUvTransform,
  chooseMercatorLevel,
  geoTileBounds,
  latLonToGeoTile,
  MERCATOR_LAT_LIMIT,
  mercatorCover,
  mercatorX,
  mercatorY,
  mercatorYToLat,
  refineDistance,
  screenSpaceError,
  tileError,
} from './tiling'

const D = Math.PI / 180

describe('geographic tiles', () => {
  it('has two root tiles split at the antimeridian and Greenwich', () => {
    expect(geoTileBounds(0, 0, 0)).toEqual({ west: -Math.PI, south: -Math.PI / 2, east: 0, north: Math.PI / 2 })
    expect(geoTileBounds(0, 1, 0).west).toBe(0)
  })

  it('finds the tile containing a point and the point lies inside its bounds', () => {
    for (const [lat, lon] of [
      [48.2082, 16.3738],
      [-33.86, 151.21],
      [89.99, -179.99],
      [-89.99, 179.99],
      [0, 0],
    ] as const) {
      for (const z of [0, 3, 9, 16]) {
        const t = latLonToGeoTile(lat * D, lon * D, z)
        const b = geoTileBounds(t.z, t.x, t.y)
        expect(lat * D).toBeGreaterThanOrEqual(b.south - 1e-12)
        expect(lat * D).toBeLessThanOrEqual(b.north + 1e-12)
        expect(lon * D).toBeGreaterThanOrEqual(b.west - 1e-12)
        expect(lon * D).toBeLessThanOrEqual(b.east + 1e-12)
      }
    }
  })

  it('matches the EOX Vienna tile at level 14 (row 3804, col 17874)', () => {
    expect(latLonToGeoTile(48.2 * D, 16.37 * D, 14)).toEqual({ z: 14, x: 17874, y: 3804 })
  })

  it('wraps longitudes beyond +-180', () => {
    expect(latLonToGeoTile(10 * D, 190 * D, 2)).toEqual(latLonToGeoTile(10 * D, -170 * D, 2))
  })
})

describe('web mercator', () => {
  it('round-trips latitude and clamps at the mercator limit', () => {
    for (const lat of [-80, -45, 0, 30, 60, 85]) {
      expect(mercatorYToLat(mercatorY(lat * D, 10), 10)).toBeCloseTo(lat * D, 10)
    }
    expect(mercatorY(89 * D, 3)).toBeCloseTo(0, 9)
    expect(mercatorY(-89 * D, 3)).toBeCloseTo(8, 9)
    expect(MERCATOR_LAT_LIMIT / D).toBeCloseTo(85.0511, 4)
  })

  it('maps longitude linearly', () => {
    expect(mercatorX(-Math.PI, 4)).toBe(0)
    expect(mercatorX(0, 4)).toBe(8)
  })

  it('covers a geographic tile with one column and the rows spanning its latitudes', () => {
    const b = geoTileBounds(3, 9, 2) // lon 22.5..45, lat 22.5..45
    const c = mercatorCover(b, 4)
    expect(c.col).toBe(Math.floor(mercatorX((b.west + b.east) / 2, 4)))
    expect(c.rowStart).toBe(Math.floor(mercatorY(b.north, 4)))
    expect(c.rowStart + c.rowCount - 1).toBe(Math.floor(mercatorY(b.south, 4)))
  })

  it('does not add a row for a tile edge exactly on a row boundary', () => {
    // The equator is a mercator row boundary at every level >= 1.
    const north = geoTileBounds(1, 2, 0) // lat 0..90
    const c = mercatorCover(north, 2)
    expect(c.rowStart + c.rowCount - 1).toBe(1)
  })

  it('lowers the level for polar tiles until at most four rows remain', () => {
    const polar = geoTileBounds(7, 10, 2) // lat ~87..85.8 deg, near the limit
    const c = chooseMercatorLevel(polar, 7, 8, 4)
    expect(c.rowCount).toBeLessThanOrEqual(4)
    expect(c.m).toBeLessThanOrEqual(8)
    const tropical = chooseMercatorLevel(geoTileBounds(7, 130, 60), 7, 8, 4)
    expect(tropical.m).toBe(8)
  })
})

describe('uv transforms and screen-space error', () => {
  it('maps a child uv into its ancestor', () => {
    const [sx, sy, ox, oy] = ancestorUvTransform({ z: 5, x: 13, y: 6 }, 3)
    // 4x4 children per level-3 tile; (13, 6) is column 1, row 2 inside its ancestor (3, 1).
    expect([sx, sy, ox, oy]).toEqual([0.25, 0.25, 0.25, 0.5])
    expect(ancestorUvTransform({ z: 4, x: 3, y: 1 }, 4)).toEqual([1, 1, 0, 0])
  })

  it('refines exactly inside the refine distance and halves the error per level', () => {
    const k = 1200 / (2 * Math.tan(22.5 * D))
    const d = refineDistance(7, k, 2)
    expect(screenSpaceError(tileError(7), d, k)).toBeCloseTo(2, 9)
    expect(screenSpaceError(tileError(7), d * 0.9, k)).toBeGreaterThan(2)
    expect(screenSpaceError(tileError(7), d * 1.1, k)).toBeLessThan(2)
    expect(tileError(8)).toBeCloseTo(tileError(7) / 2, 9)
  })
})
