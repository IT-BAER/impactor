import { describe, expect, it } from 'vitest'
import { trajectory } from '../trajectory'
import { throwInput } from './throwSetup'

const EPOCH = Date.UTC(2026, 5, 1, 12)
const norm = (v: readonly number[]) => Math.hypot(v[0]!, v[1]!, v[2]!)
const dot = (a: readonly number[], b: readonly number[]) => a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!

describe('throwInput', () => {
  it('places the start at the distance and sets speed and offset angle', () => {
    const t = throwInput(EPOCH, { subPoint: { latDeg: 30, lonDeg: 40 }, distanceM: 2e8, speedMS: 4000, offsetDeg: 25, offsetBearingDeg: 90 })
    expect(norm(t.positionEqjM) / 2e8).toBeCloseTo(1, 9)
    expect(norm(t.velocityEqjMS) / 4000).toBeCloseTo(1, 9)
    const cos = -dot(t.positionEqjM, t.velocityEqjMS) / (norm(t.positionEqjM) * norm(t.velocityEqjMS))
    expect(Math.acos(cos) * (180 / Math.PI)).toBeCloseTo(25, 6)
  })

  it('a straight-down throw hits the Earth near the sub-point latitude', () => {
    const out = trajectory.propagate(throwInput(EPOCH, { subPoint: { latDeg: 30, lonDeg: 40 }, distanceM: 4e7, speedMS: 3000, offsetDeg: 0, offsetBearingDeg: 0 }))
    expect(out.kind).toBe('earth')
    if (out.kind === 'earth') {
      expect(Math.abs(out.point.latDeg - 30)).toBeLessThan(2)
      // Steep arrival: the Earth's rotation and the start offset tilt it only slightly.
      expect(out.entry.angleDeg).toBeGreaterThan(70)
    }
  })

  it('a wide fast throw from far away misses', () => {
    const out = trajectory.propagate(throwInput(EPOCH, { subPoint: { latDeg: 0, lonDeg: 0 }, distanceM: 5e8, speedMS: 3000, offsetDeg: 60, offsetBearingDeg: 0 }))
    expect(out.kind).toBe('miss')
  })
})
