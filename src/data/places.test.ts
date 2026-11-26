import { gzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { buildCitiesFile } from '../../scripts/data/lib/cities-lib'
import { createPlacesService, normaliseName } from './places'
import { memoryFetchFile, testManifest } from './test-helpers'

function line(id: number, name: string, ascii: string, alts: string, lat: number, lon: number, cc: string, a1: string, pop: number, code = 'PPLC') {
  return [id, name, ascii, alts, lat, lon, 'P', code, cc, '', a1, '', '', '', pop, '', '35', 'Europe/X', '2024-01-01'].join('\t')
}

const tsv = [
  line(1, 'Paris', 'Paris', 'Parigi,Parizh,Париж', 48.85341, 2.3488, 'FR', '11', 2138551),
  line(2, 'München', 'Muenchen', 'Munich,Monaco di Baviera', 48.13743, 11.57549, 'DE', '02', 1260391),
  line(3, 'Saint-Étienne', 'Saint-Etienne', '', 45.43389, 4.39, 'FR', '84', 171483),
  line(4, 'Saint-Denis', 'Saint-Denis', '', 48.93564, 2.35387, 'FR', '11', 111135),
  line(5, 'Kraków', 'Krakow', 'Cracovia', 50.06143, 19.93658, 'PL', '77', 755050),
  line(6, 'Łódź', 'Lodz', '', 51.75, 19.46667, 'PL', '74', 768755),
  'broken\tline',
  line(7, 'Nowhere', 'Nowhere', '', 95, 0, 'XX', '', 20000),
  line(8, 'Paris 04 Hôtel-de-Ville', 'Paris 04 Hotel-de-Ville', '', 48.85, 2.35, 'FR', '11', 30000, 'PPLX'),
].join('\n')

async function service() {
  const { file, skipped } = buildCitiesFile(tsv)
  expect(skipped).toBe(3)
  const files = new Map<string, Uint8Array>([
    ['manifest.json', new TextEncoder().encode(JSON.stringify(testManifest({ citiesPath: 'cities.json.gz' })))],
    ['cities.json.gz', gzipSync(JSON.stringify(file))],
  ])
  return createPlacesService(memoryFetchFile(files))
}

describe('city search normalisation', () => {
  it('folds case, accents and special letters', () => {
    expect(normaliseName('  Łódź ')).toBe('lodz')
    expect(normaliseName('Saint-Étienne')).toBe('saint etienne')
    expect(normaliseName('MÜNCHEN')).toBe('munchen')
    expect(normaliseName('Straße')).toBe('strasse')
    expect(normaliseName('Ærøskøbing')).toBe('aeroskobing')
  })
})

describe('places service', () => {
  it('prefix search is accent-insensitive and sorted by population', async () => {
    const s = await service()
    expect((await s.search('saint', 10)).map((c) => c.name)).toEqual(['Saint-Étienne', 'Saint-Denis'])
    expect((await s.search('Saint-E', 10)).map((c) => c.name)).toEqual(['Saint-Étienne'])
    expect((await s.search('lódz', 5)).map((c) => c.name)).toEqual(['Łódź'])
    expect((await s.search('krak', 5)).map((c) => c.asciiName)).toEqual(['Krakow'])
    expect((await s.search('munich', 5)).map((c) => c.name)).toEqual(['München'])
    expect((await s.search('muen', 5)).map((c) => c.name)).toEqual(['München'])
    expect(await s.search('   ', 5)).toEqual([])
    expect((await s.search('p', 1)).map((c) => c.name)).toEqual(['Paris'])
  })

  it('citiesWithin sorts by population and honours limit and radius', async () => {
    const s = await service()
    const paris = { latDeg: 48.8566, lonDeg: 2.3522 }
    const near = await s.citiesWithin(paris, 20e3, 10)
    expect(near.map((c) => c.name)).toEqual(['Paris', 'Saint-Denis'])
    expect(near[1]!.distanceM).toBeGreaterThan(8e3)
    expect(near[1]!.distanceM).toBeLessThan(10e3)
    expect((await s.citiesWithin(paris, 2000e3, 2)).map((c) => c.name)).toEqual(['Paris', 'München'])
  })

  it('nearest returns the closest city', async () => {
    const s = await service()
    const n = await s.nearest({ latDeg: 51.7, lonDeg: 19.4 })
    expect(n?.name).toBe('Łódź')
    expect(n?.countryCode).toBe('PL')
    expect(n?.admin1).toBe('74')
  })
})
