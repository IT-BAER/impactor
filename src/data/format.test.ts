import { gzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import {
  decodeGridHeader,
  decodeGridPayload,
  encodeGridHeader,
  encodeGridPayload,
  GridEncoding,
  GridFilter,
  gunzip,
  type GridHeader,
  LogQuantiser,
  logUint16Table,
  parseGridFile,
} from './format'

const header: GridHeader = {
  encoding: GridEncoding.Int16,
  filter: GridFilter.RowDeltaBytePlanes,
  width: 3,
  height: 2,
  westDeg: -5,
  southDeg: 40,
  eastDeg: 0,
  northDeg: 45,
  scale: 1,
  offset: 0,
}

describe('gunzip', () => {
  it('inflates gzip bytes and passes through bytes a server already decompressed', async () => {
    const raw = new TextEncoder().encode('{"version":1}')
    expect(await gunzip(gzipSync(raw))).toEqual(raw)
    expect(await gunzip(raw)).toEqual(raw)
  })
})

describe('grid file format', () => {
  it('header round trip', () => {
    expect(decodeGridHeader(encodeGridHeader(header))).toEqual(header)
  })

  it('rejects bad magic, version and bounds', () => {
    const b = encodeGridHeader(header)
    b[0] = 0
    expect(() => decodeGridHeader(b)).toThrow(/magic/)
    const v = encodeGridHeader(header)
    v[4] = 9
    expect(() => decodeGridHeader(v)).toThrow(/version/)
    expect(() => decodeGridHeader(encodeGridHeader({ ...header, southDeg: 50 }))).toThrow(/bounds/)
    expect(() => decodeGridHeader(new Uint8Array(10))).toThrow(/truncated/)
  })

  for (const filter of [GridFilter.None, GridFilter.RowDeltaBytePlanes, GridFilter.BytePlanes]) {
    it(`payload round trip, filter ${filter}`, async () => {
      const vals = new Int16Array([-10994, -1, 0, 8848, 32767, -32768])
      const codes = new Uint16Array(vals.buffer)
      const h = { ...header, filter }
      const raw = encodeGridPayload(h, codes)
      expect(Array.from(new Int16Array(decodeGridPayload(raw).codes.buffer))).toEqual(Array.from(vals))
      const viaGzip = await parseGridFile(gzipSync(raw))
      expect(viaGzip.header).toEqual(h)
      expect(Array.from(new Int16Array(viaGzip.codes.buffer))).toEqual(Array.from(vals))
    })
  }

  it('rejects a payload of the wrong size', () => {
    const raw = encodeGridPayload(header, new Uint16Array(6))
    expect(() => decodeGridPayload(raw.subarray(0, raw.length - 2))).toThrow(/size/)
  })
})

describe('log quantisation', () => {
  it('keeps relative error within half a step (1 % for step 0.0198) and exact zero', () => {
    const q = new LogQuantiser(0.0198, 0.01)
    const table = logUint16Table(q)
    expect(q.quantise(0)).toBe(0)
    let worst = 0
    for (let v = 0.01; v < 5e5; v *= 1.0137) {
      const back = table[q.quantise(v)]!
      worst = Math.max(worst, Math.abs(back / v - 1))
    }
    expect(worst).toBeLessThan(0.01)
  })

  it('preserves the sum of values below the floor by error diffusion', () => {
    const q = new LogQuantiser(0.02, 0.01)
    const table = logUint16Table(q)
    let sum = 0
    let back = 0
    for (let i = 0; i < 10000; i++) {
      const v = 0.0005 + (i % 7) * 0.001
      sum += v
      back += table[q.quantise(v)]!
    }
    expect(Math.abs(back - sum)).toBeLessThan(0.01)
  })

  it('throws above the code range', () => {
    const q = new LogQuantiser(0.02, 0.01)
    expect(() => q.quantise(q.maxValue * 1.1)).toThrow(/range/)
  })
})
