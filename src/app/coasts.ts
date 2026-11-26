import type { GeoGrid, GeoPoint } from '../contracts'
import type { City } from '../data/places'
import { distanceM } from '../data/geo'

const M_PER_DEG = 111_195
/** A city counts as coastal when a sea cell centre lies within this many cell heights (at least MIN_REACH_M). */
const REACH_CELLS = 1.5
const MIN_REACH_M = 25_000
/** Shallower sea cells (estuaries, lagoons) are used only when no open-water cell is in reach. */
const OPEN_WATER_DEPTH_M = 50

export interface CoastProbe {
  city: City
  /** Centre of the sea cell sampled for this city. */
  cellPoint: GeoPoint
}

export interface CoastRow {
  name: string
  countryCode: string
  population: number
  arrivalS: number | null
  maxAmplitudeM: number
}

function cellCentre(grid: GeoGrid, i: number, j: number): GeoPoint {
  const dLon = (grid.eastDeg - grid.westDeg) / grid.width
  const dLat = (grid.northDeg - grid.southDeg) / grid.height
  return { latDeg: grid.northDeg - (j + 0.5) * dLat, lonDeg: grid.westDeg + (i + 0.5) * dLon }
}

/** Largest cities inside the grid with a sea cell in reach; `cities` must be sorted by population, descending. */
export function coastalProbes(grid: GeoGrid, cities: City[], limit: number): CoastProbe[] {
  const dLon = (grid.eastDeg - grid.westDeg) / grid.width
  const dLat = (grid.northDeg - grid.southDeg) / grid.height
  const periodic = Math.abs(grid.eastDeg - grid.westDeg - 360) < 1e-9
  const reachM = Math.max(REACH_CELLS * dLat * M_PER_DEG, MIN_REACH_M)
  const out: CoastProbe[] = []
  for (const c of cities) {
    if (out.length >= limit) break
    if (c.latDeg < grid.southDeg || c.latDeg > grid.northDeg) continue
    let lon = c.lonDeg - grid.westDeg
    if (periodic) lon = ((lon % 360) + 360) % 360
    else if (lon < 0 || lon > grid.eastDeg - grid.westDeg) continue
    const ci = Math.min(grid.width - 1, Math.floor(lon / dLon))
    const cj = Math.min(grid.height - 1, Math.floor((grid.northDeg - c.latDeg) / dLat))
    const cosLat = Math.max(0.05, Math.cos((c.latDeg * Math.PI) / 180))
    const ri = Math.ceil(reachM / (dLon * M_PER_DEG * cosLat))
    const rj = Math.ceil(reachM / (dLat * M_PER_DEG))
    let open: GeoPoint | null = null
    let openD = reachM
    let shallow: GeoPoint | null = null
    let shallowD = reachM
    for (let j = Math.max(0, cj - rj); j <= Math.min(grid.height - 1, cj + rj); j++) {
      for (let di = -ri; di <= ri; di++) {
        let i = ci + di
        if (periodic) i = ((i % grid.width) + grid.width) % grid.width
        else if (i < 0 || i >= grid.width) continue
        const z = grid.data[j * grid.width + i]!
        if (!(z < 0)) continue
        const p = cellCentre(grid, i, j)
        const d = distanceM({ latDeg: c.latDeg, lonDeg: c.lonDeg }, p)
        if (z <= -OPEN_WATER_DEPTH_M && d <= openD) {
          openD = d
          open = p
        } else if (z > -OPEN_WATER_DEPTH_M && d <= shallowD) {
          shallowD = d
          shallow = p
        }
      }
    }
    const best = open ?? shallow
    if (best) out.push({ city: c, cellPoint: best })
  }
  return out
}

/** Report rows: reached coasts by arrival time, then the rest by population. */
export function coastRows(probes: CoastProbe[], sample: (p: CoastProbe) => { maxEtaM: number; arrivalS: number | null }): CoastRow[] {
  const rows = probes.map((p) => {
    const s = sample(p)
    return { name: p.city.name, countryCode: p.city.countryCode, population: p.city.population, arrivalS: s.arrivalS, maxAmplitudeM: Number.isFinite(s.maxEtaM) ? s.maxEtaM : 0 }
  })
  return rows.sort((a, b) => {
    if (a.arrivalS !== null && b.arrivalS !== null) return a.arrivalS - b.arrivalS
    if (a.arrivalS !== null) return -1
    if (b.arrivalS !== null) return 1
    return b.population - a.population
  })
}
