import type { GeoGrid, GeoPoint } from '../contracts'

/** Cell budget of the GPU wave grid; about 0.5 M cells keeps a day of simulation interactive. */
export const MAX_WAVE_CELLS_X = 1024
const MIN_HALF_WIDTH_DEG = 15
/** Half-width in cavity radii: rim waves decay roughly as 1/r, so a few hundred radii covers the damaging range. */
const HALF_WIDTH_PER_CAVITY_RADIUS = 300
/** The solver treats cells poleward of 80 degrees as walls. */
const LAT_LIMIT_DEG = 80
const M_PER_DEG = 111195

export interface WaveDomain {
  westDeg: number
  eastDeg: number
  southDeg: number
  northDeg: number
  /** Output cell = factor x factor cells of the base grid. */
  factor: number
  width: number
  height: number
}

/** Box and resolution of the wave grid around an impact, on multiples of the base cell. */
export function waveDomain(center: GeoPoint, cavityRadiusM: number, baseCellDeg: number): WaveDomain {
  const halfW = Math.min(180, Math.max(MIN_HALF_WIDTH_DEG, (HALF_WIDTH_PER_CAVITY_RADIUS * cavityRadiusM) / M_PER_DEG))
  const global = halfW >= 90
  const spanLon = global ? 360 : 2 * halfW
  const factor = Math.max(1, Math.ceil(spanLon / baseCellDeg / MAX_WAVE_CELLS_X))
  const cell = baseCellDeg * factor
  const snap = (x: number) => Math.round(x / cell) * cell

  let westDeg: number
  let eastDeg: number
  if (global) {
    westDeg = -180
    eastDeg = -180 + Math.round(360 / cell) * cell
  } else {
    westDeg = snap(center.lonDeg - halfW)
    eastDeg = westDeg + Math.round(spanLon / cell) * cell
  }
  const halfH = global ? LAT_LIMIT_DEG : halfW / 2
  const limitCells = Math.floor(LAT_LIMIT_DEG / cell + 1e-9)
  const southDeg = Math.max(snap(center.latDeg - halfH), -limitCells * cell)
  const northDeg = Math.min(snap(center.latDeg + halfH), limitCells * cell)
  return {
    westDeg,
    eastDeg,
    southDeg,
    northDeg,
    factor,
    width: Math.round((eastDeg - westDeg) / cell),
    height: Math.round((northDeg - southDeg) / cell),
  }
}

/** Mean of factor x factor source cells per output cell; longitude wraps, latitude clamps. */
export function blockAverage(src: GeoGrid, d: WaveDomain): GeoGrid {
  const srcCell = (src.eastDeg - src.westDeg) / src.width
  const data = new Float32Array(d.width * d.height)
  const col0 = Math.round((d.westDeg - src.westDeg) / srcCell)
  const row0 = Math.round((src.northDeg - d.northDeg) / srcCell)
  const n = d.factor * d.factor
  for (let j = 0; j < d.height; j++) {
    for (let i = 0; i < d.width; i++) {
      let sum = 0
      for (let dj = 0; dj < d.factor; dj++) {
        const r = Math.min(src.height - 1, Math.max(0, row0 + j * d.factor + dj))
        for (let di = 0; di < d.factor; di++) {
          const c = (((col0 + i * d.factor + di) % src.width) + src.width) % src.width
          sum += src.data[r * src.width + c]!
        }
      }
      data[j * d.width + i] = sum / n
    }
  }
  return { width: d.width, height: d.height, westDeg: d.westDeg, eastDeg: d.eastDeg, southDeg: d.southDeg, northDeg: d.northDeg, data }
}
