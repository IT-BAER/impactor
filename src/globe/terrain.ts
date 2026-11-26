import { mercatorX, mercatorY, TILE_PIXELS, type MercatorCover } from './tiling'

/** Terrarium encoding: height = (R * 256 + G + B / 256) - 32768 metres. */
export function terrariumHeight(r: number, g: number, b: number): number {
  return r * 256 + g + b / 256 - 32768
}

/** Decodes an RGBA pixel buffer (4 bytes per pixel) into heights in metres. */
export function decodeTerrarium(rgba: ArrayLike<number>, pixelCount: number): Float32Array {
  const out = new Float32Array(pixelCount)
  for (let i = 0, j = 0; i < pixelCount; i++, j += 4) {
    out[i] = terrariumHeight(rgba[j]!, rgba[j + 1]!, rgba[j + 2]!)
  }
  return out
}

/**
 * Bilinear height sampler over the rows of one Mercator column. Missing rows (null) and
 * pixels outside the column clamp to the nearest available data.
 */
export class MercatorHeightSampler {
  private readonly size = TILE_PIXELS

  constructor(
    private readonly cover: MercatorCover,
    private readonly rows: (Float32Array | null)[],
  ) {}

  get complete(): boolean {
    return this.rows.every((r) => r != null)
  }

  private pixel(px: number, py: number): number {
    const s = this.size
    const x = Math.min(s - 1, Math.max(0, px))
    const total = this.cover.rowCount * s
    let y = Math.min(total - 1, Math.max(0, py))
    let row = Math.floor(y / s)
    let data = this.rows[row]
    if (data == null) {
      // Fall back to the nearest loaded row.
      for (let d = 1; d < this.rows.length && data == null; d++) {
        const up = this.rows[row - d]
        const down = this.rows[row + d]
        if (up) {
          data = up
          row -= d
          y = row * s + s - 1
        } else if (down) {
          data = down
          row += d
          y = row * s
        }
      }
      if (data == null) return 0
    }
    return data[(y - row * s) * s + x]!
  }

  sample(lat: number, lon: number): number {
    const { m, col, rowStart } = this.cover
    const s = this.size
    const fx = (mercatorX(lon, m) - col) * s - 0.5
    const fy = (mercatorY(lat, m) - rowStart) * s - 0.5
    const x0 = Math.floor(fx)
    const y0 = Math.floor(fy)
    const tx = fx - x0
    const ty = fy - y0
    const h00 = this.pixel(x0, y0)
    const h10 = this.pixel(x0 + 1, y0)
    const h01 = this.pixel(x0, y0 + 1)
    const h11 = this.pixel(x0 + 1, y0 + 1)
    return (h00 * (1 - tx) + h10 * tx) * (1 - ty) + (h01 * (1 - tx) + h11 * tx) * ty
  }
}
