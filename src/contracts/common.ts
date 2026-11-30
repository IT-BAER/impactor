// Shared conventions for every module. All values are SI unless a name says otherwise.
//
// Geodetic: WGS84 latitude/longitude in degrees, height in metres above the ellipsoid.
// World space: ECEF in metres (X towards lat 0/lon 0, Y towards lat 0/lon 90E, Z towards
// the north pole), the same frame the Takram atmosphere uses.
// Local frame at a surface point: ENU (x east, y north, z up), origin on the surface.
// Simulation time tS: seconds, 0 = moment of ground contact or airburst; entry is negative.
// Wall-clock date: epochMs (Unix milliseconds, UTC); drives Sun, Moon and Earth rotation.

export interface GeoPoint {
  latDeg: number
  lonDeg: number
}

export type Vec3 = readonly [number, number, number]

export type Unit =
  | ''
  | 'J'
  | 'Mt'
  | 'kg'
  | 'm'
  | 'm/s'
  | 's'
  | 'K'
  | 'yr'
  | 'Pa'
  | 'J/m^2'
  | 'm^3'
  | 'kg/m^3'
  | 'deg'

/** Where a number comes from. `id` is a key of the source registry on the methods page. */
export interface Source {
  id: string
  /** Equation or table number in the source, e.g. "(21)" or "Table 2". */
  eq?: string
  note?: string
}

/** A computed value with its unit and its scientific source. */
export interface Quantity {
  value: number
  unit: Unit
  source: Source
}

export type QualityPreset = 'low' | 'medium' | 'high' | 'ultra'
