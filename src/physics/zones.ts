// zones: rings where each threshold is met, by solving the distance functions.
import type { EffectZone, ImpactResult } from '../contracts'
import { BLAST_THRESHOLDS, overpressure } from './airblast'
import { EJECTA_BLOCKED_BELOW_MT, EJECTA_MAX_RANGE_M, R_EARTH_M } from './constants'
import { ejectaThickness } from './ejecta'
import { modelOf } from './impact'
import { energyMt } from './model'
import { q, src } from './quantity'
import { effectiveMagnitude } from './seismic'
import { horizonDistance, scaledThreshold, THERMAL_THRESHOLDS, thermalExposure } from './thermal'

const MAX_RANGE_M = Math.PI * R_EARTH_M

/** Outermost r in [lo, hi] with f(r) >= threshold: log scan for the last crossing, then bisection. Null if none. */
export function outermostRadius(f: (r: number) => number, threshold: number, lo: number, hi: number): number | null {
  const n = 400
  let last: number | null = null
  for (let i = 0; i <= n; i++) {
    const r = lo * (hi / lo) ** (i / n)
    if (f(r) >= threshold) last = i
  }
  if (last === null) return null
  if (last === n) return hi
  let a = lo * (hi / lo) ** (last / n)
  let b = lo * (hi / lo) ** ((last + 1) / n)
  for (let i = 0; i < 80; i++) {
    const mid = Math.sqrt(a * b)
    if (f(mid) >= threshold) a = mid
    else b = mid
  }
  return a
}

const BLAST_ZONES = ['vehicles-wrecked', 'steel-frame', 'wall-bearing', 'wood-frame', 'glass-shatters', 'glass-may-shatter']
const THERMAL_ZONES = ['clothing', 'burn3', 'burn2', 'burn1']
const EJECTA_ZONES_M = [10, 1, 0.1, 0.01]

export function zones(result: ImpactResult): EffectZone[] {
  const m = modelOf(result)
  const out: EffectZone[] = []
  const c = m.crater
  if (c) out.push({ id: 'crater', kind: 'crater', radiusM: c.finalDiameterM / 2, label: 'Final crater', threshold: q(c.finalDiameterM / 2, 'm', src('collins2005', c.complex ? '(27)' : '(22)')), severity: 5 })
  const fb = m.fireball
  if (fb) {
    out.push({ id: 'fireball', kind: 'fireball', radiusM: fb.radiusM, label: 'Fireball', threshold: q(fb.radiusM, 'm', src('collins2005', '(32)')), severity: 5 })
    const hi = horizonDistance(fb.radiusM)
    for (const id of THERMAL_ZONES) {
      const t = THERMAL_THRESHOLDS.find((x) => x.id === id)
      if (!t) continue
      const thr = scaledThreshold(t, fb.energyJ)
      const r = outermostRadius((d) => thermalExposure(fb, d), thr, 1, hi)
      if (r !== null) out.push({ id: `thermal-${id}`, kind: 'thermal', radiusM: r, label: t.line, threshold: q(thr, 'J/m^2', src('collins2005', '(39), Table 1')), severity: t.severity })
    }
  }
  const b = m.blast
  if (b) {
    for (const id of BLAST_ZONES) {
      const t = BLAST_THRESHOLDS.find((x) => x.id === id)
      if (!t) continue
      const r = outermostRadius((d) => overpressure(b, d), t.pa, 1, MAX_RANGE_M)
      if (r !== null) out.push({ id: `airblast-${id}`, kind: 'airblast', radiusM: r, label: t.line, threshold: q(t.pa, 'Pa', src('collins2005', 'Table 4')), severity: t.severity })
    }
  }
  if (m.magnitude !== null) {
    const M = m.magnitude
    for (const [mmi, meff, sev] of [[8, 6, 4], [6, 5, 3]] as const) {
      const r = outermostRadius((d) => effectiveMagnitude(M, d), meff, 1, MAX_RANGE_M)
      if (r !== null) out.push({ id: `seismic-mmi${mmi}`, kind: 'seismic', radiusM: r, label: `Mercalli ${mmi === 8 ? 'VII-VIII' : 'VI-VII'} or stronger`, threshold: q(meff, '', src('collins2005', '(41), Table 2')), severity: sev })
    }
  }
  if (c) {
    const blocked = energyMt(m.surfaceEnergyJ) < EJECTA_BLOCKED_BELOW_MT
    const limit = blocked ? Math.min(m.fireballRadiusAnyM, EJECTA_MAX_RANGE_M) : EJECTA_MAX_RANGE_M
    const rim = c.finalDiameterM / 2
    for (const th of EJECTA_ZONES_M) {
      const r = Math.cbrt(c.transientDiameterM ** 4 / (112 * th)) // Eq. 47 solved for r
      if (r > rim && r <= limit && ejectaThickness(c.transientDiameterM, r) >= th * (1 - 1e-12))
        out.push({ id: `ejecta-${th}m`, kind: 'ejecta', radiusM: r, label: `Ejecta deposit ${th >= 1 ? `${th} m` : `${th * 100} cm`} or thicker`, threshold: q(th, 'm', src('collins2005', '(47)')), severity: th >= 1 ? 4 : th >= 0.1 ? 3 : 2 })
    }
  }
  return out.sort((a, b2) => a.radiusM - b2.radiusM)
}
