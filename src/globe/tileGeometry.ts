import { BufferAttribute, BufferGeometry, Sphere, Vector3 } from 'three'
import { geodeticNormal, geodeticToEcef, type Xyz } from './ellipsoid'
import type { GeoBounds } from './tiling'

export const GRID = 32
const V = GRID + 1
const GRID_VERTS = V * V
/** Index of the first skirt vertex; the tile shader tells skirt from surface by it. */
export const TILE_GRID_VERTS = GRID_VERTS
const SKIRT_VERTS = 4 * GRID
const EXT = GRID + 3 // grid plus one ring for normals

let sharedIndex: BufferAttribute | null = null

/** Perimeter vertex indices, clockwise seen from above: north, east, south, west edges. */
function perimeter(): number[] {
  const p: number[] = []
  for (let c = 0; c < GRID; c++) p.push(c)
  for (let r = 0; r < GRID; r++) p.push(r * V + GRID)
  for (let c = GRID; c > 0; c--) p.push(GRID * V + c)
  for (let r = GRID; r > 0; r--) p.push(r * V)
  return p
}
const PERIMETER = perimeter()

function tileIndex(): BufferAttribute {
  if (sharedIndex) return sharedIndex
  const idx = new Uint16Array(GRID * GRID * 6 + SKIRT_VERTS * 6)
  let k = 0
  for (let r = 0; r < GRID; r++) {
    for (let c = 0; c < GRID; c++) {
      const tl = r * V + c
      const bl = tl + V
      idx[k++] = tl
      idx[k++] = bl
      idx[k++] = tl + 1
      idx[k++] = bl
      idx[k++] = bl + 1
      idx[k++] = tl + 1
    }
  }
  for (let i = 0; i < SKIRT_VERTS; i++) {
    const a = PERIMETER[i]!
    const b = PERIMETER[(i + 1) % SKIRT_VERTS]!
    const as = GRID_VERTS + i
    const bs = GRID_VERTS + ((i + 1) % SKIRT_VERTS)
    idx[k++] = a
    idx[k++] = b
    idx[k++] = bs
    idx[k++] = a
    idx[k++] = bs
    idx[k++] = as
  }
  sharedIndex = new BufferAttribute(idx, 1)
  return sharedIndex
}

export interface ParentGrid {
  /** Display heights (clamped to >= 0) of the parent grid, GRID+1 squared, rows from north. */
  heights: Float32Array
  bounds: GeoBounds
  /** Quadrant of the child inside the parent: 0 or 1 for x (east) and y (south). */
  ox: number
  oy: number
}

export interface TileMeshData {
  geometry: BufferGeometry
  center: Vector3
  sphere: Sphere
  /** Display heights per grid vertex, used for picking, camera clamping and children. */
  heights: Float32Array
  minHeight: number
  maxHeight: number
}

function gridLat(b: GeoBounds, r: number): number {
  return Math.max(-Math.PI / 2, Math.min(Math.PI / 2, b.north - (r / GRID) * (b.north - b.south)))
}

function gridLon(b: GeoBounds, c: number): number {
  return b.west + (c / GRID) * (b.east - b.west)
}

/**
 * Builds a tile mesh. Vertices are relative to the tile centre (mesh position = centre).
 * `sample` returns the raw terrain height (negative over the ocean); the surface uses
 * max(h, 0) so oceans render at sea level, while the raw value feeds the water mask.
 */
export function buildTileMesh(b: GeoBounds, sample: (lat: number, lon: number) => number, parent: ParentGrid | null): TileMeshData {
  // Raw heights on the extended grid (one ring outside the tile for consistent edge normals).
  const raw = new Float64Array(EXT * EXT)
  const ext = new Float64Array(EXT * EXT * 3)
  const p: Xyz = { x: 0, y: 0, z: 0 }
  for (let r = -1; r <= GRID + 1; r++) {
    const lat = gridLat(b, r)
    for (let c = -1; c <= GRID + 1; c++) {
      const lon = gridLon(b, c)
      const h = sample(lat, lon)
      const i = (r + 1) * EXT + (c + 1)
      raw[i] = h
      geodeticToEcef(lat, lon, Math.max(h, 0), p)
      ext[i * 3] = p.x
      ext[i * 3 + 1] = p.y
      ext[i * 3 + 2] = p.z
    }
  }

  const heights = new Float32Array(GRID_VERTS)
  let minH = Infinity
  let maxH = -Infinity
  for (let r = 0; r <= GRID; r++) {
    for (let c = 0; c <= GRID; c++) {
      const h = Math.max(0, raw[(r + 1) * EXT + (c + 1)]!)
      heights[r * V + c] = h
      minH = Math.min(minH, h)
      maxH = Math.max(maxH, h)
    }
  }

  const cLat = (b.north + b.south) / 2
  const cLon = (b.west + b.east) / 2
  const c0 = geodeticToEcef(cLat, cLon, (minH + maxH) / 2)
  const center = new Vector3(c0.x, c0.y, c0.z)

  const total = GRID_VERTS + SKIRT_VERTS
  const pos = new Float32Array(total * 3)
  const nrm = new Float32Array(total * 3)
  const uv = new Float32Array(total * 2)
  const hgt = new Float32Array(total)
  const morph = new Float32Array(total * 3)
  const up: Xyz = { x: 0, y: 0, z: 0 }

  // Parent surface positions (double) for geomorphing from the parent's triangles.
  let parentPos: Float64Array | null = null
  if (parent) {
    parentPos = new Float64Array(GRID_VERTS * 3)
    for (let r = 0; r <= GRID; r++) {
      const lat = gridLat(parent.bounds, r)
      for (let c = 0; c <= GRID; c++) {
        geodeticToEcef(lat, gridLon(parent.bounds, c), parent.heights[r * V + c]!, p)
        const i = (r * V + c) * 3
        parentPos[i] = p.x
        parentPos[i + 1] = p.y
        parentPos[i + 2] = p.z
      }
    }
  }

  let radius2 = 0
  for (let r = 0; r <= GRID; r++) {
    const lat = gridLat(b, r)
    for (let c = 0; c <= GRID; c++) {
      const v = r * V + c
      const e = (r + 1) * EXT + (c + 1)
      const x = ext[e * 3]!
      const y = ext[e * 3 + 1]!
      const z = ext[e * 3 + 2]!
      pos[v * 3] = x - center.x
      pos[v * 3 + 1] = y - center.y
      pos[v * 3 + 2] = z - center.z
      radius2 = Math.max(radius2, (x - center.x) ** 2 + (y - center.y) ** 2 + (z - center.z) ** 2)
      uv[v * 2] = c / GRID
      uv[v * 2 + 1] = r / GRID
      hgt[v] = raw[e]!

      // Normal = dEast x dNorth on the extended grid; falls back to the geodetic normal at poles.
      const eE = e + 1
      const eW = e - 1
      const eS = e + EXT
      const eN = e - EXT
      const ex = ext[eE * 3]! - ext[eW * 3]!
      const ey = ext[eE * 3 + 1]! - ext[eW * 3 + 1]!
      const ez = ext[eE * 3 + 2]! - ext[eW * 3 + 2]!
      const nx = ext[eN * 3]! - ext[eS * 3]!
      const ny = ext[eN * 3 + 1]! - ext[eS * 3 + 1]!
      const nz = ext[eN * 3 + 2]! - ext[eS * 3 + 2]!
      let ax = ey * nz - ez * ny
      let ay = ez * nx - ex * nz
      let az = ex * ny - ey * nx
      const len = Math.hypot(ax, ay, az)
      geodeticNormal(lat, gridLon(b, c), up)
      if (len < 1e-6 * (Math.hypot(ex, ey, ez) * Math.hypot(nx, ny, nz) + 1e-30) || !Number.isFinite(len)) {
        ax = up.x
        ay = up.y
        az = up.z
      } else {
        const s = (ax * up.x + ay * up.y + az * up.z < 0 ? -1 : 1) / len
        ax *= s
        ay *= s
        az *= s
      }
      nrm[v * 3] = ax
      nrm[v * 3 + 1] = ay
      nrm[v * 3 + 2] = az

      if (parent && parentPos) {
        const pr = (parent.oy * GRID + r) / 2
        const pc = (parent.ox * GRID + c) / 2
        const r0 = Math.min(GRID - 1, Math.floor(pr))
        const c0i = Math.min(GRID - 1, Math.floor(pc))
        const tr = pr - r0
        const tc = pc - c0i
        for (let k = 0; k < 3; k++) {
          const p00 = parentPos[(r0 * V + c0i) * 3 + k]!
          const p01 = parentPos[(r0 * V + c0i + 1) * 3 + k]!
          const p10 = parentPos[((r0 + 1) * V + c0i) * 3 + k]!
          const p11 = parentPos[((r0 + 1) * V + c0i + 1) * 3 + k]!
          const pp = (p00 * (1 - tc) + p01 * tc) * (1 - tr) + (p10 * (1 - tc) + p11 * tc) * tr
          morph[v * 3 + k] = pp - ext[e * 3 + k]!
        }
      }
    }
  }

  // Skirts hang below the edge to hide cracks between neighbours of different levels.
  const tileSize = (b.north - b.south) * 6378137
  const skirt = tileSize / GRID + 20
  for (let i = 0; i < SKIRT_VERTS; i++) {
    const src = PERIMETER[i]!
    const dst = GRID_VERTS + i
    const r = Math.floor(src / V)
    const c = src % V
    geodeticNormal(gridLat(b, r), gridLon(b, c), up)
    pos[dst * 3] = pos[src * 3]! - up.x * skirt
    pos[dst * 3 + 1] = pos[src * 3 + 1]! - up.y * skirt
    pos[dst * 3 + 2] = pos[src * 3 + 2]! - up.z * skirt
    for (let k = 0; k < 3; k++) {
      nrm[dst * 3 + k] = nrm[src * 3 + k]!
      morph[dst * 3 + k] = morph[src * 3 + k]!
    }
    uv[dst * 2] = uv[src * 2]!
    uv[dst * 2 + 1] = uv[src * 2 + 1]!
    hgt[dst] = hgt[src]!
  }

  const geometry = new BufferGeometry()
  geometry.setIndex(tileIndex())
  geometry.setAttribute('position', new BufferAttribute(pos, 3))
  geometry.setAttribute('normal', new BufferAttribute(nrm, 3))
  geometry.setAttribute('uv', new BufferAttribute(uv, 2))
  geometry.setAttribute('terrainHeight', new BufferAttribute(hgt, 1))
  geometry.setAttribute('morphDelta', new BufferAttribute(morph, 3))
  const sphere = new Sphere(center.clone(), Math.sqrt(radius2) + skirt)
  geometry.boundingSphere = new Sphere(new Vector3(), sphere.radius)
  return { geometry, center, sphere, heights, minHeight: minH, maxHeight: maxH }
}

/** Bilinear display height inside a tile grid at local uv (u east, v from north). */
export function sampleGrid(heights: Float32Array, u: number, v: number): number {
  const fx = Math.min(GRID, Math.max(0, u * GRID))
  const fy = Math.min(GRID, Math.max(0, v * GRID))
  const c0 = Math.min(GRID - 1, Math.floor(fx))
  const r0 = Math.min(GRID - 1, Math.floor(fy))
  const tx = fx - c0
  const ty = fy - r0
  const h00 = heights[r0 * V + c0]!
  const h01 = heights[r0 * V + c0 + 1]!
  const h10 = heights[(r0 + 1) * V + c0]!
  const h11 = heights[(r0 + 1) * V + c0 + 1]!
  return (h00 * (1 - tx) + h01 * tx) * (1 - ty) + (h10 * (1 - tx) + h11 * tx) * ty
}
