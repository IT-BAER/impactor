import type { GeoPoint } from '../contracts/common'
import type { GeoGrid } from '../contracts/ocean'
import { INT16_NO_DATA } from './format'
import { type FetchFile, loadManifest, type TiledGridInfo } from './manifest'
import { TileCache } from './tiles'

export interface ElevationService {
  /** Metres relative to mean sea level, negative below; bilinear on the 30" coastal tiles, else the global grid. */
  elevationAt(point: GeoPoint): Promise<number>
  /** max(0, -elevation) in metres. */
  waterDepthAt(point: GeoPoint): Promise<number>
  /** The global block-averaged grid; bounds are the outer cell edges (-180..180, -90..90), row 0 = north. */
  globalGrid(): Promise<GeoGrid>
}

type Int16Tile = Int16Array

async function int16Tile(cache: TileCache, ty: number, tx: number): Promise<Int16Tile | null> {
  const f = await cache.get(ty, tx)
  return f ? new Int16Array(f.codes.buffer, f.codes.byteOffset, f.codes.length) : null
}

/** Bilinear sample at cell centres; longitude wraps, latitude clamps. Null if any corner is missing or no data. */
async function sample(cache: TileCache, point: GeoPoint): Promise<number | null> {
  const info: TiledGridInfo = cache.info
  const lat = Math.min(90, Math.max(-90, point.latDeg))
  const x = (point.lonDeg - info.westDeg) / info.cellDeg - 0.5
  const y = (info.northDeg - lat) / info.cellDeg - 0.5
  const i0 = Math.floor(x)
  const j0 = Math.floor(y)
  const fx = x - i0
  const fy = y - j0
  const rows = [Math.min(info.height - 1, Math.max(0, j0)), Math.min(info.height - 1, Math.max(0, j0 + 1))]
  const cols = [((i0 % info.width) + info.width) % info.width, (((i0 + 1) % info.width) + info.width) % info.width]
  const v: number[] = []
  for (const r of rows) {
    for (const c of cols) {
      const ty = Math.floor(r / info.tileHeight)
      const tx = Math.floor(c / info.tileWidth)
      if (!cache.has(ty, tx)) return null
      const tile = await int16Tile(cache, ty, tx)
      if (!tile) return null
      const code = tile[(r - ty * info.tileHeight) * info.tileWidth + (c - tx * info.tileWidth)]!
      if (code === INT16_NO_DATA) return null
      v.push(code)
    }
  }
  const [a, b, c, d] = v as [number, number, number, number]
  return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy
}

export function createElevationService(fetchFile: FetchFile, options: { cachedCoastTiles?: number } = {}): ElevationService {
  let cachesP: Promise<{ global: TileCache; coast: TileCache }> | null = null
  let gridP: Promise<GeoGrid> | null = null
  const caches = () => {
    cachesP ??= loadManifest(fetchFile).then((m) => ({
      global: new TileCache(fetchFile, m.elevation.global, m.elevation.global.tiles.length),
      coast: new TileCache(fetchFile, m.elevation.coast, options.cachedCoastTiles ?? 64),
    }))
    return cachesP
  }

  const elevationAt = async (point: GeoPoint): Promise<number> => {
    if (!Number.isFinite(point.latDeg) || !Number.isFinite(point.lonDeg)) throw new Error('elevation: invalid point')
    const { global, coast } = await caches()
    const fine = await sample(coast, point)
    if (fine !== null) return fine
    const coarse = await sample(global, point)
    if (coarse === null) throw new Error('elevation: global grid incomplete at this point')
    return coarse
  }

  return {
    elevationAt,
    waterDepthAt: async (point) => Math.max(0, -(await elevationAt(point))),
    globalGrid() {
      gridP ??= (async () => {
        const { global } = await caches()
        const info = global.info
        const data = new Float32Array(info.width * info.height)
        for (let ty = 0; ty < info.height / info.tileHeight; ty++) {
          for (let tx = 0; tx < info.width / info.tileWidth; tx++) {
            const tile = await int16Tile(global, ty, tx)
            if (!tile) throw new Error(`elevation: global tile ${ty}_${tx} missing`)
            for (let r = 0; r < info.tileHeight; r++) {
              const dst = (ty * info.tileHeight + r) * info.width + tx * info.tileWidth
              for (let c = 0; c < info.tileWidth; c++) data[dst + c] = tile[r * info.tileWidth + c]!
            }
          }
        }
        return {
          width: info.width,
          height: info.height,
          westDeg: info.westDeg,
          southDeg: info.northDeg - info.height * info.cellDeg,
          eastDeg: info.westDeg + info.width * info.cellDeg,
          northDeg: info.northDeg,
          data,
        }
      })()
      gridP.catch(() => {
        gridP = null
      })
      return gridP
    },
  }
}
