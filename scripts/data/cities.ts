import { readFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { GEONAMES_ATTRIBUTION } from '../../src/data/attributions'
import type { DataManifest } from '../../src/data/manifest'
import { markDone, requireSource, SOURCES, stepDone, writeOut } from './common'
import { buildCitiesFile } from './lib/cities-lib'

export type CitiesPart = DataManifest['cities']

export function buildCities(): CitiesPart {
  const done = stepDone<CitiesPart>('cities')
  if (done) return done
  requireSource(SOURCES.citiesTxt)
  const { file, skipped } = buildCitiesFile(readFileSync(SOURCES.citiesTxt, 'utf8'))
  writeOut('cities.json.gz', gzipSync(JSON.stringify(file), { level: 9 }))
  console.log(`cities: ${file.rows.length} cities, ${file.index.keys.length} index keys, ${skipped} lines skipped`)
  const part: CitiesPart = {
    source: 'GeoNames cities15000 (all cities with population >= 15000)',
    sourceUrl: 'https://download.geonames.org/export/dump/cities15000.zip',
    licence: 'CC BY 4.0',
    attribution: GEONAMES_ATTRIBUTION,
    path: 'cities.json.gz',
    count: file.rows.length,
  }
  markDone('cities', part)
  return part
}

if (import.meta.main) buildCities()
