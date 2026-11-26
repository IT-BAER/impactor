import { describe, expect, it } from 'vitest'
import { capAreaM2, cellAreaM2, distanceM, forEachCellInCap, type GlobalGridSpec } from './geo'

function grid(cellDeg: number): GlobalGridSpec {
  return { cellDeg, width: Math.round(360 / cellDeg), height: Math.round(180 / cellDeg), westDeg: -180, northDeg: 90 }
}

function inCapArea(g: GlobalGridSpec, lat: number, lon: number, r: number): number {
  let area = 0
  forEachCellInCap(g, { latDeg: lat, lonDeg: lon }, r, (row, _col, f) => {
    const north = g.northDeg - row * g.cellDeg
    area += f * cellAreaM2(north - g.cellDeg, north, g.cellDeg)
  })
  return area
}

describe('geodesic circle cell fractions', () => {
  const cases: [string, number, number, number, number][] = [
    ['5 arc-min, Paris, 100 km', 1 / 12, 48.8566, 2.3522, 100e3],
    ['30 arc-min, Paris, 100 km (cells comparable to radius)', 0.5, 48.8566, 2.3522, 100e3],
    ['30 arc-min, equator, 2000 km', 0.5, 0.2, 10.1, 2000e3],
    ['30 arc-min, across antimeridian, 800 km', 0.5, -17, 179.7, 800e3],
    ['30 arc-min, over the north pole, 1500 km', 0.5, 85, 40, 1500e3],
    ['30 arc-min, larger than a hemisphere', 0.5, -30, -60, 12000e3],
    ['30 arc-sec, Tokyo, 10 km', 1 / 120, 35.6812, 139.7671, 10e3],
    ['3 deg cells, 5 km circle inside one cell', 3, 48.8566, 2.3522, 5e3],
    ['3 deg cells, 300 km circle', 3, 1.3, -77.7, 300e3],
  ]
  for (const [name, cell, lat, lon, r] of cases) {
    it(`uniform density gives density x cap area within 0.5 %: ${name}`, () => {
      const got = inCapArea(grid(cell), lat, lon, r)
      expect(Math.abs(got / capAreaM2(r) - 1)).toBeLessThan(0.005)
    })
  }

  it('whole sphere for radius >= half circumference', () => {
    const got = inCapArea(grid(1), 10, 10, Math.PI * 6371008.8 + 1)
    expect(got / (4 * Math.PI * 6371008.8 ** 2)).toBeCloseTo(1, 6)
  })

  it('fraction is 1 for cells deep inside and 0 outside', () => {
    const g = grid(1)
    const fractions = new Map<string, number>()
    forEachCellInCap(g, { latDeg: 0.5, lonDeg: 0.5 }, 500e3, (r, c, f) => fractions.set(`${r},${c}`, f))
    expect(fractions.get(`${89},${180}`)).toBe(1)
    expect(fractions.has(`${80},${180}`)).toBe(false)
  })

  it('haversine distance Paris-Tokyo ~ 9712 km', () => {
    const d = distanceM({ latDeg: 48.8566, lonDeg: 2.3522 }, { latDeg: 35.6812, lonDeg: 139.7671 })
    expect(d / 1000).toBeGreaterThan(9690)
    expect(d / 1000).toBeLessThan(9740)
  })
})
