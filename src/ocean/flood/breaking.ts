import { GRAVITY_M_S2 } from '../constants'

const G = GRAVITY_M_S2
/** Breaker index H_b / d_b of a solitary wave (McCowan 1894, Phil. Mag. 38:351-358). */
export const BREAKER_INDEX = 0.78
/** Korycansky & Lynett 2007 (GJI 170:1076; LPSC 38 #1227 Fig. 2): R/H0 is constant below this Iribarren number. */
export const RUNUP_PLATEAU = 0.22
/** Surging waves do not break above this deep-water Iribarren number (Battjes 1974, Proc. 14th ICCE 466-480). */
export const SURGING_IRIBARREN = 3.3

function positive(name: string, v: number): void {
  if (!(v > 0) || !Number.isFinite(v)) throw new RangeError(`${name} must be finite and > 0, got ${v}`)
}

/** Linear deep-water wavelength L0 = g T^2 / (2 pi). */
export function deepWaterWavelengthM(periodS: number): number {
  positive('period', periodS)
  return (G * periodS * periodS) / (2 * Math.PI)
}

/** kh of linear waves of this period at depth h: omega^2 = g k tanh(kh), Newton from the long-wave guess. */
function waveNumberDepth(depthM: number, periodS: number): number {
  const a = ((2 * Math.PI) / periodS) ** 2 * (depthM / G)
  let y = Math.max(Math.sqrt(a), a)
  for (let i = 0; i < 50; i++) {
    const t = Math.tanh(y)
    const dy = (y * t - a) / (t + y * (1 - t * t))
    y -= dy
    if (Math.abs(dy) < 1e-12 * y) break
  }
  return y
}

/** Linear shoaling coefficient H / H0 = sqrt(Cg0 / Cg) at depth h (energy-flux conservation). */
export function shoalingCoefficient(depthM: number, periodS: number): number {
  positive('depth', depthM)
  positive('period', periodS)
  const kh = waveNumberDepth(depthM, periodS)
  if (kh > 20) return 1
  const n = 0.5 * (1 + (2 * kh) / Math.sinh(2 * kh))
  // Cg / Cg0 = 2 n c / c0 = 2 n tanh(kh).
  return Math.sqrt(1 / (2 * n * Math.tanh(kh)))
}

/** Breaker height from deep-water height and wavelength (Komar & Gaughan 1972, Proc. 13th ICCE 405-418). */
export function breakerHeightM(deepHeightM: number, deepWavelengthM: number): number {
  positive('deep-water height', deepHeightM)
  positive('deep-water wavelength', deepWavelengthM)
  return 0.56 * deepHeightM * (deepHeightM / deepWavelengthM) ** -0.2
}

/** Depth where the shoaling wave breaks: breaker height over the McCowan index. */
export function breakingDepthM(deepHeightM: number, deepWavelengthM: number): number {
  return breakerHeightM(deepHeightM, deepWavelengthM) / BREAKER_INDEX
}

/** Deep-water Iribarren number xi = s / sqrt(H0 / L0) (Battjes 1974). */
export function iribarren(slope: number, deepHeightM: number, deepWavelengthM: number): number {
  positive('slope', slope)
  positive('deep-water height', deepHeightM)
  positive('deep-water wavelength', deepWavelengthM)
  return slope / Math.sqrt(deepHeightM / deepWavelengthM)
}

/**
 * Maximum run-up of a breaking impact wave train: R / H0 = max(0.22, xi), s = mean slope shoreward of the breaking
 * point (Korycansky & Lynett 2007, Boussinesq runs with breaking). Infinity for surging (non-breaking) waves.
 */
export function impactRunupM(deepHeightM: number, deepWavelengthM: number, slope: number): number {
  const xi = iribarren(slope, deepHeightM, deepWavelengthM)
  return xi >= SURGING_IRIBARREN ? Number.POSITIVE_INFINITY : deepHeightM * Math.max(RUNUP_PLATEAU, xi)
}
