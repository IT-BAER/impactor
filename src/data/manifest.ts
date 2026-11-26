// public/data/manifest.json schema and the injected file loader shared by all data services.

/** Loads a file below the data root, e.g. `manifest.json` or `pop/l0/3_40.bin.gz`. Rejects if missing. */
export type FetchFile = (path: string) => Promise<ArrayBuffer | Uint8Array>

/** Tiled global grid: tile (ty, tx) covers rows ty*tileHeight.. and columns tx*tileWidth.. of the global grid. */
export interface TiledGridInfo {
  id: string
  description: string
  cellDeg: number
  width: number
  height: number
  westDeg: number
  northDeg: number
  tileWidth: number
  tileHeight: number
  /** Path template with `{ty}` and `{tx}`. */
  path: string
  /** Present tiles as `ty_tx`; absent tiles are all zero (population) or not covered (elevation). */
  tiles: string[]
  encoding: 'log-uint16' | 'int16'
  filter: 'row-delta-byte-planes' | 'byte-planes' | 'none'
  unit: string
}

export interface DatasetInfo {
  source: string
  sourceUrl: string
  licence: string
  attribution: string
}

export interface DataManifest {
  version: 1
  processedAt: string
  population: DatasetInfo & { levels: TiledGridInfo[] }
  cities: DatasetInfo & { path: string; count: number }
  elevation: DatasetInfo & { global: TiledGridInfo; coast: TiledGridInfo; coastBand: { minM: number; maxM: number } }
  /** Every data file with its size in bytes. */
  files: [path: string, bytes: number][]
}

export function tilePath(info: TiledGridInfo, ty: number, tx: number): string {
  return info.path.replace('{ty}', String(ty)).replace('{tx}', String(tx))
}

export function toBytes(data: ArrayBuffer | Uint8Array): Uint8Array {
  return data instanceof Uint8Array ? data : new Uint8Array(data)
}

const manifestCache = new WeakMap<FetchFile, Promise<DataManifest>>()

/** Reads and minimally validates manifest.json once per loader. */
export function loadManifest(fetchFile: FetchFile): Promise<DataManifest> {
  let p = manifestCache.get(fetchFile)
  if (!p) {
    p = fetchFile('manifest.json').then((data) => {
      const m = JSON.parse(new TextDecoder().decode(toBytes(data))) as DataManifest
      if (m?.version !== 1 || !Array.isArray(m.population?.levels)) throw new Error('data manifest: unsupported format')
      return m
    })
    p.catch(() => manifestCache.delete(fetchFile))
    manifestCache.set(fetchFile, p)
  }
  return p
}

/** Loader for a base URL in the browser, e.g. `httpFetchFile(import.meta.env.BASE_URL + 'data/')`. */
export function httpFetchFile(baseUrl: string): FetchFile {
  return async (path) => {
    const res = await fetch(baseUrl + path)
    if (!res.ok) throw new Error(`data file ${path}: HTTP ${res.status}`)
    return res.arrayBuffer()
  }
}
