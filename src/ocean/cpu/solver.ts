import type { GeoPoint } from '../../contracts/common'
import type { TsunamiSource } from '../../contracts/impact'
import type { GeoGrid, WaveSimulation, WaveSolverFactory, WaveSolverOptions } from '../../contracts/ocean'
import { EARTH_RADIUS_M, GRAVITY_M_S2 } from '../constants'
import { cellIndexOf, prepareSolver, type SolverConfig, type SolverSetup } from '../grid'

export interface CpuWaveSimulation extends WaveSimulation {
  readonly dtS: number
  readonly stepCount: number
  /** Sum of eta * cell area over wet cells. */
  volumeM3(): number
  /** Potential plus kinetic energy divided by water density. */
  energyM5S2(): number
}

export interface CpuWaveSolverFactory extends WaveSolverFactory {
  create(grid: GeoGrid, source: TsunamiSource, options: WaveSolverOptions): CpuWaveSimulation
}

/**
 * Nonlinear shallow-water solver (TUNAMI-N2 / COMCOT type, spherical C-grid, mass then momentum).
 * Science limit: impact waves are short and dispersive; these non-dispersive equations
 * overestimate far-field amplitudes. Results are low confidence, not a better estimate.
 */
export function createCpuWaveSolverFactory(config: SolverConfig = {}): CpuWaveSolverFactory {
  return {
    create(grid, source, options) {
      return new CpuSimulation(grid, prepareSolver(grid, source, options, config))
    },
  }
}

const R = EARTH_RADIUS_M
const G = GRAVITY_M_S2

class CpuSimulation implements CpuWaveSimulation {
  timeS = 0
  stepCount = 0
  readonly dtS: number
  private readonly s: SolverSetup
  private eta: Float64Array
  private maxEta: Float64Array
  private arrival: Float64Array
  /** M (eastward volume flux, m^2/s) at the west face of cell i, (width + 1) x height. */
  private m: Float64Array
  /** N (northward volume flux) at the north face of row j, width x (height + 1). */
  private n: Float64Array
  private mNext: Float64Array
  private nNext: Float64Array
  private disposed = false

  constructor(
    private readonly grid: GeoGrid,
    setup: SolverSetup,
  ) {
    this.s = setup
    this.dtS = setup.dtS
    const { width: w, height: h } = setup
    this.eta = setup.eta0.slice()
    this.maxEta = setup.eta0.slice()
    this.arrival = new Float64Array(w * h).fill(Number.NaN)
    for (let k = 0; k < w * h; k++) {
      if (setup.wet[k] && Math.abs(this.eta[k]!) > setup.arrivalThresholdM) this.arrival[k] = 0
    }
    this.m = new Float64Array((w + 1) * h)
    this.n = new Float64Array(w * (h + 1))
    this.mNext = new Float64Array((w + 1) * h)
    this.nNext = new Float64Array(w * (h + 1))
  }

  advanceTo(timeS: number): void {
    this.checkAlive()
    if (!Number.isFinite(timeS)) throw new RangeError('timeS must be finite')
    if (timeS < this.timeS) throw new RangeError(`cannot go back from ${this.timeS} s to ${timeS} s`)
    // Whole steps only: forward-backward stepping with irregular step sizes amplifies grid-scale modes without
    // bound, so timeS stays up to one step behind a goal that is not on the step grid.
    while (this.timeS + this.dtS <= timeS + 1e-9 * this.dtS) {
      this.step(this.dtS)
      this.timeS = ++this.stepCount * this.dtS
    }
  }

  readEta(): Float32Array {
    this.checkAlive()
    return Float32Array.from(this.eta)
  }

  readMaxEta(): Float32Array {
    this.checkAlive()
    return Float32Array.from(this.maxEta)
  }

  readArrival(): Float32Array {
    this.checkAlive()
    return Float32Array.from(this.arrival)
  }

  /** Outside the grid: NaN values and null arrival. */
  sample(point: GeoPoint): { etaM: number; maxEtaM: number; arrivalS: number | null } {
    this.checkAlive()
    const k = cellIndexOf(this.grid, point)
    if (k < 0) return { etaM: Number.NaN, maxEtaM: Number.NaN, arrivalS: null }
    const a = this.arrival[k]!
    return { etaM: this.eta[k]!, maxEtaM: this.maxEta[k]!, arrivalS: Number.isNaN(a) ? null : a }
  }

  volumeM3(): number {
    const { width: w, height: hgt, cosCell, dLonRad, dLatRad, wet } = this.s
    let v = 0
    for (let j = 0; j < hgt; j++) {
      const area = R * R * cosCell[j]! * dLonRad * dLatRad
      for (let i = 0; i < w; i++) if (wet[j * w + i]) v += this.eta[j * w + i]! * area
    }
    return v
  }

  energyM5S2(): number {
    const { width: w, height: hgt, cosCell, cosFace, dLonRad, dLatRad, wet } = this.s
    let e = 0
    for (let j = 0; j < hgt; j++) {
      const area = R * R * cosCell[j]! * dLonRad * dLatRad
      for (let i = 0; i < w; i++) {
        const k = j * w + i
        if (wet[k]) e += 0.5 * G * this.eta[k]! ** 2 * area
      }
      for (let i = 0; i <= w; i++) {
        const d = this.mFaceDepth(i, j)
        if (d > 0) e += (0.5 * this.m[j * (w + 1) + i]! ** 2 * area) / d
      }
    }
    for (let j = 1; j < hgt; j++) {
      const area = R * R * cosFace[j]! * dLonRad * dLatRad
      for (let i = 0; i < w; i++) {
        const d = this.nFaceDepth(i, j)
        if (d > 0) e += (0.5 * this.n[j * w + i]! ** 2 * area) / d
      }
    }
    return e
  }

  dispose(): void {
    this.disposed = true
  }

  private checkAlive(): void {
    if (this.disposed) throw new Error('wave simulation was disposed')
  }

  /** Cell column with longitude wrap; -1 beyond a non-periodic edge. */
  private col(i: number): number {
    const w = this.s.width
    if (this.s.periodic) return ((i % w) + w) % w
    return i < 0 || i >= w ? -1 : i
  }

  /** Total depth at an interior M face between two wet cells, 0 otherwise or when dry. */
  private mFaceDepth(i: number, j: number): number {
    if (j < 0 || j >= this.s.height) return 0
    const iL = this.col(i - 1)
    const iR = this.col(i)
    if (iL < 0 || iR < 0) return 0
    const w = this.s.width
    const kL = j * w + iL
    const kR = j * w + iR
    if (!this.s.wet[kL] || !this.s.wet[kR]) return 0
    const d = 0.5 * (this.s.depthM[kL]! + this.eta[kL]! + this.s.depthM[kR]! + this.eta[kR]!)
    return d > this.s.dryDepthM ? d : 0
  }

  private nFaceDepth(i: number, j: number): number {
    if (j <= 0 || j >= this.s.height || i < 0 || i >= this.s.width) return 0
    const w = this.s.width
    const kN = (j - 1) * w + i
    const kS = j * w + i
    if (!this.s.wet[kN] || !this.s.wet[kS]) return 0
    const d = 0.5 * (this.s.depthM[kN]! + this.eta[kN]! + this.s.depthM[kS]! + this.eta[kS]!)
    return d > this.s.dryDepthM ? d : 0
  }

  /** N averaged to M face (i, j); i is a face index, wrapped like a cell column. */
  private nAtM(i: number, j: number): number {
    const w = this.s.width
    const iL = this.col(i - 1)
    const iR = this.col(i)
    if (iL < 0 || iR < 0) return 0
    const n = this.n
    return 0.25 * (n[j * w + iL]! + n[j * w + iR]! + n[(j + 1) * w + iL]! + n[(j + 1) * w + iR]!)
  }

  /** M averaged to N face (i, j). */
  private mAtN(i: number, j: number): number {
    const w1 = this.s.width + 1
    const m = this.m
    return 0.25 * (m[(j - 1) * w1 + i]! + m[(j - 1) * w1 + i + 1]! + m[j * w1 + i]! + m[j * w1 + i + 1]!)
  }

  private mFlux(i: number, j: number): number {
    const fi = this.s.periodic ? this.col(i) : i
    return this.m[j * (this.s.width + 1) + fi]!
  }

  private step(dt: number): void {
    const s = this.s
    const { width: w, height: hgt, wet, cosCell, cosFace, dLonRad, dLatRad } = s
    const w1 = w + 1
    const eta = this.eta
    const m = this.m
    const n = this.n
    const thr = s.arrivalThresholdM

    // Mass: eta^{n+1} from the flux divergence of M^n, N^n.
    for (let j = 0; j < hgt; j++) {
      const c = dt / (R * cosCell[j]!)
      const cfN = cosFace[j]!
      const cfS = cosFace[j + 1]!
      for (let i = 0; i < w; i++) {
        const k = j * w + i
        if (!wet[k]) continue
        const div =
          (m[j * w1 + i + 1]! - m[j * w1 + i]!) / dLonRad + (n[j * w + i]! * cfN - n[(j + 1) * w + i]! * cfS) / dLatRad
        const prev = eta[k]!
        const next = prev - c * div
        eta[k] = next
        if (next > this.maxEta[k]!) this.maxEta[k] = next
        if (Number.isNaN(this.arrival[k]!) && Math.abs(next) > thr) {
          const a0 = Math.abs(prev)
          const frac = Math.min(1, Math.max(0, (thr - a0) / (Math.abs(next) - a0)))
          this.arrival[k] = this.timeS + dt * frac
        }
      }
    }

    // Momentum: M^{n+1}, N^{n+1} from eta^{n+1} and the old fluxes.
    const n2 = s.manningN * s.manningN
    for (let j = 0; j < hgt; j++) {
      for (let i = 0; i <= w; i++) this.mNext[j * w1 + i] = this.momentumM(i, j, dt, n2)
    }
    for (let j = 0; j <= hgt; j++) {
      for (let i = 0; i < w; i++) this.nNext[j * w + i] = this.momentumN(i, j, dt, n2)
    }
    ;[this.m, this.mNext] = [this.mNext, this.m]
    ;[this.n, this.nNext] = [this.nNext, this.n]
  }

  private momentumM(i: number, j: number, dt: number, n2: number): number {
    const s = this.s
    const w = s.width
    const iL = this.col(i - 1)
    const iR = this.col(i)
    if (iL < 0 || iR < 0) {
      // Open edge: radiate outward with M = +-sqrt(g h) eta of the interior cell.
      const k = j * w + (iL < 0 ? iR : iL)
      if (!s.wet[k]) return 0
      return (iL < 0 ? -1 : 1) * Math.sqrt(G * s.depthM[k]!) * this.eta[k]!
    }
    const d = this.mFaceDepth(i, j)
    if (d === 0) return 0
    const kL = j * w + iL
    const kR = j * w + iR
    const m0 = this.mFlux(i, j)
    const nBar = this.nAtM(i, j)
    const dxM = R * s.cosCell[j]! * s.dLonRad
    let rhs = (-G * d * (this.eta[kR]! - this.eta[kL]!)) / dxM + s.coriolisCellRadS[j]! * nBar
    if (s.nonlinear) {
      const q = (fi: number) => {
        const df = this.mFaceDepth(fi, j)
        return df === 0 ? 0 : this.mFlux(fi, j) ** 2 / df
      }
      const dq = m0 >= 0 ? q(i) - q(i - 1) : q(i + 1) - q(i)
      const sv = (row: number) => {
        const df = this.mFaceDepth(i, row)
        return df === 0 ? 0 : (this.mFlux(i, row) * this.nAtM(i, row)) / df
      }
      const ds = nBar >= 0 ? sv(j) - sv(j + 1) : sv(j - 1) - sv(j)
      rhs -= dq / dxM + ds / (R * s.dLatRad)
    }
    const fric = n2 > 0 ? (G * n2 * Math.sqrt(m0 * m0 + nBar * nBar)) / d ** (7 / 3) : 0
    return (m0 + dt * rhs) / (1 + dt * fric)
  }

  private momentumN(i: number, j: number, dt: number, n2: number): number {
    const s = this.s
    const w = s.width
    if (j === 0 || j === s.height) {
      const k = (j === 0 ? 0 : s.height - 1) * w + i
      if (!s.wet[k]) return 0
      return (j === 0 ? 1 : -1) * Math.sqrt(G * s.depthM[k]!) * this.eta[k]!
    }
    const d = this.nFaceDepth(i, j)
    if (d === 0) return 0
    const kN = (j - 1) * w + i
    const kS = j * w + i
    const n0 = this.n[j * w + i]!
    const mBar = this.mAtN(i, j)
    const dyM = R * s.dLatRad
    let rhs = (-G * d * (this.eta[kN]! - this.eta[kS]!)) / dyM - s.coriolisFaceRadS[j]! * mBar
    if (s.nonlinear) {
      const p = (ci: number) => {
        const c = this.col(ci)
        if (c < 0) return 0
        const df = this.nFaceDepth(c, j)
        return df === 0 ? 0 : (this.mAtN(c, j) * this.n[j * w + c]!) / df
      }
      const dp = mBar >= 0 ? p(i) - p(i - 1) : p(i + 1) - p(i)
      const t = (row: number) => {
        const df = this.nFaceDepth(i, row)
        return df === 0 ? 0 : this.n[row * w + i]! ** 2 / df
      }
      const dt2 = n0 >= 0 ? t(j) - t(j + 1) : t(j - 1) - t(j)
      rhs -= dp / (R * s.cosFace[j]! * s.dLonRad) + dt2 / dyM
    }
    const fric = n2 > 0 ? (G * n2 * Math.sqrt(n0 * n0 + mBar * mBar)) / d ** (7 / 3) : 0
    return (n0 + dt * rhs) / (1 + dt * fric)
  }
}
