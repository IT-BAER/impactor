import {
  DataTexture,
  FloatType,
  GLSL3,
  Mesh,
  NearestFilter,
  OrthographicCamera,
  PlaneGeometry,
  RGBAFormat,
  RedFormat,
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
import { copyFragment, gatherFragment, massFragment, momentumFragment, scaleFragment, vertexShader } from './shaders'

/** Gathered steps kept on the GPU between drains; a full history is drained inside advanceTo. */
const PROBE_ROWS = 64

export interface GpuWaveSimulation extends WaveSimulation {
  readonly dtS: number
  readonly stepCount: number
  /**
   * Packed state of the current step: r = eta (m), g = running max eta (m), b = arrival (s, -1 =
   * not reached), a = 1 on wet cells, 0 on walls (land). RGBA FloatType, NearestFilter; texel (i, j) = grid col i,
   * row j (row 0 = north).
   * The texture object alternates every step: read the getter each frame.
   */
  readonly etaTexture: Texture
  /** Same packed texture as etaTexture; max eta is in the g channel. */
  readonly maxEtaTexture: Texture
  /**
   * Per-cell factor (grid layout, row 0 = north) applied to eta and max eta of etaTexture / maxEtaTexture and to the
   * arrival test (|eta| times factor > threshold) of later steps; reads, samples and probes stay unscaled. Null removes it.
   */
  setDisplayScale(scale: Float32Array | null): void
  /** Cells whose eta is gathered on the GPU after every step; replaces earlier probes and clears the history. */
  setProbes(points: readonly GeoPoint[]): void
  /**
   * Eta at the probes for gathered steps whose asynchronous readback (PBO + fence) has completed, in step order:
   * etaM[step * probes + p]; 0 outside the grid. Rows arrive a frame or two after their step.
   */
  drainProbes(): { timesS: Float64Array; etaM: Float32Array; uEastMS: Float32Array; uNorthMS: Float32Array }
  /** Like sample() for several points, with asynchronous readbacks (PBO + fence) so the frame never stalls. */
  sampleAsync(points: readonly GeoPoint[]): Promise<{ etaM: number; maxEtaM: number; arrivalS: number | null }[]>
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
  private probeCount = 0
  private probeTex: DataTexture | null = null
  private history: WebGLRenderTarget | null = null
  private gather: RawShaderMaterial | null = null
  private historyRow = 0
  private historyTimes: number[] = []
  private drainedTimes: number[] = []
  private drained: Float32Array[] = []
  /** Readbacks in flight, oldest first; data stays null until the GPU fence signals. */
  private pending: { times: number[]; texW: number; data: Float32Array | null }[] = []
  private display: { target: WebGLRenderTarget; scale: DataTexture; material: RawShaderMaterial } | null = null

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
      stat[4 * k + 2] = 1
      const e = s.eta0[k]!
      init[4 * k] = e
      init[4 * k + 1] = e
      init[4 * k + 2] = s.wet[k] && Math.abs(e) > s.arrivalThresholdM ? 0 : -1
      init[4 * k + 3] = s.wet[k]!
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
    return this.display ? this.display.target.texture : this.cell[this.cur].texture
  }

  get maxEtaTexture(): Texture {
    return this.etaTexture
  }

  setDisplayScale(scale: Float32Array | null): void {
    this.checkAlive()
    const { width: w, height: h } = this.s
    if (scale && scale.length !== w * h) throw new RangeError(`display scale has ${scale.length} cells, grid ${w * h}`)
    this.disposeDisplay()
    const stat = this.staticTex.image.data as Float32Array
    for (let k = 0; k < w * h; k++) stat[4 * k + 2] = scale ? scale[k]! : 1
    this.staticTex.needsUpdate = true
    if (!scale) return
    const tex = new DataTexture(scale, w, h, RedFormat, FloatType)
    tex.minFilter = NearestFilter
    tex.magFilter = NearestFilter
    tex.needsUpdate = true
    const material = new RawShaderMaterial({
      glslVersion: GLSL3,
      vertexShader,
      fragmentShader: scaleFragment,
      uniforms: { uSource: { value: null }, uScale: { value: tex } },
      depthTest: false,
      depthWrite: false,
    })
    this.display = { target: floatTarget(w, h), scale: tex, material }
    this.withRenderer(() => this.renderDisplay())
  }

  advanceTo(timeS: number): void {
    this.checkAlive()
    if (!Number.isFinite(timeS)) throw new RangeError('timeS must be finite')
    if (timeS < this.timeS) throw new RangeError(`cannot go back from ${this.timeS} s to ${timeS} s`)
    this.withRenderer(() => {
      // Whole steps only, as in the CPU solver: irregular step sizes make the forward-backward scheme unstable.
      while (this.timeS + this.dtS <= timeS + 1e-9 * this.dtS) {
        this.step(this.dtS)
        this.timeS = ++this.stepCount * this.dtS
        if (this.gather) this.gatherRow()
      }
      this.renderDisplay()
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

  sampleAsync(points: readonly GeoPoint[]): Promise<{ etaM: number; maxEtaM: number; arrivalS: number | null }[]> {
    this.checkAlive()
    const w = this.s.width
    const target = this.cell[this.cur]
    return Promise.all(
      points.map(async (point) => {
        const k = cellIndexOf(this.grid, point)
        if (k < 0) return { etaM: Number.NaN, maxEtaM: Number.NaN, arrivalS: null }
        const px = (await this.renderer.readRenderTargetPixelsAsync(target, k % w, Math.floor(k / w), 1, 1, new Float32Array(4))) as Float32Array
        return { etaM: px[0]!, maxEtaM: px[1]!, arrivalS: px[2]! < 0 ? null : px[2]! }
      }),
    )
  }

  setProbes(points: readonly GeoPoint[]): void {
    this.checkAlive()
    this.disposeProbes()
    this.probeCount = points.length
    if (!points.length) return
    const texW = points.length
    if (texW > this.renderer.capabilities.maxTextureSize) throw new RangeError(`${points.length} probes exceed the GPU texture limit`)
    // One probe per texel, r = linear cell index (exact in float32 below 2^24 cells); -1 = outside.
    const idx = new Float32Array(texW * 4).fill(-1)
    points.forEach((p, n) => (idx[4 * n] = cellIndexOf(this.grid, p)))
    this.probeTex = dataTexture(idx, texW, 1)
    this.history = floatTarget(texW, PROBE_ROWS)
    this.history.scissorTest = true
    this.gather = new RawShaderMaterial({
      glslVersion: GLSL3,
      vertexShader,
      fragmentShader: gatherFragment,
      uniforms: { uCell: { value: null }, uFlux: { value: null }, uStatic: this.uniforms.uStatic!, uProbes: { value: this.probeTex }, uW: this.uniforms.uW!, uDry: this.uniforms.uDry! },
      depthTest: false,
      depthWrite: false,
    })
  }

  drainProbes(): { timesS: Float64Array; etaM: Float32Array; uEastMS: Float32Array; uNorthMS: Float32Array } {
    this.checkAlive()
    this.flushHistory()
    const p = this.probeCount
    while (this.pending[0]?.data) {
      const { times, texW, data } = this.pending.shift()!
      for (let r = 0; r < times.length; r++) {
        this.drained.push(data!.slice(r * texW * 4, r * texW * 4 + 4 * p))
        this.drainedTimes.push(times[r]!)
      }
    }
    const timesS = Float64Array.from(this.drainedTimes)
    const etaM = new Float32Array(timesS.length * p)
    const uEastMS = new Float32Array(timesS.length * p)
    const uNorthMS = new Float32Array(timesS.length * p)
    this.drained.forEach((row, r) => {
      for (let q = 0; q < p; q++) {
        etaM[r * p + q] = row[4 * q]!
        uEastMS[r * p + q] = row[4 * q + 1]!
        uNorthMS[r * p + q] = row[4 * q + 2]!
      }
    })
    this.drainedTimes = []
    this.drained = []
    return { timesS, etaM, uEastMS, uNorthMS }
  }

  dispose(): void {
    if (this.disposed) return
    this.disposeProbes()
    this.disposeDisplay()
    this.disposed = true
    for (const t of [...this.cell, ...this.flux]) t.dispose()
    this.staticTex.dispose()
    this.rowTex.dispose()
    this.mass.dispose()
    this.momentum.dispose()
    this.mesh.geometry.dispose()
  }

  private disposeDisplay(): void {
    if (!this.display) return
    this.display.target.dispose()
    this.display.scale.dispose()
    this.display.material.dispose()
    this.display = null
  }

  private renderDisplay(): void {
    if (!this.display) return
    this.display.material.uniforms.uSource!.value = this.cell[this.cur].texture
    this.pass(this.display.material, this.display.target)
  }

  private disposeProbes(): void {
    this.probeTex?.dispose()
    this.history?.dispose()
    this.gather?.dispose()
    this.probeTex = null
    this.history = null
    this.gather = null
    this.historyRow = 0
    this.historyTimes = []
    this.drainedTimes = []
    this.drained = []
    this.pending = []
  }

  /** Renders the probe values of the current state into the next history row (viewport and scissor = that row). */
  private gatherRow(): void {
    const target = this.history!
    if (this.historyRow === PROBE_ROWS) this.flushHistory()
    const row = this.historyRow
    target.viewport.set(0, row, target.width, 1)
    target.scissor.set(0, row, target.width, 1)
    this.gather!.uniforms.uCell!.value = this.cell[this.cur].texture
    this.gather!.uniforms.uFlux!.value = this.flux[this.cur].texture
    this.pass(this.gather!, target)
    this.historyRow++
    this.historyTimes.push(this.timeS)
  }

  private flushHistory(): void {
    const target = this.history
    const rows = this.historyRow
    if (!target || rows === 0) return
    const texW = target.width
    const entry = { times: this.historyTimes, texW, data: null as Float32Array | null }
    const list = this.pending
    list.push(entry)
    // The PBO copy is ordered before later gathers into the same rows, so the target can be reused at once.
    this.renderer.readRenderTargetPixelsAsync(target, 0, 0, texW, rows, new Float32Array(texW * rows * 4)).then(
      (buf) => (entry.data = buf as Float32Array),
      (e: Error) => {
        // A lost readback leaves a gap in the series; consumers interpolate across it.
        if (list === this.pending) console.warn('ocean: probe readback failed:', e.message)
        entry.times = []
        entry.data = new Float32Array(0)
      },
    )
    this.historyRow = 0
    this.historyTimes = []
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
