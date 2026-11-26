// Binary grid file format shared by the build scripts (Node) and the runtime lookups (browser and Node).
//
// A file is gzip(header + payload). Header, 64 bytes, little-endian:
//   0  magic 'IMPG' (4 bytes)          4  version u16 (= 1)
//   6  encoding u8 (see GridEncoding)  7  filter u8 (see GridFilter)
//   8  width u32 (columns)             12 height u32 (rows)
//   16 westDeg f64  24 southDeg f64  32 eastDeg f64  40 northDeg f64 (outer cell edges)
//   48 scale f64    56 offset f64 (encoding parameters)
// Payload: width*height 16-bit values, row 0 = north edge, column 0 = west edge.

export const GRID_MAGIC = 'IMPG'
export const GRID_VERSION = 1
export const GRID_HEADER_BYTES = 64

export const GridEncoding = {
  /** Int16 value = round(physical value); used for elevation in metres. Code -32768 = no data. */
  Int16: 1,
  /** Uint16 log code: 0 = exactly 0, k >= 1 -> exp(offset + (k - 1) * scale). */
  LogUint16: 2,
} as const
export type GridEncoding = (typeof GridEncoding)[keyof typeof GridEncoding]

export const GridFilter = {
  None: 0,
  /** Each row stores the wrapped 16-bit difference to the previous column, then all high bytes, then all low bytes. */
  RowDeltaBytePlanes: 1,
  /** All high bytes, then all low bytes. */
  BytePlanes: 2,
} as const
export type GridFilter = (typeof GridFilter)[keyof typeof GridFilter]

export const INT16_NO_DATA = -32768

export interface GridHeader {
  encoding: GridEncoding
  filter: GridFilter
  width: number
  height: number
  westDeg: number
  southDeg: number
  eastDeg: number
  northDeg: number
  scale: number
  offset: number
}

export interface GridFile {
  header: GridHeader
  /** 16-bit codes after removing the filter; view as Int16Array for Int16 grids. */
  codes: Uint16Array
}

export function encodeGridHeader(h: GridHeader): Uint8Array {
  const out = new Uint8Array(GRID_HEADER_BYTES)
  const v = new DataView(out.buffer)
  for (let i = 0; i < 4; i++) out[i] = GRID_MAGIC.charCodeAt(i)
  v.setUint16(4, GRID_VERSION, true)
  v.setUint8(6, h.encoding)
  v.setUint8(7, h.filter)
  v.setUint32(8, h.width, true)
  v.setUint32(12, h.height, true)
  v.setFloat64(16, h.westDeg, true)
  v.setFloat64(24, h.southDeg, true)
  v.setFloat64(32, h.eastDeg, true)
  v.setFloat64(40, h.northDeg, true)
  v.setFloat64(48, h.scale, true)
  v.setFloat64(56, h.offset, true)
  return out
}

export function decodeGridHeader(bytes: Uint8Array): GridHeader {
  if (bytes.length < GRID_HEADER_BYTES) throw new Error('grid file: truncated header')
  for (let i = 0; i < 4; i++) {
    if (bytes[i] !== GRID_MAGIC.charCodeAt(i)) throw new Error('grid file: bad magic')
  }
  const v = new DataView(bytes.buffer, bytes.byteOffset, GRID_HEADER_BYTES)
  const version = v.getUint16(4, true)
  if (version !== GRID_VERSION) throw new Error(`grid file: unsupported version ${version}`)
  const encoding = v.getUint8(6)
  const filter = v.getUint8(7)
  if (encoding !== GridEncoding.Int16 && encoding !== GridEncoding.LogUint16) {
    throw new Error(`grid file: unknown encoding ${encoding}`)
  }
  if (filter !== GridFilter.None && filter !== GridFilter.RowDeltaBytePlanes && filter !== GridFilter.BytePlanes) {
    throw new Error(`grid file: unknown filter ${filter}`)
  }
  const h: GridHeader = {
    encoding: encoding as GridEncoding,
    filter: filter as GridFilter,
    width: v.getUint32(8, true),
    height: v.getUint32(12, true),
    westDeg: v.getFloat64(16, true),
    southDeg: v.getFloat64(24, true),
    eastDeg: v.getFloat64(32, true),
    northDeg: v.getFloat64(40, true),
    scale: v.getFloat64(48, true),
    offset: v.getFloat64(56, true),
  }
  const okBounds =
    h.westDeg < h.eastDeg && h.southDeg < h.northDeg && h.southDeg >= -90 && h.northDeg <= 90 && h.westDeg >= -360 && h.eastDeg <= 360
  if (!okBounds || h.width < 1 || h.height < 1 || h.width * h.height > 2 ** 28) {
    throw new Error('grid file: invalid size or bounds')
  }
  return h
}

/** Serialises header and codes (before gzip). `codes` holds width*height 16-bit values. */
export function encodeGridPayload(h: GridHeader, codes: Uint16Array): Uint8Array {
  const n = h.width * h.height
  if (codes.length !== n) throw new Error('grid file: code count does not match size')
  const out = new Uint8Array(GRID_HEADER_BYTES + 2 * n)
  out.set(encodeGridHeader(h), 0)
  const body = out.subarray(GRID_HEADER_BYTES)
  if (h.filter === GridFilter.None) {
    for (let i = 0; i < n; i++) {
      const c = codes[i]!
      body[2 * i] = c & 0xff
      body[2 * i + 1] = c >>> 8
    }
  } else {
    const delta = h.filter === GridFilter.RowDeltaBytePlanes
    for (let r = 0; r < h.height; r++) {
      let prev = 0
      for (let c = 0; c < h.width; c++) {
        const i = r * h.width + c
        const cur = codes[i]!
        const d = delta ? (cur - prev) & 0xffff : cur
        prev = cur
        body[i] = d >>> 8
        body[n + i] = d & 0xff
      }
    }
  }
  return out
}

/** Parses an uncompressed grid file (header + payload). */
export function decodeGridPayload(bytes: Uint8Array): GridFile {
  const header = decodeGridHeader(bytes)
  const n = header.width * header.height
  if (bytes.length !== GRID_HEADER_BYTES + 2 * n) throw new Error('grid file: payload size mismatch')
  const body = bytes.subarray(GRID_HEADER_BYTES)
  const codes = new Uint16Array(n)
  if (header.filter === GridFilter.None) {
    for (let i = 0; i < n; i++) codes[i] = body[2 * i]! | (body[2 * i + 1]! << 8)
  } else if (header.filter === GridFilter.BytePlanes) {
    for (let i = 0; i < n; i++) codes[i] = (body[i]! << 8) | body[n + i]!
  } else {
    for (let r = 0; r < header.height; r++) {
      let prev = 0
      for (let c = 0; c < header.width; c++) {
        const i = r * header.width + c
        prev = (prev + ((body[i]! << 8) | body[n + i]!)) & 0xffff
        codes[i] = prev
      }
    }
  }
  return { header, codes }
}

/** Lookup table code -> value for a LogUint16 grid. */
export function logUint16Table(h: Pick<GridHeader, 'scale' | 'offset'>): Float32Array {
  const t = new Float32Array(65536)
  for (let k = 1; k < 65536; k++) t[k] = Math.exp(h.offset + (k - 1) * h.scale)
  return t
}

/**
 * Log-quantiser for non-negative values. Values >= minValue keep relative error <= scale/2 (in ln units).
 * Values below minValue are accumulated per call sequence (error diffusion) so their sum is preserved.
 */
export class LogQuantiser {
  readonly scale: number
  readonly offset: number
  private carry = 0
  private readonly minValue: number
  private readonly maxCode = 65535

  constructor(scale: number, minValue: number) {
    if (!(scale > 0) || !(minValue > 0)) throw new Error('LogQuantiser: scale and minValue must be > 0')
    this.scale = scale
    this.minValue = minValue
    this.offset = Math.log(minValue)
  }

  get maxValue(): number {
    return Math.exp(this.offset + (this.maxCode - 1) * this.scale)
  }

  /** Starts a new diffusion sequence (call at the start of each row). */
  reset(): void {
    this.carry = 0
  }

  quantise(value: number): number {
    if (!(value > 0)) return 0
    if (value >= this.minValue) {
      const k = Math.round((Math.log(value) - this.offset) / this.scale) + 1
      if (k > this.maxCode) throw new Error(`LogQuantiser: value ${value} above range`)
      return k
    }
    this.carry += value
    if (this.carry >= this.minValue / 2) {
      this.carry -= this.minValue
      return 1
    }
    return 0
  }
}

/**
 * Inflates gzip bytes with the platform DecompressionStream (browsers and Node >= 18).
 * Bytes without the gzip magic are returned as they are: servers that send `.gz` files with
 * Content-Encoding: gzip make the browser inflate them before they arrive here.
 */
export async function gunzip(bytes: Uint8Array | ArrayBuffer): Promise<Uint8Array> {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  if (u8.length < 2 || u8[0] !== 0x1f || u8[1] !== 0x8b) return u8
  const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream('gzip'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

/** Reads a gzip grid file. */
export async function parseGridFile(gz: ArrayBuffer | Uint8Array): Promise<GridFile> {
  return decodeGridPayload(await gunzip(gz))
}
