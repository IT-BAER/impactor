import type { DataManifest, FetchFile, TiledGridInfo } from './manifest'

/** In-memory loader for tests: path -> bytes, plus a counter of fetched paths. */
export function memoryFetchFile(files: Map<string, Uint8Array>): FetchFile & { fetched: string[] } {
  const fetched: string[] = []
  const fn = async (path: string) => {
    fetched.push(path)
    const f = files.get(path)
    if (!f) throw new Error(`missing test file ${path}`)
    return f
  }
  return Object.assign(fn, { fetched })
}

const info = { source: 'test', sourceUrl: '', licence: 'test', attribution: 'test' }

export function testManifest(parts: {
  levels?: TiledGridInfo[]
  global?: TiledGridInfo
  coast?: TiledGridInfo
  citiesPath?: string
}): DataManifest {
  const empty: TiledGridInfo = {
    id: 'none',
    description: '',
    cellDeg: 1,
    width: 360,
    height: 180,
    westDeg: -180,
    northDeg: 90,
    tileWidth: 360,
    tileHeight: 180,
    path: 'none/{ty}_{tx}.bin.gz',
    tiles: [],
    encoding: 'int16',
    filter: 'row-delta-byte-planes',
    unit: 'm',
  }
  return {
    version: 1,
    processedAt: '2026-01-01T00:00:00Z',
    population: { ...info, levels: parts.levels ?? [] },
    cities: { ...info, path: parts.citiesPath ?? 'cities.json.gz', count: 0 },
    elevation: { ...info, global: parts.global ?? empty, coast: parts.coast ?? empty, coastBand: { minM: -500, maxM: 200 } },
    files: [],
  }
}
