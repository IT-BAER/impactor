import {
  ClampToEdgeWrapping,
  Frustum,
  Group,
  LinearFilter,
  LinearMipmapLinearFilter,
  Matrix4,
  Mesh,
  NoColorSpace,
  Sphere,
  Texture,
  Vector3,
  type PerspectiveCamera,
  type WebGLRenderer,
  type WebGLRenderTarget,
} from 'three'
import type { ImpactScar } from '../contracts'
import { bakedUvTransform, MercatorBaker } from './bake'
import { DEG, ecefToGeodetic, geodeticToEcef, WGS84_B, type Geodetic } from './ellipsoid'
import { MAX_SCARS, scarInfluenceRadius } from './scar'
import {
  AsyncLru,
  BLACK_MARBLE_MAX_LEVEL,
  blackMarbleUrl,
  BLUE_MARBLE_MAX_LEVEL,
  blueMarbleUrl,
  EOX_MAX_LEVEL,
  eoxUrl,
  fetchBitmap,
  fetchEoxBitmap,
  isAbort,
  MERCATOR_BAKE_MAX_Z,
  RequestQueue,
  TERRAIN_MAX_LEVEL,
  terrariumUrl,
} from './sources'
import { decodeTerrarium, MercatorHeightSampler } from './terrain'
import { buildTileMesh, sampleGrid, type ParentGrid, type TileMeshData } from './tileGeometry'
import { createTileMaterial, type SharedTileUniforms, type TileUniforms } from './tileMaterial'
import {
  ancestorUvTransform,
  chooseMercatorLevel,
  geoTileBounds,
  refineDistance,
  screenSpaceError,
  tileError,
  type GeoBounds,
  type MercatorCover,
} from './tiling'

const FADE_S = 0.4
const MAX_LEVEL = 16
const TERRAIN_CLEAN_SEA_LEVEL = 11

type TileState = 'idle' | 'loading' | 'loaded' | 'ready' | 'failed'

interface LoadResult {
  eox: ImageBitmap | null
  terrainCover: MercatorCover
  terrainRows: (Float32Array | null)[]
  bm: { cover: MercatorCover; rows: Texture[] } | null
  night: { cover: MercatorCover; rows: Texture[] } | null
}

interface ScarRecord {
  scar: ImpactScar
  ecef: Vector3
  up: Vector3
  influence: number
  seed: number
}

class Tile {
  readonly bounds: GeoBounds
  readonly key: string
  children: Tile[] | null = null
  state: TileState = 'idle'
  result: LoadResult | null = null
  data: TileMeshData | null = null
  mesh: Mesh | null = null
  uniforms: TileUniforms | null = null
  eoxTex: Texture | null = null
  bmTarget: WebGLRenderTarget | null = null
  nightTarget: WebGLRenderTarget | null = null
  approxSphere: Sphere
  lastVisit = -1
  lastRender = -1
  fadeStart = -Infinity
  retryAt = 0
  scarVersion = -1

  constructor(
    readonly z: number,
    readonly x: number,
    readonly y: number,
    readonly parent: Tile | null,
  ) {
    this.bounds = geoTileBounds(z, x, y)
    this.key = `${z}/${x}/${y}`
    this.approxSphere = approximateSphere(this.bounds)
  }

  get ready(): boolean {
    return this.state === 'ready'
  }

  get sphere(): Sphere {
    return this.data?.sphere ?? this.approxSphere
  }
}

function subtreeIdle(t: Tile): boolean {
  return (t.state === 'idle' || t.state === 'failed') && (t.children?.every(subtreeIdle) ?? true)
}

function approximateSphere(b: GeoBounds): Sphere {
  const cLat = (b.north + b.south) / 2
  const cLon = (b.west + b.east) / 2
  const c = geodeticToEcef(cLat, cLon, 0)
  const center = new Vector3(c.x, c.y, c.z)
  let r = 0
  const p = { x: 0, y: 0, z: 0 }
  for (const lat of [b.south, cLat, b.north]) {
    for (const lon of [b.west, cLon, b.east]) {
      for (const h of [-500, 9000]) {
        geodeticToEcef(lat, lon, h, p)
        r = Math.max(r, Math.hypot(p.x - c.x, p.y - c.y, p.z - c.z))
      }
    }
  }
  return new Sphere(center, r * 1.1 + 1000)
}

function makeTexture(image: ImageBitmap, mipmaps: boolean, anisotropy: number): Texture {
  const t = new Texture(image)
  t.flipY = false
  t.colorSpace = NoColorSpace
  t.wrapS = ClampToEdgeWrapping
  t.wrapT = ClampToEdgeWrapping
  t.magFilter = LinearFilter
  t.minFilter = mipmaps ? LinearMipmapLinearFilter : LinearFilter
  t.generateMipmaps = mipmaps
  t.anisotropy = anisotropy
  t.needsUpdate = true
  return t
}

export interface TileStats {
  rendered: number
  ready: number
  loading: number
  pending: number
  maxLevel: number
  errors: number
}

export interface TileQualitySettings {
  threshold: number
  maxTiles: number
}

/** Quadtree of geographic tiles: selection, streaming, LRU cache and per-tile materials. */
export class TileManager {
  readonly group = new Group()
  private readonly roots: Tile[]
  private readonly queue = new RequestQueue(10)
  private readonly baker: MercatorBaker
  private readonly terrainCache = new AsyncLru<Float32Array>(160)
  private readonly bmCache = new AsyncLru<Texture>(48, (t) => t.dispose())
  private readonly nightCache = new AsyncLru<Texture>(48, (t) => t.dispose())
  private readonly frustum = new Frustum()
  private readonly projView = new Matrix4()
  private readonly camPos = new Vector3()
  private readonly camGeo: Geodetic = { lat: 0, lon: 0, height: 0 }
  private readonly anisotropy: number
  private readonly decodeCanvas: OffscreenCanvas | HTMLCanvasElement
  private readonly ready = new Set<Tile>()
  private rendered: Tile[] = []
  private frame = 0
  private thresholdScale = 1
  private k = 1
  private scars: ScarRecord[] = []
  private scarVersion = 0
  private errorCount = 0
  quality: TileQualitySettings = { threshold: 2, maxTiles: 220 }

  constructor(
    private readonly renderer: WebGLRenderer,
    private readonly shared: SharedTileUniforms,
    private readonly onError: (message: string) => void,
  ) {
    this.baker = new MercatorBaker(renderer)
    this.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy())
    this.roots = [new Tile(0, 0, 0, null), new Tile(0, 1, 0, null)]
    this.decodeCanvas =
      typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(256, 256) : Object.assign(document.createElement('canvas'), { width: 256, height: 256 })
    this.group.name = 'globe-tiles'
  }

  /** Resolves when both root tiles are drawable. */
  get rootsReady(): boolean {
    return this.roots.every((t) => t.ready)
  }

  // ---------------------------------------------------------------- selection

  update(camera: PerspectiveCamera, viewportHeight: number, nowS: number): void {
    this.frame++
    camera.updateMatrixWorld()
    this.camPos.setFromMatrixPosition(camera.matrixWorld)
    ecefToGeodetic(this.camPos.x, this.camPos.y, this.camPos.z, this.camGeo)
    this.projView.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    this.frustum.setFromProjectionMatrix(this.projView)
    this.k = viewportHeight / (2 * Math.tan((camera.fov * DEG) / 2))

    const prevRendered = this.rendered
    this.rendered = []
    for (const root of this.roots) {
      if (!root.ready) this.requestLoad(root, -100)
    }
    for (const root of this.roots) this.visit(root)

    // Adaptive threshold keeps the draw count inside the preset budget.
    if (this.rendered.length > this.quality.maxTiles) this.thresholdScale = Math.min(8, this.thresholdScale * 1.08)
    else if (this.rendered.length < this.quality.maxTiles * 0.8) this.thresholdScale = Math.max(1, this.thresholdScale * 0.985)

    for (const t of prevRendered) {
      if (t.lastRender !== this.frame && t.mesh) t.mesh.visible = false
    }
    for (const t of this.rendered) this.prepareRender(t, nowS)

    this.queue.update(this.frame)
    this.finalizeLoaded(3)
    this.evict()
  }

  /** Distance where level-7 tiles refine: Blue Marble fades out inside it (seam-free blend). */
  blendRange(): [number, number] {
    const d = refineDistance(MERCATOR_BAKE_MAX_Z, this.k, this.quality.threshold * this.thresholdScale)
    return [d * 1.6, d * 4]
  }

  private threshold(): number {
    return this.quality.threshold * this.thresholdScale
  }

  private visible(t: Tile): boolean {
    const s = t.sphere
    if (!this.frustum.intersectsSphere(s)) return false
    // Horizon test against the minor-axis sphere (conservative).
    const R = WGS84_B
    const dc = this.camPos.length()
    if (dc <= R) return true
    const horizonCam = Math.sqrt(dc * dc - R * R)
    const outer = Math.max(s.center.length() + s.radius, R)
    const horizonTile = Math.sqrt(outer * outer - R * R)
    return this.camPos.distanceTo(s.center) - s.radius <= horizonCam + horizonTile
  }

  private distanceTo(t: Tile): number {
    const b = t.bounds
    const cLon = (b.west + b.east) / 2
    let dLon = this.camGeo.lon - cLon
    dLon = Math.atan2(Math.sin(dLon), Math.cos(dLon))
    const half = (b.east - b.west) / 2
    const lon = cLon + Math.max(-half, Math.min(half, dLon))
    const lat = Math.max(b.south, Math.min(b.north, this.camGeo.lat))
    const minH = t.data?.minHeight ?? 0
    const maxH = t.data?.maxHeight ?? 0
    const h = Math.max(minH, Math.min(maxH, this.camGeo.height))
    const p = geodeticToEcef(lat, lon, h)
    return Math.hypot(p.x - this.camPos.x, p.y - this.camPos.y, p.z - this.camPos.z)
  }

  private visit(t: Tile): void {
    t.lastVisit = this.frame
    const sse = screenSpaceError(tileError(t.z), this.distanceTo(t), this.k)
    const wantRefine = t.z < MAX_LEVEL && sse > this.threshold()
    if (wantRefine) {
      const children = this.ensureChildren(t)
      const vis = children.filter((c) => this.visible(c))
      let allReady = true
      for (const c of vis) {
        c.lastVisit = this.frame
        if (!c.ready) {
          allReady = false
          this.requestLoad(c, c.z * 4 - Math.log2(Math.max(1, sse)))
        }
      }
      if (allReady && (t.ready || vis.length > 0)) {
        for (const c of vis) this.visit(c)
        return
      }
    }
    if (t.ready) {
      t.lastRender = this.frame
      this.rendered.push(t)
    } else {
      this.requestLoad(t, t.z * 4 - 2)
    }
  }

  private ensureChildren(t: Tile): Tile[] {
    if (!t.children) {
      const z = t.z + 1
      t.children = [
        new Tile(z, t.x * 2, t.y * 2, t),
        new Tile(z, t.x * 2 + 1, t.y * 2, t),
        new Tile(z, t.x * 2, t.y * 2 + 1, t),
        new Tile(z, t.x * 2 + 1, t.y * 2 + 1, t),
      ]
    }
    return t.children
  }

  private prepareRender(t: Tile, nowS: number): void {
    const mesh = t.mesh!
    const u = t.uniforms!
    // Refinement (parent drawn last frame) fades in; coarsening shows at once.
    if (!mesh.visible) {
      const parentWasDrawn = t.parent != null && t.parent.lastRender === this.frame - 1
      t.fadeStart = parentWasDrawn ? nowS : -Infinity
      mesh.visible = true
    }
    u.uMorph.value = Math.min(1, Math.max(0, (nowS - t.fadeStart) / FADE_S))
    if (t.scarVersion !== this.scarVersion) this.applyScars(t)
  }

  // ---------------------------------------------------------------- loading

  private requestLoad(t: Tile, priority: number): void {
    // Loading tiles are re-requested too, so the queue keeps (does not abort) wanted jobs.
    if (t.state === 'loaded' || t.state === 'ready') return
    if (t.state === 'failed' && performance.now() < t.retryAt) return
    this.queue.request(t.key, priority, this.frame, async (signal) => {
      t.state = 'loading'
      try {
        t.result = await this.load(t, signal)
        t.state = 'loaded'
      } catch (e) {
        if (isAbort(e)) {
          t.state = 'idle'
        } else {
          t.state = 'failed'
          t.retryAt = performance.now() + 5000
          this.reportError(`tile ${t.key}: ${(e as Error).message}`)
        }
      }
    })
  }

  private reportError(message: string): void {
    this.errorCount++
    if (this.errorCount <= 20 || this.errorCount % 50 === 0) this.onError(message)
  }

  private async load(t: Tile, signal: AbortSignal): Promise<LoadResult> {
    const b = t.bounds
    const eoxP: Promise<ImageBitmap | null> =
      t.z <= EOX_MAX_LEVEL
        ? fetchEoxBitmap(eoxUrl(t.z, t.x, t.y), signal).catch((e: unknown) => {
            if (isAbort(e)) throw e
            this.reportError(`imagery ${t.key}: ${(e as Error).message}`)
            return null
          })
        : Promise.resolve(null)

    // Terrarium levels 8 to 10 hold positive-height blobs offshore (e.g. 20 to 90 m around the Canaries); from
    // level 11 on the sea is 0 m. Close-up tiles therefore never take terrain below that level.
    const terrainLevel = t.z + 1 >= TERRAIN_CLEAN_SEA_LEVEL ? Math.max(t.z - 2, TERRAIN_CLEAN_SEA_LEVEL) : t.z - 2
    const terrainCover = chooseMercatorLevel(b, t.z, Math.max(0, Math.min(TERRAIN_MAX_LEVEL, terrainLevel)), 4)
    const terrainP = Promise.all(
      Array.from({ length: terrainCover.rowCount }, (_, i) => {
        const row = terrainCover.rowStart + i
        const key = `${terrainCover.m}/${terrainCover.col}/${row}`
        return this.terrainCache
          .get(key, () => this.loadTerrain(terrariumUrl(terrainCover.m, terrainCover.col, row)))
          .catch((e: unknown) => {
            this.reportError(`terrain ${key}: ${(e as Error).message}`)
            return null
          })
      }),
    )

    let bmP: Promise<LoadResult['bm']> = Promise.resolve(null)
    let nightP: Promise<LoadResult['night']> = Promise.resolve(null)
    if (t.z <= MERCATOR_BAKE_MAX_Z) {
      bmP = this.loadMercatorRows(b, t.z, BLUE_MARBLE_MAX_LEVEL, this.bmCache, blueMarbleUrl, 'bm')
      nightP = this.loadMercatorRows(b, t.z, BLACK_MARBLE_MAX_LEVEL, this.nightCache, blackMarbleUrl, 'night')
    }
    const [eox, terrainRows, bm, night] = await Promise.all([eoxP, terrainP, bmP, nightP])
    if (signal.aborted) {
      eox?.close()
      throw new DOMException('aborted', 'AbortError')
    }
    return { eox, terrainCover, terrainRows, bm, night }
  }

  private async loadMercatorRows(
    b: GeoBounds,
    z: number,
    maxLevel: number,
    cache: AsyncLru<Texture>,
    url: (m: number, col: number, row: number) => string,
    name: string,
  ): Promise<{ cover: MercatorCover; rows: Texture[] } | null> {
    const cover = chooseMercatorLevel(b, z, Math.min(z + 1, maxLevel), 4)
    try {
      const rows = await Promise.all(
        Array.from({ length: cover.rowCount }, (_, i) => {
          const row = cover.rowStart + i
          return cache.get(`${cover.m}/${cover.col}/${row}`, async () =>
            makeTexture(await fetchBitmap(url(cover.m, cover.col, row)), false, 1),
          )
        }),
      )
      return { cover, rows }
    } catch (e) {
      this.reportError(`${name} ${z}: ${(e as Error).message}`)
      return null
    }
  }

  private async loadTerrain(url: string): Promise<Float32Array> {
    const bmp = await fetchBitmap(url)
    const ctx = this.decodeCanvas.getContext('2d', { willReadFrequently: true }) as
      | OffscreenCanvasRenderingContext2D
      | CanvasRenderingContext2D
      | null
    if (!ctx) throw new Error('2D canvas unavailable for terrain decoding')
    ctx.clearRect(0, 0, 256, 256)
    ctx.drawImage(bmp, 0, 0)
    bmp.close()
    const img = ctx.getImageData(0, 0, 256, 256, { colorSpace: 'srgb' })
    return decodeTerrarium(img.data, 256 * 256)
  }

  /** Builds meshes and textures for loaded tiles; limited per frame to avoid hitches. */
  private finalizeLoaded(budget: number): void {
    const candidates: Tile[] = []
    const scan = (t: Tile) => {
      if (t.state === 'loaded') candidates.push(t)
      if (t.children) for (const c of t.children) scan(c)
    }
    for (const r of this.roots) scan(r)
    candidates.sort((a, b) => a.z - b.z)
    let done = 0
    for (const t of candidates) {
      if (done >= budget) break
      if (!this.canFinalize(t)) continue
      this.finalize(t)
      done++
    }
  }

  private canFinalize(t: Tile): boolean {
    for (let a = t.parent; a; a = a.parent) {
      if ((a.z === EOX_MAX_LEVEL || a.z === MERCATOR_BAKE_MAX_Z) && !a.ready) return false
    }
    return true
  }

  private finalize(t: Tile): void {
    const r = t.result!
    t.result = null
    const sampler = new MercatorHeightSampler(r.terrainCover, r.terrainRows)
    const anyTerrain = r.terrainRows.some((row) => row != null)
    const p = t.parent
    let sample: (lat: number, lon: number) => number
    if (anyTerrain) sample = (lat, lon) => sampler.sample(lat, lon)
    else if (p?.data) {
      const pb = p.bounds
      const ph = p.data.heights
      sample = (lat, lon) => sampleGrid(ph, (lon - pb.west) / (pb.east - pb.west), (pb.north - lat) / (pb.north - pb.south))
    } else sample = () => 0

    const parentGrid: ParentGrid | null = p?.data
      ? { heights: p.data.heights, bounds: p.bounds, ox: t.x - p.x * 2, oy: t.y - p.y * 2 }
      : null
    const data = buildTileMesh(t.bounds, sample, parentGrid)
    t.data = data

    if (r.eox) t.eoxTex = makeTexture(r.eox, true, this.anisotropy)
    if (r.bm) t.bmTarget = this.baker.bake(t.bounds, r.bm.cover, r.bm.rows)
    if (r.night) t.nightTarget = this.baker.bake(t.bounds, r.night.cover, r.night.rows, true)

    const material = createTileMaterial(this.shared)
    const u = material.uniforms
    u.uTileCenter.value.copy(data.center)
    u.uBounds.value.set(t.bounds.west, t.bounds.south, t.bounds.east, t.bounds.north)

    const eox = this.findSource(t, (a) => a.eoxTex)
    if (eox) {
      u.uEox.value = eox.tex
      u.uEoxST.value.set(...eox.st)
    }
    const peox = p ? this.findSource(p, (a) => a.eoxTex) : null
    if (peox) {
      u.uEoxParent.value = peox.tex
      u.uEoxParentST.value.set(...ancestorUvTransform(t, peox.z))
    } else {
      u.uEoxParent.value = u.uEox.value
      u.uEoxParentST.value.copy(u.uEoxST.value)
    }
    const bm = this.findSource(t, (a) => a.bmTarget?.texture ?? null)
    if (bm) {
      u.uBm.value = bm.tex
      u.uBmST.value.set(...bakedUvTransform([bm.st[0], -bm.st[1], bm.st[2], 1 - bm.st[3]]))
      u.uHasBm.value = 1
    } else {
      u.uBm.value = u.uEox.value
    }
    const night = this.findSource(t, (a) => a.nightTarget?.texture ?? null)
    if (night) {
      u.uNight.value = night.tex
      u.uNightST.value.set(...bakedUvTransform([night.st[0], -night.st[1], night.st[2], 1 - night.st[3]]))
      u.uHasNight.value = 1
    } else {
      u.uNight.value = u.uEox.value
    }

    const mesh = new Mesh(data.geometry, material)
    mesh.position.copy(data.center)
    mesh.frustumCulled = false
    mesh.visible = false
    mesh.matrixAutoUpdate = false
    mesh.updateMatrix()
    mesh.name = `tile ${t.key}`
    t.mesh = mesh
    t.uniforms = u
    t.scarVersion = -1
    this.group.add(mesh)
    t.state = 'ready'
    this.ready.add(t)
  }

  private findSource(t: Tile, get: (a: Tile) => Texture | null): { tex: Texture; st: [number, number, number, number]; z: number } | null {
    for (let a: Tile | null = t; a; a = a.parent) {
      const tex = get(a)
      if (tex) return { tex, st: ancestorUvTransform(t, a.z), z: a.z }
    }
    return null
  }

  // ---------------------------------------------------------------- cache

  private evict(): void {
    const limit = this.quality.maxTiles * 3
    if (this.ready.size <= limit) return
    const victims = [...this.ready]
      .filter((t) => t.z > 1 && this.frame - t.lastVisit > 30 && (t.children?.every(subtreeIdle) ?? true))
      .sort((a, b) => a.lastVisit - b.lastVisit)
    let excess = this.ready.size - limit
    for (const t of victims) {
      if (excess <= 0) break
      this.unload(t)
      excess--
    }
  }

  private unload(t: Tile): void {
    if (t.mesh) {
      this.group.remove(t.mesh)
      t.mesh.geometry.dispose()
      ;(t.mesh.material as Mesh['material'] & { dispose(): void }).dispose()
    }
    t.eoxTex?.dispose()
    t.bmTarget?.dispose()
    t.nightTarget?.dispose()
    t.mesh = null
    t.uniforms = null
    t.data = null
    t.eoxTex = null
    t.bmTarget = null
    t.nightTarget = null
    t.state = 'idle'
    if (t.children?.every(subtreeIdle)) t.children = null
    this.ready.delete(t)
  }

  // ---------------------------------------------------------------- scars & queries

  setScars(scars: ImpactScar[]): void {
    this.scars = scars.slice(-MAX_SCARS).map((scar, i) => {
      const lat = scar.point.latDeg * DEG
      const lon = scar.point.lonDeg * DEG
      const h = this.heightAt(lat, lon)
      const p = geodeticToEcef(lat, lon, h)
      const up = new Vector3(Math.cos(lat) * Math.cos(lon), Math.cos(lat) * Math.sin(lon), Math.sin(lat))
      return { scar, ecef: new Vector3(p.x, p.y, p.z), up, influence: scarInfluenceRadius(scar), seed: (i * 7.31) % 10 }
    })
    this.scarVersion++
  }

  private applyScars(t: Tile): void {
    const u = t.uniforms!
    const s = t.data!.sphere
    let n = 0
    for (const rec of this.scars) {
      if (rec.ecef.distanceTo(s.center) > rec.influence + s.radius) continue
      u.uScarPos.value[n]!.copy(rec.ecef).sub(t.data!.center)
      u.uScarUp.value[n]!.copy(rec.up)
      u.uScarShape.value[n]!.set(rec.scar.craterDiameterM / 2, rec.scar.craterDepthM, rec.scar.rimHeightM, 0)
      u.uScarTint.value[n]!.set(rec.scar.scorchRadiusM, rec.scar.ejectaRadiusM, rec.seed, 0)
      n++
    }
    u.uScarCount.value = n
    t.scarVersion = this.scarVersion
  }

  /** Display height (m) at a point from the deepest loaded tile; 0 before any data. */
  heightAt(lat: number, lon: number): number {
    let t: Tile | undefined = this.roots[lon < 0 ? 0 : 1]
    let best: Tile | null = null
    while (t) {
      if (t.ready && t.data) best = t
      const kids: Tile[] | null = t.children
      if (!kids) break
      const b = t.bounds
      const midLat = (b.north + b.south) / 2
      const midLon = (b.west + b.east) / 2
      t = kids[(lat < midLat ? 2 : 0) + (lon >= midLon ? 1 : 0)]
    }
    if (!best?.data) return 0
    const b = best.bounds
    return sampleGrid(best.data.heights, (lon - b.west) / (b.east - b.west), (b.north - lat) / (b.north - b.south))
  }

  stats(): TileStats {
    let maxLevel = 0
    for (const t of this.rendered) maxLevel = Math.max(maxLevel, t.z)
    return {
      rendered: this.rendered.length,
      ready: this.ready.size,
      loading: this.queue.activeCount,
      pending: this.queue.pendingCount,
      maxLevel,
      errors: this.errorCount,
    }
  }

  dispose(): void {
    this.queue.clear()
    for (const t of [...this.ready]) this.unload(t)
    this.bmCache.clear()
    this.nightCache.clear()
    this.terrainCache.clear()
    this.baker.dispose()
  }
}
