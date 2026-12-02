import { describe, expect, it } from 'vitest'
import { blackbodyRadiance } from '../effects/blackbody'
import { adaptEv, DEFAULT_EXPOSURE, targetEv } from './exposureMath'

const p = DEFAULT_EXPOSURE

describe('targetEv', () => {
  it('gives the reference exposure for the reference scene', () => {
    expect(targetEv(p.refLog2, p)).toBeCloseTo(p.refEv)
  })

  it('ignores deviations inside the tolerance', () => {
    expect(targetEv(p.refLog2 + p.toleranceEv * 0.9, p)).toBeCloseTo(p.refEv)
    expect(targetEv(p.refLog2 - p.toleranceEv * 0.9, { ...p, maxEv: 99 })).toBeCloseTo(p.refEv)
  })

  it('darkens a brighter scene by strength x the excess over the tolerance', () => {
    const full = { ...p, strength: 1, minEv: -99 }
    expect(targetEv(p.refLog2 + p.toleranceEv + 2, full)).toBeCloseTo(p.refEv - 2)
    const partial = { ...p, strength: 0.5, minEv: -99 }
    expect(targetEv(p.refLog2 + p.toleranceEv + 2, partial)).toBeCloseTo(p.refEv - 1)
  })

  it('brightens a darker scene beyond the tolerance up to maxEv', () => {
    expect(targetEv(p.refLog2 - p.toleranceEv - 1, { ...p, maxEv: 99 })).toBeCloseTo(p.refEv + p.strength)
  })

  it('darkens a uniform bright scene (cloud deck, desert) only by uniformStrength x the excess below the knee', () => {
    const e = 2
    expect(targetEv(p.refLog2 + p.toleranceEv + e, p, 0.1)).toBeCloseTo(p.refEv - p.uniformStrength * e)
  })

  it('keeps the full strength for a high-contrast scene of the same brightness (fireball in view)', () => {
    const e = 2
    expect(targetEv(p.refLog2 + p.toleranceEv + e, p, 3)).toBeCloseTo(p.refEv - p.strength * e)
    expect(targetEv(p.refLog2 + p.toleranceEv + e, p)).toBeCloseTo(p.refEv - p.strength * e)
  })

  it('blends between both by the spread and returns to the full strength above the rejoin level', () => {
    const at = (s: number) => targetEv(p.refLog2 + p.toleranceEv + 2, p, s)
    const mid = at((p.uniformSpreadEv + p.contrastSpreadEv) / 2)
    expect(mid).toBeLessThan(at(0))
    expect(mid).toBeGreaterThan(at(9))
    const e = p.uniformRejoinEv + 0.5
    expect(targetEv(p.refLog2 + p.toleranceEv + e, p, 0)).toBeCloseTo(p.refEv - p.strength * e)
  })

  it('never brightens a uniform scene as it gets brighter', () => {
    let last = Infinity
    for (let e = 0; e < 9; e += 0.05) {
      const t = targetEv(p.refLog2 + p.toleranceEv + e, p, 0)
      expect(t).toBeLessThanOrEqual(last + 1e-9)
      last = t
    }
  })

  it('clamps to the EV range', () => {
    expect(targetEv(-40, p)).toBe(p.maxEv)
    expect(targetEv(40, p)).toBe(p.minEv)
  })

  it('stops down far enough to show a 2300 K rock-vapour layer below white, but not a 5000 K fireball', () => {
    const lum = (T: number) => {
      const [r, g, b] = blackbodyRadiance(T, 1, [0, 0, 0])
      return 0.2126 * r + 0.7152 * g + 0.0722 * b
    }
    expect(lum(2300) * 2 ** targetEv(Math.log2(lum(2300)), p)).toBeLessThan(1)
    expect(lum(5000) * 2 ** targetEv(Math.log2(lum(5000)), p)).toBeGreaterThan(4)
  })
})

describe('adaptEv', () => {
  it('does not move without time', () => {
    expect(adaptEv(2, 5, 0, p)).toBe(2)
  })

  it('brightens and darkens with the slow constants', () => {
    const up = adaptEv(0, 1, p.tauBrighten, p)
    expect(up).toBeCloseTo(1 - Math.exp(-1))
    const down = adaptEv(0, -0.5, p.tauDarken, p)
    expect(down).toBeCloseTo(-0.5 * (1 - Math.exp(-1)))
  })

  it('darkens fast on a sudden bright flash', () => {
    const flash = adaptEv(0, -6, 0.1, p)
    const slow = adaptEv(0, -0.5, 0.1, p)
    expect(flash).toBeLessThan(-6 * 0.5)
    expect(slow / -0.5).toBeLessThan(0.2)
  })

  it('recovers from a flash with the slow brightening constant', () => {
    const back = adaptEv(-6, 0, 0.1, p)
    expect(back).toBeGreaterThan(-6)
    expect(back).toBeLessThan(-6 + 6 * 0.1)
  })

  it('never overshoots on a long frame', () => {
    expect(adaptEv(0, 4, 100, p)).toBeCloseTo(4)
    expect(adaptEv(0, -4, 100, p)).toBeCloseTo(-4)
  })
})
