import { gzipSync } from 'node:zlib'
import { encodeGridPayload, GridEncoding, GridFilter, LogQuantiser } from '../../../src/data/format'
import type { TiledGridInfo } from '../../../src/data/manifest'

export interface BaseGrid {
  cellDeg: number
  width: number
  height: number
  westDeg: number
  northDeg: number
}

export interface PyramidLevelDef {
  id: string
  description: string
  /** Cells of the base level per cell of this level along each axis (1 for the base level). */
  factor: number
  tileWidth: number
  tileHeight: number
  /** Log step (ln units); relative error per cell <= scale / 2. */
  scale: number
  /** Smallest value coded directly; smaller values are error-diffused along each tile row. */
  minValue: number
  path: string
  filter: (typeof GridFilter)[keyof typeof GridFilter]
}

export const FILTER_NAMES = { 0: 'none', 1: 'row-delta-byte-planes', 2: 'byte-planes' } as const

export type TileSink = (levelId: string, path: string, ty: number, tx: number, gz: Uint8Array) => void

export function gridTileFile(
  base: BaseGrid,
  cellDeg: number,
  tileWidth: number,
  tileHeight: number,
  ty: number,
  tx: number,
  codes: Uint16Array,
  encoding: (typeof GridEncoding)[keyof typeof GridEncoding],
  scale: number,
  offset: number,
  filter: (typeof GridFilter)[keyof typeof GridFilter] = GridFilter.RowDeltaBytePlanes,
): Uint8Array {
  const westDeg = base.westDeg + tx * tileWidth * cellDeg
  const northDeg = base.northDeg - ty * tileHeight * cellDeg
  const raw = encodeGridPayload(
    {
      encoding,
      filter,
      width: tileWidth,
      height: tileHeight,
      westDeg,
      southDeg: northDeg - tileHeight * cellDeg,
      eastDeg: westDeg + tileWidth * cellDeg,
      northDeg,
      scale,
      offset,
    },
    codes,
  )
  return gzipSync(raw, { level: 9 })
}

/** Builds a population pyramid from base-level row bands; coarse levels are block sums. */
export class PopulationPyramidBuilder {
  private readonly sums: Float64Array[]
  private readonly tiles: Map<string, string[]>
  private readonly base: BaseGrid
  private readonly levels: PyramidLevelDef[]
  private readonly sink: TileSink
  private nextRow = 0
  /** Sum of all base values seen, for checks. */
  total = 0

  constructor(base: BaseGrid, levels: PyramidLevelDef[], sink: TileSink) {
    this.base = base
    this.levels = levels
    this.sink = sink
    const l0 = levels[0]!
    if (l0.factor !== 1) throw new Error('pyramid: first level must be the base level')
    for (const l of levels) {
      const w = base.width / l.factor
      const h = base.height / l.factor
      if (!Number.isInteger(w) || !Number.isInteger(h) || w % l.tileWidth !== 0 || h % l.tileHeight !== 0) {
        throw new Error(`pyramid: level ${l.id} does not tile the base grid`)
      }
      if (l0.tileHeight % l.factor !== 0) throw new Error(`pyramid: band height not a multiple of level ${l.id}`)
    }
    this.sums = levels.slice(1).map((l) => new Float64Array((base.width / l.factor) * (base.height / l.factor)))
    this.tiles = new Map(levels.map((l) => [l.id, []]))
  }

  /** Adds the next band of base rows (height = base tile height), row-major, values in people per cell. */
  addBand(values: Float32Array | Float64Array): void {
    const l0 = this.levels[0]!
    const { width } = this.base
    const rows = l0.tileHeight
    if (values.length !== rows * width) throw new Error('pyramid: band size mismatch')
    const ty = this.nextRow / rows
    for (let i = 0; i < values.length; i++) {
      const v = values[i]!
      if (!(v > 0) || !Number.isFinite(v)) values[i] = 0
      else this.total += v
    }
    for (let tx = 0; tx < width / l0.tileWidth; tx++) {
      const tile = new Float64Array(l0.tileWidth * rows)
      let any = false
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < l0.tileWidth; c++) {
          const v = values[r * width + tx * l0.tileWidth + c]!
          tile[r * l0.tileWidth + c] = v
          if (v > 0) any = true
        }
      }
      if (any) this.emit(l0, ty, tx, tile)
    }
    this.levels.slice(1).forEach((l, i) => {
      const sum = this.sums[i]!
      const w = width / l.factor
      for (let r = 0; r < rows; r++) {
        const outRow = ((this.nextRow + r) / l.factor) | 0
        for (let c = 0; c < width; c++) sum[outRow * w + ((c / l.factor) | 0)]! += values[r * width + c]!
      }
    })
    this.nextRow += rows
  }

  /** Writes the coarse levels and returns the manifest entries of all levels. */
  finish(): TiledGridInfo[] {
    if (this.nextRow !== this.base.height) throw new Error('pyramid: not all bands were added')
    this.levels.slice(1).forEach((l, i) => {
      const sum = this.sums[i]!
      const w = this.base.width / l.factor
      const h = this.base.height / l.factor
      for (let ty = 0; ty < h / l.tileHeight; ty++) {
        for (let tx = 0; tx < w / l.tileWidth; tx++) {
          const tile = new Float64Array(l.tileWidth * l.tileHeight)
          let any = false
          for (let r = 0; r < l.tileHeight; r++) {
            for (let c = 0; c < l.tileWidth; c++) {
              const v = sum[(ty * l.tileHeight + r) * w + tx * l.tileWidth + c]!
              tile[r * l.tileWidth + c] = v
              if (v > 0) any = true
            }
          }
          if (any) this.emit(l, ty, tx, tile)
        }
      }
    })
    return this.levels.map((l) => this.info(l))
  }

  info(l: PyramidLevelDef): TiledGridInfo {
    return {
      id: l.id,
      description: l.description,
      cellDeg: this.base.cellDeg * l.factor,
      width: this.base.width / l.factor,
      height: this.base.height / l.factor,
      westDeg: this.base.westDeg,
      northDeg: this.base.northDeg,
      tileWidth: l.tileWidth,
      tileHeight: l.tileHeight,
      path: l.path,
      tiles: this.tiles.get(l.id)!,
      encoding: 'log-uint16',
      filter: FILTER_NAMES[l.filter],
      unit: 'people per cell',
    }
  }

  private emit(l: PyramidLevelDef, ty: number, tx: number, values: Float64Array): void {
    const q = new LogQuantiser(l.scale, l.minValue)
    const codes = new Uint16Array(values.length)
    for (let r = 0; r < l.tileHeight; r++) {
      q.reset()
      for (let c = 0; c < l.tileWidth; c++) codes[r * l.tileWidth + c] = q.quantise(values[r * l.tileWidth + c]!)
    }
    const gz = gridTileFile(this.base, this.base.cellDeg * l.factor, l.tileWidth, l.tileHeight, ty, tx, codes, GridEncoding.LogUint16, q.scale, q.offset, l.filter)
    this.tiles.get(l.id)!.push(`${ty}_${tx}`)
    this.sink(l.id, l.path.replace('{ty}', String(ty)).replace('{tx}', String(tx)), ty, tx, gz)
  }
}
