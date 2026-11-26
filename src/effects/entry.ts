import { Group } from 'three'
import type { EntrySample } from '../contracts'
import { blackbodyRgb } from './blackbody'
import { cpuSpriteMaterial } from './materials'
import type { Frame, Part, PartEnv } from './part'
import { mulberry32, seedFrom } from './rng'
import {
  flashCurve,
  headHaloM,
  headIntensity,
  headTemperatureK,
  sampleProfile,
  timeAtAltitude,
  VISUAL_DUST_SPREAD_MS,
  VISUAL_DUST_TRAIL_TAU_S,
  VISUAL_ION_TAU_S,
} from './schedule'
import { SpriteBatch } from './sprites'

const DUST_ALBEDO = [0.42, 0.4, 0.37] as const

function smooth(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

/** Light drift of trail dust by an assumed wind profile with height (visual, not physics). */
function windAt(z: number): [number, number] {
  return [6 + 3e-4 * z, 2 * Math.sin(z / 6000)]
}

/** Entry head, fragment swarm after breakup, ionised trail and persistent dust trail. */
export function createEntry(env: PartEnv): Part {
  const { schedule: s, result, budget, shared } = env
  const profile = result.entry.profile
  const path = s.path
  const u = path.up
  const group = new Group()
  group.name = 'entry'

  const n = profile.length >= 2 ? budget.trailNodes : 0
  const nf = s.breakupS !== null ? budget.fragments : 0
  const glow = new SpriteBatch(2 + nf + n, cpuSpriteMaterial('emissive', shared), 'entry-glow')
  const dust = new SpriteBatch(Math.max(1, n), cpuSpriteMaterial('smoke', shared), 'entry-dust')
  group.add(dust.mesh, glow.mesh)

  const smp: EntrySample = { tS: 0, altitudeM: 0, velocityMS: 0, diameterM: 0, energyLossJPerM: 0 }
  const first = profile[0]
  const last = profile[profile.length - 1]
  const topAlt = first?.altitudeM ?? 0
  const lengthTop = path.lengthAtAltitude(topAlt)
  const spacing = n > 0 ? lengthTop / n : 0
  let maxLoss = 0
  for (const p of profile) maxLoss = Math.max(maxLoss, p.energyLossJPerM)

  const node = {
    x: new Float64Array(n),
    y: new Float64Array(n),
    z: new Float64Array(n),
    t: new Float64Array(n),
    intensity: new Float64Array(n),
    temp: new Float64Array(n),
    halo: new Float64Array(n),
    diam: new Float64Array(n),
    dust: new Float64Array(n),
  }
  const pt: [number, number, number] = [0, 0, 0]
  for (let i = 0; i < n; i++) {
    const L = lengthTop * (1 - (i + 0.5) / n)
    const alt = path.altitudeAtLength(L)
    const t = timeAtAltitude(profile, alt) ?? (alt >= topAlt ? (first?.tS ?? 0) : (last?.tS ?? 0))
    sampleProfile(profile, t, smp)
    path.point(L, pt)
    node.x[i] = pt[0]
    node.y[i] = pt[1]
    node.z[i] = pt[2]
    node.t[i] = t
    node.intensity[i] = headIntensity(smp)
    node.temp[i] = headTemperatureK(smp.velocityMS)
    node.halo[i] = headHaloM(smp)
    node.diam[i] = smp.diameterM
    node.dust[i] = maxLoss > 0 ? Math.sqrt(Math.max(0, smp.energyLossJPerM) / maxLoss) : 0
  }

  // Basis across the path for the fragment swarm.
  let e1: [number, number, number] = [u[1], -u[0], 0]
  const l1 = Math.hypot(e1[0], e1[1])
  e1 = l1 > 1e-6 ? [e1[0] / l1, e1[1] / l1, 0] : [1, 0, 0]
  const e2: [number, number, number] = [u[1] * e1[2] - u[2] * e1[1], u[2] * e1[0] - u[0] * e1[2], u[0] * e1[1] - u[1] * e1[0]]
  const rng = mulberry32(seedFrom(`fragments:${result.scenario.impactor.diameterM}`))
  const frag = Array.from({ length: nf }, () => ({
    r: Math.sqrt(rng()),
    phi: rng() * Math.PI * 2,
    along: rng(),
    size: 0.5 + rng(),
  }))
  const d0 = first?.diameterM ?? 1
  const col: [number, number, number] = [0, 0, 0]

  return {
    object: group,
    update(f: Frame): void {
      const { tS: t, active } = f
      group.visible = active.entryHead || active.ionTrail || active.dustTrail
      glow.begin()
      dust.begin()
      if (active.entryHead && sampleProfile(profile, t, smp)) {
        path.point(path.lengthAtAltitude(smp.altitudeM), pt)
        const I = headIntensity(smp)
        blackbodyRgb(headTemperatureK(smp.velocityMS), col)
        const halo = headHaloM(smp)
        const core = 1.5 * smp.diameterM
        const coreAlpha = active.fragments ? Math.min(1, Math.max(0.25, d0 / smp.diameterM)) : 1
        glow.push(pt[0], pt[1], pt[2], u[0] * core * 1.5, u[1] * core * 1.5, u[2] * core * 1.5, core, col[0] * I * 2, col[1] * I * 2, col[2] * I * 2, coreAlpha, 0)
        const hl = halo * 1.8
        glow.push(pt[0] + u[0] * halo * 0.6, pt[1] + u[1] * halo * 0.6, pt[2] + u[2] * halo * 0.6, u[0] * hl, u[1] * hl, u[2] * hl, halo, col[0] * I * 0.35, col[1] * I * 0.35, col[2] * I * 0.35, 1, 0)
        if (active.fragments) {
          const spread = 0.5 * smp.diameterM
          const fw = Math.max((1.5 * d0) / Math.cbrt(nf), 0.06 * halo)
          const fi = (1.5 * I) / Math.sqrt(nf)
          for (const fr of frag) {
            const c = Math.cos(fr.phi) * fr.r * spread
            const sn = Math.sin(fr.phi) * fr.r * spread
            const al = fr.along * 1.2 * smp.diameterM
            const w = fw * fr.size
            glow.push(
              pt[0] + e1[0] * c + e2[0] * sn + u[0] * al,
              pt[1] + e1[1] * c + e2[1] * sn + u[1] * al,
              pt[2] + e1[2] * c + e2[2] * sn + u[2] * al,
              u[0] * w * 3,
              u[1] * w * 3,
              u[2] * w * 3,
              w,
              col[0] * fi,
              col[1] * fi,
              col[2] * fi,
              1,
              0,
            )
          }
        }
      }
      if (active.ionTrail) {
        for (let i = 0; i < n; i++) {
          const age = t - node.t[i]!
          if (age < 0) continue
          const a = Math.exp(-age / VISUAL_ION_TAU_S)
          if (a < 2e-3) continue
          blackbodyRgb(Math.max(1500, node.temp[i]! * (0.75 - 0.25 * Math.min(1, age / 5))), col)
          const I = 0.5 * node.intensity[i]! * a
          const w = 0.35 * node.halo[i]! * (1 + 0.3 * age)
          const hl = Math.max(0.8 * spacing, w)
          glow.push(node.x[i]!, node.y[i]!, node.z[i]!, u[0] * hl, u[1] * hl, u[2] * hl, w, col[0] * I, col[1] * I, col[2] * I, 1, 0)
        }
      }
      if (active.dustTrail) {
        for (let i = 0; i < n; i++) {
          const age = t - node.t[i]!
          if (age < 0) continue
          const a = 0.8 * node.dust[i]! * smooth(0, 3, age) * Math.exp(-age / VISUAL_DUST_TRAIL_TAU_S)
          if (a < 0.004) continue
          const z = node.z[i]!
          const [wx, wy] = windAt(z)
          const w = 0.5 * node.halo[i]! + 2 * node.diam[i]! + VISUAL_DUST_SPREAD_MS * age
          const hl = Math.max(0.75 * spacing, w)
          dust.push(node.x[i]! + wx * age, node.y[i]! + wy * age, z, u[0] * hl, u[1] * hl, u[2] * hl, w, DUST_ALBEDO[0], DUST_ALBEDO[1], DUST_ALBEDO[2], a, (i * 0.137) % 1)
        }
      }
      glow.end()
      dust.end()
    },
    dispose(): void {
      glow.dispose()
      dust.dispose()
    },
  }
}

/** Impact or burst flash at the burst point, from the flash time curve. */
export function createFlash(env: PartEnv): Part {
  const s = env.schedule
  const group = new Group()
  group.name = 'flash'
  const batch = new SpriteBatch(2, cpuSpriteMaterial('emissive', env.shared), 'flash-glow')
  group.add(batch.mesh)
  const col: [number, number, number] = [0, 0, 0]
  const [px, py, pz] = s.flash.point
  const R = s.flash.scaleM
  const lift = pz > 0 ? 0 : 0.3 * R
  return {
    object: group,
    update(f: Frame): void {
      group.visible = f.active.flash
      batch.begin()
      if (f.active.flash) {
        const c = flashCurve(s, f.tS)
        blackbodyRgb(6000 + 8000 * c, col)
        const core = 30 * c
        const wide = 1.5 * Math.pow(c, 1.5)
        const rc = R * (0.6 + 0.6 * (1 - c))
        batch.push(px, py, pz + lift, 0, 0, 0, rc, col[0] * core, col[1] * core, col[2] * core, 1, 0)
        batch.push(px, py, pz + lift, 0, 0, 0, 5 * R, col[0] * wide, col[1] * wide, col[2] * wide, 1, 0)
      }
      batch.end()
    },
    dispose(): void {
      batch.dispose()
    },
  }
}
