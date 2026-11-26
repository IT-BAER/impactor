import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fromFile } from 'geotiff'
import { describe, expect, it } from 'vitest'
import { createElevationService } from '../../src/data/elevation'
import { distanceM } from '../../src/data/geo'
import type { FetchFile } from '../../src/data/manifest'
import { createPlacesService } from '../../src/data/places'
import { createPopulationService } from '../../src/data/population'
import { OUT_DIR, SOURCES } from './common'

// Checks against the built public/data and, independently, the raw source rasters; skipped if either is absent.
const built = existsSync(join(OUT_DIR, 'manifest.json'))
const fetchFile: FetchFile = async (p) => readFileSync(join(OUT_DIR, p))

async function readWindow(path: string, latMin: number, latMax: number, lonMin: number, lonMax: number) {
  const tiff = await fromFile(path)
  const img = await tiff.getImage()
  const [west, , , north] = img.getBoundingBox() as [number, number, number, number]
  const [rx, ry] = img.getResolution() as [number, number]
  const c0 = Math.floor((lonMin - west) / rx)
  const c1 = Math.ceil((lonMax - west) / rx)
  const r0 = Math.floor((north - latMax) / -ry)
  const r1 = Math.ceil((north - latMin) / -ry)
  const data = (await img.readRasters({ window: [c0, r0, c1, r1], samples: [0], interleave: true })) as unknown as Float32Array
  return { data, c0, r0, w: c1 - c0, h: r1 - r0, west, north, rx, ry: -ry }
}

/** Independent count: source cells whose centre lies inside the circle, unquantised. */
async function sourceCount(lat: number, lon: number, radiusM: number): Promise<number> {
  const dLat = radiusM / 111e3 + 0.05
  const dLon = dLat / Math.cos((lat * Math.PI) / 180)
  const w = await readWindow(SOURCES.ghsPopTif, lat - dLat, lat + dLat, lon - dLon, lon + dLon)
  let sum = 0
  for (let r = 0; r < w.h; r++) {
    for (let c = 0; c < w.w; c++) {
      const v = w.data[r * w.w + c]!
      if (!(v > 0)) continue
      const p = { latDeg: w.north - (w.r0 + r + 0.5) * w.ry, lonDeg: w.west + (w.c0 + c + 0.5) * w.rx }
      if (distanceM({ latDeg: lat, lonDeg: lon }, p) <= radiusM) sum += v
    }
  }
  return sum
}

describe.skipIf(!built || !existsSync(SOURCES.ghsPopTif))('real data: population', () => {
  const svc = createPopulationService(fetchFile)
  for (const [name, lat, lon, r] of [
    ['Paris 100 km', 48.8566, 2.3522, 100e3],
    ['Tokyo 50 km', 35.6812, 139.7671, 50e3],
  ] as const) {
    it(`${name} matches the direct source sum within 1 %`, async () => {
      const est = await svc.estimateWithin({ latDeg: lat, lonDeg: lon }, r)
      const ref = await sourceCount(lat, lon, r)
      console.log(`${name}: service ${Math.round(est.count)} (level ${est.levelId}, bound ${Math.round(est.errorBound)}), source sum ${Math.round(ref)}`)
      expect(Math.abs(est.count / ref - 1)).toBeLessThan(0.01)
    }, 60e3)
  }
})

describe.skipIf(!built || !existsSync(SOURCES.etopoTif))('real data: elevation', () => {
  const svc = createElevationService(fetchFile)
  it('Mariana Trench deeper than 10000 m in the 30" source', async () => {
    const w = await readWindow(SOURCES.etopoTif, 11.0, 11.7, 141.8, 142.6)
    const min = w.data.reduce((m, v) => (v > -20000 && v < m ? v : m), 0)
    const depth = await svc.waterDepthAt({ latDeg: 11.35, lonDeg: 142.2 })
    console.log(`Mariana: source min ${min} m, service depth at 11.35N 142.2E ${depth.toFixed(0)} m`)
    expect(min).toBeLessThan(-10000)
    expect(depth).toBeGreaterThan(8000)
  }, 60e3)

  it('Mount Everest area above 8000 m in the 30" source', async () => {
    const w = await readWindow(SOURCES.etopoTif, 27.9, 28.08, 86.84, 87.01)
    const max = w.data.reduce((m, v) => (v < 10000 && v > m ? v : m), -1e9)
    const elev = await svc.elevationAt({ latDeg: 27.9881, lonDeg: 86.925 })
    console.log(`Everest: source max ${max} m, service elevation ${elev.toFixed(0)} m`)
    expect(max).toBeGreaterThan(8000)
    expect(elev).toBeGreaterThan(6000)
  }, 60e3)

  it('global grid is 5400 x 2700 with ocean and land', async () => {
    const g = await svc.globalGrid()
    expect([g.width, g.height]).toEqual([5400, 2700])
    expect(g.data.some((v) => v < -5000) && g.data.some((v) => v > 5000)).toBe(true)
  }, 60e3)
})

describe.skipIf(!built)('real data: places', () => {
  const svc = createPlacesService(fetchFile)
  it('finds Paris and Tokyo by prefix and nearest', async () => {
    expect((await svc.search('pari', 1))[0]?.countryCode).toBe('FR')
    expect((await svc.search('tokyo', 1))[0]?.countryCode).toBe('JP')
    expect((await svc.nearest({ latDeg: 64.14, lonDeg: -21.9 }))?.asciiName).toBe('Reykjavik')
    const near = await svc.citiesWithin({ latDeg: 48.8566, lonDeg: 2.3522 }, 100e3, 5)
    expect(near[0]?.name).toBe('Paris')
  })
})
