/** Auto-exposure parameters; EV here is log2 of the linear exposure multiplier. */
export interface ExposureParams {
  /** Reference scene: metered log2 luminance `refLog2` gets exposure `refEv` (EV). */
  refLog2: number
  refEv: number
  /** Metered EV deviation from the reference that is not compensated (sunlit orbit vs. ground stays put). */
  toleranceEv: number
  /** EV of exposure change per EV of metered excess beyond the tolerance (1 = keeps mid-grey constant). */
  strength: number
  /**
   * Uniform scenes (a cloud deck, a desert) keep most of their brightness, as a white deck should look white:
   * below `uniformKneeEv` of excess they are darkened by `uniformStrength` only, returning to `strength` by
   * `uniformRejoinEv`. Uniform means the log2 arithmetic mean exceeds the log2 average by at most
   * `uniformSpreadEv`; from `contrastSpreadEv` (a fireball or bolide in view) the plain strength applies.
   */
  uniformStrength: number
  uniformKneeEv: number
  uniformRejoinEv: number
  uniformSpreadEv: number
  contrastSpreadEv: number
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
  // Metered spreads (session 62b37cb2): cloud deck, desert, orbit and Vienna 0.04-0.4 EV; frames with the
  // bolide or fireball in view 2.4-3.5 EV. A cloud deck meters +2.9 EV over the reference.
  uniformStrength: 0.4,
  uniformKneeEv: 2.5,
  uniformRejoinEv: 5,
  uniformSpreadEv: 0.6,
  contrastSpreadEv: 1.5,
  // Eleven stops: a planet under 2300 K rock vapour shows its colour; 5000 K fireballs stay white.
  minEv: Math.log2(10) - 11,
  maxEv: Math.log2(10),
  tauBrighten: 1.5,
  tauDarken: 0.8,
  tauFlash: 0.08,
  flashEv: 1.5,
}

/**
 * Exposure EV for a metered log2 luminance, relative to the reference scene, clamped to the EV range.
 * `spreadEv` is log2(arithmetic mean) - log2 average of the scene; without it the scene counts as high-contrast.
 */
export function targetEv(meterLog2: number, p: ExposureParams, spreadEv = Infinity): number {
  const dev = meterLog2 - p.refLog2
  const excess = dev > p.toleranceEv ? dev - p.toleranceEv : dev < -p.toleranceEv ? dev + p.toleranceEv : 0
  const uniform = 1 - smoothstep(p.uniformSpreadEv, p.contrastSpreadEv, spreadEv)
  const relief = (p.strength - p.uniformStrength) * Math.min(Math.max(excess, 0), p.uniformKneeEv) *
    (1 - smoothstep(p.uniformKneeEv, p.uniformRejoinEv, excess))
  return Math.min(p.maxEv, Math.max(p.minEv, p.refEv - p.strength * excess + uniform * relief))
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
