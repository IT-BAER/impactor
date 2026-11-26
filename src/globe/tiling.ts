// Tile math. Geographic grid (EPSG:4326, EOX "WGS84" matrix set): level z has 2^(z+1) columns
// from 180W eastwards and 2^z rows from 90N southwards. Web Mercator (GoogleMapsCompatible):
// level m has 2^m x 2^m tiles, rows from the north. Angles in radians unless named Deg.

export const MERCATOR_LAT_LIMIT = Math.atan(Math.sinh(Math.PI)) // 85.0511 deg
export const TILE_PIXELS = 256

export interface TileKey {
  z: number
  x: number
  y: number
}

export interface GeoBounds {
  west: number
  south: number
  east: number
  north: number
}

export function geoTileSpan(z: number): number {
  return Math.PI / 2 ** z
}

export function geoTileBounds(z: number, x: number, y: number): GeoBounds {
  const span = geoTileSpan(z)
  const west = -Math.PI + x * span
  const north = Math.PI / 2 - y * span
  return { west, south: north - span, east: west + span, north }
}

/** Geographic tile containing a point; the east and south edges belong to the next tile. */
export function latLonToGeoTile(lat: number, lon: number, z: number): TileKey {
  const span = geoTileSpan(z)
  const cols = 2 ** (z + 1)
  const rows = 2 ** z
  const lonN = ((((lon + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) // 0..2pi
  const x = Math.min(cols - 1, Math.floor(lonN / span))
  const y = Math.min(rows - 1, Math.max(0, Math.floor((Math.PI / 2 - lat) / span)))
  return { z, x, y }
}

/** Web Mercator coordinates in tile units at level m (y grows southwards). Lat is clamped. */
export function mercatorX(lon: number, m: number): number {
  return ((lon + Math.PI) / (2 * Math.PI)) * 2 ** m
}

export function mercatorY(lat: number, m: number): number {
  const l = Math.max(-MERCATOR_LAT_LIMIT, Math.min(MERCATOR_LAT_LIMIT, lat))
  return ((1 - Math.asinh(Math.tan(l)) / Math.PI) / 2) * 2 ** m
}

export function mercatorYToLat(y: number, m: number): number {
  return Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / 2 ** m)))
}

export interface MercatorCover {
  m: number
  col: number
  rowStart: number
  rowCount: number
}

/** Mercator rows at level m that cover a geographic tile (latitudes beyond the limit clamp to the edge row). */
export function mercatorCover(b: GeoBounds, m: number): MercatorCover {
  const n = 2 ** m
  const centerLon = (b.west + b.east) / 2
  const col = Math.min(n - 1, Math.max(0, Math.floor(mercatorX(centerLon, m))))
  const yTop = mercatorY(b.north, m)
  const yBot = mercatorY(b.south, m)
  const rowStart = Math.min(n - 1, Math.max(0, Math.floor(yTop)))
  // A tile edge exactly on a row boundary does not need the next row.
  const rowEnd = Math.min(n - 1, Math.max(rowStart, Math.ceil(yBot - 1e-9) - 1))
  return { m, col, rowStart, rowCount: rowEnd - rowStart + 1 }
}

/** Highest level <= desired whose cover of the tile needs at most maxRows rows and one column. */
export function chooseMercatorLevel(b: GeoBounds, z: number, desired: number, maxRows = 4): MercatorCover {
  let m = Math.max(0, Math.min(desired, z + 1))
  let cover = mercatorCover(b, m)
  while (cover.rowCount > maxRows && m > 0) {
    m--
    cover = mercatorCover(b, m)
  }
  return cover
}

/**
 * UV transform (scale.xy, offset.xy) that maps a descendant tile's local uv (u east, v from
 * north, 0..1) into the uv space of an ancestor tile.
 */
export function ancestorUvTransform(child: TileKey, ancestorZ: number): [number, number, number, number] {
  const k = 2 ** (child.z - ancestorZ)
  const ax = Math.floor(child.x / k)
  const ay = Math.floor(child.y / k)
  return [1 / k, 1 / k, (child.x - ax * k) / k, (child.y - ay * k) / k]
}

/** Texel size of a geographic tile on the equator, used as the tile's geometric error. */
export function tileError(z: number, radius = 6378137): number {
  return (geoTileSpan(z) * radius) / TILE_PIXELS
}

/** Projected size in pixels of an error at a distance; k = viewportHeight / (2 tan(fovY/2)). */
export function screenSpaceError(error: number, distance: number, k: number): number {
  return (error * k) / Math.max(distance, 1e-3)
}

/** Distance below which a tile at level z gets refined. */
export function refineDistance(z: number, k: number, threshold: number): number {
  return (tileError(z) * k) / threshold
}
