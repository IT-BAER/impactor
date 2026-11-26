import { describe, expect, it } from 'vitest'
import type { GeoGrid } from '../contracts'
import { blockAverage, waveDomain, MAX_WAVE_CELLS_X } from './waveDomain'

const BASE = 1 / 15

describe('waveDomain', () => {
  it('uses the native 4 arc-minute cells for a small cavity in a regional box', () => {
    const d = waveDomain({ latDeg: 20, lonDeg: -40 }, 500, BASE)
    expect(d.factor).toBe(1)
    expect(d.eastDeg - d.westDeg).toBeCloseTo(30, 6)
    expect(d.westDeg).toBeLessThan(-40)
    expect(d.eastDeg).toBeGreaterThan(-40)
    expect(d.width).toBe(Math.round(30 / BASE))
  })

  it('goes global with coarser cells for a large cavity and stays inside the cell budget', () => {
    const d = waveDomain({ latDeg: 0, lonDeg: 100 }, 50e3, BASE)
    expect(d.westDeg).toBe(-180)
    expect(d.eastDeg).toBe(180)
    expect(d.width).toBeLessThanOrEqual(MAX_WAVE_CELLS_X)
    expect(d.width * d.factor * BASE).toBeCloseTo(360, 6)
    expect(d.northDeg).toBeLessThanOrEqual(80)
    expect(d.southDeg).toBeGreaterThanOrEqual(-80)
  })

  it('snaps bounds to the base grid and clamps latitude near the pole', () => {
    const d = waveDomain({ latDeg: 75, lonDeg: 10.03 }, 2000, BASE)
    expect(d.northDeg).toBeLessThanOrEqual(80)
    for (const b of [d.westDeg, d.eastDeg, d.southDeg, d.northDeg]) {
      expect(Math.abs(b / (BASE * d.factor) - Math.round(b / (BASE * d.factor)))).toBeLessThan(1e-6)
    }
    expect(d.height).toBe(Math.round((d.northDeg - d.southDeg) / (BASE * d.factor)))
  })
})

describe('blockAverage', () => {
  // 8 x 4 global grid of 45 deg cells, value = column index (row 0 north).
  const g: GeoGrid = {
    width: 8, height: 4, westDeg: -180, southDeg: -90, eastDeg: 180, northDeg: 90,
    data: Float32Array.from({ length: 32 }, (_, i) => i % 8),
  }

  it('averages factor x factor blocks', () => {
    const out = blockAverage(g, { westDeg: -180, eastDeg: 180, southDeg: -90, northDeg: 90, factor: 2, width: 4, height: 2 })
    expect(Array.from(out.data)).toEqual([0.5, 2.5, 4.5, 6.5, 0.5, 2.5, 4.5, 6.5])
    expect(out.westDeg).toBe(-180)
  })

  it('wraps longitude across the date line', () => {
    const out = blockAverage(g, { westDeg: 135, eastDeg: 225, southDeg: 0, northDeg: 45, factor: 1, width: 2, height: 1 })
    expect(Array.from(out.data)).toEqual([7, 0])
  })
})
