import { describe, expect, it } from 'vitest'
import type { GeoGrid } from '../contracts'
import type { City } from '../data/places'
import { coastalProbes, coastRows } from './coasts'

/** 1 degree cells, 0..10 E and 0..10 N; land west of 5 E, sea east of it. */
function halfSea(): GeoGrid {
  const width = 10
  const height = 10
  const data = new Float32Array(width * height)
  for (let j = 0; j < height; j++) for (let i = 0; i < width; i++) data[j * width + i] = i >= 5 ? -1000 : 200
  return { width, height, westDeg: 0, southDeg: 0, eastDeg: 10, northDeg: 10, data }
}

const city = (name: string, lonDeg: number, population: number): City => ({
  name, asciiName: name, countryCode: 'XX', admin1: '', latDeg: 5.5, lonDeg, population,
})

describe('coastalProbes', () => {
  it('keeps cities with a sea cell in reach, largest first, and skips inland and outside ones', () => {
    const cities = [city('Big inland', 1.5, 9e6), city('Port', 4.6, 5e6), city('Outside', 20, 4e6), city('Harbour', 4.9, 1e6), city('Village', 4.8, 1e3)]
    const probes = coastalProbes(halfSea(), cities, 2)
    expect(probes.map((p) => p.city.name)).toEqual(['Port', 'Harbour'])
    expect(probes[0]!.cellPoint).toEqual({ latDeg: 5.5, lonDeg: 5.5 })
  })

  it('uses the city cell itself when the city lies over sea cells', () => {
    const [p] = coastalProbes(halfSea(), [city('Island', 7.2, 1e5)], 5)
    expect(p!.cellPoint).toEqual({ latDeg: 5.5, lonDeg: 7.5 })
  })
})

it('prefers open water over a nearer shallow estuary cell', () => {
  const g = halfSea()
  g.data[4 * g.width + 4] = -5 // shallow estuary cell inside the land, row of latitude 5.5
  const [p] = coastalProbes(g, [city('Estuary town', 4.2, 1e5)], 5)
  expect(p!.cellPoint).toEqual({ latDeg: 5.5, lonDeg: 5.5 })
})

describe('coastRows', () => {
  it('sorts reached coasts by arrival, unreached ones last by population', () => {
    const probes = coastalProbes(halfSea(), [city('A', 4.6, 3e6), city('B', 4.9, 2e6), city('C', 7.2, 1e6)], 5)
    const samples = new Map([[3e6, { maxEtaM: 0.05, arrivalS: null }], [2e6, { maxEtaM: 2, arrivalS: 900 }], [1e6, { maxEtaM: 5, arrivalS: 300 }]])
    const rows = coastRows(probes, (p) => samples.get(p.city.population)!)
    expect(rows.map((r) => [r.name, r.arrivalS])).toEqual([['C', 300], ['B', 900], ['A', null]])
  })
})
