import { describe, expect, it } from 'vitest'
import { DETAIL_SIZE, detailNoiseData } from './cloudDetail'

const at = (d: Uint8Array, x: number, y: number, z: number) =>
  d[((z % DETAIL_SIZE) * DETAIL_SIZE + (y % DETAIL_SIZE)) * DETAIL_SIZE + (x % DETAIL_SIZE)]!

describe('detailNoiseData', () => {
  const data = detailNoiseData()

  it('fills one byte per voxel and is deterministic', () => {
    expect(data.length).toBe(DETAIL_SIZE ** 3)
    expect(detailNoiseData()).toEqual(data)
  })

  it('is centred and uses most of the byte range', () => {
    let sum = 0
    let min = 255
    let max = 0
    for (const v of data) {
      sum += v
      min = Math.min(min, v)
      max = Math.max(max, v)
    }
    expect(Math.abs(sum / data.length - 127.5)).toBeLessThan(8)
    expect(min).toBeLessThan(40)
    expect(max).toBeGreaterThan(215)
  })

  it('tiles seamlessly: the step across the wrap is no larger than steps inside', () => {
    let wrapStep = 0
    let innerStep = 0
    for (let a = 0; a < DETAIL_SIZE; a += 3) {
      for (let b = 0; b < DETAIL_SIZE; b += 5) {
        wrapStep = Math.max(wrapStep, Math.abs(at(data, DETAIL_SIZE - 1, a, b) - at(data, 0, a, b)))
        wrapStep = Math.max(wrapStep, Math.abs(at(data, a, b, DETAIL_SIZE - 1) - at(data, a, b, 0)))
        innerStep = Math.max(innerStep, Math.abs(at(data, 20, a, b) - at(data, 21, a, b)))
      }
    }
    expect(wrapStep).toBeLessThanOrEqual(innerStep * 1.5 + 2)
  })
})
