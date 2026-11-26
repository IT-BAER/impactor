import type { GeoPoint } from '../contracts/common'
import { gunzip } from './format'
import { distanceM } from './geo'
import { type FetchFile, loadManifest, toBytes } from './manifest'

export interface City {
  name: string
  asciiName: string
  /** ISO 3166-1 alpha-2. */
  countryCode: string
  /** GeoNames admin1 code (e.g. `11` = Ile-de-France for FR). */
  admin1: string
  latDeg: number
  lonDeg: number
  population: number
}

export interface CityHit extends City {
  distanceM: number
}

/**
 * cities.json.gz: `rows` sorted by population (descending), each
 * [name, asciiName, countryCode, admin1, latDeg, lonDeg, population]; `index.keys` sorted normalised
 * names with `index.ids` the row of each key.
 */
export interface CitiesFile {
  version: 1
  fields: string[]
  rows: [string, string, string, string, number, number, number][]
  index: { keys: string[]; ids: number[] }
}

export interface PlacesService {
  /** Cities within the geodesic circle, largest population first. */
  citiesWithin(center: GeoPoint, radiusM: number, limit: number): Promise<CityHit[]>
  /** Closest city, or null if the list is empty. */
  nearest(point: GeoPoint): Promise<CityHit | null>
  /** Prefix search on normalised names (case and accent insensitive), largest population first. */
  search(query: string, limit: number): Promise<City[]>
}

const SPECIAL: Record<string, string> = {
  ß: 'ss', æ: 'ae', ø: 'o', œ: 'oe', ł: 'l', đ: 'd', ð: 'd', þ: 'th', ı: 'i', ŀ: 'l', ħ: 'h', ŧ: 't', ŋ: 'n',
}

/** Lowercase ASCII search key: accents removed, special letters spelled out, other characters to single spaces. */
export function normaliseName(s: string): string {
  return s
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[ßæøœłđðþıŀħŧŋ]/g, (c) => SPECIAL[c] ?? c)
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

function lowerBound(keys: string[], q: string): number {
  let lo = 0
  let hi = keys.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (keys[mid]! < q) lo = mid + 1
    else hi = mid
  }
  return lo
}

export function parseCitiesFile(json: unknown): CitiesFile {
  const f = json as CitiesFile
  if (f?.version !== 1 || !Array.isArray(f.rows) || !Array.isArray(f.index?.keys) || !Array.isArray(f.index?.ids)) {
    throw new Error('cities file: unsupported format')
  }
  if (f.index.keys.length !== f.index.ids.length) throw new Error('cities file: index length mismatch')
  for (const r of f.rows) {
    if (!Array.isArray(r) || r.length !== 7 || typeof r[0] !== 'string' || typeof r[4] !== 'number' || typeof r[5] !== 'number') {
      throw new Error('cities file: bad row')
    }
  }
  for (const id of f.index.ids) {
    if (!Number.isInteger(id) || id < 0 || id >= f.rows.length) throw new Error('cities file: bad index id')
  }
  return f
}

function toCity(r: CitiesFile['rows'][number]): City {
  return { name: r[0], asciiName: r[1], countryCode: r[2], admin1: r[3], latDeg: r[4], lonDeg: r[5], population: r[6] }
}

export function createPlacesService(fetchFile: FetchFile): PlacesService {
  let dataP: Promise<{ cities: City[]; index: CitiesFile['index'] }> | null = null
  const data = () => {
    dataP ??= (async () => {
      const m = await loadManifest(fetchFile)
      const raw = await gunzip(toBytes(await fetchFile(m.cities.path)))
      const f = parseCitiesFile(JSON.parse(new TextDecoder().decode(raw)))
      return { cities: f.rows.map(toCity), index: f.index }
    })()
    dataP.catch(() => {
      dataP = null
    })
    return dataP
  }

  return {
    async citiesWithin(center, radiusM, limit) {
      const { cities } = await data()
      const out: CityHit[] = []
      for (const c of cities) {
        if (out.length >= limit) break
        const d = distanceM(center, c)
        if (d <= radiusM) out.push({ ...c, distanceM: d })
      }
      return out
    },
    async nearest(point) {
      const { cities } = await data()
      let best: City | null = null
      let bestD = Infinity
      for (const c of cities) {
        const d = distanceM(point, c)
        if (d < bestD) {
          bestD = d
          best = c
        }
      }
      return best ? { ...best, distanceM: bestD } : null
    },
    async search(query, limit) {
      const q = normaliseName(query)
      if (!q || limit <= 0) return []
      const { cities, index } = await data()
      const ids = new Set<number>()
      for (let i = lowerBound(index.keys, q); i < index.keys.length && index.keys[i]!.startsWith(q); i++) {
        ids.add(index.ids[i]!)
      }
      return [...ids]
        .sort((a, b) => a - b)
        .slice(0, limit)
        .map((i) => cities[i]!)
    },
  }
}
