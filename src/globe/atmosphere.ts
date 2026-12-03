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
  NoBlending,
  NoColorSpace,
  PlaneGeometry,
  Points,
  RedFormat,
  RepeatWrapping,
  RGBAFormat,
  ShaderChunk,
  ShaderMaterial,
  TextureLoader,
  Uniform,
  UnsignedByteType,
  Vector3,
  WebGLRenderTarget,
  type CubeTexture,
  type IUniform,
  type PerspectiveCamera,
  type Scene,
  type Texture,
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
import { cloudDiffuseGlsl, veilGlsl, type SharedTileUniforms } from './tileMaterial'

const ASSETS = `${import.meta.env.BASE_URL}globe/`

// Triangular dither of +-1 step of the 8-bit output from interleaved gradient noise (Jimenez 2014). three's
// default (+-0.5 step, sine hash) leaves the 8-bit steps of the sun glint on the ocean visible as rings.
// The second sample swaps x and y: a shifted copy of the same linear pattern would give a near-constant difference.
// The final composer pass is the only material with dithering on.
ShaderChunk.dithering_pars_fragment = /* glsl */ `
#ifdef DITHERING
float ditherIgn(highp vec2 p) {
  highp float f = fract(dot(p, vec2(0.06711056, 0.00583715)));
  return fract(52.9829189 * f);
}
vec3 dithering(vec3 color) {
  return color + (ditherIgn(gl_FragCoord.xy) - ditherIgn(gl_FragCoord.yx + vec2(13.0, 7.0))) / 255.0;
}
#endif
`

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

/**
 * Takram's coverage comes from a tiled weather texture that knows nothing of the baked map the cloud shell draws,
 * so the volumetric clouds also covered clear land. Scale it per point by the map: the low layers (r, g) by the
 * low cloud cover, the high layer (b) by the cirrus cover. Until the map exists the takram weather applies alone.
 */
function patchCloudCover(
  material: ShaderMaterial,
  map: IUniform<CubeTexture | null>,
  mapOn: Uniform<number>,
  onError: (message: string) => void,
): void {
  const src = material.fragmentShader
  const a = 'vec2 getGlobeUv(const vec3 position) {'
  const b = '  vec4 heightScale = shapeAlteringFunction(weather.heightFraction, shapeAlteringBiases);'
  if (!src.includes(a) || !src.includes(b)) {
    onError('clouds: cover patch did not apply (shader changed)')
    return
  }
  // Every sampleWeather call follows a getGlobeUv call at the same position, so the global carries it there.
  material.fragmentShader = src
    .replace(
      a,
      `uniform samplerCube uCoverMap;
uniform float uCoverMapOn;
vec3 coverPosition;
${a}
  coverPosition = position;`,
    )
    .replace(
      b,
      `  if (uCoverMapOn > 0.5) {
    localWeather.rgb *= textureLod(uCoverMap, normalize(coverPosition), 0.0).rrg;
  }
${b}`,
    )
  const uniforms = material.uniforms as Record<string, IUniform>
  uniforms.uCoverMap = map
  uniforms.uCoverMapOn = mapOn
  material.needsUpdate = true
}

/** Standard deviation (m) of the spread of ground light on its way up through a cloud deck (base plus thickness). */
const CLOUD_GLOW_SPREAD_M = 1000

/** Copies the rendered scene into a half-size mipmapped buffer: the blurred ground light the clouds pass on. */
class GroundGlowPass extends Pass {
  readonly target = new WebGLRenderTarget(1, 1, {
    type: HalfFloatType,
    format: RGBAFormat,
    depthBuffer: false,
    generateMipmaps: true,
    minFilter: LinearMipMapLinearFilter,
    magFilter: LinearFilter,
  })
  private readonly material = new ShaderMaterial({
    name: 'GroundGlowCopy',
    vertexShader: /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = vec4(position.xy, 1.0, 1.0);
}`,
    // At half size each pixel centre sits between four source texels: one bilinear tap averages them.
    fragmentShader: /* glsl */ `
uniform sampler2D inputBuffer;
varying vec2 vUv;
void main() {
  gl_FragColor = vec4(texture2D(inputBuffer, vUv).rgb, 1.0);
}`,
    uniforms: { inputBuffer: new Uniform<Texture | null>(null) },
    blending: NoBlending,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  })

  constructor() {
    super('GroundGlowPass')
    this.needsSwap = false
    this.fullscreenMaterial = this.material
    this.target.texture.name = 'clouds.groundGlow'
  }

  override render(renderer: WebGLRenderer, inputBuffer: WebGLRenderTarget): void {
    this.material.uniforms.inputBuffer!.value = inputBuffer.texture
    renderer.setRenderTarget(this.target)
    renderer.render(this.scene, this.camera)
  }

  override setSize(width: number, height: number): void {
    this.target.setSize(Math.max(1, width >> 1), Math.max(1, height >> 1))
  }

  override dispose(): void {
    this.target.dispose()
    this.material.dispose()
  }
}

/**
 * Takram composites the clouds with their direct transmittance only, so at night a deck over a city is black.
 * Add what the clouds pass on diffusely: the ground light below, blurred over the spread in the deck.
 */
function patchCloudGlow(effect: Effect, glow: Texture, onError: (message: string) => void): void {
  const src = effect.getFragmentShader()
  const a = 'uniform sampler2D overlayBuffer;'
  const b = `  if (overlay.a == 1.0) {
    outputColor = overlay;
    return;
  }`
  const c = 'outputColor = vec4(radiance, inputColor.a);'
  const d = '  outputColor.rgb = outputColor.rgb * (1.0 - overlay.a) + overlay.rgb;'
  const ci = src.indexOf(c)
  const di = ci < 0 ? -1 : src.indexOf(d, ci)
  if (!src.includes(a) || !src.includes(b) || di < 0) {
    onError('aerial perspective: cloud glow patch did not apply (shader changed)')
    return
  }
  const glowed = `${d}
  float glowShare = cloudDiffuseFromBelow(overlay.a, dot(normalize(positionECEF), sunDirection));
  if (glowShare > 0.0) {
    float spreadPx = ${CLOUD_GLOW_SPREAD_M.toFixed(1)} / max(length(viewPosition) * fragmentAngle * 0.7071, 1e-3);
    outputColor.rgb += groundGlow(uv, spreadPx) * glowShare;
  }`
  const patched = (src.slice(0, di) + glowed + src.slice(di + d.length))
    .replace(
      a,
      `${a}
uniform sampler2D uGroundGlow;
${cloudDiffuseGlsl}
// Cubic B-spline over one mip level of the glow buffer, from four bilinear taps.
vec3 glowLevel(vec2 uv, float lod) {
  vec2 size = vec2(textureSize(uGroundGlow, int(lod)));
  vec2 st = uv * size - 0.5;
  vec2 i = floor(st);
  vec2 f = st - i;
  vec2 f2 = f * f;
  vec2 f3 = f2 * f;
  vec2 w0 = (1.0 - 3.0 * f + 3.0 * f2 - f3) / 6.0;
  vec2 w1 = (4.0 - 6.0 * f2 + 3.0 * f3) / 6.0;
  vec2 w3 = f3 / 6.0;
  vec2 g0 = w0 + w1;
  vec2 g1 = 1.0 - g0;
  vec2 h0 = (i - 0.5 + w1 / g0) / size;
  vec2 h1 = (i + 1.5 + w3 / g1) / size;
  vec3 p = textureLod(uGroundGlow, vec2(h0.x, h0.y), lod).rgb * g0.x + textureLod(uGroundGlow, vec2(h1.x, h0.y), lod).rgb * g1.x;
  vec3 q = textureLod(uGroundGlow, vec2(h0.x, h1.y), lod).rgb * g0.x + textureLod(uGroundGlow, vec2(h1.x, h1.y), lod).rgb * g1.x;
  return p * g0.y + q * g1.y;
}
// Ground light blurred with a standard deviation of spreadPx screen pixels: the buffer has half the screen size,
// and box mip plus B-spline at level L spread by about 1.3 * 2^L screen pixels.
vec3 groundGlow(vec2 uv, float spreadPx) {
  vec2 size = vec2(textureSize(uGroundGlow, 0));
  float top = floor(log2(max(size.x, size.y)));
  float lod = clamp(log2(max(spreadPx, 1.0) / 1.3), 0.0, top - 1.0);
  float l0 = floor(lod);
  return mix(glowLevel(uv, l0), glowLevel(uv, l0 + 1.0), lod - l0);
}`,
    )
    // Opaque cloud keeps the early return only by day: at night the ground below still lights it. The volumetric
    // clouds run below 50 km, so the ground in view lies within about 7 degrees of the camera's own sun elevation.
    .replace(
      b,
      `  if (overlay.a == 1.0 && dot(normalize(vCameraPosition), sunDirection) > 0.2) {
    outputColor = overlay;
    return;
  }`,
    )
  ;(effect as unknown as { setFragmentShader(s: string): void }).setFragmentShader(patched)
  effect.uniforms.set('uGroundGlow', new Uniform(glow))
}

export interface AtmosphereQuality {
  clouds: CloudsQualityPreset | null
  cloudsResolutionScale: number
  /** takram's temporal upscale ray-marches one pixel per 4x4 block per frame; it leaves the clouds speckled. */
  cloudsTemporalUpscale: boolean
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
  private readonly cloudMapOn = new Uniform(0)
  private readonly generator: PrecomputedTexturesGenerator
  private textures: PrecomputedTextures | null = null
  /** Radiance is in Takram's relative-luminance units; 10 was the fixed exposure before auto exposure. */
  private readonly exposure = new ExposureEffect(10)
  private readonly autoExposure = new AutoExposurePass(this.exposure)
  private readonly toneMapping = new ToneMappingEffect({ mode: ToneMappingMode.AGX })
  private readonly smaa = new SMAAEffect({ preset: SMAAPreset.MEDIUM })
  private readonly groundGlow = new GroundGlowPass()
  private passes: EffectPass[] = []
  private quality: AtmosphereQuality = { clouds: null, cloudsResolutionScale: 1, cloudsTemporalUpscale: true, multisampling: 0, smaa: true }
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
    /** The cloud shell's baked map; the volumetric clouds take their coverage from it. */
    private readonly cloudMap: IUniform<CubeTexture | null> = new Uniform(null),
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
      // Coarse orbital tiles are flat chords up to ~2 km under the surface; the aerial perspective there drew their
      // vertex rows as a grid. Takram moves points to the sphere from about 330 km (full from ~990 km), none closer.
      correctGeometricError: true,
    })
    patchLogDepthViewZ(this.aerial, onError)
    patchVeilInscatter(this.aerial, shared, onError)
    patchCloudGlow(this.aerial, this.groundGlow.target.texture, onError)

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
    patchCloudCover(clouds.cloudsPass.currentMaterial, this.cloudMap, this.cloudMapOn, this.onError)
    patchCloudCover(clouds.shadowPass.currentMaterial, this.cloudMap, this.cloudMapOn, this.onError)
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
      this.clouds.temporalUpscale = q.cloudsTemporalUpscale
    }
    this.composer.multisampling = q.multisampling
    this.rebuildPasses()
  }

  private rebuildPasses(): void {
    this.composer.removePass(this.autoExposure)
    this.composer.removePass(this.groundGlow)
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
    this.passes = [atmospherePass, tonePass]
    if (this.quality.smaa) this.passes.push(new EffectPass(this.camera, this.smaa))
    // Dither the pass that writes the 8-bit canvas, after its sRGB encoding; dither in an earlier pass is lost
    // and the sun glint on the ocean shows its 8-bit steps as rings.
    this.passes[this.passes.length - 1]!.dithering = true
    if (useClouds) this.composer.addPass(this.groundGlow)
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
    // Read here, after the frame's bake step, so the cover map switches on in the frame it completes.
    this.cloudMapOn.value = this.cloudMap.value ? 1 : 0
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
    // Not in the composer while the volumetric clouds are off.
    this.groundGlow.dispose()
    this.generator.dispose()
    this.sky.geometry.dispose()
    this.sky.material.dispose()
    this.stars?.geometry.dispose()
    this.stars?.material.dispose()
  }
}
