// Air blast: Collins et al. (2005) §8 with the Collins et al. (2017) regular-reflection law, as in the live EIEP code.
import { J_PER_KT, P_AMBIENT_PA, SOUND_SPEED_MS } from './constants'

export interface BlastSource {
  energyJ: number
  /** Signed burst altitude; the live code also uses the negative Eq. 18 value for swarms that reach the ground. */
  altitudeM: number
}

const PX_PA = 75_000
const RX_M = 290

/** Collins et al. 2017 Eq. 7 for a 1 kt burst, scaled distances in m. */
function regularReflection(r1: number, z1: number): number {
  const s = r1 * r1 + z1 * z1
  return 3.14e11 * s ** -1.3 + 1.8e7 * s ** -0.565
}

/** Eq. 54 with the Mach-region crossover r_x = 290 + 0.65 z_b1 (live code; the paper prints 289). */
function machRegion(r1: number, z1: number): number {
  const rx = RX_M + 0.65 * z1
  return ((PX_PA * rx) / (4 * r1)) * (1 + 3 * (rx / r1) ** 1.3)
}

/** True when the live Mach-region law is defined for this source (r_x > 0). */
export function machLawDefined(src: BlastSource): boolean {
  const z1 = src.altitudeM / Math.cbrt(src.energyJ / J_PER_KT)
  return RX_M + 0.65 * z1 > 0
}

/** Peak overpressure (Pa) at ground distance r; Eq. 57 scaling, Eq. 58 Mach boundary, linear blend over 0.00328 z_b1^2. */
export function overpressure(src: BlastSource, distanceM: number): number {
  const k = Math.cbrt(src.energyJ / J_PER_KT)
  const r1 = distanceM / k
  const z1 = src.altitudeM / k
  if (z1 >= 550) return regularReflection(r1, z1)
  const rm = (550 * z1) / (1.2 * (550 - z1))
  const half = 0.5 * 0.00328 * z1 * z1
  if (r1 <= rm - half) return regularReflection(r1, z1)
  if (r1 >= rm + half) return machRegion(r1, z1)
  const w = (r1 - (rm - half)) / (2 * half)
  return (1 - w) * regularReflection(r1, z1) + w * machRegion(r1, z1)
}

/** Eq. 59: peak wind speed behind the shock. */
export function peakWind(pPa: number): number {
  return ((5 * pPa) / (7 * P_AMBIENT_PA)) * SOUND_SPEED_MS / Math.sqrt(1 + (6 * pPa) / (7 * P_AMBIENT_PA))
}

/** Eq. 64 on the slant range from the burst point, as in the live code. */
export function blastArrival(src: BlastSource, distanceM: number): number {
  return Math.hypot(distanceM, src.altitudeM) / SOUND_SPEED_MS
}

/** Inverse of blastArrival; null before the shock reaches the ground. */
export function blastDistanceAt(src: BlastSource, tS: number): number | null {
  const slant = SOUND_SPEED_MS * tS
  if (!(tS > 0) || slant < Math.abs(src.altitudeM)) return null
  return Math.sqrt(slant * slant - src.altitudeM * src.altitudeM)
}

export interface BlastThreshold {
  id: string
  pa: number
  line: string
  severity: 1 | 2 | 3 | 4 | 5
}

/** Table 4 thresholds as printed by the live code, most severe first. */
export const BLAST_THRESHOLDS: readonly BlastThreshold[] = [
  { id: 'vehicles-wrecked', pa: 426_000, line: 'Cars and trucks will be largely displaced and grossly distorted and will require rebuilding before use.', severity: 5 },
  { id: 'girder-bridges', pa: 379_000, line: 'Highway girder bridges will collapse.', severity: 5 },
  { id: 'vehicles-overturned', pa: 297_000, line: 'Cars and trucks will be overturned and displaced, requiring major repairs.', severity: 5 },
  { id: 'steel-frame', pa: 273_000, line: 'Multistory steel-framed office-type buildings will suffer extreme frame distortion, incipient collapse.', severity: 5 },
  { id: 'truss-bridges', pa: 121_000, line: 'Highway truss bridges will collapse.', severity: 4 },
  { id: 'truss-bracing', pa: 100_000, line: 'Highway truss bridges will suffer substantial distortion of bracing.', severity: 4 },
  { id: 'wall-bearing', pa: 42_600, line: 'Multistory wall-bearing buildings will collapse.', severity: 4 },
  { id: 'wall-cracking', pa: 38_500, line: 'Multistory wall-bearing buildings will experience severe cracking and interior partitions will be blown down.', severity: 3 },
  { id: 'wood-frame', pa: 26_800, line: 'Wood frame buildings will almost completely collapse.', severity: 3 },
  { id: 'wood-partitions', pa: 22_900, line: 'Interior partitions of wood frame buildings will be blown down. Roof will be severely damaged.', severity: 3 },
  { id: 'glass-shatters', pa: 6_900, line: 'Glass windows will shatter.', severity: 2 },
  { id: 'glass-may-shatter', pa: 690, line: 'Glass windows may shatter.', severity: 1 },
]

/** Wind above 62 m/s blows down up to 90 % of trees (Collins et al. 2005, §8.3). */
export const TREES_DOWN_WIND_MS = 62
const TREES_LINE = 'Up to 90 percent of trees blown down; remainder stripped of branches and leaves.'

/** Groups where only the most severe line is printed. */
const GROUPS: readonly string[][] = [
  ['vehicles-wrecked', 'vehicles-overturned'],
  ['truss-bridges', 'truss-bracing'],
  ['wall-bearing', 'wall-cracking'],
  ['wood-frame', 'wood-partitions'],
  ['glass-shatters', 'glass-may-shatter'],
]

export function blastDamageLines(pPa: number, windMS: number): string[] {
  const lines: string[] = []
  const used = new Set<number>()
  for (const t of BLAST_THRESHOLDS) {
    if (pPa < t.pa) continue
    const g = GROUPS.findIndex((grp) => grp.includes(t.id))
    if (g >= 0) {
      if (used.has(g)) continue
      used.add(g)
    }
    lines.push(t.line)
  }
  if (windMS >= TREES_DOWN_WIND_MS) lines.push(TREES_LINE)
  return lines
}
