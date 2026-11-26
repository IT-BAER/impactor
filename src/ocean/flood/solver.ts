import { GRAVITY_M_S2 } from '../constants'

/**
 * Nonlinear shallow water with a moving shoreline on a staggered (C) grid, mass then momentum per step.
 * - Scheme and moving boundary after TUNAMI-N2 (Imamura, Yalciner & Ozyurt 2006, TUNAMI-N2 manual; Imamura 1996):
 *   a face carries flux when the higher water level exceeds the higher bed of its two cells, with flow depth
 *   D = max(H_L, H_R) - max(z_L, z_R).
 * - Positivity: outgoing face fluxes of a cell are scaled so that one step cannot drain more water than the cell
 *   holds ("draining time", Bollermann, Chen, Kurganov & Noelle 2013, J. Sci. Comput. 56:267-290). The same
 *   limited flux leaves one cell and enters the other, so volume is conserved to rounding.
 * - Manning friction, semi-implicit as in TUNAMI-N2: g n^2 |q| / D^(7/3).
 */
export interface FloodGridSpec {
  width: number
  height: number
  /** Bed elevation per cell (m, positive up), row 0 = north. */
  bedM: Float64Array
  /** Initial water depth per cell (m, >= 0). */
  depthM: Float64Array
  /** Distance between cell centres along x, per row (m). */
  dxM: Float64Array
  /** Distance between cell centres along y (m). */
  dyM: number
  /** Length of the north face of row j, j = 0..height (m); cell area = dxM[j] * dyM. */
  faceWidthM: Float64Array
  /** Manning n per cell (s m^-1/3); 0 = frictionless. */
  manningN: Float64Array
  /** Depth used for the CFL step (m); default max initial depth + 20 m. */
  maxDepthM?: number
  courantNumber?: number
  nonlinear?: boolean
}

/** Faces with flow depth at or below this carry no flux (m). */
export const DRY_DEPTH_M = 1e-3
/** Advection terms only where the face is deeper than this (m); thin fronts are friction and pressure dominated. */
const ADVECTION_MIN_DEPTH_M = 0.05
/** Numerical safeguard against thin-film blow-up at the front, not a physical limit (m/s). */
const MAX_SPEED_M_S = 20
const G = GRAVITY_M_S2
/** Domain edge of an open boundary face. */
export const OPEN_WEST = 0
export const OPEN_EAST = 1
export const OPEN_NORTH = 2
export const OPEN_SOUTH = 3

export class FloodSolver {
  readonly width: number
  readonly height: number
  readonly dtS: number
  timeS = 0
  readonly h: Float64Array
  /** Running maximum of the water depth per cell. */
  readonly maxDepth: Float64Array
  private readonly z: Float64Array
  private readonly n2: Float64Array
  private readonly dx: Float64Array
  private readonly dy: number
  private readonly fw: Float64Array
  private readonly area: Float64Array
  private readonly nonlinear: boolean
  /** M: x flux (m^2/s, +east) at the west face of cell i, (width + 1) x height. */
  private m: Float64Array
  /** N: y flux (m^2/s, +north) at the north face of row j, width x (height + 1). */
  private n: Float64Array
  private mNew: Float64Array
  private nNew: Float64Array
  private readonly dX: Float64Array
  private readonly dY: Float64Array
  private readonly limit: Float64Array
  private forced: Int32Array = new Int32Array(0)
  private forcedSide: Int8Array = new Int8Array(0)
  private forcedFace: Int32Array = new Int32Array(0)
  private forcedCelerity = new Float64Array(0)
  private forcedGain = new Float64Array(0)
  private forcing: ((tS: number, out: Float64Array) => void) | null = null
  private forcedLevel = new Float64Array(0)
  private inflow: ((tS: number, out: Float64Array) => void) | null = null
  private forcedVelocity = new Float64Array(0)

  constructor(spec: FloodGridSpec) {
    const { width: w, height: h } = spec
    if (!Number.isInteger(w) || !Number.isInteger(h) || w < 2 || h < 1) throw new RangeError(`flood grid ${w}x${h} too small`)
    const cells = w * h
    if (spec.bedM.length !== cells || spec.depthM.length !== cells || spec.manningN.length !== cells) {
      throw new RangeError('flood grid arrays have the wrong length')
    }
    if (spec.dxM.length !== h || spec.faceWidthM.length !== h + 1 || !(spec.dyM > 0)) throw new RangeError('flood grid metric is invalid')
    this.width = w
    this.height = h
    this.z = spec.bedM
    this.h = spec.depthM.slice()
    this.maxDepth = spec.depthM.slice()
    this.n2 = spec.manningN.map((v) => v * v)
    this.dx = spec.dxM
    this.dy = spec.dyM
    this.fw = spec.faceWidthM
    this.area = spec.dxM.map((d) => d * spec.dyM)
    this.nonlinear = spec.nonlinear ?? true
    this.m = new Float64Array((w + 1) * h)
    this.n = new Float64Array(w * (h + 1))
    this.mNew = new Float64Array((w + 1) * h)
    this.nNew = new Float64Array(w * (h + 1))
    this.dX = new Float64Array((w + 1) * h)
    this.dY = new Float64Array(w * (h + 1))
    this.limit = new Float64Array(cells)
    let maxD = 0
    for (let k = 0; k < cells; k++) {
      const d = this.h[k]!
      if (!(d >= 0) || !Number.isFinite(this.z[k]!)) throw new RangeError('flood grid: depth must be >= 0 and bed finite')
      maxD = Math.max(maxD, d)
    }
    let minDx = spec.dyM
    for (let j = 0; j < h; j++) {
      if (!(spec.dxM[j]! > 0)) throw new RangeError('flood grid: dx must be > 0')
      minDx = Math.min(minDx, spec.dxM[j]!)
    }
    const courant = spec.courantNumber ?? 0.5
    if (!(courant > 0 && courant <= 0.7)) throw new RangeError(`courantNumber ${courant} outside (0, 0.7]`)
    const depth = spec.maxDepthM ?? maxD + 20
    // CFL with the speed cap added to the wave celerity.
    this.dtS = (courant * minDx) / (Math.sqrt(G * Math.max(depth, 1)) + MAX_SPEED_M_S)
  }

  /** Initial x fluxes (m^2/s) at the west face of each cell, (width + 1) x height. */
  setFluxX(m: Float64Array): void {
    if (m.length !== this.m.length) throw new RangeError('flux array has the wrong length')
    this.m.set(m)
  }

  /**
   * Open sea boundary on the domain-edge faces sides[c] (OPEN_*) of cells[c]; level(t) fills the external sea level
   * per face in order. Each face takes the Flather (1976) condition u_n = u_ext + sqrt(g/h) (eta_ext - eta) (inward
   * normal; Flather 1976, Mem. Soc. R. Sci. Liege 6(10):141-164; characteristic form in Blayo & Debreu 2005, Ocean
   * Modelling 9:231-252) with the external velocity of a progressive wave, u_ext = sqrt(g/h) eta_ext cos(theta), theta
   * = angle between its travel direction and the inward normal: q = sqrt(g h) ((1 + cos theta) eta_ext - eta), h = still
   * depth. cosIncidence[c] defaults to 1 (normal incidence). The incoming signal enters, outgoing waves leave.
   * With velocity(t), which fills the external inward normal velocity per face (m/s), u_ext is taken from it instead:
   * q = h u_ext + sqrt(g h) (eta_ext - eta), and cosIncidence is unused.
   */
  setOpenBoundary(
    cells: Int32Array,
    sides: Int8Array,
    level: (tS: number, out: Float64Array) => void,
    cosIncidence?: Float64Array,
    velocity?: (tS: number, out: Float64Array) => void,
  ): void {
    const w = this.width
    const hh = this.height
    if (sides.length !== cells.length || (cosIncidence && cosIncidence.length !== cells.length)) {
      throw new RangeError('open boundary: cells, sides and incidence differ in length')
    }
    const gain = new Float64Array(cells.length)
    const face = new Int32Array(cells.length)
    const celerity = new Float64Array(cells.length)
    for (let c = 0; c < cells.length; c++) {
      const k = cells[c]!
      const i = k % w
      const j = (k - i) / w
      const side = sides[c]!
      const onEdge = side === OPEN_WEST ? i === 0 : side === OPEN_EAST ? i === w - 1 : side === OPEN_NORTH ? j === 0 : side === OPEN_SOUTH && j === hh - 1
      if (!(k >= 0 && k < w * hh) || !onEdge) throw new RangeError(`open boundary: cell ${k} has no ${side} domain edge`)
      if (!(this.z[k]! < 0)) throw new RangeError(`open boundary: cell ${k} is not below sea level`)
      face[c] = side === OPEN_WEST ? j * (w + 1) : side === OPEN_EAST ? j * (w + 1) + w : side === OPEN_NORTH ? i : hh * w + i
      celerity[c] = Math.sqrt(G * -this.z[k]!)
      const cos = cosIncidence ? cosIncidence[c]! : 1
      if (!(cos >= -1 && cos <= 1)) throw new RangeError('open boundary: incidence cosine outside [-1, 1]')
      gain[c] = 1 + cos
    }
    this.forced = cells
    this.forcedSide = sides
    this.forcedFace = face
    this.forcedCelerity = celerity
    this.forcedGain = gain
    this.forcedLevel = new Float64Array(cells.length)
    this.forcing = level
    this.forcedVelocity = new Float64Array(cells.length)
    this.inflow = velocity ?? null
  }

  volumeM3(): number {
    let v = 0
    for (let j = 0; j < this.height; j++) {
      let row = 0
      for (let i = 0; i < this.width; i++) row += this.h[j * this.width + i]!
      v += row * this.area[j]!
    }
    return v
  }

  cellAreaM2(row: number): number {
    return this.area[row]!
  }

  advance(steps: number): void {
    for (let s = 0; s < steps; s++) this.step()
  }

  /** Upwind advection pieces: M^2/D at x face f, M N/D at x face (row, i), M N/D and N^2/D at y face (row, col). */
  private qX(f: number): number {
    const df = this.dX[f]!
    return df > ADVECTION_MIN_DEPTH_M ? (this.m[f]! * this.m[f]!) / df : 0
  }

  private sX(row: number, i: number): number {
    if (row < 0 || row >= this.height) return 0
    const w = this.width
    const ff = row * (w + 1) + i
    const df = this.dX[ff]!
    if (!(df > ADVECTION_MIN_DEPTH_M)) return 0
    const n = this.n
    return (this.m[ff]! * 0.25 * (n[row * w + i - 1]! + n[row * w + i]! + n[(row + 1) * w + i - 1]! + n[(row + 1) * w + i]!)) / df
  }

  private tY(row: number, i: number): number {
    if (row <= 0 || row >= this.height) return 0
    const ff = row * this.width + i
    const df = this.dY[ff]!
    return df > ADVECTION_MIN_DEPTH_M ? (this.n[ff]! * this.n[ff]!) / df : 0
  }

  private pY(j: number, col: number): number {
    const w = this.width
    if (col < 0 || col >= w) return 0
    const ff = j * w + col
    const df = this.dY[ff]!
    if (!(df > ADVECTION_MIN_DEPTH_M)) return 0
    const m = this.m
    const w1 = w + 1
    return (0.25 * (m[(j - 1) * w1 + col]! + m[(j - 1) * w1 + col + 1]! + m[j * w1 + col]! + m[j * w1 + col + 1]!) * this.n[ff]!) / df
  }

  private step(): void {
    const { width: w, height: hh, z, h, dt } = { width: this.width, height: this.height, z: this.z, h: this.h, dt: this.dtS }
    const { m, n, mNew, nNew, dX, dY, n2, dx, dy, fw } = this
    // Flow depth at every face (walls on the domain edges stay 0).
    for (let j = 0; j < hh; j++) {
      const r = j * (w + 1)
      for (let i = 1; i < w; i++) {
        const kL = j * w + i - 1
        const zL = z[kL]!
        const zR = z[kL + 1]!
        const d = Math.max(zL + h[kL]!, zR + h[kL + 1]!) - Math.max(zL, zR)
        dX[r + i] = d > DRY_DEPTH_M ? d : 0
      }
    }
    for (let j = 1; j < hh; j++) {
      for (let i = 0; i < w; i++) {
        const kN = (j - 1) * w + i
        const kS = kN + w
        const zN = z[kN]!
        const zS = z[kS]!
        const d = Math.max(zN + h[kN]!, zS + h[kS]!) - Math.max(zN, zS)
        dY[j * w + i] = d > DRY_DEPTH_M ? d : 0
      }
    }
    const nl = this.nonlinear
    // x momentum.
    for (let j = 0; j < hh; j++) {
      const r = j * (w + 1)
      const dxj = dx[j]!
      for (let i = 1; i < w; i++) {
        const f = r + i
        const d = dX[f]!
        if (d === 0) {
          mNew[f] = 0
          continue
        }
        const kL = j * w + i - 1
        const m0 = m[f]!
        const nBar = 0.25 * (n[j * w + i - 1]! + n[j * w + i]! + n[(j + 1) * w + i - 1]! + n[(j + 1) * w + i]!)
        let rhs = (-G * d * (z[kL + 1]! + h[kL + 1]! - z[kL]! - h[kL]!)) / dxj
        if (nl && d > ADVECTION_MIN_DEPTH_M) {
          const dq = m0 >= 0 ? this.qX(f) - this.qX(f - 1) : this.qX(f + 1) - this.qX(f)
          const ds = nBar >= 0 ? this.sX(j, i) - this.sX(j + 1, i) : this.sX(j - 1, i) - this.sX(j, i)
          rhs -= dq / dxj + ds / dy
        }
        const k2 = 0.5 * (n2[kL]! + n2[kL + 1]!)
        const fric = k2 > 0 ? (G * k2 * Math.sqrt(m0 * m0 + nBar * nBar)) / Math.pow(d, 7 / 3) : 0
        let mm = (m0 + dt * rhs) / (1 + dt * fric)
        const cap = MAX_SPEED_M_S * d
        if (mm > cap) mm = cap
        else if (mm < -cap) mm = -cap
        mNew[f] = mm
      }
    }
    // y momentum (N positive north; row j - 1 is north of row j).
    for (let j = 1; j < hh; j++) {
      const dxj = 0.5 * (dx[j - 1]! + dx[j]!)
      for (let i = 0; i < w; i++) {
        const f = j * w + i
        const d = dY[f]!
        if (d === 0) {
          nNew[f] = 0
          continue
        }
        const kN = f - w
        const kS = f
        const n0 = n[f]!
        const mBar = 0.25 * (m[(j - 1) * (w + 1) + i]! + m[(j - 1) * (w + 1) + i + 1]! + m[j * (w + 1) + i]! + m[j * (w + 1) + i + 1]!)
        let rhs = (-G * d * (z[kN]! + h[kN]! - z[kS]! - h[kS]!)) / dy
        if (nl && d > ADVECTION_MIN_DEPTH_M) {
          const dp = mBar >= 0 ? this.pY(j, i) - this.pY(j, i - 1) : this.pY(j, i + 1) - this.pY(j, i)
          const dt2 = n0 >= 0 ? this.tY(j, i) - this.tY(j + 1, i) : this.tY(j - 1, i) - this.tY(j, i)
          rhs -= dp / dxj + dt2 / dy
        }
        const k2 = 0.5 * (n2[kN]! + n2[kS]!)
        const fric = k2 > 0 ? (G * k2 * Math.sqrt(n0 * n0 + mBar * mBar)) / Math.pow(d, 7 / 3) : 0
        let nn = (n0 + dt * rhs) / (1 + dt * fric)
        const cap = MAX_SPEED_M_S * d
        if (nn > cap) nn = cap
        else if (nn < -cap) nn = -cap
        nNew[f] = nn
      }
    }
    // Open boundary faces (Flather), external level at mid-step.
    if (this.forcing) {
      this.forcing(this.timeS + 0.5 * dt, this.forcedLevel)
      this.inflow?.(this.timeS + 0.5 * dt, this.forcedVelocity)
      for (let c = 0; c < this.forced.length; c++) {
        const k = this.forced[c]!
        const cel = this.forcedCelerity[c]!
        const level = this.forcedLevel[c]!
        let q = this.inflow
          ? ((cel * cel) / G) * this.forcedVelocity[c]! + cel * (level - z[k]! - h[k]!)
          : cel * (this.forcedGain[c]! * level - z[k]! - h[k]!)
        const cap = MAX_SPEED_M_S * Math.max(h[k]!, (cel * cel) / G)
        if (q > cap) q = cap
        else if (q < -cap) q = -cap
        const side = this.forcedSide[c]!
        // q is positive inward; M is +east, N is +north.
        if (side === OPEN_WEST) mNew[this.forcedFace[c]!] = q
        else if (side === OPEN_EAST) mNew[this.forcedFace[c]!] = -q
        else if (side === OPEN_NORTH) nNew[this.forcedFace[c]!] = -q
        else nNew[this.forcedFace[c]!] = q
      }
    }
    // Draining-time limiter: scale each cell's outflow to at most its volume.
    const lim = this.limit
    for (let j = 0; j < hh; j++) {
      const ly = dy
      const lN = fw[j]!
      const lS = fw[j + 1]!
      for (let i = 0; i < w; i++) {
        const k = j * w + i
        const fe = j * (w + 1) + i + 1
        const fwst = fe - 1
        let out = 0
        if (mNew[fe]! > 0) out += mNew[fe]! * ly
        if (mNew[fwst]! < 0) out -= mNew[fwst]! * ly
        if (nNew[j * w + i]! > 0) out += nNew[j * w + i]! * lN
        if (nNew[(j + 1) * w + i]! < 0) out -= nNew[(j + 1) * w + i]! * lS
        const avail = h[k]! * this.area[j]!
        lim[k] = out * dt > avail ? avail / (out * dt) : 1
      }
    }
    for (let j = 0; j < hh; j++) {
      for (let i = 1; i < w; i++) {
        const f = j * (w + 1) + i
        const v = mNew[f]!
        if (v !== 0) mNew[f] = v * lim[v > 0 ? j * w + i - 1 : j * w + i]!
      }
    }
    for (let j = 1; j < hh; j++) {
      for (let i = 0; i < w; i++) {
        const f = j * w + i
        const v = nNew[f]!
        if (v !== 0) nNew[f] = v * lim[v > 0 ? f : f - w]!
      }
    }
    for (let c = 0; c < this.forced.length; c++) {
      const side = this.forcedSide[c]!
      const f = this.forcedFace[c]!
      const arr = side === OPEN_WEST || side === OPEN_EAST ? mNew : nNew
      const outward = side === OPEN_WEST || side === OPEN_SOUTH ? arr[f]! < 0 : arr[f]! > 0
      if (outward) arr[f] = arr[f]! * lim[this.forced[c]!]!
    }
    // Mass.
    for (let j = 0; j < hh; j++) {
      const inv = dt / this.area[j]!
      const lN = fw[j]!
      const lS = fw[j + 1]!
      for (let i = 0; i < w; i++) {
        const k = j * w + i
        const fwst = j * (w + 1) + i
        const flux = (mNew[fwst + 1]! - mNew[fwst]!) * dy + nNew[j * w + i]! * lN - nNew[(j + 1) * w + i]! * lS
        const v = h[k]! - inv * flux
        h[k] = v > 0 ? v : 0
      }
    }
    this.timeS += dt
    const mx = this.maxDepth
    for (let k = 0; k < h.length; k++) if (h[k]! > mx[k]!) mx[k] = h[k]!
    this.m = mNew
    this.mNew = m
    this.n = nNew
    this.nNew = n
  }
}
