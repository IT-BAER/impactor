import { describe, expect, it } from 'vitest'
import { createCpuWaveSolverFactory } from './cpu/solver'
import { harnessBasin, harnessSource } from './testGrids'
import type { GeoGrid } from '../contracts/ocean'

/**
 * Share of eta^2 in the second differences, sum((d2x eta)^2 + (d2y eta)^2) / 16 / sum(eta^2),
 * over cells whose 5-point stencil is wet: 2 for a pure checkerboard, about 0.01 for a 10-cell wave.
 */
function gridScaleFraction(eta: Float32Array, grid: GeoGrid, include: (lonDeg: number, z: number) => boolean): number {
  const w = grid.width
  const dLon = (grid.eastDeg - grid.westDeg) / w
  let hp = 0
  let total = 0
  for (let j = 1; j < grid.height - 1; j++) {
    for (let i = 1; i < w - 1; i++) {
      const k = j * w + i
      if (![k, k - 1, k + 1, k - w, k + w].every((q) => grid.data[q]! < 0)) continue
      if (!include(grid.westDeg + (i + 0.5) * dLon, grid.data[k]!)) continue
      const dx = eta[k - 1]! - 2 * eta[k]! + eta[k + 1]!
      const dy = eta[k - w]! - 2 * eta[k]! + eta[k + w]!
      hp += (dx * dx + dy * dy) / 16
      total += eta[k]! ** 2
    }
  }
  return hp / total
}

const options = { arrivalThresholdM: 0.1, manningN: 0.025 }

describe('grid-scale noise', () => {
  it('keeps the deep basin of the harness setup free of 2-cell noise after 400 steps', () => {
    const grid = harnessBasin()
    const sim = createCpuWaveSolverFactory().create(grid, harnessSource(), options)
    expect(gridScaleFraction(sim.readEta(), grid, (lon, z) => lon < 6 && z < -3900)).toBeLessThan(0.05)
    sim.advanceTo(400 * sim.dtS)
    expect(gridScaleFraction(sim.readEta(), grid, (lon, z) => lon < 6 && z < -3900)).toBeLessThan(0.05)
  }, 30_000)

  it('keeps a constant-depth basin free of 2-cell noise after 400 steps', () => {
    const grid = harnessBasin()
    grid.data.fill(-4000)
    const sim = createCpuWaveSolverFactory().create(grid, harnessSource(), options)
    sim.advanceTo(400 * sim.dtS)
    expect(gridScaleFraction(sim.readEta(), grid, () => true)).toBeLessThan(0.05)
  }, 30_000)
})
