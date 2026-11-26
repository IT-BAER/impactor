import type { GeoPoint } from '../contracts/common'

/** Mean Earth radius (IUGG R1). Distances and circles here use a spherical Earth of this radius. */
export const EARTH_RADIUS_M = 6371008.8

const DEG = Math.PI / 180

/** Great-circle distance on the sphere (haversine). */
export function distanceM(a: GeoPoint, b: GeoPoint): number {
  const p1 = a.latDeg * DEG
  const p2 = b.latDeg * DEG
  const dp = p2 - p1
  const dl = (b.lonDeg - a.lonDeg) * DEG
  const h = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)))
}

/** Area of a spherical cap (geodesic circle) of the given surface radius. */
export function capAreaM2(radiusM: number): number {
  const theta = Math.min(Math.max(radiusM, 0) / EARTH_RADIUS_M, Math.PI)
  return 2 * Math.PI * EARTH_RADIUS_M ** 2 * (1 - Math.cos(theta))
}

/** Area of a lat/lon cell on the sphere. */
export function cellAreaM2(southDeg: number, northDeg: number, widthDeg: number): number {
  return EARTH_RADIUS_M ** 2 * (Math.sin(northDeg * DEG) - Math.sin(southDeg * DEG)) * widthDeg * DEG
}

/** Global lat/lon grid with square cells; column 0 starts at westDeg, row 0 at northDeg. Longitude wraps. */
export interface GlobalGridSpec {
  cellDeg: number
  width: number
  height: number
  westDeg: number
  northDeg: number
}

function gaussLegendre(n: number): { x: Float64Array; w: Float64Array } {
  const x = new Float64Array(n)
  const w = new Float64Array(n)
  for (let i = 0; i < n; i++) {
    let z = Math.cos((Math.PI * (i + 0.75)) / (n + 0.5))
    let dp = 0
    for (let iter = 0; iter < 100; iter++) {
      let p0 = 1
      let p1 = z
      for (let k = 2; k <= n; k++) {
        const p2 = ((2 * k - 1) * z * p1 - (k - 1) * p0) / k
        p0 = p1
        p1 = p2
      }
      dp = (n * (z * p1 - p0)) / (z * z - 1)
      const dz = p1 / dp
      z -= dz
      if (Math.abs(dz) < 1e-15) break
    }
    x[i] = z
    w[i] = 2 / ((1 - z * z) * dp * dp)
  }
  return { x, w }
}

const GAUSS = gaussLegendre(12)

/** Inclusive row/column index range of the cells a cap can touch; columns may run outside [0, width). */
export interface CapCellRange {
  rowMin: number
  rowMax: number
  colMin: number
  colMax: number
  empty: boolean
}

export function capCellRange(grid: GlobalGridSpec, center: GeoPoint, radiusM: number): CapCellRange {
  const theta = Math.min(Math.max(radiusM, 0) / EARTH_RADIUS_M, Math.PI)
  const latMin = Math.max(-90, center.latDeg - theta / DEG)
  const latMax = Math.min(90, center.latDeg + theta / DEG)
  const rowMin = Math.max(0, Math.floor((grid.northDeg - latMax) / grid.cellDeg))
  const rowMax = Math.min(grid.height - 1, Math.floor((grid.northDeg - latMin) / grid.cellDeg))
  const cosLat = Math.cos(center.latDeg * DEG)
  let halfLonDeg = 180
  if (center.latDeg + theta / DEG < 90 && center.latDeg - theta / DEG > -90 && cosLat > 0) {
    halfLonDeg = Math.asin(Math.min(1, Math.sin(theta) / cosLat)) / DEG
  }
  let colMin = Math.floor((center.lonDeg - halfLonDeg - grid.westDeg) / grid.cellDeg)
  let colMax = Math.floor((center.lonDeg + halfLonDeg - grid.westDeg) / grid.cellDeg)
  if (colMax - colMin + 1 >= grid.width) {
    colMin = Math.floor((center.lonDeg - 180 - grid.westDeg) / grid.cellDeg)
    colMax = colMin + grid.width - 1
  }
  return { rowMin, rowMax, colMin, colMax, empty: radiusM <= 0 || rowMax < rowMin }
}

function overlap1(a: number, b: number, half: number): number {
  const lo = a > -half ? a : -half
  const hi = b < half ? b : half
  return hi > lo ? hi - lo : 0
}

/**
 * Calls `visit(row, col, fraction)` for every cell of the grid that intersects the geodesic circle,
 * with the fraction of the cell area inside it (`col` is wrapped into [0, width)). The fraction is the
 * area integral over latitude of the in-circle longitude span, evaluated with 12-point Gauss-Legendre.
 */
export function forEachCellInCap(
  grid: GlobalGridSpec,
  center: GeoPoint,
  radiusM: number,
  visit: (row: number, col: number, fraction: number) => void,
): void {
  const range = capCellRange(grid, center, radiusM)
  if (range.empty) return
  const theta = Math.min(radiusM / EARTH_RADIUS_M, Math.PI)
  const cosTheta = Math.cos(theta)
  const phiC = center.latDeg * DEG
  const sinC = Math.sin(phiC)
  const cosC = Math.cos(phiC)
  const n = GAUSS.x.length
  const half = new Float64Array(n)
  const wcos = new Float64Array(n)
  const cell = grid.cellDeg
  const fullRow = range.colMax - range.colMin + 1 >= grid.width

  for (let row = range.rowMin; row <= range.rowMax; row++) {
    const north = grid.northDeg - row * cell
    const south = north - cell
    // Integrate only over the latitudes the circle reaches, so small circles in tall rows are not missed.
    const lo = Math.max(south, center.latDeg - theta / DEG)
    const hi = Math.min(north, center.latDeg + theta / DEG)
    if (hi <= lo) continue
    const clipped = lo > south || hi < north
    const mid = ((lo + hi) / 2) * DEG
    const hw = ((hi - lo) / 2) * DEG
    const cellCosIntegral = Math.sin(north * DEG) - Math.sin(south * DEG)
    let wsum = 0
    let halfMin = Infinity
    let halfMax = -Infinity
    for (let k = 0; k < n; k++) {
      const phi = mid + hw * GAUSS.x[k]!
      const cosP = Math.cos(phi)
      const sinP = Math.sin(phi)
      let h: number
      const denom = cosP * cosC
      if (denom < 1e-15) {
        h = sinP * sinC >= cosTheta ? 180 : -1
      } else {
        const c = (cosTheta - sinP * sinC) / denom
        h = c <= -1 ? 180 : c >= 1 ? -1 : Math.acos(c) / DEG
      }
      half[k] = h
      wcos[k] = GAUSS.w[k]! * cosP
      wsum += wcos[k]!
      if (h < halfMin) halfMin = h
      if (h > halfMax) halfMax = h
    }
    if (halfMax < 0 || wsum <= 0) continue

    let c0: number
    let c1: number
    if (fullRow || halfMax >= 180) {
      c0 = Math.floor((center.lonDeg - 180 - grid.westDeg) / cell)
      c1 = c0 + grid.width - 1
    } else {
      c0 = Math.floor((center.lonDeg - halfMax - grid.westDeg) / cell)
      c1 = Math.floor((center.lonDeg + halfMax - grid.westDeg) / cell)
    }
    for (let col = c0; col <= c1; col++) {
      const a = grid.westDeg + col * cell - center.lonDeg
      const b = a + cell
      let fraction: number
      if (!clipped && (halfMin >= 180 || (a >= -halfMin && b <= halfMin))) {
        fraction = 1
      } else {
        let acc = 0
        for (let k = 0; k < n; k++) {
          const h = half[k]!
          if (h < 0) continue
          const ov = h >= 180 ? cell : overlap1(a, b, h) + overlap1(a + 360, b + 360, h) + overlap1(a - 360, b - 360, h)
          acc += wcos[k]! * Math.min(ov, cell)
        }
        fraction = clipped ? (hw * acc) / (cellCosIntegral * cell) : acc / (wsum * cell)
        if (fraction <= 0) continue
        if (fraction > 1) fraction = 1
      }
      const wrapped = ((col % grid.width) + grid.width) % grid.width
      visit(row, wrapped, fraction)
    }
  }
}
