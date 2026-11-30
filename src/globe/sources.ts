// Runtime tile sources. Every URL and layer name was checked against the WMTS GetCapabilities
// of its server; see the globe report for the licence notes.

export const EOX_MAX_LEVEL = 14 // native Sentinel-2 detail ends here; deeper tiles reuse it
export const BLUE_MARBLE_MAX_LEVEL = 8
export const BLACK_MARBLE_MAX_LEVEL = 8
export const TERRAIN_MAX_LEVEL = 15
/** Geographic levels that bake their own Blue/Black Marble textures; deeper tiles crop an ancestor. */
export const MERCATOR_BAKE_MAX_Z = 7

export function eoxUrl(z: number, x: number, y: number): string {
  return `https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless/default/WGS84/${z}/${y}/${x}.jpg`
}

export function blueMarbleUrl(m: number, col: number, row: number): string {
  return `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/BlueMarble_NextGeneration/default/GoogleMapsCompatible_Level8/${m}/${row}/${col}.jpeg`
}

export function blackMarbleUrl(m: number, col: number, row: number): string {
  return `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_Black_Marble/default/2016-01-01/GoogleMapsCompatible_Level8/${m}/${row}/${col}.png`
}

export function terrariumUrl(m: number, col: number, row: number): string {
  return `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${m}/${col}/${row}.png`
}

export const globeAttributions: string[] = [
  'Sentinel-2 cloudless - https://s2maps.eu by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2016 & 2017)',
  'Blue Marble: Next Generation - NASA Earth Observatory, served by NASA EOSDIS GIBS',
  'Black Marble 2016 (VIIRS) - NASA Earth Observatory / NASA Goddard Space Flight Center, served by NASA EOSDIS GIBS',
  'Terrain: Terrain Tiles on AWS (Tilezen joerd), with the following source attributions:',
  'ArcticDEM terrain data DEM(s) were created from DigitalGlobe, Inc., imagery and funded under National Science Foundation awards 1043681, 1559691, and 1542736;',
  'Australia terrain data © Commonwealth of Australia (Geoscience Australia) 2017;',
  'Austria terrain data © offene Daten Österreichs – Digitales Geländemodell (DGM) Österreich;',
  'Canada terrain data contains information licensed under the Open Government Licence – Canada;',
  'Europe terrain data produced using Copernicus data and information funded by the European Union - EU-DEM layers;',
  'Global ETOPO1 terrain data U.S. National Oceanic and Atmospheric Administration',
  'Mexico terrain data source: INEGI, Continental relief, 2016;',
  'New Zealand terrain data Copyright 2011 Crown copyright (c) Land Information New Zealand and the New Zealand Government (All rights reserved);',
  'Norway terrain data © Kartverket;',
  'United Kingdom terrain data © Environment Agency copyright and/or database right 2015. All rights reserved;',
  'United States 3DEP (formerly NED) and global GMTED2010 and SRTM terrain data courtesy of the U.S. Geological Survey.',
  'Atmosphere and volumetric clouds: @takram/three-atmosphere and @takram/three-clouds (MIT), based on Eric Bruneton, Precomputed Atmospheric Scattering (BSD); stars from the Yale Bright Star Catalog 5th ed.',
]

/** Fetch and decode an image without colour management, so pixel values stay raw. */
export async function fetchBitmap(url: string, signal?: AbortSignal): Promise<ImageBitmap> {
  const res = await fetch(url, { signal, mode: 'cors', credentials: 'omit' })
  if (!res.ok) throw new HttpError(url, res.status)
  const blob = await res.blob()
  return createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' })
}

/**
 * Sentinel-2 tile, or null where EOX has none: past level 8 it serves a flat PNG over open ocean, brighter than the
 * real ocean imagery of the levels above, so the caller crops an ancestor instead.
 */
export async function fetchEoxBitmap(url: string, signal?: AbortSignal): Promise<ImageBitmap | null> {
  const res = await fetch(url, { signal, mode: 'cors', credentials: 'omit' })
  if (!res.ok) throw new HttpError(url, res.status)
  if (res.headers.get('content-type')?.startsWith('image/png')) {
    await res.body?.cancel()
    return null
  }
  const blob = await res.blob()
  return createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' })
}

export class HttpError extends Error {
  constructor(
    readonly url: string,
    readonly status: number,
  ) {
    super(`HTTP ${status} for ${url}`)
  }
}

export function isAbort(e: unknown): boolean {
  return e instanceof DOMException && e.name === 'AbortError'
}

/** Promise cache with LRU eviction; failed entries are dropped so they can be retried later. */
export class AsyncLru<T> {
  private readonly map = new Map<string, Promise<T>>()
  private readonly done = new Map<string, T>()

  constructor(
    private readonly capacity: number,
    private readonly onEvict?: (value: T) => void,
  ) {}

  get(key: string, load: () => Promise<T>): Promise<T> {
    const hit = this.map.get(key)
    if (hit) {
      this.map.delete(key)
      this.map.set(key, hit)
      return hit
    }
    const p = load().then(
      (v) => {
        if (this.map.get(key) === p) this.done.set(key, v)
        else this.onEvict?.(v)
        return v
      },
      (e: unknown) => {
        if (this.map.get(key) === p) this.map.delete(key)
        throw e
      },
    )
    this.map.set(key, p)
    this.evict()
    return p
  }

  peek(key: string): T | undefined {
    return this.done.get(key)
  }

  private evict(): void {
    while (this.map.size > this.capacity) {
      const oldest = this.map.keys().next().value as string
      this.map.delete(oldest)
      const v = this.done.get(oldest)
      if (v !== undefined) {
        this.done.delete(oldest)
        this.onEvict?.(v)
      }
    }
  }

  clear(): void {
    for (const v of this.done.values()) this.onEvict?.(v)
    this.map.clear()
    this.done.clear()
  }
}

interface Job {
  key: string
  priority: number
  frame: number
  run: (signal: AbortSignal) => Promise<void>
  controller?: AbortController
}

/**
 * Priority request queue: callers re-request every frame; jobs not requested for `staleFrames`
 * frames are dropped (pending) or aborted (running). Lower priority values run first.
 */
export class RequestQueue {
  private readonly pending = new Map<string, Job>()
  private readonly running = new Map<string, Job>()

  constructor(
    public maxConcurrent: number,
    private readonly staleFrames = 3,
  ) {}

  request(key: string, priority: number, frame: number, run: (signal: AbortSignal) => Promise<void>): void {
    const active = this.running.get(key)
    if (active) {
      active.frame = frame
      return
    }
    const job = this.pending.get(key)
    if (job) {
      job.frame = frame
      job.priority = priority
      return
    }
    this.pending.set(key, { key, priority, frame, run })
  }

  get activeCount(): number {
    return this.running.size
  }

  get pendingCount(): number {
    return this.pending.size
  }

  update(frame: number): void {
    for (const job of this.running.values()) {
      if (frame - job.frame > this.staleFrames) job.controller?.abort()
    }
    for (const [key, job] of this.pending) {
      if (frame - job.frame > this.staleFrames) this.pending.delete(key)
    }
    if (this.running.size >= this.maxConcurrent || this.pending.size === 0) return
    const order = [...this.pending.values()].sort((a, b) => a.priority - b.priority)
    for (const job of order) {
      if (this.running.size >= this.maxConcurrent) break
      this.pending.delete(job.key)
      job.controller = new AbortController()
      this.running.set(job.key, job)
      job
        .run(job.controller.signal)
        .catch(() => undefined)
        .finally(() => this.running.delete(job.key))
    }
  }

  clear(): void {
    for (const job of this.running.values()) job.controller?.abort()
    this.pending.clear()
  }
}
