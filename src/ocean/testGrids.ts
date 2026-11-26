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
