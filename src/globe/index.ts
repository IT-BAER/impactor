import {
  getECIToECEFRotationMatrix,
  getAltitudeCorrectionOffset,
  getMoonDirectionECEF,
  getSunDirectionECEF,
  AtmosphereParameters,
} from '@takram/three-atmosphere'
import { Ellipsoid } from '@takram/three-geospatial'
import { DataTexture, FloatType, Group, Matrix4, NearestFilter, PerspectiveCamera, RGFormat, Scene, Vector3, WebGLRenderer } from 'three'
import type { GeoPoint, GlobeApi, ImpactScar, OceanOverlay, QualityPreset } from '../contracts'
import { AtmosphereRig, type AtmosphereQuality } from './atmosphere'
import { cloudFades } from './cloudFade'
import type { ExposureReadout } from './exposure'
import { createCloudShell, setCloudShellScars } from './cloudShell'
import { createVeilShell } from './veilShell'
import { GlobeControls, setLookAt } from './controls'
import { DEG, ecefToGeodetic, enuBasis, geodeticToEcef } from './ellipsoid'
import { pickSurface, screenRay } from './picking'
import { MAX_SCARS } from './scar'
import { packFloodAtlas, type FloodSurfaceOverlay } from './oceanFilter'
import { createSharedTileUniforms } from './tileMaterial'
import { TileManager, type TileQualitySettings, type TileStats } from './tileManager'

export { globeAttributions } from './sources'

export interface GlobeOptions {
  quality?: QualityPreset
  epochMs?: number
}

interface PresetSettings {
  pixelRatioCap: number
  tiles: TileQualitySettings
  atmosphere: AtmosphereQuality
}

/** Quality presets; the Medium column is the 60 fps target on the integrated GPU. */
export const QUALITY_PRESETS: Record<QualityPreset, PresetSettings> = {
  low: {
    pixelRatioCap: 0.75,
    tiles: { threshold: 3, maxTiles: 140 },
    atmosphere: { clouds: null, cloudsResolutionScale: 1, cloudsTemporalUpscale: true, multisampling: 0, smaa: true },
  },
  medium: {
    pixelRatioCap: 1,
    tiles: { threshold: 2, maxTiles: 220 },
    atmosphere: { clouds: null, cloudsResolutionScale: 1, cloudsTemporalUpscale: true, multisampling: 0, smaa: true },
  },
  high: {
    pixelRatioCap: 1.5,
    tiles: { threshold: 1.5, maxTiles: 320 },
    atmosphere: { clouds: 'medium', cloudsResolutionScale: 0.5, cloudsTemporalUpscale: false, multisampling: 4, smaa: false },
  },
  ultra: {
    pixelRatioCap: 2,
    tiles: { threshold: 1, maxTiles: 450 },
    atmosphere: { clouds: 'high', cloudsResolutionScale: 0.75, cloudsTemporalUpscale: false, multisampling: 4, smaa: false },
  },
}

export interface GlobeDebugStats extends TileStats {
  drawCalls: number
  triangles: number
  quality: QualityPreset
  altitudeM: number
  epochMs: number
}

/** GlobeApi plus diagnostics used by the harness. */
export interface GlobeInstance extends GlobeApi {
  stats(): GlobeDebugStats
  /** Private exposure knobs: compensation in EV and auto exposure on/off. */
  setExposure(options: { compensationEv?: number; auto?: boolean }): void
  /** Diagnostic GPU readback of the adapted exposure; stalls, never call per frame. */
  readExposure(): ExposureReadout
}

export async function createGlobe(container: HTMLElement, options: GlobeOptions = {}): Promise<GlobeInstance> {
  const renderer = new WebGLRenderer({
    antialias: false,
    logarithmicDepthBuffer: true,
    powerPreference: 'high-performance',
    stencil: false,
    depth: false,
    alpha: false,
  })
  if (!renderer.capabilities.isWebGL2) throw new Error('WebGL 2 is required')
  renderer.setClearColor(0x000000, 1)
  renderer.info.autoReset = false
  const canvas = renderer.domElement
  canvas.style.display = 'block'
  canvas.style.width = '100%'
  canvas.style.height = '100%'
  container.appendChild(canvas)

  const reportError = (message: string) => {
    console.warn(`[globe] ${message}`)
    container.dispatchEvent(new CustomEvent('globe-error', { detail: message }))
  }
  canvas.addEventListener('webglcontextlost', () => reportError('WebGL context lost'))

  const scene = new Scene()
  const camera = new PerspectiveCamera(45, 1, 1, 1e9)
  const shared = createSharedTileUniforms()
  let floodAtlas: DataTexture | null = null
  const tiles = new TileManager(renderer, shared, reportError)
  scene.add(tiles.group)
  const effectsRoot = new Group()
  effectsRoot.name = 'effectsRoot'
  scene.add(effectsRoot)

  const cloudShell = createCloudShell(shared)
  scene.add(cloudShell)
  const veilShell = createVeilShell(shared, cloudShell.material.uniforms.uDetail!.value)
  scene.add(veilShell)

  const atmosphere = new AtmosphereRig(renderer, scene, camera, shared, reportError, cloudShell.material.uniforms.uCloudMap!)
  const heightAt = (lat: number, lon: number) => tiles.heightAt(lat, lon)
  const controls = new GlobeControls(camera, canvas, heightAt)
  setLookAt(camera, { target: new Vector3(...xyz(geodeticToEcef(30 * DEG, 15 * DEG, 0))), heading: 0, pitch: -Math.PI / 2, range: 1.8e7 })

  let quality: QualityPreset = options.quality ?? 'medium'
  let epochMs = options.epochMs ?? Date.now()
  const sun = new Vector3(1, 0, 0)
  const moon = new Vector3(0, 1, 0)
  const eciToEcef = new Matrix4()
  const focus = new Vector3()
  const callbacks = new Set<(dtS: number) => void>()
  let scars: { id: string; scar: ImpactScar }[] = []
  let scarSeq = 0
  let disposed = false
  let raf = 0
  // Counters of the last completed frame; onFrame callbacks run before this frame renders.
  let lastCalls = 0
  let lastTriangles = 0

  const resize = () => {
    const w = Math.max(1, container.clientWidth)
    const h = Math.max(1, container.clientHeight)
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, QUALITY_PRESETS[quality].pixelRatioCap))
    renderer.setSize(w, h, false)
    atmosphere.setSize(w, h)
    camera.aspect = w / h
    camera.updateProjectionMatrix()
  }
  const observer = new ResizeObserver(resize)
  observer.observe(container)

  const applyQuality = (preset: QualityPreset) => {
    quality = preset
    const s = QUALITY_PRESETS[preset]
    tiles.quality = { ...s.tiles }
    atmosphere.setQuality(s.atmosphere)
    resize()
  }

  const setDate = (ms: number) => {
    epochMs = ms
    getSunDirectionECEF(ms, sun)
    getMoonDirectionECEF(ms, moon)
    getECIToECEFRotationMatrix(ms, eciToEcef)
    shared.sunDirection.value.copy(sun)
  }

  await atmosphere.init()
  applyQuality(quality)
  setDate(epochMs)

  const renderFrame = (dtS: number, runCallbacks: boolean) => {
    renderer.info.reset()
    controls.update(Math.min(dtS, 0.1))
    if (runCallbacks) for (const cb of callbacks) cb(dtS)
    camera.updateMatrixWorld()
    tiles.update(camera, canvas.height, performance.now() / 1000)
    const [b0, b1] = tiles.blendRange()
    shared.uBlendRange.value.set(b0, b1)
    getAltitudeCorrectionOffset(camera.position, AtmosphereParameters.DEFAULT.bottomRadius, Ellipsoid.WGS84, shared.altitudeCorrection.value)
    const altitudeM = ecefToGeodetic(camera.position.x, camera.position.y, camera.position.z).height
    const fades = cloudFades(altitudeM, atmosphere.hasVolumetricClouds, atmosphere.volumetricCloudsActive)
    atmosphere.setVolumetricFade(fades.volumetric, fades.volumetricActive)
    cloudShell.material.uniforms.uOpacity!.value = fades.shell
    cloudShell.material.uniforms.uTime!.value += dtS
    // Wrapped so the float keeps sub-frame resolution.
    shared.uGlowTime.value = (shared.uGlowTime.value + dtS) % 4096
    cloudShell.visible = fades.shell > 0.001
    shared.uShellOpacity.value = cloudShell.visible ? fades.shell : 0
    if (!cloudShell.visible && fades.volumetricActive) cloudShell.bakeStep(renderer)
    const rect = canvas.getBoundingClientRect()
    const { origin, dir } = screenRay(camera, canvas, rect.left + canvas.clientWidth / 2, rect.top + canvas.clientHeight / 2)
    const hit = pickSurface(origin, dir, heightAt, 1)
    focus.copy(hit ? hit.point : camera.position.clone().setLength(6.37e6))
    atmosphere.update(sun, moon, eciToEcef, focus)
    atmosphere.render(dtS)
    lastCalls = renderer.info.render.calls
    lastTriangles = renderer.info.render.triangles
  }

  let last = performance.now()
  const frame = (now: number) => {
    if (disposed) return
    raf = requestAnimationFrame(frame)
    const dtS = Math.max(0, (now - last) / 1000)
    last = now
    try {
      renderFrame(dtS, true)
    } catch (e) {
      reportError(`frame: ${(e as Error).message}`)
    }
  }
  raf = requestAnimationFrame(frame)

  const api: GlobeInstance = {
    renderer,
    camera,
    effectsRoot,
    canvas,
    setDate,
    setQuality: applyQuality,
    pickGeo(clientX, clientY) {
      const { origin, dir } = screenRay(camera, canvas, clientX, clientY)
      const hit = pickSurface(origin, dir, heightAt)
      return hit ? { latDeg: hit.geo.lat / DEG, lonDeg: hit.geo.lon / DEG } : null
    },
    geoToWorld(point, heightM, target = new Vector3()) {
      return target.set(...xyz(geodeticToEcef(point.latDeg * DEG, point.lonDeg * DEG, heightM)))
    },
    enuFrame(point, target = new Matrix4()) {
      const lat = point.latDeg * DEG
      const lon = point.lonDeg * DEG
      const { east, north, up } = enuBasis(lat, lon)
      const p = geodeticToEcef(lat, lon, heightAt(lat, lon))
      return target.set(
        east.x, north.x, up.x, p.x,
        east.y, north.y, up.y, p.y,
        east.z, north.z, up.z, p.z,
        0, 0, 0, 1,
      )
    },
    sunDirection(target = new Vector3()) {
      return target.copy(sun)
    },
    flyTo(point: GeoPoint, rangeM: number, durationS: number, view) {
      return controls.flyTo(point.latDeg, point.lonDeg, rangeM, durationS, view)
    },
    setUserControl(enabled) {
      controls.setEnabled(enabled)
    },
    onFrame(callback) {
      callbacks.add(callback)
      return () => callbacks.delete(callback)
    },
    addScar(scar) {
      const id = `scar-${++scarSeq}`
      scars.push({ id, scar })
      if (scars.length > MAX_SCARS) scars = scars.slice(-MAX_SCARS)
      tiles.setScars(scars.map((s) => s.scar))
      setCloudShellScars(cloudShell, scars.map((s) => s.scar))
      return id
    },
    clearScars() {
      scars = []
      tiles.setScars([])
      setCloudShellScars(cloudShell, [])
    },
    setImpactGlow(glow) {
      shared.uGlowOn.value = glow ? 1 : 0
      veilShell.visible = glow !== null && (glow.veil.tau + glow.fire.smokeTau > 0.003 || glow.vapor.frontM * glow.vapor.opacity > 0)
      if (!glow) {
        shared.uBody.value.w = 0
        return
      }
      shared.uGlowPos.value.copy(glow.center)
      shared.uGlowLightPos.value.copy(glow.light.position)
      shared.uGlowLight.value.set(...glow.light.intensity, glow.light.radiusM * glow.light.radiusM)
      shared.uGlowFire.value.set(glow.fire.innerRadiusM, glow.fire.radiusM, glow.fire.strength, glow.fire.charred)
      shared.uGlowFlame.value.set(...glow.fire.radiance)
      shared.uGlowMeltRadius.value = glow.melt.radiusM
      shared.uGlowPlate.value.set(...glow.melt.plate)
      shared.uGlowCrack.value.set(...glow.melt.crack)
      shared.uVeil.value.set(glow.veil.radiusM, glow.veil.tau, glow.fire.smokeTau)
      shared.uBody.value.set(glow.body.position.x, glow.body.position.y, glow.body.position.z, glow.body.radiusM)
      shared.uVeilGlow.value.set(...glow.veil.radiance)
      shared.uVapor.value = glow.vapor.frontM
      shared.uVaporTemp.value = glow.vapor.temperatureK
      shared.uVaporOpacity.value = glow.vapor.opacity
      shared.uVaporGlow.value.set(...glow.vapor.radiance)
    },
    captureFrame() {
      // Without preserveDrawingBuffer the canvas is only readable in the task that rendered it.
      renderFrame(0, false)
      return new Promise<Blob>((resolve, reject) =>
        canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('captureFrame: canvas.toBlob returned null'))), 'image/png'),
      )
    },
    setOceanOverlay(overlay: OceanOverlay | null) {
      if (!overlay) {
        shared.uOceanMode.value = 0
        shared.uOceanEta.value = null
        shared.uOceanMax.value = null
        return
      }
      const { westDeg, southDeg, eastDeg, northDeg } = overlay.bounds
      shared.uOceanBounds.value.set(westDeg, southDeg, eastDeg, northDeg)
      shared.uOceanEta.value = overlay.etaTexture
      shared.uOceanMax.value = overlay.maxEtaTexture
      // Solver packing: eta in r of etaTexture, running max in g of maxEtaTexture.
      shared.uOceanMode.value = overlay.mode === 'max' ? 2 : 1
    },
    // Overlays may carry surfaceM (max water surface per cell); the shader then follows the fine terrain.
    setFloodOverlays(overlays: readonly FloodSurfaceOverlay[]) {
      floodAtlas?.dispose()
      floodAtlas = null
      shared.uFloodCount.value = 0
      shared.uFloodAtlas.value = null
      if (!overlays.length) return
      const atlas = packFloodAtlas(overlays)
      // Sampled with texelFetch (masked B-spline in the shader), so no float filtering is needed.
      floodAtlas = new DataTexture(atlas.data, atlas.width, atlas.height, RGFormat, FloatType)
      floodAtlas.minFilter = NearestFilter
      floodAtlas.magFilter = NearestFilter
      floodAtlas.needsUpdate = true
      overlays.forEach(({ depth: d }, k) => {
        shared.uFloodBounds.value[k]!.set(d.westDeg, d.southDeg, d.eastDeg, d.northDeg)
        shared.uFloodSlot.value[k]!.set(...atlas.slots[k]!)
        shared.uFloodSurface.value[k] = atlas.surface[k] ? 1 : 0
      })
      shared.uFloodAtlas.value = floodAtlas
      shared.uFloodCount.value = overlays.length
    },
    dispose() {
      disposed = true
      floodAtlas?.dispose()
      cancelAnimationFrame(raf)
      observer.disconnect()
      controls.dispose()
      tiles.dispose()
      atmosphere.dispose()
      veilShell.geometry.dispose()
      veilShell.material.dispose()
      cloudShell.geometry.dispose()
      cloudShell.material.dispose()
      renderer.dispose()
      canvas.remove()
    },
    setExposure({ compensationEv, auto }) {
      if (compensationEv !== undefined) atmosphere.exposureCompensation = compensationEv
      if (auto !== undefined) atmosphere.autoExposureEnabled = auto
    },
    readExposure: () => atmosphere.readExposure(),
    stats() {
      const g = ecefToGeodetic(camera.position.x, camera.position.y, camera.position.z)
      return { ...tiles.stats(), drawCalls: lastCalls, triangles: lastTriangles, quality, altitudeM: g.height, epochMs }
    },
  }
  return api
}

function xyz(p: { x: number; y: number; z: number }): [number, number, number] {
  return [p.x, p.y, p.z]
}
