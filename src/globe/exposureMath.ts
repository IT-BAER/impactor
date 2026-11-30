/** Auto-exposure parameters; EV here is log2 of the linear exposure multiplier. */
export interface ExposureParams {
  /** Reference scene: metered log2 luminance `refLog2` gets exposure `refEv` (EV). */
  refLog2: number
  refEv: number
  /** Metered EV deviation from the reference that is not compensated (sunlit orbit vs. ground stays put). */
  toleranceEv: number
  /** EV of exposure change per EV of metered excess beyond the tolerance (1 = keeps mid-grey constant). */
  strength: number
  minEv: number
  maxEv: number
  /** Time constants in seconds: exposure rising (scene got darker), falling, and falling on a flash. */
  tauBrighten: number
  tauDarken: number
  tauFlash: number
  /** Exposure drop (EV) at which the flash constant takes over fully; blending starts at half of it. */
  flashEv: number
}

export const DEFAULT_EXPOSURE: ExposureParams = {
  // Vienna 19 km top-down (Nov, 11 UTC) metered -5.4 and looked right at the old fixed exposure 10.
  refLog2: -5.4,
  refEv: Math.log2(10),
  // A small dead band keeps the exposure from pumping; brighter scenes (high summer sun ~1.5 EV, orbit ~1.5 EV,
  // noon Sahara ~3.6 EV above) are brought back towards the same mid-grey like a camera would.
  toleranceEv: 0.5,
  strength: 1.3,
  // Eleven stops: a planet under 2300 K rock vapour shows its colour; 5000 K fireballs stay white.
  minEv: Math.log2(10) - 11,
  maxEv: Math.log2(10),
  tauBrighten: 1.5,
  tauDarken: 0.8,
  tauFlash: 0.08,
  flashEv: 1.5,
}

/** Exposure EV for a metered log2 luminance, relative to the reference scene, clamped to the EV range. */
export function targetEv(meterLog2: number, p: ExposureParams): number {
  const dev = meterLog2 - p.refLog2
  const excess = dev > p.toleranceEv ? dev - p.toleranceEv : dev < -p.toleranceEv ? dev + p.toleranceEv : 0
  return Math.min(p.maxEv, Math.max(p.minEv, p.refEv - p.strength * excess))
}

function smoothstep(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

/** One exponential adaptation step; GLSL twin: adaptShader in exposure.ts. */
export function adaptEv(current: number, target: number, dtS: number, p: ExposureParams): number {
  if (!(dtS > 0)) return current
  const d = target - current
  const tau = d > 0 ? p.tauBrighten : p.tauDarken + (p.tauFlash - p.tauDarken) * smoothstep(p.flashEv * 0.5, p.flashEv, -d)
  return current + d * (1 - Math.exp(-dtS / tau))
}
