import type { FloodJob, GeoGrid, GeoPoint } from '../contracts'
import type { CoastProbe } from './coasts'

/** Fine grid: 256 x 256 cells of 30" (the coastal tile cell, ~0.9 km). */
export const FLOOD_CELLS = 256
export const FLOOD_CELL_DEG = 1 / 120
/** A city this many fine cells inside an existing box joins it instead of opening a new box. */
const MERGE_MARGIN_CELLS = 40
/** Probe cells must be at least this deep so the coarse wall coast does not pin them (m). */
const PROBE_MIN_DEPTH_M = 20
/** The fine data band ends at 60 S and 70 N; boxes stay inside it. */
const LAT_MIN = -60
const LAT_MAX = 70

export interface FloodBox extends FloodJob {
  /** Wet global-grid cell centres along the box edge that force the fine grid. */
  probes: GeoPoint[]
}

function cellCentre(grid: GeoGrid, k: number): GeoPoint {
  const dLon = (grid.eastDeg - grid.westDeg) / grid.width
  const dLat = (grid.northDeg - grid.southDeg) / grid.height
  const i = k % grid.width
  const j = (k - i) / grid.width
  return { latDeg: grid.northDeg - (j + 0.5) * dLat, lonDeg: grid.westDeg + (i + 0.5) * dLon }
}

function cellIndex(grid: GeoGrid, latDeg: number, lonDeg: number): number {
  const dLon = (grid.eastDeg - grid.westDeg) / grid.width
  const dLat = (grid.northDeg - grid.southDeg) / grid.height
  const periodic = Math.abs(grid.eastDeg - grid.westDeg - 360) < 1e-9
  let x = lonDeg - grid.westDeg
  if (periodic) x = ((x % 360) + 360) % 360
  const i = Math.floor(x / dLon)
  const j = Math.floor((grid.northDeg - latDeg) / dLat)
  return i < 0 || j < 0 || i >= grid.width || j >= grid.height ? -1 : j * grid.width + i
}

/** Wet cells deeper than PROBE_MIN_DEPTH_M along the edge (inset half a global cell), evenly thinned to maxProbes. */
export function boxProbes(grid: GeoGrid, b: FloodJob['bounds'], maxProbes: number): GeoPoint[] {
  const cell = (grid.northDeg - grid.southDeg) / grid.height
  const inset = cell / 2
  const w = b.westDeg + inset
  const e = b.eastDeg - inset
  const s = b.southDeg + inset
  const n = b.northDeg - inset
  const seen = new Set<number>()
  const out: GeoPoint[] = []
  const visit = (lat: number, lon: number) => {
    const k = cellIndex(grid, lat, lon)
    if (k < 0 || seen.has(k)) return
    seen.add(k)
    if (grid.data[k]! <= -PROBE_MIN_DEPTH_M) out.push(cellCentre(grid, k))
  }
  const steps = Math.max(2, Math.ceil((b.eastDeg - b.westDeg) / (cell / 2)))
  for (let t = 0; t <= steps; t++) {
    const f = t / steps
    visit(n, w + f * (e - w))
    visit(n - f * (n - s), e)
    visit(s, e - f * (e - w))
    visit(s + f * (n - s), w)
  }
  if (out.length <= maxProbes) return out
  return Array.from({ length: maxProbes }, (_, q) => out[Math.floor((q * out.length) / maxProbes)]!)
}

/**
 * Flood boxes around coastal cities (probes sorted by population, descending): a city inside an existing box joins it,
 * otherwise it opens a box centred on it, snapped to the 30" lattice and kept inside the grid and the data band.
 * Boxes without a deep-water probe are dropped; the rest are sorted by summed population and capped.
 */
export function floodBoxes(grid: GeoGrid, coastal: CoastProbe[], maxBoxes: number, maxProbes: number): FloodBox[] {
  const span = FLOOD_CELLS * FLOOD_CELL_DEG
  const margin = MERGE_MARGIN_CELLS * FLOOD_CELL_DEG
  const periodic = Math.abs(grid.eastDeg - grid.westDeg - 360) < 1e-9
  const boxes: FloodBox[] = []
  for (const { city } of coastal) {
    const host = boxes.find((b) => {
      const dLon = (((city.lonDeg - b.bounds.westDeg) % 360) + 360) % 360
      return city.latDeg > b.bounds.southDeg + margin && city.latDeg < b.bounds.northDeg - margin && dLon > margin && dLon < span - margin
    })
    if (host) {
      host.population += city.population
      continue
    }
    let south = Math.round((city.latDeg - span / 2) / FLOOD_CELL_DEG) * FLOOD_CELL_DEG
    south = Math.min(Math.max(south, LAT_MIN, grid.southDeg), Math.min(LAT_MAX, grid.northDeg) - span)
    let west = Math.round((city.lonDeg - span / 2) / FLOOD_CELL_DEG) * FLOOD_CELL_DEG
    if (!periodic) west = Math.min(Math.max(west, grid.westDeg), grid.eastDeg - span)
    if (south < LAT_MIN - 1e-9 || south + span > LAT_MAX + 1e-9) continue
    const bounds = { westDeg: west, southDeg: south, eastDeg: west + span, northDeg: south + span }
    const probes = boxProbes(grid, bounds, maxProbes)
    if (!probes.length) continue
    boxes.push({ id: `flood-${boxes.length}`, bounds, label: city.name, countryCode: city.countryCode, population: city.population, probes })
  }
  return boxes.sort((a, b) => b.population - a.population).slice(0, maxBoxes)
}

/** A late coast at least this many times as populous as the least populous started box raises the capacity. */
export const FAR_LARGER = 2

/**
 * Bounded queue of at most max boxes (started + waiting), most populous kept: with room the item is admitted; when
 * full it replaces the least populous waiting (not started) box if it is more populous. Otherwise, a coast at least
 * FAR_LARGER times the least populous started box is admitted over capacity (up to 2 max); else it is turned away.
 */
export function admitFlood<T extends { population: number }>(waiting: readonly T[], started: readonly T[], item: T, max: number): { admitted: boolean; evicted: T | null } {
  const total = started.length + waiting.length
  if (total < max) return { admitted: true, evicted: null }
  let low: T | null = null
  for (const w of waiting) if (!low || w.population < low.population) low = w
  if (low && item.population > low.population) return { admitted: true, evicted: low }
  const least = started.reduce((m, s) => Math.min(m, s.population), Number.POSITIVE_INFINITY)
  return total < 2 * max && item.population >= FAR_LARGER * least ? { admitted: true, evicted: null } : { admitted: false, evicted: null }
}
