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
  /**
   * Grid over the bounds (row 0 = north, cell centres) from the 30" coastal tiles, nearest cell; default cell = the
   * tile cell. No-data cells take the global value pushed past the band (deep water below, high land above); cells in
   * missing tiles take the global grid (bilinear).
   */
  coastGrid(bounds: { westDeg: number; southDeg: number; eastDeg: number; northDeg: number }, cellDeg?: number): Promise<GeoGrid>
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
  let cachesP: Promise<{ global: TileCache; coast: TileCache; band: { minM: number; maxM: number } }> | null = null
  let gridP: Promise<GeoGrid> | null = null
  const caches = () => {
    cachesP ??= loadManifest(fetchFile).then((m) => ({
      global: new TileCache(fetchFile, m.elevation.global, m.elevation.global.tiles.length),
      coast: new TileCache(fetchFile, m.elevation.coast, options.cachedCoastTiles ?? 64),
      band: m.elevation.coastBand,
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

  const service: ElevationService = {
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
    async coastGrid(bounds, cellDeg) {
      const { westDeg, southDeg, eastDeg, northDeg } = bounds
      const { coast, band } = await caches()
      const info = coast.info
      const cell = cellDeg ?? info.cellDeg
      const ok = [westDeg, southDeg, eastDeg, northDeg, cell].every(Number.isFinite)
      if (!ok || eastDeg <= westDeg || northDeg <= southDeg || cell <= 0 || southDeg < -90 || northDeg > 90 || eastDeg - westDeg > 360) {
        throw new RangeError('coastGrid: invalid bounds or cell size')
      }
      const width = Math.max(1, Math.round((eastDeg - westDeg) / cell))
      const height = Math.max(1, Math.round((northDeg - southDeg) / cell))
      if (width * height > 4096 * 4096) throw new RangeError(`coastGrid: ${width}x${height} cells is too large`)
      const global = await service.globalGrid()
      const tiles = new Map<string, Int16Tile | null>()
      const data = new Float32Array(width * height)
      for (let j = 0; j < height; j++) {
        const lat = northDeg - (j + 0.5) * cell
        const r = Math.min(info.height - 1, Math.max(0, Math.floor((info.northDeg - lat) / info.cellDeg)))
        const ty = Math.floor(r / info.tileHeight)
        for (let i = 0; i < width; i++) {
          const lon = westDeg + (i + 0.5) * cell
          const c = ((Math.floor((lon - info.westDeg) / info.cellDeg) % info.width) + info.width) % info.width
          const tx = Math.floor(c / info.tileWidth)
          const key = `${ty}_${tx}`
          let tile = tiles.get(key)
          if (tile === undefined) {
            tile = coast.has(ty, tx) ? await int16Tile(coast, ty, tx) : null
            tiles.set(key, tile)
          }
          const code = tile ? tile[(r - ty * info.tileHeight) * info.tileWidth + (c - tx * info.tileWidth)]! : INT16_NO_DATA
          if (code !== INT16_NO_DATA) {
            data[j * width + i] = code
            continue
          }
          const g = bilinear(global, lat, lon)
          data[j * width + i] = !tile ? g : g < 0 ? Math.min(g, band.minM - 1) : Math.max(g, band.maxM + 1)
        }
      }
      return { width, height, westDeg, southDeg, eastDeg: westDeg + width * cell, northDeg, data }
    },
  }
  return service
}

/** Bilinear at cell centres of a global (periodic) grid; latitude clamps. */
function bilinear(g: GeoGrid, latDeg: number, lonDeg: number): number {
  const cell = (g.eastDeg - g.westDeg) / g.width
  const x = (lonDeg - g.westDeg) / cell - 0.5
  const y = (g.northDeg - latDeg) / cell - 0.5
  const i0 = Math.floor(x)
  const j0 = Math.floor(y)
  const fx = x - i0
  const fy = y - j0
  const col = (i: number) => ((i % g.width) + g.width) % g.width
  const row = (j: number) => Math.min(g.height - 1, Math.max(0, j))
  const v = (j: number, i: number) => g.data[row(j) * g.width + col(i)]!
  return (v(j0, i0) * (1 - fx) + v(j0, i0 + 1) * fx) * (1 - fy) + (v(j0 + 1, i0) * (1 - fx) + v(j0 + 1, i0 + 1) * fx) * fy
}
