// Seismic effects, Collins et al. (2005) §6, Eqs. 40-42 and Tables 2-3, with the live-code Eq. 41a/41c constants.
import { R_EARTH_PAPER_M, SEISMIC_WAVE_SPEED_MS } from './constants'

/** Eq. 40: Gutenberg-Richter magnitude from the kinetic energy at the surface (J). */
export function richterMagnitude(energyJ: number): number {
  return 0.67 * Math.log10(energyJ) - 5.87
}

/** Eq. 41 with the live constants: 41a uses 0.00238 r + 0.0658 (paper 0.0238 r), 41c uses -3.599 (paper -6.399). */
export function effectiveMagnitude(M: number, distanceM: number): number {
  const rKm = distanceM / 1000
  if (rKm < 60) return M - 0.00238 * rKm + 0.0658
  if (rKm < 700) return M - 0.0048 * rKm - 1.1644
  const deltaDeg = ((distanceM / R_EARTH_PAPER_M) * 180) / Math.PI
  return M - 1.66 * Math.log10(deltaDeg) - 3.599
}

/** Eq. 42 */
export function seismicArrival(distanceM: number): number {
  return distanceM / SEISMIC_WAVE_SPEED_MS
}

/** Table 2 as mapped by the live code (>= 9 gives X-XII, below 2 gives I). */
export function mercalliRange(Meff: number): [number, number] {
  if (Meff >= 9) return [10, 12]
  if (Meff >= 8) return [10, 11]
  if (Meff >= 7) return [9, 10]
  if (Meff >= 6) return [7, 8]
  if (Meff >= 5) return [6, 7]
  if (Meff >= 4) return [4, 5]
  if (Meff >= 3) return [3, 4]
  if (Meff >= 2) return [1, 2]
  return [1, 1]
}

const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII']

export function mercalliLabel([lo, hi]: [number, number]): string {
  return lo === hi ? (ROMAN[lo] as string) : `${ROMAN[lo]}-${ROMAN[hi]}`
}

/** Table 3, abbreviated Modified Mercalli scale (paraphrase). */
const MMI_LINES: Record<number, string> = {
  1: 'Felt by almost nobody, only under ideal conditions.',
  2: 'Felt by a few people at rest, mostly on upper floors.',
  3: 'Clearly felt indoors; parked cars sway a little, like a passing truck.',
  4: 'Felt indoors by many; dishes, windows and doors rattle; parked cars rock.',
  5: 'Felt by nearly all; some dishes and windows break; unstable objects fall.',
  6: 'Felt by all; heavy furniture moves; some plaster falls; slight damage.',
  7: 'Negligible damage to well-designed buildings, considerable damage to poorly built ones; chimneys break.',
  8: 'Considerable damage and partial collapse of ordinary buildings; chimneys, stacks and monuments fall.',
  9: 'Considerable damage even to designed structures; buildings shift off foundations; ground cracks; pipes break.',
  10: 'Most masonry and frame structures destroyed; landslides; rails bent slightly.',
  11: 'As X; rails bent greatly; underground pipelines out of service.',
  12: 'Near-total damage; objects thrown into the air.',
}

/** Effect lines of the MMI range, most severe first. */
export function mercalliLines([lo, hi]: [number, number]): string[] {
  const out: string[] = []
  for (let i = hi; i >= lo; i--) out.push(`${ROMAN[i]}: ${MMI_LINES[i]}`)
  return out
}
