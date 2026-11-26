import type { GeoPoint } from '../contracts/common'
import type { GeoGrid } from '../contracts/ocean'
import { type GridFile, logUint16Table } from './format'
import { capCellRange, cellAreaM2, forEachCellInCap, type GlobalGridSpec } from './geo'
import { type FetchFile, loadManifest, type TiledGridInfo } from './manifest'
import { TileCache } from './tiles'

export interface PopulationEstimate {
  /** People inside the circle: sum of cell counts times the cell area fraction inside it. */
  count: number
  /** Worst-case error from cells cut by the circle (their people may sit anywhere in the cell). */
  errorBound: number
  /** Pyramid level used, e.g. `l0` (30 arc-second). */
  levelId: string
}

export interface PopulationService {
  /** People within the geodesic circle (spherical Earth, R = 6371008.8 m). */
  countWithin(center: GeoPoint, radiusM: number): Promise<number>
  /** People with innerM < distance <= outerM, as countWithin(outer) - countWithin(inner). */
  countInRing(center: GeoPoint, innerM: number, outerM: number): Promise<number>
  estimateWithin(center: GeoPoint, radiusM: number): Promise<PopulationEstimate>
  /**
   * People per cell of a grid over the bounds (row 0 = north, cell centres) from the finest level: each cell takes
   * the density of the level cell under its centre times its own area (exact when the lattices coincide).
   */
  peopleGrid(bounds: { westDeg: number; southDeg: number; eastDeg: number; northDeg: number }, cellDeg: number): Promise<GeoGrid>
}

export interface PopulationServiceOptions {
  /** A finer level is not used when it would need more tiles than this; default 64. */
  maxTilesPerQuery?: number
  /** Decoded tiles kept in memory per level; default 96. */
  cachedTilesPerLevel?: number
}

/** Accept a level when its error bound is below 1 % of the count or 1000 people. */
export function errorAcceptable(count: number, errorBound: number): boolean {
  return errorBound <= Math.max(0.01 * count, 1000)
}

interface Level {
  info: TiledGridInfo
  spec: GlobalGridSpec
  tiles: TileCache
}

function neededTiles(level: Level, center: GeoPoint, radiusM: number): [number, number][] {
  const { info, spec } = level
  const range = capCellRange(spec, center, radiusM)
  if (range.empty) return []
  const out: [number, number][] = []
  const tilesX = spec.width / info.tileWidth
  const ty0 = Math.floor(range.rowMin / info.tileHeight)
  const ty1 = Math.floor(range.rowMax / info.tileHeight)
  const tx0 = Math.floor(range.colMin / info.tileWidth)
  const tx1 = Math.floor(range.colMax / info.tileWidth)
  const span = Math.min(tx1 - tx0 + 1, tilesX)
  for (let ty = ty0; ty <= ty1; ty++) {
    for (let i = 0; i < span; i++) {
      const tx = (((tx0 + i) % tilesX) + tilesX) % tilesX
      if (level.tiles.has(ty, tx)) out.push([ty, tx])
    }
  }
  return out
}

const tableCache = new Map<string, Float32Array>()
function tableFor(file: GridFile): Float32Array {
  const key = `${file.header.scale}/${file.header.offset}`
  let t = tableCache.get(key)
  if (!t) {
    t = logUint16Table(file.header)
    tableCache.set(key, t)
  }
  return t
}

async function sumAtLevel(level: Level, center: GeoPoint, radiusM: number): Promise<PopulationEstimate> {
  const { info, spec } = level
  const tilesX = spec.width / info.tileWidth
  const loaded = new Map<number, { codes: Uint16Array; table: Float32Array }>()
  await Promise.all(
    neededTiles(level, center, radiusM).map(async ([ty, tx]) => {
      const f = await level.tiles.get(ty, tx)
      if (f) loaded.set(ty * tilesX + tx, { codes: f.codes, table: tableFor(f) })
    }),
  )
  let count = 0
  let errorBound = 0
  const tw = info.tileWidth
  const th = info.tileHeight
  forEachCellInCap(spec, center, radiusM, (row, col, fraction) => {
    const ty = (row / th) | 0
    const tx = (col / tw) | 0
    const tile = loaded.get(ty * tilesX + tx)
    if (!tile) return
    const v = tile.table[tile.codes[(row - ty * th) * tw + (col - tx * tw)]!]!
    if (v === 0) return
    count += v * fraction
    if (fraction < 1) errorBound += v * Math.max(fraction, 1 - fraction)
  })
  return { count, errorBound, levelId: info.id }
}

export function createPopulationService(fetchFile: FetchFile, options: PopulationServiceOptions = {}): PopulationService {
  const maxTiles = options.maxTilesPerQuery ?? 64
  const cached = options.cachedTilesPerLevel ?? 96
  let levelsP: Promise<Level[]> | null = null

  const levels = (): Promise<Level[]> => {
    levelsP ??= loadManifest(fetchFile).then((m) =>
      [...m.population.levels]
        .sort((a, b) => b.cellDeg - a.cellDeg)
        .map((info) => ({
          info,
          spec: { cellDeg: info.cellDeg, width: info.width, height: info.height, westDeg: info.westDeg, northDeg: info.northDeg },
          tiles: new TileCache(fetchFile, info, cached),
        })),
    )
    return levelsP
  }

  const estimateWithin = async (center: GeoPoint, radiusM: number): Promise<PopulationEstimate> => {
    if (!Number.isFinite(center.latDeg) || !Number.isFinite(center.lonDeg) || Number.isNaN(radiusM)) {
      throw new Error('population: invalid centre or radius')
    }
    const all = await levels()
    if (all.length === 0) throw new Error('population: manifest has no levels')
    if (radiusM <= 0) return { count: 0, errorBound: 0, levelId: all[all.length - 1]!.info.id }
    let best: PopulationEstimate | null = null
    for (const level of all) {
      if (best && neededTiles(level, center, radiusM).length > maxTiles) break
      best = await sumAtLevel(level, center, radiusM)
      if (errorAcceptable(best.count, best.errorBound)) break
    }
    return best!
  }

  const peopleGrid = async (bounds: { westDeg: number; southDeg: number; eastDeg: number; northDeg: number }, cellDeg: number): Promise<GeoGrid> => {
    const { westDeg, southDeg, eastDeg, northDeg } = bounds
    const ok = [westDeg, southDeg, eastDeg, northDeg, cellDeg].every(Number.isFinite)
    if (!ok || eastDeg <= westDeg || northDeg <= southDeg || cellDeg <= 0 || southDeg < -90 || northDeg > 90 || eastDeg - westDeg > 360) {
      throw new RangeError('peopleGrid: invalid bounds or cell size')
    }
    const width = Math.max(1, Math.round((eastDeg - westDeg) / cellDeg))
    const height = Math.max(1, Math.round((northDeg - southDeg) / cellDeg))
    if (width * height > 4096 * 4096) throw new RangeError(`peopleGrid: ${width}x${height} cells is too large`)
    const all = await levels()
    if (all.length === 0) throw new Error('population: manifest has no levels')
    const { info, spec, tiles } = all[all.length - 1]!
    const loaded = new Map<number, { codes: Uint16Array; table: Float32Array } | null>()
    const data = new Float32Array(width * height)
    for (let j = 0; j < height; j++) {
      const north = northDeg - j * cellDeg
      const lat = north - 0.5 * cellDeg
      const r = Math.floor((spec.northDeg - lat) / spec.cellDeg)
      if (r < 0 || r >= spec.height) continue
      const srcNorth = spec.northDeg - r * spec.cellDeg
      const scale = cellAreaM2(north - cellDeg, north, cellDeg) / cellAreaM2(srcNorth - spec.cellDeg, srcNorth, spec.cellDeg)
      const ty = Math.floor(r / info.tileHeight)
      for (let i = 0; i < width; i++) {
        const lon = westDeg + (i + 0.5) * cellDeg
        const c = ((Math.floor((lon - spec.westDeg) / spec.cellDeg) % spec.width) + spec.width) % spec.width
        const tx = Math.floor(c / info.tileWidth)
        const key = ty * 1e6 + tx
        let tile = loaded.get(key)
        if (tile === undefined) {
          const f = await tiles.get(ty, tx)
          tile = f ? { codes: f.codes, table: tableFor(f) } : null
          loaded.set(key, tile)
        }
        if (tile) data[j * width + i] = tile.table[tile.codes[(r - ty * info.tileHeight) * info.tileWidth + (c - tx * info.tileWidth)]!]! * scale
      }
    }
    return { width, height, westDeg, southDeg: northDeg - height * cellDeg, eastDeg: westDeg + width * cellDeg, northDeg, data }
  }

  return {
    estimateWithin,
    peopleGrid,
    countWithin: async (center, radiusM) => (await estimateWithin(center, radiusM)).count,
    countInRing: async (center, innerM, outerM) => {
      if (!(outerM >= innerM)) throw new Error('population: ring needs outerM >= innerM')
      const [outer, inner] = await Promise.all([estimateWithin(center, outerM), estimateWithin(center, innerM)])
      return Math.max(0, outer.count - inner.count)
    },
  }
}
