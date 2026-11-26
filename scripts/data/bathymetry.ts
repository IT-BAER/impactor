import { ETOPO_ATTRIBUTION } from '../../src/data/attributions'
import { GridEncoding, GridFilter, INT16_NO_DATA } from '../../src/data/format'
import type { DataManifest, TiledGridInfo } from '../../src/data/manifest'
import { markDone, requireSource, SOURCES, stepDone, writeOut } from './common'
import { openRaster } from './lib/geotiff-source'
import { FILTER_NAMES, gridTileFile } from './lib/pyramid'

export type ElevationPart = DataManifest['elevation']

const FINE_DEG = 1 / 120
const BLOCK = 8
export const COAST_BAND = { minM: -500, maxM: 200 }
/** Fine tiles only between these latitudes, to stay inside the 150 MB budget (polar coasts use the 4' grid). */
export const COAST_LAT = { southDeg: -60, northDeg: 70 }
const FINE = { cellDeg: FINE_DEG, width: 43200, height: 21600, westDeg: -180, northDeg: 90 }
const GLOBAL = { cellDeg: FINE_DEG * BLOCK, width: 43200 / BLOCK, height: 21600 / BLOCK, westDeg: -180, northDeg: 90 }
const GLOBAL_TILE = 1350
const COAST_TILE = 600
const FILTER = GridFilter.RowDeltaBytePlanes

/** Mean of the valid cells of each 8x8 block of a band (rows x 43200), rounded to whole metres. */
export function blockAverage(band: Float32Array, rows: number, width: number, block: number, noData: number | null): Int16Array {
  const ow = width / block
  const out = new Int16Array((rows / block) * ow)
  for (let br = 0; br < rows / block; br++) {
    for (let bc = 0; bc < ow; bc++) {
      let s = 0
      let n = 0
      for (let r = 0; r < block; r++) {
        for (let c = 0; c < block; c++) {
          const v = band[(br * block + r) * width + bc * block + c]!
          if (Number.isFinite(v) && v !== noData && v > -12000 && v < 9000) {
            s += v
            n++
          }
        }
      }
      out[br * ow + bc] = n > 0 ? Math.round(s / n) : INT16_NO_DATA
    }
  }
  return out
}

/**
 * A coastal tile holds shallow sea (-500 <= e < 0 m) and low land (0 <= e <= 200 m). Cells outside the
 * band are stored as no data, so lookups there use the global grid.
 */
export function coastalTile(band: Float32Array, width: number, tx: number, noData: number | null): Int16Array | null {
  let sea = false
  let land = false
  const out = new Int16Array(COAST_TILE * COAST_TILE)
  for (let r = 0; r < COAST_TILE; r++) {
    for (let c = 0; c < COAST_TILE; c++) {
      const raw = band[r * width + tx * COAST_TILE + c]!
      const v = Math.round(raw)
      const valid = Number.isFinite(raw) && raw !== noData && v >= COAST_BAND.minM && v <= COAST_BAND.maxM
      if (valid && v < 0) sea = true
      if (valid && v >= 0) land = true
      out[r * COAST_TILE + c] = valid ? v : INT16_NO_DATA
    }
  }
  return sea && land ? out : null
}

function tiledInfo(id: string, description: string, base: typeof FINE, tile: number, path: string, tiles: string[]): TiledGridInfo {
  return { id, description, ...base, tileWidth: tile, tileHeight: tile, path, tiles, encoding: 'int16', filter: FILTER_NAMES[FILTER], unit: 'm' }
}

export async function buildBathymetry(): Promise<ElevationPart> {
  const done = stepDone<ElevationPart>('elevation')
  if (done) return done
  requireSource(SOURCES.etopoTif)
  const src = await openRaster(SOURCES.etopoTif)
  const { info } = src
  if (info.width !== FINE.width || info.height !== FINE.height || Math.abs(info.westDeg + 180) > 1e-9 || Math.abs(info.northDeg - 90) > 1e-9) {
    throw new Error(`elevation: unexpected ETOPO grid ${info.width}x${info.height} at ${info.westDeg},${info.northDeg}`)
  }
  const global = new Int16Array(GLOBAL.width * GLOBAL.height)
  const coastTiles: string[] = []
  for (let row0 = 0; row0 < FINE.height; row0 += COAST_TILE) {
    const band = await src.readRows(row0, COAST_TILE)
    global.set(blockAverage(band, COAST_TILE, FINE.width, BLOCK, info.noData), (row0 / BLOCK) * GLOBAL.width)
    const ty = row0 / COAST_TILE
    const tileNorth = FINE.northDeg - row0 * FINE_DEG
    const inLat = tileNorth <= COAST_LAT.northDeg + 1e-9 && tileNorth - COAST_TILE * FINE_DEG >= COAST_LAT.southDeg - 1e-9
    for (let tx = 0; inLat && tx < FINE.width / COAST_TILE; tx++) {
      const tile = coastalTile(band, FINE.width, tx, info.noData)
      if (!tile) continue
      writeOut(`elev/coast/${ty}_${tx}.bin.gz`, gridTileFile(FINE, FINE_DEG, COAST_TILE, COAST_TILE, ty, tx, new Uint16Array(tile.buffer), GridEncoding.Int16, 1, 0, FILTER))
      coastTiles.push(`${ty}_${tx}`)
    }
    console.log(`elevation: rows ${row0}..${row0 + COAST_TILE} done, ${coastTiles.length} coastal tiles`)
  }
  await src.close()

  const globalTiles: string[] = []
  for (let ty = 0; ty < GLOBAL.height / GLOBAL_TILE; ty++) {
    for (let tx = 0; tx < GLOBAL.width / GLOBAL_TILE; tx++) {
      const t = new Int16Array(GLOBAL_TILE * GLOBAL_TILE)
      for (let r = 0; r < GLOBAL_TILE; r++) {
        const s = (ty * GLOBAL_TILE + r) * GLOBAL.width + tx * GLOBAL_TILE
        t.set(global.subarray(s, s + GLOBAL_TILE), r * GLOBAL_TILE)
      }
      if (t.includes(INT16_NO_DATA)) throw new Error(`elevation: global tile ${ty}_${tx} has no-data cells`)
      writeOut(`elev/global/${ty}_${tx}.bin.gz`, gridTileFile(GLOBAL, GLOBAL.cellDeg, GLOBAL_TILE, GLOBAL_TILE, ty, tx, new Uint16Array(t.buffer), GridEncoding.Int16, 1, 0, FILTER))
      globalTiles.push(`${ty}_${tx}`)
    }
  }
  const part: ElevationPart = {
    source: 'ETOPO 2022 v1, 30 arc-second, surface elevation (ETOPO_2022_v1_30s_N90W180_surface.tif)',
    sourceUrl: 'https://www.ngdc.noaa.gov/mgg/global/relief/ETOPO2022/data/30s/30s_surface_elev_gtif/ETOPO_2022_v1_30s_N90W180_surface.tif',
    licence: 'Public domain (US Government work)',
    attribution: ETOPO_ATTRIBUTION,
    global: tiledInfo('global', '4 arc-minute block mean (8x8 source cells), Int16 metres, 90 deg tiles', GLOBAL, GLOBAL_TILE, 'elev/global/{ty}_{tx}.bin.gz', globalTiles),
    coast: tiledInfo('coast', '30 arc-second coastal 5 deg tiles between 60 S and 70 N, Int16 metres, cells outside -500..200 m = no data', FINE, COAST_TILE, 'elev/coast/{ty}_{tx}.bin.gz', coastTiles),
    coastBand: COAST_BAND,
  }
  markDone('elevation', part)
  return part
}

if (import.meta.main) await buildBathymetry()
