import { Data3DTexture, LinearFilter, RedFormat, RepeatWrapping, UnsignedByteType } from 'three'

/** Voxels per side of the tiling detail noise volume. */
export const DETAIL_SIZE = 64
/** Gradient-noise lattice cells per tile; the shader scales its coordinates by this. */
export const DETAIL_PERIOD = 16

function hash(x: number, y: number, z: number, k: number): number {
  let h = Math.imul(x, 0x8da6b343) ^ Math.imul(y, 0xd8163841) ^ Math.imul(z, 0xcb1ab31f) ^ Math.imul(k, 0x165667b1)
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d)
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39)
  return ((h ^ (h >>> 15)) >>> 0) / 4294967295
}

const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10)

/** Tiling quintic gradient noise, quantised to bytes (127.5 = 0). */
export function detailNoiseData(): Uint8Array {
  const P = DETAIL_PERIOD
  const grads = new Float32Array(P * P * P * 3)
  for (let i = 0; i < P * P * P; i++) {
    const x = i % P
    const y = Math.floor(i / P) % P
    const z = Math.floor(i / (P * P))
    for (let k = 0; k < 3; k++) grads[i * 3 + k] = hash(x, y, z, k) * 2 - 1
  }
  const corner = (ix: number, iy: number, iz: number, fx: number, fy: number, fz: number) => {
    const g = (((iz % P) * P + (iy % P)) * P + (ix % P)) * 3
    return grads[g]! * fx + grads[g + 1]! * fy + grads[g + 2]! * fz
  }
  const N = DETAIL_SIZE
  const scale = P / N
  const raw = new Float32Array(N * N * N)
  let maxAbs = 1e-6
  for (let z = 0; z < N; z++) {
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        const px = x * scale
        const py = y * scale
        const pz = z * scale
        const ix = Math.floor(px)
        const iy = Math.floor(py)
        const iz = Math.floor(pz)
        const fx = px - ix
        const fy = py - iy
        const fz = pz - iz
        const u = fade(fx)
        const v = fade(fy)
        const w = fade(fz)
        const lerp = (a: number, b: number, t: number) => a + (b - a) * t
        const n = lerp(
          lerp(
            lerp(corner(ix, iy, iz, fx, fy, fz), corner(ix + 1, iy, iz, fx - 1, fy, fz), u),
            lerp(corner(ix, iy + 1, iz, fx, fy - 1, fz), corner(ix + 1, iy + 1, iz, fx - 1, fy - 1, fz), u),
            v,
          ),
          lerp(
            lerp(corner(ix, iy, iz + 1, fx, fy, fz - 1), corner(ix + 1, iy, iz + 1, fx - 1, fy, fz - 1), u),
            lerp(corner(ix, iy + 1, iz + 1, fx, fy - 1, fz - 1), corner(ix + 1, iy + 1, iz + 1, fx - 1, fy - 1, fz - 1), u),
            v,
          ),
          w,
        )
        raw[(z * N + y) * N + x] = n
        maxAbs = Math.max(maxAbs, Math.abs(n))
      }
    }
  }
  const out = new Uint8Array(N * N * N)
  for (let i = 0; i < raw.length; i++) out[i] = Math.round(127.5 + 127.5 * (raw[i]! / maxAbs))
  return out
}

export function createDetailNoiseTexture(): Data3DTexture {
  const t = new Data3DTexture(detailNoiseData(), DETAIL_SIZE, DETAIL_SIZE, DETAIL_SIZE)
  t.format = RedFormat
  t.type = UnsignedByteType
  t.minFilter = LinearFilter
  t.magFilter = LinearFilter
  t.wrapS = t.wrapT = t.wrapR = RepeatWrapping
  t.unpackAlignment = 1
  t.needsUpdate = true
  return t
}
