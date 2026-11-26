import { describe, expect, it } from 'vitest'
import type { SharedState } from '../contracts'
import { decodeShared, encodeShared } from './codec'

const base: SharedState = {
  scenario: {
    impactor: { diameterM: 150, densityKgM3: 3000 },
    entry: { velocityMS: 19000, angleDeg: 45, azimuthDeg: 270 },
    target: { point: { latDeg: 48.2082, lonDeg: 16.3738 }, rock: 'sedimentary', waterDepthM: 0 },
  },
  epochMs: Date.UTC(2026, 5, 1, 12, 30),
}

function ok(r: SharedState | { error: string }): SharedState {
  if ('error' in r) throw new Error(r.error)
  return r
}

function params(s: SharedState = base): URLSearchParams {
  return new URLSearchParams(encodeShared(s))
}

describe('codec', () => {
  it('round-trips several states', () => {
    const states: SharedState[] = [
      base,
      {
        ...base,
        scenario: {
          impactor: { diameterM: 0.01, densityKgM3: 100, strengthPa: 2.5e6 },
          entry: { velocityMS: 1000, angleDeg: 90, azimuthDeg: 0 },
          target: { point: { latDeg: -90, lonDeg: -180 }, rock: 'crystalline', waterDepthM: 4000 },
        },
        camera: { point: { latDeg: 10.12345, lonDeg: 20.54321 }, rangeM: 2e6, headingDeg: 30, pitchDeg: -45 },
      },
      {
        ...base,
        scenario: {
          ...base.scenario,
          impactor: { diameterM: 1e7, densityKgM3: 25000 },
          entry: { velocityMS: 80000, angleDeg: 0.5, azimuthDeg: 359.5 },
        },
      },
    ]
    for (const s of states) {
      const back = ok(decodeShared(encodeShared(s)))
      expect(back.epochMs).toBe(s.epochMs)
      expect(back.scenario.target).toEqual(s.scenario.target)
      expect(back.scenario.entry).toEqual(s.scenario.entry)
      expect(back.scenario.impactor).toEqual(s.scenario.impactor)
      expect(back.camera).toEqual(s.camera)
    }
  })
  it('is versioned and uses fixed 5-decimal lat/lon', () => {
    expect(encodeShared(base)).toContain('v=1')
    expect(params().get('lat')).toBe('48.20820')
    const s: SharedState = {
      ...base,
      scenario: { ...base.scenario, target: { ...base.scenario.target, point: { latDeg: 1.123456789, lonDeg: 2 } } },
    }
    expect(ok(decodeShared(encodeShared(s))).scenario.target.point.latDeg).toBe(1.12346)
  })
  it('accepts a leading question mark', () => {
    ok(decodeShared('?' + encodeShared(base)))
  })
  it('ignores unknown keys', () => {
    expect(ok(decodeShared(encodeShared(base) + '&zzz=1&utm=x')).scenario).toEqual(base.scenario)
  })
  it('errors on missing required keys, bad version and garbage', () => {
    const p = params()
    p.delete('d')
    expect(decodeShared(p.toString())).toHaveProperty('error')
    expect(decodeShared('')).toHaveProperty('error')
    const v2 = params()
    v2.set('v', '2')
    expect(decodeShared(v2.toString())).toHaveProperty('error')
    const nan = params()
    nan.set('u', 'abc')
    expect(decodeShared(nan.toString())).toHaveProperty('error')
    const inf = params()
    inf.set('d', 'Infinity')
    expect(decodeShared(inf.toString())).toHaveProperty('error')
  })
  it('clamps out-of-range values', () => {
    const p = params()
    p.set('d', '1e12')
    p.set('rho', '5')
    p.set('u', '999999')
    p.set('a', '-5')
    p.set('az', '725')
    p.set('lat', '123')
    p.set('lon', '-400')
    p.set('w', '99999')
    p.set('e', '1e18')
    const s = ok(decodeShared(p.toString()))
    expect(s.scenario.impactor.diameterM).toBe(1e7)
    expect(s.scenario.impactor.densityKgM3).toBe(100)
    expect(s.scenario.entry.velocityMS).toBe(80000)
    expect(s.scenario.entry.angleDeg).toBeGreaterThan(0)
    expect(s.scenario.entry.angleDeg).toBeLessThan(1)
    expect(s.scenario.entry.azimuthDeg).toBeGreaterThanOrEqual(0)
    expect(s.scenario.entry.azimuthDeg).toBeLessThan(360)
    expect(s.scenario.target.point.latDeg).toBe(90)
    expect(s.scenario.target.point.lonDeg).toBe(-180)
    expect(s.scenario.target.waterDepthM).toBe(11000)
    expect(s.epochMs).toBe(Date.UTC(2200, 11, 31, 23, 59, 59, 999))
  })
  it('clamps angle above 90 and epoch below 1900', () => {
    const p = params()
    p.set('a', '120')
    p.set('e', '-1e15')
    const s = ok(decodeShared(p.toString()))
    expect(s.scenario.entry.angleDeg).toBe(90)
    expect(s.epochMs).toBe(Date.UTC(1900, 0, 1))
  })
  it('defaults rock and water depth, rejects unknown rock', () => {
    const p = params()
    p.delete('rk')
    p.delete('w')
    const s = ok(decodeShared(p.toString()))
    expect(s.scenario.target.rock).toBe('sedimentary')
    expect(s.scenario.target.waterDepthM).toBe(0)
    p.set('rk', 'lava')
    expect(decodeShared(p.toString())).toHaveProperty('error')
  })
})
