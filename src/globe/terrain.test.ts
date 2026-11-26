import { describe, expect, it } from 'vitest'
import { decodeTerrarium, MercatorHeightSampler, terrariumHeight } from './terrain'
import { geoTileBounds, mercatorCover } from './tiling'

describe('Terrarium decoding', () => {
  it('decodes the documented formula', () => {
    expect(terrariumHeight(128, 0, 0)).toBe(0)
    expect(terrariumHeight(0, 0, 0)).toBe(-32768)
    expect(terrariumHeight(130, 74, 128)).toBeCloseTo(586.5, 9) // (130*256 + 74 + 0.5) - 32768
    expect(terrariumHeight(127, 255, 128)).toBeCloseTo(-0.5, 9)
  })

  it('decodes an RGBA buffer and ignores alpha', () => {
    const rgba = new Uint8ClampedArray([128, 0, 0, 255, 129, 2, 64, 0, 100, 0, 0, 255])
    expect(Array.from(decodeTerrarium(rgba, 3))).toEqual([0, 258.25, -7168])
  })
})

describe('MercatorHeightSampler', () => {
  const cover = mercatorCover(geoTileBounds(1, 2, 0), 2) // lat 0..90: rows 0 and 1 at level 2

  it('interpolates bilinearly inside a row', () => {
    const ramp = new Float32Array(256 * 256)
    for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) ramp[y * 256 + x] = x
    const s = new MercatorHeightSampler(cover, Array.from({ length: cover.rowCount }, () => ramp))
    // Longitude of the column centre maps to pixel 127.5 -> value 127.5 after interpolation.
    const lonCenter = -Math.PI + (cover.col + 0.5) * ((2 * Math.PI) / 4)
    expect(s.sample(0.3, lonCenter)).toBeCloseTo(127.5, 3)
  })

  it('falls back to the nearest loaded row', () => {
    expect(cover.rowCount).toBeGreaterThan(1)
    const flat = new Float32Array(256 * 256).fill(42)
    const rows: (Float32Array | null)[] = Array.from({ length: cover.rowCount }, () => null)
    rows[0] = flat
    const s = new MercatorHeightSampler(cover, rows)
    expect(s.complete).toBe(false)
    expect(s.sample(0.01, 0.2)).toBe(42)
  })
})
