import { describe, expect, it } from 'vitest'
import { gridTileFile } from '../../scripts/data/lib/pyramid'
import { createElevationService } from './elevation'
import { GridEncoding, INT16_NO_DATA } from './format'
import type { TiledGridInfo } from './manifest'
import { memoryFetchFile, testManifest } from './test-helpers'

// Global 1 deg grid (4 x 2 tiles of 90 deg) with elev = 10 lat + 2 lon (-180 <= lon < 180 cell centres).
const globalBase = { cellDeg: 1, width: 360, height: 180, westDeg: -180, northDeg: 90 }
// Coastal 0.1 deg grid, one 5 deg tile at 45..50 N, 0..5 E, elev = 100 + 20 lat; one no-data cell.
const coastBase = { cellDeg: 0.1, width: 3600, height: 1800, westDeg: -180, northDeg: 90 }
const COAST_TY = 8
const COAST_TX = 36

function build() {
  const files = new Map<string, Uint8Array>()
  const global: TiledGridInfo = {
    id: 'global', description: '', ...globalBase, tileWidth: 90, tileHeight: 90, path: 'elev/g/{ty}_{tx}.bin.gz',
    tiles: [], encoding: 'int16', filter: 'row-delta-byte-planes', unit: 'm',
  }
  for (let ty = 0; ty < 2; ty++) {
    for (let tx = 0; tx < 4; tx++) {
      const v = new Int16Array(90 * 90)
      for (let r = 0; r < 90; r++) {
        for (let c = 0; c < 90; c++) {
          const lat = 90 - (ty * 90 + r + 0.5)
          const lon = -180 + tx * 90 + c + 0.5
          v[r * 90 + c] = Math.round(10 * lat + 2 * lon)
        }
      }
      files.set(`elev/g/${ty}_${tx}.bin.gz`, gridTileFile(globalBase, 1, 90, 90, ty, tx, new Uint16Array(v.buffer), GridEncoding.Int16, 1, 0))
      global.tiles.push(`${ty}_${tx}`)
    }
  }
  const coast: TiledGridInfo = {
    ...global, id: 'coast', ...coastBase, tileWidth: 50, tileHeight: 50, path: 'elev/c/{ty}_{tx}.bin.gz', tiles: [`${COAST_TY}_${COAST_TX}`],
  }
  const v = new Int16Array(50 * 50)
  for (let r = 0; r < 50; r++) {
    for (let c = 0; c < 50; c++) v[r * 50 + c] = Math.round(100 + 20 * (50 - (r + 0.5) * 0.1))
  }
  v[10 * 50 + 10] = INT16_NO_DATA
  files.set(`elev/c/${COAST_TY}_${COAST_TX}.bin.gz`, gridTileFile(coastBase, 0.1, 50, 50, COAST_TY, COAST_TX, new Uint16Array(v.buffer), GridEncoding.Int16, 1, 0))
  files.set('manifest.json', new TextEncoder().encode(JSON.stringify(testManifest({ global, coast }))))
  return createElevationService(memoryFetchFile(files))
}

describe('elevation service', () => {
  it('bilinear interpolation on the global grid is exact for a linear field', async () => {
    const s = build()
    expect(await s.elevationAt({ latDeg: -33.3, lonDeg: 151.2 })).toBeCloseTo(10 * -33.3 + 2 * 151.2, 6)
    expect(await s.elevationAt({ latDeg: 10.25, lonDeg: -60.75 })).toBeCloseTo(102.5 - 121.5, 6)
  })

  it('uses the fine coastal tile where it exists', async () => {
    const s = build()
    expect(await s.elevationAt({ latDeg: 47.33, lonDeg: 2.21 })).toBeCloseTo(100 + 20 * 47.33, 6)
  })

  it('falls back to the global grid at no-data cells and outside coastal tiles', async () => {
    const s = build()
    // Cell row 10, col 10 of the coastal tile is centred at 48.95 N, 1.05 E.
    expect(await s.elevationAt({ latDeg: 48.93, lonDeg: 1.07 })).toBeCloseTo(10 * 48.93 + 2 * 1.07, 6)
    expect(await s.elevationAt({ latDeg: 40, lonDeg: 2 })).toBeCloseTo(404, 6)
  })

  it('wraps longitude across the antimeridian', async () => {
    const s = build()
    // Between col 359 (179.5: 2*179.5) and col 0 (-179.5: 2*-179.5), halfway at lon 180.
    expect(await s.elevationAt({ latDeg: 0.5, lonDeg: 180 })).toBeCloseTo(5, 6)
    expect(await s.elevationAt({ latDeg: 0.5, lonDeg: -180 })).toBeCloseTo(5, 6)
  })

  it('water depth is max(0, -elevation)', async () => {
    const s = build()
    expect(await s.waterDepthAt({ latDeg: -40.5, lonDeg: 0.5 })).toBeCloseTo(404, 6)
    expect(await s.waterDepthAt({ latDeg: 40.5, lonDeg: 0.5 })).toBe(0)
  })

  it('global grid matches the GeoGrid contract (row 0 = north, column 0 = west)', async () => {
    const g = await build().globalGrid()
    expect([g.width, g.height, g.westDeg, g.southDeg, g.eastDeg, g.northDeg]).toEqual([360, 180, -180, -90, 180, 90])
    expect(g.data[0]).toBe(Math.round(10 * 89.5 + 2 * -179.5))
    expect(g.data[179 * 360 + 359]).toBe(Math.round(10 * -89.5 + 2 * 179.5))
  })
})
