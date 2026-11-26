import {
  DataTexture,
  FloatType,
  GLSL3,
  Mesh,
  NearestFilter,
  OrthographicCamera,
  PlaneGeometry,
  RGBAFormat,
  RawShaderMaterial,
  Scene,
  WebGLRenderTarget,
  type IUniform,
  type Texture,
  type WebGLRenderer,
} from 'three'
import type { GeoPoint } from '../../contracts/common'
import type { GeoGrid, WaveSimulation, WaveSolverFactory } from '../../contracts/ocean'
import { EARTH_RADIUS_M, GRAVITY_M_S2 } from '../constants'
import { createCpuWaveSolverFactory } from '../cpu/solver'
import { cellIndexOf, prepareSolver, type SolverConfig, type SolverSetup } from '../grid'
import { copyFragment, massFragment, momentumFragment, vertexShader } from './shaders'

export interface GpuWaveSimulation extends WaveSimulation {
  readonly dtS: number
  readonly stepCount: number
  /**
   * Packed state of the current step: r = eta (m), g = running max eta (m), b = arrival (s, -1 =
   * not reached). RGBA FloatType, NearestFilter; texel (i, j) = grid col i, row j (row 0 = north).
   * The texture object alternates every step: read the getter each frame.
   */
  readonly etaTexture: Texture
  /** Same packed texture as etaTexture; max eta is in the g channel. */
  readonly maxEtaTexture: Texture
}

export function isGpuWaveSimulation(sim: WaveSimulation): sim is GpuWaveSimulation {
  return 'etaTexture' in sim
}

/**
 * Same scheme as createCpuWaveSolverFactory on WebGL 2 float render targets. Falls back to the
 * CPU solver with a warning when EXT_color_buffer_float is missing.
 * Science limit: non-dispersive shallow-water equations overestimate far-field impact waves.
 */
export function createGpuWaveSolverFactory(renderer: WebGLRenderer, config: SolverConfig = {}): WaveSolverFactory {
  if (!renderer.extensions.has('EXT_color_buffer_float')) {
    console.warn('ocean: EXT_color_buffer_float missing, using the CPU wave solver')
    return createCpuWaveSolverFactory(config)
  }
  return {
    create(grid, source, options) {
      return new GpuSimulation(renderer, grid, prepareSolver(grid, source, options, config))
    },
  }
}

function floatTarget(width: number, height: number): WebGLRenderTarget {
  return new WebGLRenderTarget(width, height, {
    type: FloatType,
    format: RGBAFormat,
    minFilter: NearestFilter,
    magFilter: NearestFilter,
    generateMipmaps: false,
    depthBuffer: false,
  })
}

function dataTexture(data: Float32Array, width: number, height: number): DataTexture {
  const t = new DataTexture(data, width, height, RGBAFormat, FloatType)
  t.minFilter = NearestFilter
  t.magFilter = NearestFilter
  t.needsUpdate = true
  return t
}

class GpuSimulation implements GpuWaveSimulation {
  timeS = 0
  stepCount = 0
  readonly dtS: number
  private readonly cell: [WebGLRenderTarget, WebGLRenderTarget]
  private readonly flux: [WebGLRenderTarget, WebGLRenderTarget]
  private cur: 0 | 1 = 0
  private readonly staticTex: DataTexture
  private readonly rowTex: DataTexture
  private readonly uniforms: Record<string, IUniform>
  private readonly mass: RawShaderMaterial
  private readonly momentum: RawShaderMaterial
  private readonly scene = new Scene()
  private readonly camera = new OrthographicCamera()
  private readonly mesh: Mesh
  private disposed = false

  constructor(
    private readonly renderer: WebGLRenderer,
    private readonly grid: GeoGrid,
    private readonly s: SolverSetup,
  ) {
    const { width: w, height: h } = s
    const maxSize = renderer.capabilities.maxTextureSize
    if (w + 1 > maxSize || h + 1 > maxSize) {
      throw new RangeError(`grid ${w}x${h} exceeds the GPU texture limit ${maxSize}`)
    }
    this.dtS = s.dtS
    this.cell = [floatTarget(w, h), floatTarget(w, h)]
    this.flux = [floatTarget(w + 1, h + 1), floatTarget(w + 1, h + 1)]

    const stat = new Float32Array(w * h * 4)
    const init = new Float32Array(w * h * 4)
    for (let k = 0; k < w * h; k++) {
      stat[4 * k] = s.depthM[k]!
      stat[4 * k + 1] = s.wet[k]!
      const e = s.eta0[k]!
      init[4 * k] = e
      init[4 * k + 1] = e
      init[4 * k + 2] = s.wet[k] && Math.abs(e) > s.arrivalThresholdM ? 0 : -1
    }
    this.staticTex = dataTexture(stat, w, h)
    const rows = new Float32Array((h + 1) * 4)
    for (let j = 0; j <= h; j++) {
      rows[4 * j] = j < h ? s.cosCell[j]! : 1
      rows[4 * j + 1] = s.cosFace[j]!
      rows[4 * j + 2] = j < h ? s.coriolisCellRadS[j]! : 0
      rows[4 * j + 3] = s.coriolisFaceRadS[j]!
    }
    this.rowTex = dataTexture(rows, h + 1, 1)

    this.uniforms = {
      uCell: { value: null },
      uFlux: { value: null },
      uStatic: { value: this.staticTex },
      uRow: { value: this.rowTex },
      uW: { value: w },
      uH: { value: h },
      uPeriodic: { value: s.periodic },
      uNonlinear: { value: s.nonlinear },
      uDt: { value: s.dtS },
      uRadius: { value: EARTH_RADIUS_M },
      uDLon: { value: s.dLonRad },
      uDLat: { value: s.dLatRad },
      uG: { value: GRAVITY_M_S2 },
      uDry: { value: s.dryDepthM },
      uN2: { value: s.manningN * s.manningN },
      uThreshold: { value: s.arrivalThresholdM },
      uTime: { value: 0 },
    }
    const material = (fragmentShader: string, uniforms: Record<string, IUniform>) =>
      new RawShaderMaterial({
        glslVersion: GLSL3,
        vertexShader,
        fragmentShader,
        uniforms,
        depthTest: false,
        depthWrite: false,
      })
    this.mass = material(massFragment, this.uniforms)
    this.momentum = material(momentumFragment, this.uniforms)
    this.mesh = new Mesh(new PlaneGeometry(2, 2), this.mass)
    this.mesh.frustumCulled = false
    this.scene.add(this.mesh)

    const initTex = dataTexture(init, w, h)
    const zeroTex = dataTexture(new Float32Array((w + 1) * (h + 1) * 4), w + 1, h + 1)
    const copyUniforms: Record<string, IUniform> = { uSource: { value: initTex } }
    const copy = material(copyFragment, copyUniforms)
    this.withRenderer(() => {
      this.pass(copy, this.cell[0])
      copyUniforms.uSource!.value = zeroTex
      this.pass(copy, this.flux[0])
    })
    copy.dispose()
    initTex.dispose()
    zeroTex.dispose()
  }

  get etaTexture(): Texture {
    return this.cell[this.cur].texture
  }

  get maxEtaTexture(): Texture {
    return this.cell[this.cur].texture
  }

  advanceTo(timeS: number): void {
    this.checkAlive()
    if (!Number.isFinite(timeS)) throw new RangeError('timeS must be finite')
    if (timeS < this.timeS) throw new RangeError(`cannot go back from ${this.timeS} s to ${timeS} s`)
    this.withRenderer(() => {
      while (this.timeS < timeS - 1e-9 * this.dtS) {
        const h = Math.min(this.dtS, timeS - this.timeS)
        this.step(h)
        this.timeS = h === this.dtS ? this.timeS + h : timeS
        this.stepCount++
      }
    })
  }

  readEta(): Float32Array {
    return this.channel(0)
  }

  readMaxEta(): Float32Array {
    return this.channel(1)
  }

  readArrival(): Float32Array {
    const a = this.channel(2)
    for (let k = 0; k < a.length; k++) if (a[k]! < 0) a[k] = Number.NaN
    return a
  }

  /** Outside the grid: NaN values and null arrival. */
  sample(point: GeoPoint): { etaM: number; maxEtaM: number; arrivalS: number | null } {
    this.checkAlive()
    const k = cellIndexOf(this.grid, point)
    if (k < 0) return { etaM: Number.NaN, maxEtaM: Number.NaN, arrivalS: null }
    const px = new Float32Array(4)
    const w = this.s.width
    this.renderer.readRenderTargetPixels(this.cell[this.cur], k % w, Math.floor(k / w), 1, 1, px)
    return { etaM: px[0]!, maxEtaM: px[1]!, arrivalS: px[2]! < 0 ? null : px[2]! }
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    for (const t of [...this.cell, ...this.flux]) t.dispose()
    this.staticTex.dispose()
    this.rowTex.dispose()
    this.mass.dispose()
    this.momentum.dispose()
    this.mesh.geometry.dispose()
  }

  private checkAlive(): void {
    if (this.disposed) throw new Error('wave simulation was disposed')
  }

  private channel(c: number): Float32Array {
    this.checkAlive()
    const { width: w, height: h } = this.s
    const rgba = new Float32Array(w * h * 4)
    this.renderer.readRenderTargetPixels(this.cell[this.cur], 0, 0, w, h, rgba)
    const out = new Float32Array(w * h)
    for (let k = 0; k < w * h; k++) out[k] = rgba[4 * k + c]!
    return out
  }

  private withRenderer(run: () => void): void {
    const previous = this.renderer.getRenderTarget()
    try {
      run()
    } finally {
      this.renderer.setRenderTarget(previous)
    }
  }

  private pass(material: RawShaderMaterial, target: WebGLRenderTarget): void {
    this.mesh.material = material
    this.renderer.setRenderTarget(target)
    this.renderer.render(this.scene, this.camera)
  }

  private step(dt: number): void {
    const next = this.cur === 0 ? 1 : 0
    const u = this.uniforms
    u.uDt!.value = dt
    u.uTime!.value = this.timeS
    u.uCell!.value = this.cell[this.cur].texture
    u.uFlux!.value = this.flux[this.cur].texture
    this.pass(this.mass, this.cell[next])
    u.uCell!.value = this.cell[next].texture
    this.pass(this.momentum, this.flux[next])
    this.cur = next
  }
}
