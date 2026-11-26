import type { CitiesFile } from '../../../src/data/places'
import { normaliseName } from '../../../src/data/places'

/** Alternate names are indexed only for cities at least this large, to bound the file size. */
export const ALT_NAME_MIN_POPULATION = 100_000

const LATIN_ONLY = /^[\p{Script=Latin}\p{M}0-9 '’.,()-]+$/u
const CONTROL = /[\u0000-\u001f\u007f]/g

function clean(s: string, maxLen: number): string {
  return s.replace(CONTROL, '').trim().slice(0, maxLen)
}

/**
 * Parses GeoNames `cities15000.txt` (19 tab-separated columns) into the cities file. Bad lines and PPLX
 * (sections of a city, e.g. Paris arrondissements, which duplicate their parent) are skipped.
 */
export function buildCitiesFile(tsv: string): { file: CitiesFile; skipped: number } {
  type Rec = { name: string; ascii: string; cc: string; admin1: string; lat: number; lon: number; pop: number; alts: string[] }
  const recs: Rec[] = []
  let skipped = 0
  for (const line of tsv.split('\n')) {
    if (!line.trim()) continue
    const f = line.replace(/\r$/, '').split('\t')
    const lat = Number(f[4])
    const lon = Number(f[5])
    const pop = Number(f[14])
    const name = clean(f[1] ?? '', 200)
    const ascii = clean(f[2] ?? '', 200) || name
    const cc = clean(f[8] ?? '', 2).toUpperCase()
    const ok =
      f.length === 19 &&
      f[7] !== 'PPLX' &&
      name !== '' &&
      Number.isFinite(lat) && lat >= -90 && lat <= 90 &&
      Number.isFinite(lon) && lon >= -180 && lon <= 180 &&
      Number.isInteger(pop) && pop >= 0 &&
      /^[A-Z]{2}$/.test(cc)
    if (!ok) {
      skipped++
      continue
    }
    recs.push({
      name,
      ascii,
      cc,
      admin1: clean(f[10] ?? '', 20),
      lat: Math.round(lat * 1e5) / 1e5,
      lon: Math.round(lon * 1e5) / 1e5,
      pop,
      alts: pop >= ALT_NAME_MIN_POPULATION ? (f[3] ?? '').split(',').map((a) => clean(a, 100)).filter((a) => LATIN_ONLY.test(a)) : [],
    })
  }
  recs.sort((a, b) => b.pop - a.pop || (a.ascii < b.ascii ? -1 : a.ascii > b.ascii ? 1 : 0))

  const entries: [string, number][] = []
  recs.forEach((r, id) => {
    const keys = new Set([r.name, r.ascii, ...r.alts].map(normaliseName).filter((k) => k !== ''))
    for (const k of keys) entries.push([k, id])
  })
  entries.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] - b[1]))

  return {
    file: {
      version: 1,
      fields: ['name', 'asciiName', 'countryCode', 'admin1', 'latDeg', 'lonDeg', 'population'],
      rows: recs.map((r) => [r.name, r.ascii, r.cc, r.admin1, r.lat, r.lon, r.pop]),
      index: { keys: entries.map((e) => e[0]), ids: entries.map((e) => e[1]) },
    },
    skipped,
  }
}
