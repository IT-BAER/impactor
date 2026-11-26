import { describe, expect, it } from 'vitest'
import { cavityInitialEta, SMOOTHING_PASSES } from './source'
import { cellAreaM2, greatCircleDistanceM, wetMask } from './grid'
import { makeGrid, makeSource } from './testGrids'

const bounds = { westDeg: 0, eastDeg: 4, southDeg: -2, northDeg: 2 }
const grid = makeGrid(200, 200, bounds, () => -4000)
// Centre of cell (100, 100).
const centre = { lonDeg: 0 + 100.5 * 0.02, latDeg: 2 - 100.5 * 0.02 }

function volumes(eta: Float64Array) {
  let neg = 0
  let pos = 0
  for (let j = 0; j < grid.height; j++) {
    const a = cellAreaM2(grid, j)
    for (let i = 0; i < grid.width; i++) {
      const e = eta[j * grid.width + i]!
      if (e < 0) neg += e * a
      else pos += e * a
    }
  }
  return { neg, pos, net: neg + pos }
}

function centreDistanceM(i: number, j: number): number {
  return greatCircleDistanceM(centre, { lonDeg: (i + 0.5) * 0.02, latDeg: 2 - (j + 0.5) * 0.02 })
}

describe('cavityInitialEta (Ward & Asphaug 2000 parabolic cavity)', () => {
  it('has the requested depth and radius and conserves volume (unsmoothed, point-sampled profile)', () => {
    const rC = 20_000
    const dC = 500
    const eta = cavityInitialEta(grid, makeSource(centre.latDeg, centre.lonDeg, rC, dC, 4000), wetMask(grid, 80), 5, 0, 1)
    const dx = 0.02 * (Math.PI / 180) * 6_371_000
    let minEta = Infinity
    let maxEta = -Infinity
    for (let j = 0; j < grid.height; j++) {
      for (let i = 0; i < grid.width; i++) {
        const e = eta[j * grid.width + i]!
        const r = centreDistanceM(i, j)
        minEta = Math.min(minEta, e)
        maxEta = Math.max(maxEta, e)
        if (r < rC - dx) expect(e).toBeLessThan(0)
        else if (r > rC + dx && r < Math.SQRT2 * rC - dx) expect(e).toBeGreaterThan(0)
        else if (r > Math.SQRT2 * rC + dx) expect(e).toBe(0)
      }
    }
    expect(minEta).toBeCloseTo(-dC, 6)
    expect(maxEta).toBeGreaterThan(0.85 * dC)
    expect(maxEta).toBeLessThan(1.15 * dC)
    const v = volumes(eta)
    expect(Math.abs(v.net) / -v.neg).toBeLessThan(1e-9)
    // Paraboloid cavity volume pi D R^2 / 2.
    expect(-v.neg / ((Math.PI * dC * rC * rC) / 2)).toBeCloseTo(1, 1)
  })

  it('smooths by default within a few cells of the rim, keeping depth within 15 % and zero volume', () => {
    const rC = 20_000
    const dC = 500
    const eta = cavityInitialEta(grid, makeSource(centre.latDeg, centre.lonDeg, rC, dC, 4000), wetMask(grid, 80))
    const dx = 0.02 * (Math.PI / 180) * 6_371_000
    let minEta = Infinity
    for (let j = 0; j < grid.height; j++) {
      for (let i = 0; i < grid.width; i++) {
        const e = eta[j * grid.width + i]!
        minEta = Math.min(minEta, e)
        if (centreDistanceM(i, j) > Math.SQRT2 * (rC + (SMOOTHING_PASSES + 2) * dx)) expect(e).toBe(0)
      }
    }
    expect(Math.abs(minEta / -dC - 1)).toBeLessThan(0.15)
    const v = volumes(eta)
    expect(Math.abs(v.net) / -v.neg).toBeLessThan(1e-9)
  })

  it('widens an unresolved cavity to the minimum radius keeping its volume', () => {
    const rC = 1000
    const dC = 300
    const eta = cavityInitialEta(grid, makeSource(centre.latDeg, centre.lonDeg, rC, dC, 4000), wetMask(grid, 80))
    const v = volumes(eta)
    expect(Math.abs(v.net) / -v.neg).toBeLessThan(1e-9)
    const expected = (Math.PI * dC * rC * rC) / 2
    expect(Math.abs(-v.neg - expected) / expected).toBeLessThan(0.05)
  })

  it('clamps a cavity deeper than the water to the seafloor and stays volume neutral', () => {
    const eta = cavityInitialEta(grid, makeSource(centre.latDeg, centre.lonDeg, 20_000, 5000, 4000), wetMask(grid, 80))
    let minEta = Infinity
    for (const e of eta) minEta = Math.min(minEta, e)
    expect(minEta).toBeGreaterThanOrEqual(-4000)
    const v = volumes(eta)
    expect(Math.abs(v.net) / -v.neg).toBeLessThan(1e-9)
  })
})
