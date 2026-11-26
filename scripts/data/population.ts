import { GHSL_ATTRIBUTION } from '../../src/data/attributions'
import { GridFilter } from '../../src/data/format'
import type { DataManifest } from '../../src/data/manifest'
import { markDone, requireSource, SOURCES, stepDone, writeOut } from './common'
import { openRaster } from './lib/geotiff-source'
import { PopulationPyramidBuilder, type PyramidLevelDef } from './lib/pyramid'

export type PopulationPart = DataManifest['population']

const CELL_DEG = 1 / 120
const BASE = { cellDeg: CELL_DEG, width: 43200, height: 21600, westDeg: -180, northDeg: 90 }

// Level 0 keeps <= 1 % relative error per cell (ln step 0.0198) from 0.1 people up; smaller values are
// error-diffused along rows (sum kept). Coarse levels 0.1 %.
export const POPULATION_LEVELS: PyramidLevelDef[] = [
  { id: 'l0', description: '30 arc-second, 5 deg tiles', factor: 1, tileWidth: 600, tileHeight: 600, scale: 0.0198, minValue: 0.1, filter: GridFilter.BytePlanes, path: 'pop/l0/{ty}_{tx}.bin.gz' },
  { id: 'l1', description: '5 arc-minute, 30 deg tiles', factor: 10, tileWidth: 360, tileHeight: 360, scale: 0.002, minValue: 0.01, filter: GridFilter.BytePlanes, path: 'pop/l1/{ty}_{tx}.bin.gz' },
  { id: 'l2', description: '30 arc-minute, global', factor: 60, tileWidth: 720, tileHeight: 360, scale: 0.002, minValue: 0.01, filter: GridFilter.BytePlanes, path: 'pop/l2/{ty}_{tx}.bin.gz' },
]

/**
 * Maps the GHS-POP raster onto the global 30" lattice starting at -180/90. The source grid is offset by
 * 0.95 columns west and 108.05 rows south of it (about 0.05 cell = 46 m); cells are taken by nearest index.
 */
export async function buildPopulation(): Promise<PopulationPart> {
  const done = stepDone<PopulationPart>('population')
  if (done) return done
  requireSource(SOURCES.ghsPopTif)
  const src = await openRaster(SOURCES.ghsPopTif)
  const { info } = src
  const colShift = Math.round((info.westDeg - BASE.westDeg) / CELL_DEG)
  const rowShift = Math.round((BASE.northDeg - info.northDeg) / CELL_DEG)
  if (Math.abs(info.resXDeg - CELL_DEG) > 1e-9 || Math.abs(info.resYDeg - CELL_DEG) > 1e-9) {
    throw new Error(`population: unexpected source resolution ${info.resXDeg}`)
  }
  console.log(`population: source ${info.width}x${info.height}, column shift ${colShift}, row shift ${rowShift}`)

  let sourceTotal = 0
  let dropped = 0
  const builder = new PopulationPyramidBuilder(BASE, POPULATION_LEVELS, (_l, path, _ty, _tx, gz) => writeOut(path, gz))
  const bandRows = POPULATION_LEVELS[0]!.tileHeight
  for (let row0 = 0; row0 < BASE.height; row0 += bandRows) {
    const band = new Float32Array(bandRows * BASE.width)
    const s0 = Math.max(0, row0 - rowShift)
    const s1 = Math.min(info.height, row0 + bandRows - rowShift)
    if (s1 > s0) {
      const rows = await src.readRows(s0, s1 - s0)
      for (let sr = s0; sr < s1; sr++) {
        const tr = sr + rowShift - row0
        for (let sc = 0; sc < info.width; sc++) {
          const v = rows[(sr - s0) * info.width + sc]!
          if (!(v > 0) || !Number.isFinite(v)) continue
          sourceTotal += v
          const tc = sc + colShift
          if (tc < 0 || tc >= BASE.width) {
            dropped += v
            continue
          }
          band[tr * BASE.width + tc] = v
        }
      }
    }
    builder.addBand(band)
    console.log(`population: rows ${row0}..${row0 + bandRows} done, running total ${(builder.total / 1e9).toFixed(4)} bn`)
  }
  const levels = builder.finish()
  await src.close()
  if (dropped > 0) console.warn(`population: ${dropped} people in source columns outside -180..180 dropped`)
  console.log(`population: source total ${sourceTotal.toFixed(0)}, kept ${builder.total.toFixed(0)}`)
  const part: PopulationPart = {
    source: 'GHS-POP R2023A, epoch 2025, 30 arc-second, WGS84 (GHS_POP_E2025_GLOBE_R2023A_4326_30ss_V1_0)',
    sourceUrl:
      'https://jeodpp.jrc.ec.europa.eu/ftp/jrc-opendata/GHSL/GHS_POP_GLOBE_R2023A/GHS_POP_E2025_GLOBE_R2023A_4326_30ss/V1-0/GHS_POP_E2025_GLOBE_R2023A_4326_30ss_V1_0.zip',
    licence: 'CC BY 4.0',
    attribution: GHSL_ATTRIBUTION,
    levels,
  }
  markDone('population', part)
  return part
}

if (import.meta.main) await buildPopulation()
