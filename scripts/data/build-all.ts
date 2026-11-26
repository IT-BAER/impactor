// Builds public/data from the download cache. Finished steps (marked by <step>.done.json) are skipped.
// Run: node --import ./scripts/data/register-ts.mjs scripts/data/build-all.ts
import type { DataManifest } from '../../src/data/manifest'
import { buildBathymetry } from './bathymetry'
import { buildCities } from './cities'
import { listFiles, writeOut } from './common'
import { buildPopulation } from './population'

const LIMITS = { fileBytes: 20e6, totalBytes: 150e6, files: 3000 }

const cities = buildCities()
const population = await buildPopulation()
const elevation = await buildBathymetry()

const files = listFiles().filter(([p]) => p !== 'manifest.json' && !p.endsWith('.done.json'))
const manifest: DataManifest = {
  version: 1,
  processedAt: new Date().toISOString(),
  population,
  cities,
  elevation,
  files,
}
writeOut('manifest.json', JSON.stringify(manifest))

const all = listFiles()
const total = all.reduce((s, [, b]) => s + b, 0)
const largest = all.reduce((m, f) => (f[1] > m[1] ? f : m), ['', 0] as [string, number])
console.log(`public/data: ${all.length} files, ${(total / 1e6).toFixed(2)} MB, largest ${largest[0]} ${(largest[1] / 1e6).toFixed(2)} MB`)
const problems = [
  largest[1] >= LIMITS.fileBytes && `file over 20 MB: ${largest[0]}`,
  total >= LIMITS.totalBytes && 'total over 150 MB',
  all.length >= LIMITS.files && 'more than 3000 files',
].filter(Boolean)
if (problems.length) {
  console.error(`size limits violated: ${problems.join('; ')}`)
  process.exitCode = 1
}
