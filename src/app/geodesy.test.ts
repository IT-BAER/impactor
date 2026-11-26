import { describe, expect, it } from 'vitest'
import { distanceM } from '../data/geo'
import { destinationPoint, geodesicRing } from './geodesy'

describe('destinationPoint', () => {
  it('lands at the requested great-circle distance', () => {
    const start = { latDeg: 48.2, lonDeg: 16.37 }
    for (const [bearing, d] of [[0, 1e3], [90, 5e4], [225, 2e6], [300, 9e6]] as const) {
      expect(distanceM(start, destinationPoint(start, bearing, d)) / d).toBeCloseTo(1, 6)
    }
  })

  it('goes north for bearing 0 and wraps longitude across the date line', () => {
    expect(destinationPoint({ latDeg: 0, lonDeg: 0 }, 0, 111195).latDeg).toBeCloseTo(1, 3)
    const p = destinationPoint({ latDeg: 0, lonDeg: 179.5 }, 90, 111195)
    expect(p.lonDeg).toBeCloseTo(-179.5, 3)
  })
})

describe('geodesicRing', () => {
  it('keeps every point at the radius and caps it below the antipode', () => {
    const c = { latDeg: -33.9, lonDeg: 151.2 }
    const ring = geodesicRing(c, 3e5, 64)
    expect(ring).toHaveLength(64)
    for (const p of ring) expect(distanceM(c, p)).toBeCloseTo(3e5, -1)
    const huge = geodesicRing(c, 5e7, 8)
    for (const p of huge) expect(Number.isFinite(p.latDeg) && Number.isFinite(p.lonDeg)).toBe(true)
  })
})
