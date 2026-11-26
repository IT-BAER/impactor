import { beforeAll, describe, expect, it } from 'vitest'
import { PopulationPyramidBuilder, type PyramidLevelDef } from '../../scripts/data/lib/pyramid'
import { GridFilter } from './format'
import { capAreaM2, cellAreaM2 } from './geo'
import { createPopulationService, errorAcceptable } from './population'
import { memoryFetchFile, testManifest } from './test-helpers'

// Synthetic pyramid: 0.1 deg base (6 deg tiles), 0.5 deg and 3 deg coarse levels.
const base = { cellDeg: 0.1, width: 3600, height: 1800, westDeg: -180, northDeg: 90 }
const DENSITY_PER_M2 = 200e-6
const CITY = { latDeg: 0.05, lonDeg: 100.05, people: 1e6 }
const fine = { scale: 0.0005, minValue: 1e-3, filter: GridFilter.BytePlanes }
const levels: PyramidLevelDef[] = [
  { id: 'l0', description: '', factor: 1, tileWidth: 60, tileHeight: 60, path: 'pop/l0/{ty}_{tx}.bin.gz', ...fine },
  { id: 'l1', description: '', factor: 5, tileWidth: 120, tileHeight: 120, path: 'pop/l1/{ty}_{tx}.bin.gz', ...fine },
  { id: 'l2', description: '', factor: 30, tileWidth: 120, tileHeight: 60, path: 'pop/l2/{ty}_{tx}.bin.gz', ...fine },
]
const files = new Map<string, Uint8Array>()

beforeAll(() => {
  const b = new PopulationPyramidBuilder(base, levels, (_l, path, _ty, _tx, gz) => files.set(path, gz))
  for (let band = 0; band < 30; band++) {
    const v = new Float32Array(60 * 3600)
    for (let r = 0; r < 60; r++) {
      const row = band * 60 + r
      const north = 90 - row * 0.1
      const center = north - 0.05
      const people = DENSITY_PER_M2 * cellAreaM2(north - 0.1, north, 0.1)
      for (let c = 0; c < 3600; c++) {
        const lon = -180 + (c + 0.5) * 0.1
        if (center > 30 && center < 66 && lon > -12 && lon < 24) v[r * 3600 + c] = people
      }
      if (Math.abs(center - CITY.latDeg) < 0.01) v[r * 3600 + Math.floor((CITY.lonDeg + 180) / 0.1)] = CITY.people
    }
    b.addBand(v)
  }
  const infos = b.finish()
  files.set('manifest.json', new TextEncoder().encode(JSON.stringify(testManifest({ levels: infos }))))
})

const PARIS = { latDeg: 48.8566, lonDeg: 2.3522 }

describe('population service', () => {
  it('uniform density inside the circle gives density x cap area within 0.5 %', async () => {
    const svc = createPopulationService(memoryFetchFile(files))
    for (const r of [5e3, 30e3, 100e3, 400e3]) {
      const got = await svc.countWithin(PARIS, r)
      expect(Math.abs(got / (DENSITY_PER_M2 * capAreaM2(r)) - 1)).toBeLessThan(0.005)
    }
  })

  it('uses the coarsest level whose error bound is acceptable', async () => {
    const svc = createPopulationService(memoryFetchFile(files))
    const wide = await svc.estimateWithin(CITY, 1000e3)
    expect(wide.levelId).toBe('l2')
    expect(Math.abs(wide.count / CITY.people - 1)).toBeLessThan(1e-3)
    const narrow = await svc.estimateWithin(CITY, 20e3)
    expect(narrow.levelId).toBe('l0')
    expect(narrow.errorBound).toBe(0)
    expect(Math.abs(narrow.count / CITY.people - 1)).toBeLessThan(1e-3)
  })

  it('reports an error bound and refines until it is below 1 % or 1000 people', async () => {
    const svc = createPopulationService(memoryFetchFile(files))
    const e = await svc.estimateWithin(PARIS, 1500e3)
    expect(errorAcceptable(e.count, e.errorBound) || e.levelId === 'l0').toBe(true)
    expect(errorAcceptable(100_000, 1000)).toBe(true)
    expect(errorAcceptable(1_000_000, 10_001)).toBe(false)
  })

  it('stops refining when the finer level needs too many tiles', async () => {
    const fetch = memoryFetchFile(files)
    const svc = createPopulationService(fetch, { maxTilesPerQuery: 4 })
    const e = await svc.estimateWithin(PARIS, 1500e3)
    expect(e.levelId).not.toBe('l0')
    expect(fetch.fetched.some((p) => p.startsWith('pop/l0/'))).toBe(false)
  })

  it('ring count equals outer minus inner', async () => {
    const svc = createPopulationService(memoryFetchFile(files))
    const ring = await svc.countInRing(PARIS, 50e3, 100e3)
    const outer = await svc.countWithin(PARIS, 100e3)
    const inner = await svc.countWithin(PARIS, 50e3)
    expect(ring).toBeCloseTo(outer - inner, 6)
    expect(Math.abs(ring / (DENSITY_PER_M2 * (capAreaM2(100e3) - capAreaM2(50e3))) - 1)).toBeLessThan(0.005)
    await expect(svc.countInRing(PARIS, 2, 1)).rejects.toThrow(/outerM/)
  })

  it('peopleGrid gives people per cell from the finest level, scaled by cell area', async () => {
    const svc = createPopulationService(memoryFetchFile(files))
    // Same lattice as l0: the city cell carries its count, its neighbours are empty.
    const g = await svc.peopleGrid({ westDeg: 99.9, southDeg: -0.1, eastDeg: 100.2, northDeg: 0.2 }, 0.1)
    expect(g.width).toBe(3)
    expect(g.height).toBe(3)
    expect(Math.abs(g.data[1 * 3 + 1]! / CITY.people - 1)).toBeLessThan(1e-3)
    expect(g.data.reduce((s, v) => s + v, 0)).toBeCloseTo(g.data[4]!, 0)
    // Half cells over uniform density hold a quarter of a full cell's people each (density x area).
    const half = await svc.peopleGrid({ westDeg: 2.0, southDeg: 48.0, eastDeg: 2.1, northDeg: 48.1 }, 0.05)
    const full = DENSITY_PER_M2 * cellAreaM2(48.0, 48.1, 0.1)
    expect(half.data.reduce((s, v) => s + v, 0) / full).toBeCloseTo(1, 2)
    expect(half.data[0]! / (full / 4)).toBeCloseTo(1, 2)
    // Absent tiles are empty.
    const sea = await svc.peopleGrid({ westDeg: -120, southDeg: -40, eastDeg: -119.9, northDeg: -39.9 }, 0.05)
    expect(Array.from(sea.data)).toEqual([0, 0, 0, 0])
    await expect(svc.peopleGrid({ westDeg: 1, southDeg: 0, eastDeg: 0, northDeg: 1 }, 0.1)).rejects.toThrow(RangeError)
  })

  it('returns 0 for zero radius and empty areas', async () => {
    const svc = createPopulationService(memoryFetchFile(files))
    expect(await svc.countWithin(PARIS, 0)).toBe(0)
    expect(await svc.countWithin({ latDeg: -40, lonDeg: -120 }, 500e3)).toBe(0)
  })
})
