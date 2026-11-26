import { describe, expect, it } from 'vitest'
import { INT16_NO_DATA } from '../../src/data/format'
import { blockAverage, coastalTile } from './bathymetry'

describe('bathymetry helpers', () => {
  it('block average ignores no-data and rounds to metres', () => {
    const band = new Float32Array([1, 2, 10, 10, 3, -99999, 10, 11])
    expect(Array.from(blockAverage(band, 2, 4, 2, -99999))).toEqual([2, 10])
    expect(Array.from(blockAverage(new Float32Array([-99999, -99999]), 1, 2, 1, -99999))).toEqual([INT16_NO_DATA, INT16_NO_DATA])
  })

  it('selects tiles with shallow sea and low land and masks cells outside the band', () => {
    const W = 600
    const band = new Float32Array(600 * W).fill(-4000)
    band[0] = -20
    band[1] = 50
    band[2] = 900
    const t = coastalTile(band, W, 0, null)!
    expect([t[0], t[1], t[2], t[3]]).toEqual([-20, 50, INT16_NO_DATA, INT16_NO_DATA])
    expect(coastalTile(new Float32Array(600 * W).fill(-4000), W, 0, null)).toBeNull()
    band[0] = -4000
    expect(coastalTile(band, W, 0, null)).toBeNull()
  })
})
