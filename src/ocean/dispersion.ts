import type { TsunamiSource } from '../contracts/impact'
import type { GeoGrid } from '../contracts/ocean'
import { EARTH_RADIUS_M, GRAVITY_M_S2 as G } from './constants'
import { cellAreaM2, greatCircleDistanceM } from './grid'
import { axisSmoothing, cavityInitialEta, MIN_RADIUS_CELLS, SMOOTHING_PASSES } from './source'

const DEG = Math.PI / 180

// Bessel J0, J1: rational fits for |x| < 8 and Hankel asymptotic fits beyond (Press et al. 1992, Numerical Recipes
// in C, 2nd ed., section 6.5); absolute error about 1e-8.
export function besselJ0(x: number): number {
  const ax = Math.abs(x)
  if (ax < 8) {
    const y = x * x
    const a = 57568490574.0 + y * (-13362590354.0 + y * (651619640.7 + y * (-11214424.18 + y * (77392.33017 + y * -184.9052456))))
    const b = 57568490411.0 + y * (1029532985.0 + y * (9494680.718 + y * (59272.64853 + y * (267.8532712 + y))))
    return a / b
  }
  const z = 8 / ax
  const y = z * z
  const xx = ax - 0.785398164
  const a = 1 + y * (-0.1098628627e-2 + y * (0.2734510407e-4 + y * (-0.2073370639e-5 + y * 0.2093887211e-6)))
  const b = -0.1562499995e-1 + y * (0.1430488765e-3 + y * (-0.6911147651e-5 + y * (0.7621095161e-6 - y * 0.934935152e-7)))
  return Math.sqrt(0.636619772 / ax) * (Math.cos(xx) * a - z * Math.sin(xx) * b)
}

export function besselJ1(x: number): number {
  const ax = Math.abs(x)
  if (ax < 8) {
    const y = x * x
    const a = x * (72362614232.0 + y * (-7895059235.0 + y * (242396853.1 + y * (-2972611.439 + y * (15704.4826 + y * -30.16036606)))))
    const b = 144725228442.0 + y * (2300535178.0 + y * (18583304.74 + y * (99447.43394 + y * (376.9991397 + y))))
    return a / b
  }
  const z = 8 / ax
  const y = z * z
  const xx = ax - 2.356194491
  const a = 1 + y * (0.183105e-2 + y * (-0.3516396496e-4 + y * (0.2457520174e-5 + y * -0.240337019e-6)))
  const b = 0.04687499995 + y * (-0.2002690873e-3 + y * (0.8449199096e-5 + y * (-0.88228987e-6 + y * 0.105787412e-6)))
  const v = Math.sqrt(0.636619772 / ax) * (Math.cos(xx) * a - z * Math.sin(xx) * b)
  return x < 0 ? -v : v
}

/** J2 = 2 J1 / x - J0; power series below |x| = 1, where the recurrence cancels. */
export function besselJ2(x: number): number {
  if (Math.abs(x) < 1) {
    const y = x * x
    return (y / 8) * (1 - (y / 12) * (1 - (y / 32) * (1 - y / 60)))
  }
  return (2 * besselJ1(x)) / x - besselJ0(x)
}

/** Parabolic cavity: depth D_C (m, positive) and radius R_C (m); the lip reaches R_D = sqrt(2) R_C. */
export interface Cavity {
  radiusM: number
  depthM: number
}

/**
 * Hankel spectrum F(k) of u(r) = D_C (1 - r^2 / R_C^2), r <= sqrt(2) R_C (Ward & Asphaug 2000, Icarus 145:64-78,
 * Eq. 4 with R_D = sqrt(2) R_C). Small k R_C uses the series, where the two Bessel terms cancel.
 */
export function cavitySpectrum(k: number, cav: Cavity): number {
  const a = k * cav.radiusM
  const r2 = cav.radiusM * cav.radiusM
  if (a < 0.05) return 8 * Math.PI * cav.depthM * r2 * (a * a / 48 - (a * a * a * a) / 384)
  const x = Math.SQRT2 * a
  return ((8 * Math.PI * cav.depthM) / (k * k)) * (besselJ2(x) - (a * besselJ1(x)) / (2 * Math.SQRT2))
}

/** Linear water-wave frequency omega = sqrt(g k tanh(k h)). */
export function waveOmega(k: number, depthM: number): number {
  return Math.sqrt(G * k * Math.tanh(k * depthM))
}

/** Group velocity u = c (1/2 + k h / sinh(2 k h)) (WA2000 Eq. 5a). */
export function groupVelocity(k: number, depthM: number): number {
  const kh = k * depthM
  const c = waveOmega(k, depthM) / k
  return c * (0.5 + (kh > 300 ? 0 : kh / Math.sinh(2 * kh)))
}

/** Wavenumber of the first spectral peak, k = 2 pi / (2.11 R_C): it carries the peak amplitude (WA2000 Eq. 5). */
export function peakWavenumber(radiusM: number): number {
  return (2 * Math.PI) / (2.11 * radiusM)
}

/** Arrival of the peak wave, t_max = r / u(k_max, h) (WA2000 Eq. 5a). */
export function peakArrivalS(rM: number, radiusM: number, depthM: number): number {
  return rM / groupVelocity(peakWavenumber(radiusM), depthM)
}

/** Wavenumber with frequency omega in depth h (Newton on omega^2 = g k tanh(k h)). */
export function wavenumberOf(omega: number, depthM: number): number {
  let k = Math.max((omega * omega) / G, omega / Math.sqrt(G * depthM))
  for (let n = 0; n < 50; n++) {
    const t = Math.tanh(k * depthM)
    const f = G * k * t - omega * omega
    const df = G * t + G * k * depthM * (1 - t * t)
    const dk = f / df
    k -= dk
    if (Math.abs(dk) < 1e-12 * k) break
  }
  return k
}

/** Linear shoaling S_L = sqrt(u(omega, h) / u(omega, h_s)) (WA2000 Eq. 19); Green law (h / h_s)^(1/4) for long waves. */
export function shoalingFactor(omega: number, depthM: number, coastDepthM: number): number {
  return Math.sqrt(groupVelocity(wavenumberOf(omega, depthM), depthM) / groupVelocity(wavenumberOf(omega, coastDepthM), coastDepthM))
}

export interface WaveOptions {
  /** false: non-dispersive omega = k sqrt(g h), as in the shallow-water solver. Default true. */
  dispersive?: boolean
  /** Upper wavenumber of the integral (rad/m); default 10 peak wavenumbers. */
  kMax?: number
  /** Drop components above this frequency (rad/s), as WA2003 Fig. 2 drops periods under 90 s. */
  maxOmega?: number
  /** Replaces the frequency omega(k), e.g. the discrete relation of the solver grid. */
  omega?: (k: number) => number
  /** Replaces the parabolic cavity spectrum F(k) (transform of the depression u = -eta). */
  spectrum?: (k: number) => number
}

interface Modes {
  amp: Float64Array
  omega: Float64Array
}

/**
 * Terms of eta(r, t) = -(1/2 pi) Int k F(k) J0(k r) cos(omega t) dk (WA2000 Eq. 3; eta up = -u_z), midpoint rule with
 * the spacing chosen so the periodic images of the wavenumber sum lie beyond 4 (r + c t_end).
 */
function modes(rM: number, tEndS: number, cav: Cavity, depthM: number, o: WaveOptions): Modes {
  const c0 = Math.sqrt(G * depthM)
  const kMax = o.kMax ?? 10 * peakWavenumber(cav.radiusM)
  const dk = (2 * Math.PI) / (4 * (rM + c0 * tEndS + 2 * Math.SQRT2 * cav.radiusM))
  const n = Math.ceil(kMax / dk)
  const amp = new Float64Array(n)
  const omega = new Float64Array(n)
  for (let i = 0; i < n; i++) {
    const k = (i + 0.5) * dk
    const w = o.omega ? o.omega(k) : o.dispersive === false ? k * c0 : waveOmega(k, depthM)
    omega[i] = w
    if (o.maxOmega !== undefined && w > o.maxOmega) continue
    amp[i] = (-k * (o.spectrum ? o.spectrum(k) : cavitySpectrum(k, cav)) * besselJ0(k * rM) * dk) / (2 * Math.PI)
  }
  return { amp, omega }
}

function sumAt(m: Modes, tS: number): { re: number; im: number } {
  let re = 0
  let im = 0
  for (let i = 0; i < m.amp.length; i++) {
    const a = m.amp[i]!
    if (a === 0) continue
    const p = m.omega[i]! * tS
    re += a * Math.cos(p)
    im -= a * Math.sin(p)
  }
  return { re, im }
}

/** Surface elevation and its envelope (WA2003 Eq. 11, Hilbert transform) at distance r and time t on uniform depth. */
export function cavityWave(rM: number, tS: number, cav: Cavity, depthM: number, o: WaveOptions = {}): { etaM: number; envelopeM: number } {
  const s = sumAt(modes(rM, tS, cav, depthM, o), tS)
  return { etaM: s.re, envelopeM: Math.hypot(s.re, s.im) }
}

/** Phasor scan of sum a e^(-i omega t) over n steps from t0. */
function scan(m: Modes, t0: number, dt: number, n: number, out: (step: number, re: number, im: number) => void): void {
  const len = m.amp.length
  const zr = new Float64Array(len)
  const zi = new Float64Array(len)
  const cr = new Float64Array(len)
  const ci = new Float64Array(len)
  for (let i = 0; i < len; i++) {
    const w = m.omega[i]!
    zr[i] = m.amp[i]! * Math.cos(w * t0)
    zi[i] = -m.amp[i]! * Math.sin(w * t0)
    cr[i] = Math.cos(w * dt)
    ci[i] = -Math.sin(w * dt)
  }
  for (let s = 0; s < n; s++) {
    let re = 0
    let im = 0
    for (let i = 0; i < len; i++) {
      const a = zr[i]!
      const b = zi[i]!
      re += a
      im += b
      zr[i] = a * cr[i]! - b * ci[i]!
      zi[i] = a * ci[i]! + b * cr[i]!
    }
    out(s, re, im)
  }
}

/**
 * Highest crest at distance r over all time: a coarse envelope scan finds the wave packet, then a fine scan at 1/12 of
 * the shortest period resolves the crest inside it.
 */
export function maxCrest(rM: number, cav: Cavity, depthM: number, o: WaveOptions = {}): { etaM: number; tS: number } {
  const c0 = Math.sqrt(G * depthM)
  const rD = 2 * Math.SQRT2 * cav.radiusM
  const dispersive = o.dispersive !== false
  const kPeak = peakWavenumber(cav.radiusM)
  const t0 = Math.max(0, (rM - rD) / c0)
  const t1 = dispersive ? (1.5 * rM) / groupVelocity(kPeak, depthM) + rD / c0 : (rM + rD) / c0
  const m = modes(rM, t1, cav, depthM, o)
  const omegaPeak = dispersive ? waveOmega(kPeak, depthM) : kPeak * c0
  const dtC = Math.PI / omegaPeak / 2
  const nC = Math.ceil((t1 - t0) / dtC) + 1
  const env = new Float64Array(nC)
  let envMax = 0
  scan(m, t0, dtC, nC, (s, re, im) => {
    env[s] = Math.hypot(re, im)
    envMax = Math.max(envMax, env[s]!)
  })
  let omegaTop = 0
  for (let i = 0; i < m.omega.length; i++) if (m.amp[i] !== 0) omegaTop = Math.max(omegaTop, m.omega[i]!)
  const dtF = (2 * Math.PI) / omegaTop / 12
  let best = { etaM: -Infinity, tS: t0 }
  for (let s = 0; s < nC; s++) {
    if (env[s]! < 0.7 * envMax) continue
    let e = s
    while (e + 1 < nC && env[e + 1]! >= 0.7 * envMax) e++
    const a = t0 + (s - 1) * dtC
    const n = Math.ceil(((e - s + 2) * dtC) / dtF) + 1
    scan(m, a, dtF, n, (q, re) => {
      if (re > best.etaM) best = { etaM: re, tS: a + q * dtF }
    })
    s = e
  }
  return best
}

export interface DispersionCorrection {
  /**
   * Multiplier for the long-wave solver's eta at distance r from the impact and still depth h_s there: dispersive crest
   * over the crest of the solver's own initial condition without dispersion, times S_L (WA2000 Eq. 19) over Green law.
   */
  factor(rM: number, coastDepthM: number): number
  /** Crest of the solver-equivalent non-dispersive wave on a flat ocean (m). */
  referenceM(rM: number): number
  /** Crest of the dispersive wave on a flat ocean (m). */
  dispersiveM(rM: number): number
  /** Arrival of the peak wave (s), WA2000 Eq. 5a. */
  peakArrivalS(rM: number): number
  /** Period of the peak wave at the impact depth (s), WA2000 Eq. 5b. */
  periodS: number
  /** Distance range of the table; outside it the end values hold. */
  rangeM: [number, number]
}

const TABLE_POINTS = 12
/** Midpoint directions over a quarter turn; the crest is smooth and symmetric in the wave direction. */
const CREST_DIRECTIONS = 4

/** Grid geometry only; the elevation data is not needed. */
export type GridShape = Pick<GeoGrid, 'width' | 'height' | 'westDeg' | 'southDeg' | 'eastDeg' | 'northDeg'>

/**
 * The solver's own initial condition as a spectrum: cavityInitialEta (widening, cell average, smoothing, volume
 * rescaling) on a flat patch of the grid's cells around the source, azimuth-averaged, F(k) = sum (-eta) A J0(k r),
 * cut at the grid Nyquist wavenumber. The cavity is the widened one (time window and peak wavenumber of maxCrest).
 * options use omega = k c. crest(r, dt) is the linear ring-mean crest with the solver's discrete relation (forward-
 * backward C-grid) sin(omega dt / 2) = c dt sqrt(sin^2(kx dx / 2) / dx^2 + sin^2(ky dy / 2) / dy^2): the mean over wave
 * directions of the crest along each, since a ring mean of per-cell maxima averages direction-dependent crests.
 * It follows the solver's flat-ocean ring-mean crest in the linear regime (dispersion.test.ts).
 */
export function solverReference(source: TsunamiSource, grid: GridShape): { cavity: Cavity; options: WaveOptions; crest(rM: number, dtS: number): number } {
  const cav: Cavity = { radiusM: source.cavityRadiusM, depthM: source.cavityDepthM }
  if (!(source.waterDepthM > 0 && cav.radiusM > 0 && cav.depthM > 0)) throw new RangeError('water depth and cavity must be positive')
  const dLatDeg = (grid.northDeg - grid.southDeg) / grid.height
  const dLonDeg = (grid.eastDeg - grid.westDeg) / grid.width
  const dyM = EARTH_RADIUS_M * DEG * dLatDeg
  const dxM = EARTH_RADIUS_M * DEG * dLonDeg * Math.cos(source.center.latDeg * DEG)
  const rW = Math.max(cav.radiusM, MIN_RADIUS_CELLS * Math.max(dxM, dyM))
  const lat0 = source.center.latDeg
  const reachM = Math.SQRT2 * rW
  const margin = SMOOTHING_PASSES * axisSmoothing(Math.min(dxM, dyM), Math.max(dxM, dyM)).subPasses + 3
  const halfRows = Math.ceil(reachM / dyM) + margin
  const cosEdge = Math.cos(Math.min(85, Math.abs(lat0) + halfRows * dLatDeg) * DEG)
  const halfCols = Math.ceil(reachM / (EARTH_RADIUS_M * DEG * dLonDeg * cosEdge)) + margin
  const southDeg = Math.max(-89, lat0 - halfRows * dLatDeg)
  const height = Math.round((Math.min(89, lat0 + halfRows * dLatDeg) - southDeg) / dLatDeg)
  const width = 2 * halfCols
  const westDeg = source.center.lonDeg - halfCols * dLonDeg
  const patch: GeoGrid = {
    width,
    height,
    westDeg,
    eastDeg: westDeg + width * dLonDeg,
    southDeg,
    northDeg: southDeg + height * dLatDeg,
    data: new Float32Array(width * height).fill(-source.waterDepthM),
  }
  const eta0 = cavityInitialEta(patch, source, new Uint8Array(width * height).fill(1))
  const rs: number[] = []
  const ws: number[] = []
  let supportM = rW
  for (let j = 0; j < height; j++) {
    const latDeg = patch.northDeg - (j + 0.5) * dLatDeg
    const area = cellAreaM2(patch, j)
    for (let i = 0; i < width; i++) {
      const e = eta0[j * width + i]!
      if (e === 0) continue
      const r = greatCircleDistanceM(source.center, { latDeg, lonDeg: westDeg + (i + 0.5) * dLonDeg })
      rs.push(r)
      ws.push(-e * area)
      supportM = Math.max(supportM, r)
    }
  }
  // F oscillates in k on the scale 2 pi / support; 32 table points per period keep linear interpolation within 0.5 %.
  const kMax = Math.PI / Math.max(dxM, dyM)
  const dkT = (2 * Math.PI) / (32 * supportM)
  const table = new Float64Array(Math.ceil(kMax / dkT) + 2)
  for (let n = 0; n < table.length; n++) {
    let f = 0
    for (let c = 0; c < rs.length; c++) f += ws[c]! * besselJ0(n * dkT * rs[c]!)
    table[n] = f
  }
  const spectrum = (k: number) => {
    const x = Math.min(table.length - 1.000001, k / dkT)
    const n = Math.floor(x)
    return table[n]! + (x - n) * (table[n + 1]! - table[n]!)
  }
  const c0 = Math.sqrt(G * source.waterDepthM)
  const options: WaveOptions = { dispersive: false, kMax, spectrum }
  const cavity = { radiusM: rW, depthM: cav.depthM * (cav.radiusM / rW) ** 2 }
  const directionOmega = (dtS: number, th: number) => (k: number) =>
    (2 / dtS) * Math.asin(Math.min(1, c0 * dtS * Math.hypot(Math.sin((k * Math.cos(th) * dxM) / 2) / dxM, Math.sin((k * Math.sin(th) * dyM) / 2) / dyM)))
  return {
    cavity,
    options,
    crest(rM, dtS) {
      let s = 0
      for (let a = 0; a < CREST_DIRECTIONS; a++) s += maxCrest(rM, cavity, source.waterDepthM, { ...options, omega: directionOmega(dtS, ((a + 0.5) * Math.PI) / (2 * CREST_DIRECTIONS)) }).etaM
      return s / CREST_DIRECTIONS
    },
  }
}

/** Largest distance from the source to the grid edge (corners and the source meridian), at most half the globe. */
export function farthestM(source: TsunamiSource, grid: GridShape): number {
  let far = 0
  for (const lat of [grid.southDeg, grid.northDeg]) {
    for (const lon of [grid.westDeg, grid.eastDeg, source.center.lonDeg]) far = Math.max(far, greatCircleDistanceM(source.center, { latDeg: lat, lonDeg: lon }))
  }
  return Math.min(far, Math.PI * EARTH_RADIUS_M)
}

/** WA2000 linear dispersive crest over the solver crest, as a log-log table over the grid's distance range. */
export function dispersionCorrection(source: TsunamiSource, grid: GridShape): DispersionCorrection {
  const h = source.waterDepthM
  const cav: Cavity = { radiusM: source.cavityRadiusM, depthM: source.cavityDepthM }
  const ref = solverReference(source, grid)
  const grid0 = ref.cavity
  const refOpts = ref.options
  const rW = grid0.radiusM
  const r0 = 4 * Math.SQRT2 * rW
  const r1 = Math.max(2 * r0, farthestM(source, grid))
  const logR: number[] = []
  const logD: number[] = []
  const logL: number[] = []
  for (let i = 0; i < TABLE_POINTS; i++) {
    const r = r0 * (r1 / r0) ** (i / (TABLE_POINTS - 1))
    logR.push(Math.log(r))
    logD.push(Math.log(Math.max(1e-6, maxCrest(r, cav, h).etaM)))
    logL.push(Math.log(Math.max(1e-6, maxCrest(r, grid0, h, refOpts).etaM)))
  }
  const interp = (ys: number[], rM: number) => {
    const x = Math.min(logR[TABLE_POINTS - 1]!, Math.max(logR[0]!, Math.log(Math.max(rM, 1))))
    let i = 0
    while (i < TABLE_POINTS - 2 && x > logR[i + 1]!) i++
    const f = (x - logR[i]!) / (logR[i + 1]! - logR[i]!)
    return Math.exp(ys[i]! + f * (ys[i + 1]! - ys[i]!))
  }
  const kPeak = peakWavenumber(cav.radiusM)
  const omega = waveOmega(kPeak, h)
  return {
    factor(rM, coastDepthM) {
      const f = interp(logD, rM) / interp(logL, rM)
      if (!(coastDepthM > 0)) return f
      return (f * shoalingFactor(omega, h, coastDepthM)) / (h / coastDepthM) ** 0.25
    },
    referenceM: (rM) => interp(logL, rM),
    dispersiveM: (rM) => interp(logD, rM),
    peakArrivalS: (rM) => peakArrivalS(rM, cav.radiusM, h),
    periodS: (2 * Math.PI) / omega,
    rangeM: [r0, r1],
  }
}
