// Ejecta deposit, Collins et al. (2005) §7, Eqs. 47 and 49-53.
import { EJECTA_MAX_RANGE_M, G_E, R_EARTH_M } from './constants'

/** Eq. 47: ejecta thickness at distance r from the crater centre. */
export function ejectaThickness(transientDiameterM: number, distanceM: number): number {
  return transientDiameterM ** 4 / (112 * distanceM ** 3)
}

/** Eqs. 49-52: ballistic arrival time for a 45 degree ejection angle; null beyond the stated 10,000 km validity. */
export function ejectaArrival(distanceM: number): number | null {
  if (!(distanceM > 0) || distanceM > EJECTA_MAX_RANGE_M) return null
  const R = R_EARTH_M
  const D = distanceM / R
  const tanHalf = Math.tan(D / 2)
  const ve2 = (2 * G_E * R * tanHalf) / (1 + tanHalf) // Eq. 52
  const x = ve2 / (G_E * R)
  let e = Math.sqrt(0.5 * ((x - 1) ** 2 + 1)) // Eq. 50
  if (x <= 1) e = -e
  const a = ve2 / (2 * G_E * (1 - e * e)) // Eq. 51
  return (
    ((2 * a ** 1.5) / Math.sqrt(G_E * R * R)) *
    (2 * Math.atan(Math.sqrt((1 - e) / (1 + e)) * Math.tan(D / 4)) - (e * Math.sqrt(1 - e * e) * Math.sin(D / 2)) / (1 + e * Math.cos(D / 2)))
  )
}

/**
 * Earliest arrival of ejecta at a range on the sphere: the near-grazing orbit at circular speed sqrt(g R), the lower
 * bound of the orbits of Eqs. 50-52 at any launch angle. Fronts of the hot ejecta of giant impacts use it; the
 * antipode is reached after pi sqrt(R / g), about 42 min.
 */
export function firstArrival(distanceM: number): number {
  return Math.min(Math.max(distanceM, 0), Math.PI * R_EARTH_M) / Math.sqrt(G_E * R_EARTH_M)
}

/** Inverse of ejectaArrival (monotone in distance); null before the first arrival or after the 10,000 km limit. */
export function ejectaDistanceAt(tS: number): number | null {
  if (!(tS > 0)) return null
  const tMax = ejectaArrival(EJECTA_MAX_RANGE_M) as number
  if (tS > tMax) return null
  let lo = 1e-3
  let hi = EJECTA_MAX_RANGE_M
  for (let i = 0; i < 100; i++) {
    const mid = 0.5 * (lo + hi)
    if ((ejectaArrival(mid) as number) < tS) lo = mid
    else hi = mid
  }
  return 0.5 * (lo + hi)
}

/** Eq. 53: mean fragment diameter (m); D_fr and r in km inside the law. */
export function meanFragmentDiameter(finalDiameterM: number, distanceM: number): number {
  const DfrKm = finalDiameterM / 1000
  const dc = 2400 * (DfrKm / 2) ** -1.62
  return dc * (DfrKm / (2 * (distanceM / 1000))) ** 2.65
}
