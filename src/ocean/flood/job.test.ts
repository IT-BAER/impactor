import { describe, expect, it } from 'vitest'
import type { GeoGrid } from '../../contracts/ocean'
import { EARTH_RADIUS_M } from '../constants'
import { breakingDepthM, deepWaterWavelengthM, impactRunupM, shoalingCoefficient } from './breaking'
import { floodSurfaceM, incidentWaveHeight, outerShelfSlope, runFlood, runupCap, runupStats, seaMask, shelfSlope, spreadingToCoast, waveDirection } from './job'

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

  it('counts people only in flooded cells (max depth > 0.1 m on initially dry land)', () => {
    const grid = coast()
    const people = new Float32Array(60 * 40).fill(100)
    const r = runFlood({ id: 'p', elevation: grid, forcing: forcing(6), startS: 900, endS: 2800, people })
    let flooded = 0
    for (let k = 0; k < people.length; k++) if (r.depth.data[k]! > 0.1) flooded++
    expect(flooded).toBeGreaterThan(0)
    expect(r.floodedPeople).toBeCloseTo(100 * flooded, 3)
    expect(runFlood({ id: 'q', elevation: grid, forcing: forcing(6), startS: 900, endS: 2800 }).floodedPeople).toBeUndefined()
    expect(() => runFlood({ id: 'r', elevation: grid, forcing: forcing(6), startS: 900, endS: 2800, people: new Float32Array(3) })).toThrow(RangeError)
  })

  it('waveDirection fits the leading wave direction from probe arrival times', () => {
    // A front travelling towards the north-east (bearing 45 deg) at 200 m/s over four probes.
    const probes = [{ latDeg: 36, lonDeg: -9 }, { latDeg: 36.5, lonDeg: -9 }, { latDeg: 36, lonDeg: -8.5 }, { latDeg: 36.5, lonDeg: -8.5 }]
    const timesS = new Float64Array(400).map((_, k) => 10 * k)
    const etaM = new Float32Array(400 * 4)
    probes.forEach((q, n) => {
      const x = (q.lonDeg + 9) * Math.cos((36.25 * Math.PI) / 180) * 111195
      const y = (q.latDeg - 36) * 111195
      const arrival = 500 + (x + y) / Math.SQRT2 / 200
      for (let k = 0; k < 400; k++) etaM[k * 4 + n] = Math.exp(-(((timesS[k]! - arrival - 100) / 60) ** 2))
    })
    const d = waveDirection({ probes, timesS, etaM })!
    expect(d.east).toBeCloseTo(Math.SQRT1_2, 1)
    expect(d.north).toBeCloseTo(Math.SQRT1_2, 1)
    expect(waveDirection({ probes: probes.slice(0, 2), timesS, etaM: etaM.filter((_, k) => k % 4 < 2) })).toBeNull()
  })

  it('shelfSlope is the depth over the mean width of the sea band shallower than it', () => {
    const g = coast()
    // Depth <= 15 m: columns 25..29 (bed -15 .. -3), 5 cells wide in every row; the closed hollow is not sea.
    let dx = 0
    for (let j = 0; j < 40; j++) dx += EARTH_RADIUS_M * Math.cos(((36 + (40 - j - 0.5) / 120) * Math.PI) / 180) * ((1 / 120) * Math.PI) / 180
    expect(shelfSlope(g, seaMask(g), 15)).toBeCloseTo(15 / (5 * (dx / 40)), 6)
    // No sea shallower than the depth (a cliff coast): infinitely steep.
    expect(shelfSlope(g, seaMask(g), 1)).toBe(Number.POSITIVE_INFINITY)
  })

  it('caps the run-up at the breaking impact-wave law (Korycansky & Lynett 2007) by scaling the forcing', () => {
    const grid = coast()
    const runup = (r: ReturnType<typeof runFlood>) => {
      let mx = 0
      for (let k = 0; k < r.depth.data.length; k++) if (r.depth.data[k]! > 0) mx = Math.max(mx, grid.data[k]! + r.depth.data[k]!)
      return mx
    }
    const wave = { periodS: 179, deepHeightM: 4 }
    const l0 = deepWaterWavelengthM(wave.periodS)
    const law = impactRunupM(wave.deepHeightM, l0, shelfSlope(grid, seaMask(grid), breakingDepthM(wave.deepHeightM, l0)))
    const free = runFlood({ id: 'f', elevation: grid, forcing: forcing(6), startS: 900, endS: 2800 })
    const capped = runFlood({ id: 'c', elevation: grid, forcing: forcing(6), startS: 900, endS: 2800, wave })
    console.info(`run-up free ${runup(free).toFixed(2)} m, law ${law.toFixed(2)} m, capped ${runup(capped).toFixed(2)} m`)
    expect(runup(free)).toBeGreaterThan(law)
    expect(runup(capped)).toBeLessThan(1.1 * law)
    expect(runup(capped)).toBeGreaterThan(0.5 * law)
    expect(capped.floodedAreaM2).toBeLessThan(free.floodedAreaM2)
    expect(capped.peakForcingM).toBeLessThan(free.peakForcingM)
    // A huge deep-water wave on this beach is not limited below the free run-up.
    const big = runFlood({ id: 'b', elevation: grid, forcing: forcing(6), startS: 900, endS: 2800, wave: { periodS: 179, deepHeightM: 1000 } })
    expect(big.floodedAreaM2).toBe(free.floodedAreaM2)
  })

  it('runupCap uses the gentler of the box slope and the outer (global-grid) slope', () => {
    const grid = coast()
    const sea = seaMask(grid)
    const wave = { periodS: 179, deepHeightM: 4 }
    const l0 = deepWaterWavelengthM(wave.periodS)
    const db = breakingDepthM(wave.deepHeightM, l0)
    const box = runupCap(grid, sea, wave)
    expect(box.capM).toBeCloseTo(impactRunupM(4, l0, shelfSlope(grid, sea, db)), 9)
    // Coarse grid of 1/12 deg cells: the shelf runs 9 columns (2..18 m deep) past the box; d_b = 18.95 m.
    const cell = 1 / 12
    const gw = 78
    const gh = 76
    const data = new Float32Array(gw * gh)
    for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) data[j * gw + i] = i < 50 ? -Math.min(3000, 2 * (50 - i)) : 10
    const global = { width: gw, height: gh, westDeg: -12, southDeg: 33, eastDeg: -12 + gw * cell, northDeg: 33 + gh * cell, data }
    const outer = outerShelfSlope(global, grid, db)
    // Crop -11..-6.5 E, 34..38.333 N: rows 12..63 of the global grid; mean width 9 dx.
    let dx = 0
    for (let j = 12; j < 64; j++) dx += EARTH_RADIUS_M * Math.cos(((33 + (gh - j - 0.5) * cell) * Math.PI) / 180) * ((cell * Math.PI) / 180)
    expect(outer).toBeCloseTo(db / (9 * (dx / 52)), 9)
    const capped = runupCap(grid, sea, { ...wave, outerSlope: outer })
    expect(capped.slope).toBe(outer)
    // xi = 2.9e-4 / sqrt(4 / 50 km) = 0.03: the 0.22 plateau.
    expect(capped.capM).toBeCloseTo(0.22 * 4, 9)
    expect(capped.capM).toBeLessThan(box.capM)
    // A shelf invisible on the coarse grid (Infinity) leaves the box value.
    expect(runupCap(grid, sea, { ...wave, outerSlope: Number.POSITIVE_INFINITY }).capM).toBe(box.capM)
    // A shelf one coarse cell wide (10 m, then 20 m deep) is not resolved there: no outer slope.
    const narrow = { ...global, data: data.map((_, n) => (n % gw < 50 ? -Math.min(3000, 10 * (50 - (n % gw))) : 10)) }
    expect(outerShelfSlope(narrow, grid, db)).toBe(Number.POSITIVE_INFINITY)
  })

  it('outer shelf slope of a box across the seam of a periodic grid equals the same coast away from the seam', () => {
    // 1 degree cells, 180 W to 180 E: a shelf 20 m deeper per cell west of a land strip whose west shore is column c0.
    const world = (c0: number): GeoGrid => {
      const data = new Float32Array(360 * 40)
      for (let n = 0; n < data.length; n++) {
        const d = (((c0 - (n % 360)) % 360) + 360) % 360
        data[n] = d === 0 || d > 350 ? 10 : -Math.min(3000, 20 * d)
      }
      return { width: 360, height: 40, westDeg: -180, eastDeg: 180, southDeg: -20, northDeg: 20, data }
    }
    const inside = outerShelfSlope(world(100), { westDeg: -86, eastDeg: -78, southDeg: -10, northDeg: 10 }, 100)
    expect(Number.isFinite(inside)).toBe(true)
    // Shore on the seam: the shelf lies in the last columns, the land in the first.
    expect(outerShelfSlope(world(0), { westDeg: 174, eastDeg: 182, southDeg: -10, northDeg: 10 }, 100)).toBeCloseTo(inside, 12)
    expect(outerShelfSlope(world(2), { westDeg: 176, eastDeg: 184, southDeg: -10, northDeg: 10 }, 100)).toBeCloseTo(inside, 12)
  })

  it('runupStats: max over flooded land; median and 95th percentile over inundation-limit cells', () => {
    // Row 0: sea, surface 4, surface 6, dry; row 1: sea, surface 3, dry, dry. Limit cells: 6 and 3.
    const bed = Float64Array.from([-5, 1, 2, 9, -5, 1, 9, 9])
    const depth = Float64Array.from([7, 3, 4, 0, 7, 2, 0, 0])
    const sea = Uint8Array.from([1, 0, 0, 0, 1, 0, 0, 0])
    expect(runupStats(depth, bed, sea, 4, 2)).toEqual({ maxM: 6, p95M: 6, medianM: 3 })
    expect(runupStats(new Float64Array(8), bed, sea, 4, 2)).toEqual({ maxM: 0, p95M: 0, medianM: 0 })
  })

  describe('incidentWaveHeight', () => {
    const g = 9.80665
    const h = 4000
    const periodS = 600
    const a = 1
    const c = Math.sqrt(g * h)
    const k = (2 * Math.PI) / (c * periodS)
    const w = (2 * Math.PI) / periodS
    const probes = [0, 1, 2, 3].map((n) => ({ latDeg: 0, lonDeg: (n * c * periodS) / 8 / 111195 }))
    const xs = [0, 1, 2, 3].map((n) => (n * c * periodS) / 8)
    const timesS = new Float64Array(241).map((_, s) => 5 * s)
    // eta and u of incident + reflected waves of amplitude a and r a, travelling east and west.
    const field = (r: number) => {
      const etaM = new Float32Array(timesS.length * 4)
      const uEastMS = new Float32Array(timesS.length * 4)
      const uNorthMS = new Float32Array(timesS.length * 4)
      timesS.forEach((t, s) => xs.forEach((x, q) => {
        const inc = a * Math.cos(k * x - w * t)
        const ref = r * a * Math.cos(k * x + w * t)
        etaM[s * 4 + q] = inc + ref
        uEastMS[s * 4 + q] = Math.sqrt(g / h) * (inc - ref)
      }))
      return { probes, timesS, etaM, uEastMS, uNorthMS }
    }
    const depth = [h, h, h, h]
    const east = { east: 1, north: 0 }
    const ks = shoalingCoefficient(h, periodS)

    it('a standing wave (incident + equal reflected) gives H0 = 2 a, not 4 a', () => {
      const r = incidentWaveHeight(field(1), depth, periodS, east)
      expect(r.totalM).toBeCloseTo((4 * a) / ks, 3)
      expect(Math.abs(r.incidentM / ((2 * a) / ks) - 1)).toBeLessThan(0.05)
    })

    it('a purely incident wave gives the total-crest H0', () => {
      const r = incidentWaveHeight(field(0), depth, periodS, east)
      expect(r.totalM).toBeCloseTo((2 * a) / ks, 3)
      expect(r.incidentM).toBeCloseTo(r.totalM, 6)
    })

    it('falls back to the total crest without velocity or direction; skips dry or unknown probes', () => {
      const f = field(1)
      const total = incidentWaveHeight(f, depth, periodS, east).totalM
      expect(incidentWaveHeight({ probes, timesS, etaM: f.etaM }, depth, periodS, east).incidentM).toBe(total)
      expect(incidentWaveHeight(f, depth, periodS, null).incidentM).toBe(total)
      // Probe 0 (the antinode, crest 2 a) on a dry or unknown cell: the others still see the incident wave.
      const dry = incidentWaveHeight(f, [0, h, h, h], periodS, east)
      expect(dry.totalM).toBeLessThan(total)
      expect(Math.abs(dry.incidentM / ((2 * a) / ks) - 1)).toBeLessThan(0.05)
      expect(incidentWaveHeight(f, [Number.NaN, h, h, h], periodS, east)).toEqual(dry)
      expect(incidentWaveHeight(f, [0, 0, 0, 0], periodS, east)).toEqual({ totalM: 0, incidentM: 0 })
    })

    it('measures crest to the deeper neighbouring trough, not twice the crest', () => {
      // Crest 3 at t = 400 s, trough -1.5 right after it, then a second wave (crest 1, trough -2.7) that does not count.
      const pulse = (t: number, t0: number) => Math.exp(-(((t - t0) / 30) ** 2))
      const etaM = Float32Array.from(timesS, (t) => 3 * pulse(t, 400) - 1.5 * pulse(t, 520) + pulse(t, 700) - 2.7 * pulse(t, 820))
      const r = incidentWaveHeight({ probes: [probes[0]!], timesS, etaM }, [h], periodS, null)
      expect(Math.abs(r.totalM / (4.5 / ks) - 1)).toBeLessThan(0.01)
      expect(r.incidentM).toBe(r.totalM)
      // A crest with no trough on either side: the height is the crest alone.
      const lone = incidentWaveHeight({ probes: [probes[0]!], timesS, etaM: Float32Array.from(timesS, (t) => 3 * pulse(t, 400)) }, [h], periodS, null)
      expect(Math.abs(lone.totalM / (3 / ks) - 1)).toBeLessThan(0.01)
    })

    it('scales each probe by its spreading factor before taking the largest', () => {
      const f = field(0)
      const full = incidentWaveHeight(f, depth, periodS, east)
      const half = incidentWaveHeight(f, depth, periodS, east, [0.5, 0.5, 0.5, 0.5])
      expect(half.totalM).toBeCloseTo(0.5 * full.totalM, 6)
      expect(half.incidentM).toBeCloseTo(0.5 * full.incidentM, 6)
      const mixed = incidentWaveHeight(f, depth, periodS, east, [0.5, 0.8, 0.6, 0.1])
      expect(Math.abs(mixed.incidentM / (0.8 * full.incidentM) - 1)).toBeLessThan(0.02)
    })
  })

  describe('spreadingToCoast', () => {
    // 1 degree cells on the equator, 0 to 20 E: sea 4000 m deep, land from 12 E on.
    const land = (from: number): GeoGrid => {
      const data = new Float32Array(20 * 4).map((_, n) => (n % 20 >= from ? 50 : -4000))
      return { width: 20, height: 4, westDeg: 0, eastDeg: 20, southDeg: -2, northDeg: 2, data }
    }
    const bounds = { westDeg: 6, eastDeg: 16, southDeg: -2, northDeg: 2 }
    const center = { latDeg: 0.5, lonDeg: 0.5 }

    it('is the probe distance over the distance to the nearest land in the box, never above 1', () => {
      const probes = [{ latDeg: 0.5, lonDeg: 6.5 }, { latDeg: 0.5, lonDeg: 9.5 }, { latDeg: 0.5, lonDeg: 14.5 }]
      // Nearest land cell centre: 12.5 E on the same row, 12 degrees from the centre.
      const f = spreadingToCoast(land(12), bounds, center, probes)
      expect(f[0]).toBeCloseTo(6 / 12, 3)
      expect(f[1]).toBeCloseTo(9 / 12, 3)
      expect(f[2]).toBe(1)
    })

    it('is 1 when the box holds no land on the grid', () => {
      expect(spreadingToCoast(land(18), bounds, center, [{ latDeg: 0.5, lonDeg: 6.5 }])).toEqual([1])
    })
  })

  it('rejects a recorded velocity series of the wrong size', () => {
    const f = forcing(1)
    expect(() => runFlood({ id: 'v', elevation: coast(), forcing: { ...f, uEastMS: new Float32Array(3), uNorthMS: new Float32Array(3) }, startS: 900, endS: 1000 })).toThrow(RangeError)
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
