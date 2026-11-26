import { Data3DTexture, LinearFilter, RedFormat, RepeatWrapping, UnsignedByteType } from 'three'
import { mulberry32 } from './rng'

/** Tiling 3D value noise (two baked octaves) for clouds, smoke and splash sheets. */
export function createNoiseTexture(size: number, seed = 1337): Data3DTexture {
  const rand = mulberry32(seed)
  const lattice = (period: number): Float32Array => {
    const a = new Float32Array(period * period * period)
    for (let i = 0; i < a.length; i++) a[i] = rand()
    return a
  }
  const p1 = 4
  const p2 = 8
  const l1 = lattice(p1)
  const l2 = lattice(p2)
  const fade = (t: number): number => t * t * t * (t * (t * 6 - 15) + 10)
  const sample = (lat: Float32Array, period: number, x: number, y: number, z: number): number => {
    const x0 = Math.floor(x)
    const y0 = Math.floor(y)
    const z0 = Math.floor(z)
    const fx = fade(x - x0)
    const fy = fade(y - y0)
    const fz = fade(z - z0)
    const at = (i: number, j: number, k: number): number =>
      lat[(((k % period) + period) % period) * period * period + (((j % period) + period) % period) * period + (((i % period) + period) % period)]!
    const lerp = (a: number, b: number, t: number): number => a + (b - a) * t
    const c00 = lerp(at(x0, y0, z0), at(x0 + 1, y0, z0), fx)
    const c10 = lerp(at(x0, y0 + 1, z0), at(x0 + 1, y0 + 1, z0), fx)
    const c01 = lerp(at(x0, y0, z0 + 1), at(x0 + 1, y0, z0 + 1), fx)
    const c11 = lerp(at(x0, y0 + 1, z0 + 1), at(x0 + 1, y0 + 1, z0 + 1), fx)
    return lerp(lerp(c00, c10, fy), lerp(c01, c11, fy), fz)
  }
  const data = new Uint8Array(size * size * size)
  let i = 0
  for (let z = 0; z < size; z++) {
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const u = x / size
        const v = y / size
        const w = z / size
        const n = 0.65 * sample(l1, p1, u * p1, v * p1, w * p1) + 0.35 * sample(l2, p2, u * p2, v * p2, w * p2)
        data[i++] = Math.round(Math.min(1, Math.max(0, n)) * 255)
      }
    }
  }
  const tex = new Data3DTexture(data, size, size, size)
  tex.format = RedFormat
  tex.type = UnsignedByteType
  tex.minFilter = LinearFilter
  tex.magFilter = LinearFilter
  tex.wrapS = RepeatWrapping
  tex.wrapT = RepeatWrapping
  tex.wrapR = RepeatWrapping
  tex.unpackAlignment = 1
  tex.needsUpdate = true
  return tex
}
