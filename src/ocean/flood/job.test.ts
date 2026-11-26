import { describe, expect, it } from 'vitest'
import type { GeoGrid } from '../../contracts/ocean'
import { floodSurfaceM, runFlood, seaMask } from './job'

// 60 x 40 cells of 30" at 36 N: sea 30 m deep in the west, beach 1:300 rising to +20 m, a closed hollow inland.
function coast(): GeoGrid {
  const w = 60
  const h = 40
  const cell = 1 / 120
  const data = new Float32Array(w * h)
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) data[j * w + i] = Math.min(20, -30 + Math.max(0, i - 20) * 3)
  data[20 * w + 55] = -2
  return { width: w, height: h, westDeg: -9, southDeg: 36, eastDeg: -9 + w * cell, northDeg: 36 + h * cell, data }
}

function forcing(ampM: number) {
  const probes = [{ latDeg: 36.05, lonDeg: -9 }, { latDeg: 36.3, lonDeg: -9 }]
  const n = 61
  const timesS = new Float64Array(n).map((_, k) => 1000 + 30 * k)
  const etaM = new Float32Array(n * 2)
  for (let k = 0; k < n; k++) {
    const v = ampM * Math.exp(-(((timesS[k]! - 1600) / 200) ** 2))
    etaM[2 * k] = v
    etaM[2 * k + 1] = v
  }
  return { probes, timesS, etaM }
}

describe('flood job', () => {
  it('sea mask excludes closed hollows below sea level', () => {
    const g = coast()
    const sea = seaMask(g)
    expect(sea[20 * 60 + 5]).toBe(1)
    expect(sea[20 * 60 + 55]).toBe(0)
  })

  it('a 6 m boundary surge floods the beach; no surge floods nothing', () => {
    const grid = coast()
    const wet = runFlood({ id: 'a', elevation: grid, forcing: forcing(6), startS: 900, endS: 2800 })
    expect(wet.floodedAreaM2).toBeGreaterThan(0)
    expect(wet.maxDepthM).toBeGreaterThan(0.1)
    expect(wet.peakForcingM).toBeGreaterThan(5.5)
    expect(wet.confidence).toBe('low')
    // Sea cells and land far above the surge stay 0.
    expect(wet.depth.data[20 * 60 + 5]).toBe(0)
    expect(wet.depth.data[20 * 60 + 59]).toBe(0)
    const dry = runFlood({ id: 'b', elevation: grid, forcing: forcing(0), startS: 900, endS: 2800 })
    expect(dry.floodedAreaM2).toBe(0)
  })

  it('rejects malformed forcing', () => {
    expect(() => runFlood({ id: 'c', elevation: coast(), forcing: { probes: [], timesS: new Float64Array(0), etaM: new Float32Array(0) }, startS: 0, endS: 1 })).toThrow(RangeError)
  })
})

describe('floodSurfaceM', () => {
  it('is bed plus max depth on flooded cells and 0 elsewhere', () => {
    const s = floodSurfaceM(Float32Array.from([2, -3, 5, 1]), Float32Array.from([1.5, 0, 0, 0.4]))
    expect(Array.from(s)).toEqual([3.5, 0, 0, 1.4].map((v) => Math.fround(v)))
  })
  it('rejects grids of different size', () => {
    expect(() => floodSurfaceM(new Float32Array(3), new Float32Array(4))).toThrow(RangeError)
  })
})
