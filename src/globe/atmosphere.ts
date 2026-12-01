import {
  Effect,
  EffectComposer,
  EffectPass,
  Pass,
  RenderPass,
  SMAAEffect,
  SMAAPreset,
  ToneMappingEffect,
  ToneMappingMode,
} from 'postprocessing'
import {
  Color,
  Data3DTexture,
  HalfFloatType,
  LinearFilter,
  LinearMipMapLinearFilter,
  Matrix4,
  Mesh,
  NearestFilter,
  NoColorSpace,
  PlaneGeometry,
  Points,
  RedFormat,
  RepeatWrapping,
  TextureLoader,
  UnsignedByteType,
  Vector3,
  type PerspectiveCamera,
  type Scene,
  type WebGLProgramParametersWithUniforms,
  type WebGLRenderer,
} from 'three'
import {
  AerialPerspectiveEffect,
  PrecomputedTexturesGenerator,
  PrecomputedTexturesLoader,
  SkyLightProbe,
  SkyMaterial,
  StarsGeometry,
  StarsMaterial,
  SunDirectionalLight,
  type PrecomputedTextures,
} from '@takram/three-atmosphere'
import {
  CLOUD_SHAPE_DETAIL_TEXTURE_SIZE,
  CLOUD_SHAPE_TEXTURE_SIZE,
  CloudsEffect,
  type CloudsEffectChangeEvent,
  type CloudsQualityPreset,
} from '@takram/three-clouds'
import { DataTextureLoader, parseUint8Array, STBN_TEXTURE_DEPTH, STBN_TEXTURE_HEIGHT, STBN_TEXTURE_WIDTH } from '@takram/three-geospatial'
import { AutoExposurePass, ExposureEffect, type ExposureReadout } from './exposure'
import type { ExposureParams } from './exposureMath'
import { veilGlsl, type SharedTileUniforms } from './tileMaterial'

const ASSETS = `${import.meta.env.BASE_URL}globe/`

/** White-noise stand-in for the STBN texture (the original asset is not redistributable here). */
function createNoise3D(): Data3DTexture {
  const n = STBN_TEXTURE_WIDTH * STBN_TEXTURE_HEIGHT * STBN_TEXTURE_DEPTH
  const data = new Uint8Array(n)
  let s = 0x9e3779b9
  for (let i = 0; i < n; i++) {
    s ^= s << 13
    s ^= s >>> 17
    s ^= s << 5
    data[i] = s & 0xff
  }
  const t = new Data3DTexture(data, STBN_TEXTURE_WIDTH, STBN_TEXTURE_HEIGHT, STBN_TEXTURE_DEPTH)
  t.format = RedFormat
  t.type = UnsignedByteType
  t.minFilter = NearestFilter
  t.magFilter = NearestFilter
  t.wrapS = t.wrapT = t.wrapR = RepeatWrapping
  t.needsUpdate = true
  return t
}

/**
 * Takram reconstructs view Z from log depth via a perspective depth, which is 1 - near/z in float32:
 * from orbit only a few ulps remain, so distance snaps in steps of ~15 % and points land in mid-air
 * (concentric dark rings in the inscatter). Decode view Z straight from the log depth instead.
 */
function patchLogDepthViewZ(effect: Effect, onError: (message: string) => void): void {
  const src = effect.getFragmentShader()
  const a = 'depth = reverseLogDepth(depth, cameraNear, cameraFar);'
  const b = 'getViewZ(depth),'
  if (!src.includes(a) || !src.includes(b)) {
    onError('aerial perspective: log depth patch did not apply (shader changed)')
    return
  }
  const patched = src
    .replace(
      a,
      `#if defined(USE_LOGDEPTHBUF) || defined(USE_LOGARITHMIC_DEPTH_BUFFER)
  float logViewZ = 1.0 - exp2(depth * log2(cameraFar + 1.0));
  #else
  float logViewZ = getViewZ(depth);
  #endif
  ${a}`,
    )
    .replace(b, 'logViewZ,')
  ;(effect as unknown as { setFragmentShader(s: string): void }).setFragmentShader(patched)
}

/** Dust and smoke of the impact veil shade the air under it: the inscatter up to a surface drops like the sunlight. */
function patchVeilInscatter(effect: Effect, shared: SharedTileUniforms, onError: (message: string) => void): void {
  const src = effect.getFragmentShader()
  const a = 'uniform sampler2D normalBuffer;'
  const b = `  #ifdef INSCATTER
  radiance = radiance + inscatter;`
  if (!src.includes(a) || !src.includes(b)) {
    onError('aerial perspective: veil patch did not apply (shader changed)')
    return
  }
  const patched = src
    .replace(
      a,
      `${a}
uniform float uGlowOn;
uniform vec3 uGlowPos;
uniform vec4 uGlowFire;
${veilGlsl}`,
    )
    .replace(
      b,
      `  if (uGlowOn > 0.5 && uVeil.y + uVeil.z > 0.0) {
    vec3 veilUp = normalize(positionECEF);
    float veilArcM = veilArc(veilUp);
    float vDirect;
    vec3 vSunDiffuse;
    vec3 vSky;
    veilBelow(veilDust(veilArcM), veilSmoke(veilArcM), dot(veilUp, sunDirection), vDirect, vSunDiffuse, vSky);
    inscatter *= vDirect + vSunDiffuse;
  }
${b}`,
    )
  ;(effect as unknown as { setFragmentShader(s: string): void }).setFragmentShader(patched)
  for (const k of ['uGlowOn', 'uGlowPos', 'uGlowFire', 'uVeil', 'uVeilGlow'] as const) effect.uniforms.set(k, shared[k])
}

export interface AtmosphereQuality {
  clouds: CloudsQualityPreset | null
  cloudsResolutionScale: number
  multisampling: number
  smaa: boolean
}

/** Sky, stars, effect lights, aerial perspective, clouds and tone mapping in one composer. */
export class AtmosphereRig {
  readonly composer: EffectComposer
  readonly sky: Mesh<PlaneGeometry, SkyMaterial>
  readonly sunLight: SunDirectionalLight
  readonly skyLight: SkyLightProbe
  readonly aerial: AerialPerspectiveEffect
  private stars: Points<StarsGeometry, StarsMaterial> | null = null
  private clouds: CloudsEffect | null = null
  private cloudBaseDensity: number[] = []
  private volumetricActive = true
  private readonly generator: PrecomputedTexturesGenerator
  private textures: PrecomputedTextures | null = null
  /** Radiance is in Takram's relative-luminance units; 10 was the fixed exposure before auto exposure. */
  private readonly exposure = new ExposureEffect(10)
  private readonly autoExposure = new AutoExposurePass(this.exposure)
  private readonly toneMapping = new ToneMappingEffect({ mode: ToneMappingMode.AGX })
  private readonly smaa = new SMAAEffect({ preset: SMAAPreset.MEDIUM })
  private passes: EffectPass[] = []
  private quality: AtmosphereQuality = { clouds: null, cloudsResolutionScale: 1, multisampling: 0, smaa: true }
  private readonly onCloudsChange = (event: CloudsEffectChangeEvent): void => {
    const c = this.clouds
    if (!c) return
    if (event.property === 'atmosphereOverlay') this.aerial.overlay = c.atmosphereOverlay
    if (event.property === 'atmosphereShadow') this.aerial.shadow = c.atmosphereShadow
    if (event.property === 'atmosphereShadowLength') this.aerial.shadowLength = c.atmosphereShadowLength
  }

  constructor(
    private readonly renderer: WebGLRenderer,
    private readonly scene: Scene,
    private readonly camera: PerspectiveCamera,
    private readonly shared: SharedTileUniforms,
    private readonly onError: (message: string) => void,
  ) {
    this.generator = new PrecomputedTexturesGenerator(renderer)

    const skyMaterial = new SkyMaterial({ groundAlbedo: new Color(0.06, 0.08, 0.11) })
    this.sky = new Mesh(new PlaneGeometry(2, 2), skyMaterial)
    this.sky.frustumCulled = false
    this.sky.renderOrder = 1000
    scene.add(this.sky)

    this.sunLight = new SunDirectionalLight({ distance: 1e5 })
    this.skyLight = new SkyLightProbe()
    scene.add(this.sunLight, this.sunLight.target, this.skyLight)

    this.aerial = new AerialPerspectiveEffect(camera, {
      sunLight: false,
      skyLight: false,
      sky: false,
      transmittance: true,
      inscatter: true,
      correctGeometricError: false,
    })
    patchLogDepthViewZ(this.aerial, onError)
    patchVeilInscatter(this.aerial, shared, onError)

    this.composer = new EffectComposer(renderer, { frameBufferType: HalfFloatType, multisampling: 0 })
    this.composer.addPass(new RenderPass(scene, camera))
  }

  /**
   * Loads the scattering LUTs that takram ships for the default parameters (generating them blocked the page
   * for about 4 s); generates them on the GPU if the download fails. Then loads the star catalogue.
   */
  async init(): Promise<void> {
    let textures: PrecomputedTextures
    try {
      textures = await new PrecomputedTexturesLoader({ format: 'exr' }).setType(this.renderer).loadAsync(`${ASSETS}atmosphere/`)
    } catch (e) {
      this.onError(`atmosphere tables: ${(e as Error).message ?? String(e)}; computing them instead`)
      textures = await this.generator.update()
    }
    this.textures = textures
    Object.assign(this.sky.material, textures)
    Object.assign(this.aerial, textures)
    this.sunLight.transmittanceTexture = textures.transmittanceTexture
    this.skyLight.irradianceTexture = textures.irradianceTexture
    const s = this.shared
    s.transmittance_texture.value = textures.transmittanceTexture
    s.irradiance_texture.value = textures.irradianceTexture
    s.scattering_texture.value = textures.scatteringTexture
    s.higher_order_scattering_texture.value = textures.higherOrderScatteringTexture ?? null
    if (this.clouds) this.assignCloudTextures(this.clouds)
    this.rebuildPasses()
    void this.loadStars()
  }

  private async loadStars(): Promise<void> {
    try {
      const res = await fetch(`${ASSETS}stars.bin`)
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const material = new StarsMaterial({ ...this.textures!, pointSize: 1.1, intensity: 1.4 })
      material.depthWrite = false
      const base = material.onBeforeCompile.bind(material)
      // Pin stars to the far plane so any surface depth occludes them.
      material.onBeforeCompile = (p: WebGLProgramParametersWithUniforms, r: WebGLRenderer) => {
        base(p, r)
        p.vertexShader = p.vertexShader.replace('gl_PointSize = pointSize;', 'gl_PointSize = pointSize;\n  gl_Position.z = gl_Position.w;')
      }
      material.customProgramCacheKey = () => 'globe-stars-far'
      const stars = new Points(new StarsGeometry(await res.arrayBuffer()), material)
      stars.frustumCulled = false
      stars.renderOrder = 1001
      this.stars = stars
      this.scene.add(stars)
    } catch (e) {
      this.onError(`stars: ${(e as Error).message}`)
    }
  }

  private createClouds(): CloudsEffect {
    const clouds = new CloudsEffect(this.camera)
    clouds.coverage = 0.36
    this.cloudBaseDensity = clouds.cloudLayers.map((l) => l.densityScale)
    const loader = new TextureLoader()
    loader.load(
      `${ASSETS}clouds/local_weather.png`,
      (t) => {
        t.minFilter = LinearMipMapLinearFilter
        t.magFilter = LinearFilter
        t.wrapS = t.wrapT = RepeatWrapping
        t.colorSpace = NoColorSpace
        t.needsUpdate = true
        clouds.localWeatherTexture = t
      },
      undefined,
      () => this.onError('clouds: local_weather.png failed'),
    )
    loader.load(
      `${ASSETS}clouds/turbulence.png`,
      (t) => {
        t.minFilter = LinearMipMapLinearFilter
        t.magFilter = LinearFilter
        t.wrapS = t.wrapT = RepeatWrapping
        t.colorSpace = NoColorSpace
        t.needsUpdate = true
        clouds.turbulenceTexture = t
      },
      undefined,
      () => this.onError('clouds: turbulence.png failed'),
    )
    const load3d = (file: string, size: number, assign: (t: Data3DTexture) => void) =>
      new DataTextureLoader(Data3DTexture, parseUint8Array, {
        width: size,
        height: size,
        depth: size,
        format: RedFormat,
        minFilter: LinearFilter,
        magFilter: LinearFilter,
        wrapS: RepeatWrapping,
        wrapT: RepeatWrapping,
        wrapR: RepeatWrapping,
        colorSpace: NoColorSpace,
      }).load(`${ASSETS}clouds/${file}`, assign, undefined, () => this.onError(`clouds: ${file} failed`))
    load3d('shape.bin', CLOUD_SHAPE_TEXTURE_SIZE, (t) => (clouds.shapeTexture = t))
    load3d('shape_detail.bin', CLOUD_SHAPE_DETAIL_TEXTURE_SIZE, (t) => (clouds.shapeDetailTexture = t))
    clouds.stbnTexture = createNoise3D()
    clouds.events.addEventListener('change', this.onCloudsChange)
    this.assignCloudTextures(clouds)
    return clouds
  }

  private assignCloudTextures(clouds: CloudsEffect): void {
    const t = this.textures
    if (!t) return
    clouds.irradianceTexture = t.irradianceTexture
    clouds.scatteringTexture = t.scatteringTexture
    clouds.transmittanceTexture = t.transmittanceTexture
    clouds.higherOrderScatteringTexture = t.higherOrderScatteringTexture ?? null
  }

  setQuality(q: AtmosphereQuality): void {
    this.quality = q
    if (q.clouds && !this.clouds) this.clouds = this.createClouds()
    if (this.clouds && q.clouds) {
      this.clouds.qualityPreset = q.clouds
      this.clouds.resolutionScale = q.cloudsResolutionScale
    }
    this.composer.multisampling = q.multisampling
    this.rebuildPasses()
  }

  private rebuildPasses(): void {
    this.composer.removePass(this.autoExposure)
    for (const p of this.passes) {
      this.composer.removePass(p)
      // EffectPass.dispose() would also dispose the effects, which are reused across rebuilds.
      const internal = p as unknown as { effects: Effect[]; listener: Parameters<Effect['removeEventListener']>[1] }
      for (const e of internal.effects) e.removeEventListener('change', internal.listener)
      Pass.prototype.dispose.call(p)
    }
    const useClouds = this.quality.clouds != null && this.clouds != null && this.volumetricActive
    if (useClouds) {
      this.aerial.overlay = this.clouds!.atmosphereOverlay
      this.aerial.shadow = this.clouds!.atmosphereShadow
      this.aerial.shadowLength = this.clouds!.atmosphereShadowLength
    } else {
      this.aerial.overlay = null
      this.aerial.shadow = null
      this.aerial.shadowLength = null
    }
    const atmospherePass = useClouds
      ? new EffectPass(this.camera, this.clouds!, this.aerial)
      : new EffectPass(this.camera, this.aerial)
    const tonePass = new EffectPass(this.camera, this.exposure, this.toneMapping)
    tonePass.dithering = true
    this.passes = [atmospherePass, tonePass]
    if (this.quality.smaa) this.passes.push(new EffectPass(this.camera, this.smaa))
    this.composer.addPass(atmospherePass)
    // Meters the HDR result of the atmosphere pass (clouds included) before exposure and tone mapping.
    this.composer.addPass(this.autoExposure)
    for (const p of this.passes.slice(1)) this.composer.addPass(p)
  }

  /** Exposure compensation in EV on top of the auto (or fixed) exposure. */
  get exposureCompensation(): number {
    return this.exposure.compensationEv
  }

  set exposureCompensation(ev: number) {
    this.exposure.compensationEv = ev
  }

  get autoExposureEnabled(): boolean {
    return this.exposure.autoExposure
  }

  set autoExposureEnabled(on: boolean) {
    this.exposure.autoExposure = on
  }

  get exposureParams(): ExposureParams {
    return this.autoExposure.params
  }

  /** Diagnostic GPU readback; stalls the pipeline, so never per frame. */
  readExposure(): ExposureReadout {
    return this.autoExposure.read(this.renderer)
  }

  get hasVolumetricClouds(): boolean {
    return this.quality.clouds != null
  }

  get volumetricCloudsActive(): boolean {
    return this.volumetricActive
  }

  /** Scales the volumetric layer density and drops the clouds pass while it is inactive. */
  setVolumetricFade(density: number, active: boolean): void {
    if (active !== this.volumetricActive) {
      this.volumetricActive = active
      this.rebuildPasses()
    }
    const c = this.clouds
    if (!c) return
    c.cloudLayers.forEach((layer, i) => (layer.densityScale = (this.cloudBaseDensity[i] ?? 0) * density))
  }

  /** Per-frame state: sun/moon directions, star orientation and the point lights focus on. */
  update(sun: Vector3, moon: Vector3, eciToEcef: Matrix4, focus: Vector3): void {
    const sky = this.sky.material
    sky.sunDirection.copy(sun)
    sky.moonDirection.copy(moon)
    this.aerial.sunDirection.copy(sun)
    if (this.clouds) this.clouds.sunDirection.copy(sun)
    if (this.stars) {
      this.stars.material.sunDirection.copy(sun)
      this.stars.setRotationFromMatrix(eciToEcef)
    }
    if (this.textures) {
      this.sunLight.sunDirection.copy(sun)
      this.sunLight.target.position.copy(focus)
      this.sunLight.update()
      this.skyLight.sunDirection.copy(sun)
      this.skyLight.position.copy(focus)
      this.skyLight.update()
    }
  }

  setSize(width: number, height: number): void {
    this.composer.setSize(width, height, false)
  }

  render(dt: number): void {
    this.composer.render(dt)
  }

  dispose(): void {
    this.clouds?.events.removeEventListener('change', this.onCloudsChange)
    this.clouds?.dispose()
    this.smaa.dispose()
    this.composer.dispose()
    this.generator.dispose()
    this.sky.geometry.dispose()
    this.sky.material.dispose()
    this.stars?.geometry.dispose()
    this.stars?.material.dispose()
  }
}
