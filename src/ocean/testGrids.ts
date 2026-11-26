import type { GeoGrid } from '../contracts/ocean'
import type { TsunamiSource } from '../contracts/impact'

/** Grid with elevation from a function of (lonDeg, latDeg) at cell centres. */
export function makeGrid(
  width: number,
  height: number,
  bounds: { westDeg: number; southDeg: number; eastDeg: number; northDeg: number },
  elevationM: (lonDeg: number, latDeg: number, col: number, row: number) => number,
): GeoGrid {
  const data = new Float32Array(width * height)
  const dLon = (bounds.eastDeg - bounds.westDeg) / width
  const dLat = (bounds.northDeg - bounds.southDeg) / height
  for (let j = 0; j < height; j++) {
    const lat = bounds.northDeg - (j + 0.5) * dLat
    for (let i = 0; i < width; i++) {
      data[j * width + i] = elevationM(bounds.westDeg + (i + 0.5) * dLon, lat, i, j)
    }
  }
  return { width, height, ...bounds, data }
}

export function makeSource(
  latDeg: number,
  lonDeg: number,
  cavityRadiusM: number,
  cavityDepthM: number,
  waterDepthM: number,
): TsunamiSource {
  return {
    center: { latDeg, lonDeg },
    waterDepthM,
    cavityRadiusM,
    cavityDepthM,
    rimAmplitudeM: { value: cavityDepthM, unit: 'm', source: { id: 'ward-asphaug-2000' } },
    source: { id: 'ward-asphaug-2000' },
    confidence: 'low',
  }
}

// Synthetic basin: 4000 m abyssal plain, a shelf rising to a coast in the east, three islands.
export const HARNESS_WIDTH = 256
export const HARNESS_HEIGHT = 128
const W = HARNESS_WIDTH
const H = HARNESS_HEIGHT
const bounds = { westDeg: -20, eastDeg: 20, southDeg: -10, northDeg: 10 }

export function harnessBasin(): GeoGrid {
  const data = new Float32Array(W * H)
  const dLon = (bounds.eastDeg - bounds.westDeg) / W
  const dLat = (bounds.northDeg - bounds.southDeg) / H
  const islands = [
    { lon: 0, lat: 3, r: 0.8 },
    { lon: 4, lat: -4, r: 0.6 },
    { lon: -2, lat: -6, r: 0.5 },
  ]
  for (let j = 0; j < H; j++) {
    const lat = bounds.northDeg - (j + 0.5) * dLat
    for (let i = 0; i < W; i++) {
      const lon = bounds.westDeg + (i + 0.5) * dLon
      const shelf = Math.min(1, Math.max(0, (lon - 8) / 6))
      let z = -4000 + shelf * 3950 + (lon > 15 ? 4000 : 0)
      for (const s of islands) {
        const r2 = ((lon - s.lon) ** 2 + (lat - s.lat) ** 2) / (s.r * s.r)
        z += 4300 * Math.exp(-r2)
      }
      data[j * W + i] = z
    }
  }
  return { width: W, height: H, ...bounds, data }
}

/** Cavity of the harness: 60 km radius, 1000 m deep, 4000 m water, at 0 N 8 W. */
export function harnessSource(): TsunamiSource {
  return makeSource(0, -8, 60_000, 1000, 4000)
}
