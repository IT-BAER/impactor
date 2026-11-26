import { describe, expect, it } from 'vitest'
import { bsplineDerivs, bsplineWeights, maskedBspline, packFloodAtlas, tiltFootprintFade } from './oceanFilter'

const grid = (w: number, h: number, f: (i: number, j: number) => number) => {
  const a = new Float32Array(w * h)
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) a[j * w + i] = f(i, j)
  return a
}

describe('bspline weights', () => {
  it('sum to 1 and their derivatives to 0 for any fraction', () => {
    for (const t of [0, 0.13, 0.5, 0.77, 0.999]) {
      const w = bsplineWeights(t)
      const d = bsplineDerivs(t)
      expect(w.reduce((a, b) => a + b)).toBeCloseTo(1, 12)
      expect(d.reduce((a, b) => a + b)).toBeCloseTo(0, 12)
    }
  })

  it('are C1 across texel boundaries', () => {
    const a = bsplineWeights(1 - 1e-9)
    const b = bsplineWeights(0)
    // Crossing into the next texel shifts the taps by one: w[k + 1](1) = w[k](0).
    for (let k = 0; k < 3; k++) expect(a[k + 1]!).toBeCloseTo(b[k]!, 6)
    const da = bsplineDerivs(1 - 1e-9)
    const db = bsplineDerivs(0)
    for (let k = 0; k < 3; k++) expect(da[k + 1]!).toBeCloseTo(db[k]!, 6)
  })
})

describe('maskedBspline', () => {
  const w = 8
  const h = 8
  const all = new Float32Array(w * h).fill(1)

  it('reproduces a linear field and its gradient exactly away from the edges', () => {
    const v = grid(w, h, (i, j) => 2 * i - 3 * j + 1)
    // Texel coordinates: texel centre of (i, j) is at (i + 0.5, j + 0.5).
    const r = maskedBspline(v, all, w, h, 3.7, 4.2, false)
    expect(r.value).toBeCloseTo(2 * 3.2 - 3 * 3.7 + 1, 6)
    expect(r.dx).toBeCloseTo(2, 6)
    expect(r.dy).toBeCloseTo(-3, 6)
    expect(r.coverage).toBeCloseTo(1, 12)
  })

  it('has a continuous gradient where a bilinear interpolant kinks', () => {
    const v = grid(w, h, (i) => (i === 4 ? 1 : 0))
    const left = maskedBspline(v, all, w, h, 4.5 - 1e-6, 4, false)
    const right = maskedBspline(v, all, w, h, 4.5 + 1e-6, 4, false)
    expect(Math.abs(left.dx - right.dx)).toBeLessThan(1e-4)
  })

  it('ignores masked cells instead of pulling the value to their content', () => {
    // A wave of 2 m around a dry island whose cells hold 0.
    const v = grid(w, h, (i, j) => (i === 4 && j === 4 ? 0 : 2))
    const m = grid(w, h, (i, j) => (i === 4 && j === 4 ? 0 : 1))
    const r = maskedBspline(v, m, w, h, 4.5, 4.5, false)
    expect(r.value).toBeCloseTo(2, 6)
    expect(Math.hypot(r.dx, r.dy)).toBeLessThan(1e-6)
    expect(r.coverage).toBeLessThan(1)
    expect(r.coverage).toBeGreaterThan(0.5)
  })

  it('reports zero coverage far from any unmasked cell', () => {
    const m = grid(w, h, (i) => (i < 2 ? 1 : 0))
    const r = maskedBspline(all, m, w, h, 6.5, 4.5, false)
    expect(r.coverage).toBe(0)
    expect(r.value).toBe(0)
  })

  it('wraps columns on a periodic grid and clamps otherwise', () => {
    const v = grid(w, h, (i) => (i === 0 ? 4 : 0))
    const wrapped = maskedBspline(v, all, w, h, w - 0.01, 4.5, true)
    const clamped = maskedBspline(v, all, w, h, w - 0.01, 4.5, false)
    expect(wrapped.value).toBeGreaterThan(0.5)
    expect(clamped.value).toBe(0)
  })
})

describe('tiltFootprintFade', () => {
  it('keeps the tilt while a wave cell covers several pixels and drops it once a pixel covers several cells', () => {
    expect(tiltFootprintFade(0.001)).toBe(1)
    expect(tiltFootprintFade(0.5)).toBe(1)
    expect(tiltFootprintFade(1.5)).toBeGreaterThan(0)
    expect(tiltFootprintFade(1.5)).toBeLessThan(1)
    expect(tiltFootprintFade(4)).toBe(0)
  })

  it('is monotonic', () => {
    let prev = 1
    for (let r = 0.5; r <= 4; r += 0.1) {
      const f = tiltFootprintFade(r)
      expect(f).toBeLessThanOrEqual(prev + 1e-12)
      prev = f
    }
  })
})

describe('packFloodAtlas', () => {
  const box = (data: number[], surface?: number[]) => ({
    depth: { width: 2, height: 2, westDeg: 0, southDeg: 0, eastDeg: 1, northDeg: 1, data: Float32Array.from(data) },
    ...(surface ? { surfaceM: Float32Array.from(surface) } : {}),
  })

  it('stores the water surface and a wet mask per texel, and flags boxes without surface data', () => {
    const atlas = packFloodAtlas([box([0, 1.5, 0.05, 3], [10, 12, 9, 14]), box([2, 0, 0, 0])])
    const at = (x: number, y: number) => [atlas.data[2 * (y * atlas.width + x)], atlas.data[2 * (y * atlas.width + x) + 1]]
    // Box 0: (1, 0) wet with surface 12; (0, 1) below the 0.1 m threshold is dry.
    expect(at(1, 0)).toEqual([12, 1])
    expect(at(0, 0)).toEqual([0, 0])
    expect(at(0, 1)).toEqual([0, 0])
    expect(at(1, 1)).toEqual([14, 1])
    // Box 1 has no surface: the depth itself is stored.
    const x1 = atlas.slots[1]![0]
    expect(at(x1, 0)).toEqual([2, 1])
    expect(atlas.surface).toEqual([true, false])
  })

  it('rejects grids larger than a slot and surface arrays of the wrong length', () => {
    const big = { depth: { width: 257, height: 1, westDeg: 0, southDeg: 0, eastDeg: 1, northDeg: 1, data: new Float32Array(257) } }
    expect(() => packFloodAtlas([big])).toThrow(RangeError)
    expect(() => packFloodAtlas([{ ...box([1, 1, 1, 1]), surfaceM: new Float32Array(3) }])).toThrow(RangeError)
  })
})
