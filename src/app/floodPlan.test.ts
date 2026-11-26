import { describe, expect, it } from 'vitest'
import type { GeoGrid } from '../contracts'
import type { City } from '../data/places'
import { coastalProbes } from './coasts'
import { FLOOD_CELL_DEG, FLOOD_CELLS, admitFlood, boxProbes, floodBoxes } from './floodPlan'

// 0.1 deg grid over 30..40 N, 15..5 W: sea (-3000 m) west of 10 W, land east of it.
function grid(): GeoGrid {
  const w = 100
  const h = 100
  const data = new Float32Array(w * h)
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) data[j * w + i] = i < 50 ? -3000 : 100
  return { width: w, height: h, westDeg: -15, southDeg: 30, eastDeg: -5, northDeg: 40, data }
}

const city = (name: string, latDeg: number, lonDeg: number, population: number): City => ({
  name, asciiName: name, countryCode: 'PT', admin1: '', latDeg, lonDeg, population,
})

describe('flood boxes', () => {
  it('probes only deep cells on the box edge', () => {
    const g = grid()
    const span = FLOOD_CELLS * FLOOD_CELL_DEG
    const p = boxProbes(g, { westDeg: -11, southDeg: 34, eastDeg: -11 + span, northDeg: 34 + span }, 1000)
    expect(p.length).toBeGreaterThan(0)
    for (const q of p) expect(q.lonDeg).toBeLessThan(-10)
    expect(boxProbes(g, { westDeg: -11, southDeg: 34, eastDeg: -11 + span, northDeg: 34 + span }, 5)).toHaveLength(5)
  })

  it('merges nearby cities, keeps boxes on the lattice and inside the grid, largest population first', () => {
    const g = grid()
    const cities = [city('A', 35, -9.95, 1000), city('B', 35.2, -9.9, 900), city('C', 38, -9.95, 2500), city('D', 39.9, -9.95, 100)]
    const coastal = coastalProbes(g, [...cities].sort((a, b) => b.population - a.population), 20)
    const boxes = floodBoxes(g, coastal, 12, 16)
    expect(boxes.map((b) => b.label)).toEqual(['C', 'A', 'D'])
    expect(boxes[1]!.population).toBe(1900)
    for (const b of boxes) {
      expect(b.bounds.northDeg).toBeLessThanOrEqual(40 + 1e-9)
      expect(b.bounds.southDeg).toBeGreaterThanOrEqual(30 - 1e-9)
      expect(Math.abs(b.bounds.westDeg * 120 - Math.round(b.bounds.westDeg * 120))).toBeLessThan(1e-6)
      expect(b.bounds.northDeg - b.bounds.southDeg).toBeCloseTo(FLOOD_CELLS * FLOOD_CELL_DEG, 9)
      expect(b.probes.length).toBeLessThanOrEqual(16)
    }
    expect(floodBoxes(g, coastal, 2, 16)).toHaveLength(2)
  })
})

describe('admitFlood', () => {
  const box = (population: number) => ({ population })
  const started = (...pops: number[]) => pops.map(box)
  it('admits while there is room, then replaces the least populous waiting box with a larger one', () => {
    const queued = [box(5), box(1), box(3)]
    expect(admitFlood(queued, [], box(2), 4)).toEqual({ admitted: true, evicted: null })
    // Full (1 started + 3 waiting): a larger late coast evicts the smallest waiting one.
    expect(admitFlood(queued, started(4), box(2), 4)).toEqual({ admitted: true, evicted: queued[1] })
    // A smaller one is turned away; started boxes are never evicted.
    expect(admitFlood(queued, started(4), box(1), 4)).toEqual({ admitted: false, evicted: null })
  })

  it('a far larger coast arriving after all slots have started raises the capacity, up to twice max', () => {
    // At least FAR_LARGER times the least populous started box: admitted over capacity, nothing evicted.
    expect(admitFlood([], started(9, 8, 7, 2), box(4), 4)).toEqual({ admitted: true, evicted: null })
    expect(admitFlood([], started(9, 8, 7, 2), box(3), 4)).toEqual({ admitted: false, evicted: null })
    // Over capacity, waiting boxes are still evicted before the capacity grows again.
    expect(admitFlood([box(6)], started(9, 8, 7, 2), box(7), 4)).toEqual({ admitted: true, evicted: box(6) })
    expect(admitFlood([], started(9, 8, 7, 2, 1, 1, 1, 1), box(1e9), 4)).toEqual({ admitted: false, evicted: null })
  })
})
