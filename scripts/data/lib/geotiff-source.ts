import { fromFile, type GeoTIFFImage } from 'geotiff'

export interface RasterInfo {
  width: number
  height: number
  westDeg: number
  northDeg: number
  /** Pixel size in degrees (x, y > 0). */
  resXDeg: number
  resYDeg: number
  noData: number | null
  tileWidth: number
  tileHeight: number
  sampleFormat: string
}

export interface RasterSource {
  info: RasterInfo
  /** Reads rows [row0, row0 + rows) over the full width as Float32 (no-data kept as is). */
  readRows(row0: number, rows: number): Promise<Float32Array>
  close(): Promise<void>
}

export async function openRaster(path: string): Promise<RasterSource> {
  const tiff = await fromFile(path)
  const image: GeoTIFFImage = await tiff.getImage()
  const [resX, resY] = image.getResolution()
  const [west, , , north] = image.getBoundingBox()
  const noDataRaw = image.getGDALNoData()
  const info: RasterInfo = {
    width: image.getWidth(),
    height: image.getHeight(),
    westDeg: west!,
    northDeg: north!,
    resXDeg: Math.abs(resX!),
    resYDeg: Math.abs(resY!),
    noData: noDataRaw ?? null,
    tileWidth: image.getTileWidth(),
    tileHeight: image.getTileHeight(),
    sampleFormat: String(image.getSampleFormat?.() ?? ''),
  }
  if (image.getSamplesPerPixel() !== 1) throw new Error(`${path}: expected one band`)
  return {
    info,
    async readRows(row0, rows) {
      const r = await image.readRasters({ window: [0, row0, info.width, row0 + rows], samples: [0], interleave: true })
      const out = new Float32Array(info.width * rows)
      out.set(r as unknown as ArrayLike<number>)
      return out
    },
    async close() {
      await (tiff as unknown as { close?: () => Promise<void> }).close?.()
    },
  }
}
