import { GridEncoding, type GridFile, parseGridFile } from './format'
import { type FetchFile, type TiledGridInfo, tilePath } from './manifest'

/** Loads, validates and caches (LRU) the tiles of one tiled grid. */
export class TileCache {
  private readonly present: Set<string>
  private readonly cache = new Map<string, Promise<GridFile | null>>()
  private readonly fetchFile: FetchFile
  private readonly maxTiles: number
  readonly info: TiledGridInfo

  constructor(fetchFile: FetchFile, info: TiledGridInfo, maxTiles: number) {
    this.fetchFile = fetchFile
    this.info = info
    this.maxTiles = maxTiles
    this.present = new Set(info.tiles)
  }

  has(ty: number, tx: number): boolean {
    return this.present.has(`${ty}_${tx}`)
  }

  /** Resolves to null for tiles that are not part of the dataset. */
  get(ty: number, tx: number): Promise<GridFile | null> {
    const key = `${ty}_${tx}`
    const hit = this.cache.get(key)
    if (hit) {
      this.cache.delete(key)
      this.cache.set(key, hit)
      return hit
    }
    const p = this.present.has(key) ? this.load(ty, tx) : Promise.resolve(null)
    p.catch(() => this.cache.delete(key))
    this.cache.set(key, p)
    while (this.cache.size > this.maxTiles) {
      const oldest = this.cache.keys().next().value as string
      this.cache.delete(oldest)
    }
    return p
  }

  private async load(ty: number, tx: number): Promise<GridFile> {
    const info = this.info
    const path = tilePath(info, ty, tx)
    const file = await parseGridFile(await this.fetchFile(path))
    const h = file.header
    const west = info.westDeg + tx * info.tileWidth * info.cellDeg
    const north = info.northDeg - ty * info.tileHeight * info.cellDeg
    const tol = info.cellDeg * 1e-6
    const expectedEncoding = info.encoding === 'int16' ? GridEncoding.Int16 : GridEncoding.LogUint16
    if (
      h.width !== info.tileWidth ||
      h.height !== info.tileHeight ||
      h.encoding !== expectedEncoding ||
      Math.abs(h.westDeg - west) > tol ||
      Math.abs(h.northDeg - north) > tol
    ) {
      throw new Error(`data tile ${path}: header does not match the manifest`)
    }
    return file
  }
}
