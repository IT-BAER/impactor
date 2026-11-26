import type { ImpactScar } from '../contracts'

export const MAX_SCARS = 10
/** Outside the rim the uplift falls as (r/R)^-3; it is tapered to zero at this multiple of R. */
export const RIM_FALLOFF_LIMIT = 6

/**
 * Height change in metres at distance r from the crater centre: a paraboloid bowl from
 * -depth at the centre to +rimHeight at the rim radius R, then rimHeight * (r/R)^-3 outside,
 * smoothly tapered to zero at RIM_FALLOFF_LIMIT * R. The GLSL copy lives in tileMaterial.ts.
 */
export function scarProfile(r: number, craterRadius: number, depth: number, rimHeight: number): number {
  if (craterRadius <= 0) return 0
  const q = Math.abs(r) / craterRadius
  if (q <= 1) return -depth + (depth + rimHeight) * q * q
  if (q >= RIM_FALLOFF_LIMIT) return 0
  const t = (q - 1) / (RIM_FALLOFF_LIMIT - 1)
  const taper = 1 - t * t * (3 - 2 * t)
  return rimHeight * q ** -3 * taper
}

/** Radius in metres beyond which a scar changes neither height nor colour. */
export function scarInfluenceRadius(s: ImpactScar): number {
  return Math.max((s.craterDiameterM / 2) * RIM_FALLOFF_LIMIT, s.scorchRadiusM, s.ejectaRadiusM)
}
