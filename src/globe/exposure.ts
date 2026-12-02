import { BlendFunction, Effect, Pass } from 'postprocessing'
import {
  FloatType,
  HalfFloatType,
  LinearFilter,
  LinearMipmapLinearFilter,
  NearestFilter,
  NoBlending,
  RGBAFormat,
  ShaderMaterial,
  Uniform,
  Vector2,
  WebGLRenderTarget,
  type Texture,
  type WebGLRenderer,
} from 'three'
import { DEFAULT_EXPOSURE, type ExposureParams } from './exposureMath'

const METER_W = 512
const METER_H = 256
const METER_LOD = Math.log2(Math.max(METER_W, METER_H))

const vertexShader = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = vec4(position.xy, 1.0, 1.0);
}`

// The adapted store keeps the log2 arithmetic mean of the absolute-threshold meter in alpha, offset so that 0 still
// means "not initialised". It sets the next frame's relative threshold; taken from the thresholded meter itself it fed
// back, and a fireball that had filled the view kept dimmer ground out after it shrank (0.66 EV, 100 km body T+30).
const ARITH_BIAS = 64

// Per meter texel: r = w*log2(L), g = w, b = w*min(L, clamp); mipmaps average them to weighted means.
const meterShader = /* glsl */ `
uniform sampler2D inputBuffer;
uniform sampler2D uPrev;
uniform vec2 uTap;
uniform float uSpaceLum;
uniform float uRelSpace;
uniform float uClampLum;
varying vec2 vUv;

float lum(vec2 uv) {
  return dot(texture(inputBuffer, uv).rgb, vec3(0.2126, 0.7152, 0.0722));
}

void main() {
  float c = length((vUv - 0.5) * 2.0);
  // Centre-weighted metering; black space (and starfield) does not count.
  float wc = 1.0 - 0.7 * smoothstep(0.2, 1.2, c);
  // Space is also what lies far below the last metered mean: the faint glare around a glowing planet.
  float prevA = texture(uPrev, vec2(0.5)).a;
  float space = prevA > 0.5 && uRelSpace > 0.0 ? max(uSpaceLum, uRelSpace * exp2(prevA - ${ARITH_BIAS.toFixed(1)})) : uSpaceLum;
  vec3 acc = vec3(0.0);
  for (int i = 0; i < 4; ++i) {
    vec2 o = vec2(i == 1 || i == 3 ? 1.0 : -1.0, i >= 2 ? 1.0 : -1.0) * uTap;
    float L = lum(vUv + o);
    float w = wc * smoothstep(space, space * 10.0, L);
    acc += vec3(w * log2(max(L, 1e-8)), w, w * min(L, uClampLum));
  }
  gl_FragColor = vec4(acc * 0.25, 1.0);
}`

// r = adapted EV, g = metered log2 luminance, b = target EV, a = log2 arithmetic mean + ARITH_BIAS (0 = none yet).
const adaptShader = /* glsl */ `
uniform sampler2D uMeter;
uniform sampler2D uMeterAbs;
uniform sampler2D uPrev;
uniform float uLod;
uniform float uDt;
uniform float uHighlight;
uniform float uRefLog2;
uniform float uRefEv;
uniform float uStrength;
uniform float uTolerance;
uniform float uUniformStrength;
uniform float uUniformKnee;
uniform float uUniformRejoin;
uniform float uUniformSpread;
uniform float uContrastSpread;
uniform float uMinEv;
uniform float uMaxEv;
uniform float uTauBrighten;
uniform float uTauDarken;
uniform float uTauFlash;
uniform float uFlashEv;
varying vec2 vUv;

void main() {
  vec4 m = textureLod(uMeter, vec2(0.5), uLod);
  vec4 prev = texture(uPrev, vec2(0.5));
  bool valid = prev.a > 0.5;
  if (m.g < 1e-5) {
    // Nothing but space in view: hold the exposure and forget the mean, so a darker scene is metered again.
    gl_FragColor = valid ? vec4(prev.rgb, 1.0) : vec4(uMaxEv, 0.0, uMaxEv, 1.0);
    return;
  }
  float logAvg = m.r / m.g;
  float logArith = log2(max(m.b / m.g, 1e-8));
  float meter = mix(logAvg, logArith, uHighlight);
  float dev = meter - uRefLog2;
  float excess = dev > uTolerance ? dev - uTolerance : dev < -uTolerance ? dev + uTolerance : 0.0;
  float uniformScene = 1.0 - smoothstep(uUniformSpread, uContrastSpread, logArith - logAvg);
  float relief = (uStrength - uUniformStrength) * clamp(excess, 0.0, uUniformKnee) * (1.0 - smoothstep(uUniformKnee, uUniformRejoin, excess));
  float target = clamp(uRefEv - uStrength * excess + uniformScene * relief, uMinEv, uMaxEv);
  float ev = target;
  if (valid) {
    // Same as targetEv() / adaptEv() in exposureMath.ts.
    float cur = prev.r;
    float d = target - cur;
    float tau = d > 0.0 ? uTauBrighten : mix(uTauDarken, uTauFlash, smoothstep(uFlashEv * 0.5, uFlashEv, -d));
    ev = uDt > 0.0 ? cur + d * (1.0 - exp(-uDt / tau)) : cur;
  }
  vec4 ma = textureLod(uMeterAbs, vec2(0.5), uLod);
  float logArithAbs = ma.g > 1e-5 ? log2(max(ma.b / ma.g, 1e-8)) : logArith;
  gl_FragColor = vec4(ev, meter, target, max(logArithAbs + ${ARITH_BIAS.toFixed(1)}, 1.0));
}`

function target(w: number, h: number, mip: boolean): WebGLRenderTarget {
  const t = new WebGLRenderTarget(w, h, {
    // The 1x1 EV store needs float32: half-float spacing at EV 3 (0.002) swallows slow adaptation steps.
    type: mip ? HalfFloatType : FloatType,
    format: RGBAFormat,
    depthBuffer: false,
    generateMipmaps: mip,
    minFilter: mip ? LinearMipmapLinearFilter : NearestFilter,
    magFilter: mip ? LinearFilter : NearestFilter,
  })
  t.texture.name = mip ? 'exposure.meter' : 'exposure.adapted'
  return t
}

export interface ExposureReadout {
  ev: number
  exposure: number
  meterLog2: number
  targetEv: number
}

/**
 * GPU auto-exposure: meters the HDR buffer into a mipmapped target and adapts a 1x1 EV value
 * (ping-pong) that `ExposureEffect` reads. No CPU readback in the frame loop.
 */
export class AutoExposurePass extends Pass {
  params: ExposureParams = { ...DEFAULT_EXPOSURE }
  /** Share of the arithmetic (highlight-sensitive) mean in the meter; 0 = pure log average. */
  highlight = 0.35
  private readonly meterRT = target(METER_W, METER_H, true)
  /** Same meter with the absolute space threshold only. */
  private readonly meterAbsRT = target(METER_W, METER_H, true)
  private readonly adaptRT = [target(1, 1, false), target(1, 1, false)]
  private current = 0
  private readonly meterMaterial: ShaderMaterial
  private readonly adaptMaterial: ShaderMaterial

  constructor(private readonly effect: ExposureEffect) {
    super('AutoExposurePass')
    this.needsSwap = false
    this.meterMaterial = new ShaderMaterial({
      name: 'ExposureMeter',
      vertexShader,
      fragmentShader: meterShader,
      uniforms: {
        inputBuffer: new Uniform<Texture | null>(null),
        uPrev: new Uniform<Texture | null>(null),
        uTap: new Uniform(new Vector2(0.25 / METER_W, 0.25 / METER_H)),
        uSpaceLum: new Uniform(1e-6),
        // Ten stops below the mean: night ground beside a sunlit limb still counts, glare in space does not.
        uRelSpace: new Uniform(1e-3),
        uClampLum: new Uniform(64),
      },
      blending: NoBlending,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    })
    this.adaptMaterial = new ShaderMaterial({
      name: 'ExposureAdapt',
      vertexShader,
      fragmentShader: adaptShader,
      uniforms: {
        uMeter: new Uniform<Texture>(this.meterRT.texture),
        uMeterAbs: new Uniform<Texture>(this.meterAbsRT.texture),
        uPrev: new Uniform<Texture | null>(null),
        uLod: new Uniform(METER_LOD),
        uDt: new Uniform(0),
        uHighlight: new Uniform(0),
        uRefLog2: new Uniform(0),
        uRefEv: new Uniform(0),
        uStrength: new Uniform(1),
        uTolerance: new Uniform(0),
        uUniformStrength: new Uniform(1),
        uUniformKnee: new Uniform(0),
        uUniformRejoin: new Uniform(1),
        uUniformSpread: new Uniform(0),
        uContrastSpread: new Uniform(1),
        uMinEv: new Uniform(0),
        uMaxEv: new Uniform(0),
        uTauBrighten: new Uniform(1),
        uTauDarken: new Uniform(1),
        uTauFlash: new Uniform(1),
        uFlashEv: new Uniform(1),
      },
      blending: NoBlending,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    })
    this.fullscreenMaterial = this.meterMaterial
  }

  override render(renderer: WebGLRenderer, inputBuffer: WebGLRenderTarget, _out: WebGLRenderTarget, deltaTime = 0): void {
    this.meterMaterial.uniforms.inputBuffer!.value = inputBuffer.texture
    this.meterMaterial.uniforms.uPrev!.value = this.adaptRT[this.current]!.texture
    this.fullscreenMaterial = this.meterMaterial
    const mu = this.meterMaterial.uniforms
    const rel = mu.uRelSpace!.value as number
    mu.uRelSpace!.value = 0
    renderer.setRenderTarget(this.meterAbsRT)
    renderer.render(this.scene, this.camera)
    mu.uRelSpace!.value = rel
    renderer.setRenderTarget(this.meterRT)
    renderer.render(this.scene, this.camera)

    const u = this.adaptMaterial.uniforms
    const p = this.params
    u.uPrev!.value = this.adaptRT[this.current]!.texture
    u.uDt!.value = deltaTime
    u.uHighlight!.value = this.highlight
    u.uRefLog2!.value = p.refLog2
    u.uRefEv!.value = p.refEv
    u.uStrength!.value = p.strength
    u.uTolerance!.value = p.toleranceEv
    u.uUniformStrength!.value = p.uniformStrength
    u.uUniformKnee!.value = p.uniformKneeEv
    u.uUniformRejoin!.value = p.uniformRejoinEv
    u.uUniformSpread!.value = p.uniformSpreadEv
    u.uContrastSpread!.value = p.contrastSpreadEv
    u.uMinEv!.value = p.minEv
    u.uMaxEv!.value = p.maxEv
    u.uTauBrighten!.value = p.tauBrighten
    u.uTauDarken!.value = p.tauDarken
    u.uTauFlash!.value = p.tauFlash
    u.uFlashEv!.value = p.flashEv
    this.current = 1 - this.current
    this.fullscreenMaterial = this.adaptMaterial
    renderer.setRenderTarget(this.adaptRT[this.current]!)
    renderer.render(this.scene, this.camera)
    this.effect.adaptedTexture = this.adaptRT[this.current]!.texture
  }

  /** Diagnostic readback of the adapted value (stalls; never call per frame). */
  read(renderer: WebGLRenderer): ExposureReadout {
    const px = new Float32Array(4)
    renderer.readRenderTargetPixels(this.adaptRT[this.current]!, 0, 0, 1, 1, px)
    const [ev, meterLog2, targetEv] = [px[0]!, px[1]!, px[2]!]
    return { ev, exposure: 2 ** (ev + this.effect.compensationEv), meterLog2, targetEv }
  }

  override dispose(): void {
    this.meterRT.dispose()
    this.meterAbsRT.dispose()
    for (const t of this.adaptRT) t.dispose()
    this.meterMaterial.dispose()
    this.adaptMaterial.dispose()
  }
}

/** Applies exp2(adapted EV + compensation), or a fixed exposure when auto exposure is off. */
export class ExposureEffect extends Effect {
  constructor(fixedExposure: number) {
    super(
      'ExposureEffect',
      /* glsl */ `
uniform sampler2D adaptedTexture;
uniform float fixedEv;
uniform float compensationEv;
uniform float autoExposure;
void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  float ev = autoExposure > 0.5 ? texture(adaptedTexture, vec2(0.5)).r : fixedEv;
  outputColor = vec4(inputColor.rgb * exp2(ev + compensationEv), inputColor.a);
}`,
      {
        blendFunction: BlendFunction.NORMAL,
        uniforms: new Map<string, Uniform>([
          ['adaptedTexture', new Uniform<Texture | null>(null)],
          ['fixedEv', new Uniform(Math.log2(fixedExposure))],
          ['compensationEv', new Uniform(0)],
          ['autoExposure', new Uniform(1)],
        ]),
      },
    )
  }

  private u<T>(name: string): Uniform<T> {
    return this.uniforms.get(name) as Uniform<T>
  }

  set adaptedTexture(t: Texture) {
    this.u<Texture | null>('adaptedTexture').value = t
  }

  get compensationEv(): number {
    return this.u<number>('compensationEv').value
  }

  set compensationEv(ev: number) {
    this.u<number>('compensationEv').value = ev
  }

  get autoExposure(): boolean {
    return this.u<number>('autoExposure').value > 0.5
  }

  set autoExposure(on: boolean) {
    this.u<number>('autoExposure').value = on ? 1 : 0
  }
}
