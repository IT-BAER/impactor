import { describe, expect, it } from 'vitest'
import { bakedUvTransform } from './bake'

const at = (st: [number, number, number, number], u: number, v: number): [number, number] => [u * st[0] + st[2], v * st[1] + st[3]]

describe('bakedUvTransform', () => {
  it('puts the tile edges on the centres of the first and last texels', () => {
    // A tile's own bake: v is flipped, row 0 is the south edge.
    const st = bakedUvTransform([1, -1, 0, 1])
    expect(at(st, 0, 0)[0]).toBeCloseTo(0.5 / 256, 9)
    expect(at(st, 1, 0)[0]).toBeCloseTo(255.5 / 256, 9)
    expect(at(st, 0, 0)[1]).toBeCloseTo(255.5 / 256, 9)
    expect(at(st, 0, 1)[1]).toBeCloseTo(0.5 / 256, 9)
  })

  it('maps a child crop onto the same edge-centred texels as its ancestor', () => {
    const own = bakedUvTransform([1, -1, 0, 1])
    // East half of the ancestor (child x = 1 of 2, ancestorUvTransform gives [0.5, 0.5, 0.5, 0]).
    const child = bakedUvTransform([0.5, -0.5, 0.5, 1])
    expect(at(child, 1, 0)[0]).toBeCloseTo(at(own, 1, 0)[0], 9)
    expect(at(child, 0, 0)[0]).toBeCloseTo(at(own, 0.5, 0)[0], 9)
  })
})
