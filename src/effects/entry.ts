import { Group } from 'three'
import type { EntrySample } from '../contracts'
import { blackbodyRadiance } from './blackbody'
import { cpuSpriteMaterial } from './materials'
import type { Frame, Part, PartEnv } from './part'
import { mulberry32, seedFrom } from './rng'
import {
  fireballTemperatureK,
  flashCurve,
  headGlowRadiusM,
  headTemperatureK,
  plumeState,
  sampleProfile,
  timeAtAltitude,
  trailOpticalDepth,
  trailRadiusM,
  VISUAL_DUST_SPREAD_MS,
  VISUAL_DUST_TRAIL_TAU_S,
  VISUAL_ION_TAU_S,
  VISUAL_TRAIN_COOL_TAU_S,
} from './schedule'
import { capsuleFlux, chainHalfLength, EMISSIVE_TAIL, SMOKE_END_LENGTH, SMOKE_TAIL, SpriteBatch } from './sprites'

/** Sunlit meteoric smoke high on the path is pale grey; the energetic low part carries brown soot and dust. */
const DUST_ALBEDO_HIGH = [0.5, 0.48, 0.45] as const
const DUST_ALBEDO_LOW = [0.3, 0.26, 0.22] as const
/** Sprite half width that holds the flux of a uniform disc of radius r under the emissive falloff (integral 0.17 pi). */
const DISC_TO_SPRITE = 2.43
/** Glare around a source brighter than the sky: forward scattering in the air plus the eye or lens point spread. */
const AUREOLE_FRACTION = 1e-3
const AUREOLE_SIZE = 2.5
/** Core half length of the luminous head behind the shock front, in head half widths (visual estimate). */
const HEAD_WAKE = 1.5
/** Flux of the stretched head relative to the round sprite it replaces; colours are divided by it. */
const HEAD_STRETCH_FLUX = capsuleFlux(1, 1 + HEAD_WAKE) / capsuleFlux(1, 1)
/** Temperature the wake gas cools towards while it still glows (dull red). */
const TRAIN_FLOOR_K = 900

function smooth(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

/** Light drift of trail dust by an assumed wind profile with height (visual, not physics). */
function windAt(z: number): [number, number] {
  return [6 + 6e-4 * z, 3 * Math.sin(z / 6000)]
}

/** Entry head, fragment swarm after breakup, glowing train and persistent dust trail. */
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
    temp: new Float64Array(n),
    glowR: new Float64Array(n),
    trailR: new Float64Array(n),
    loss: new Float64Array(n),
    mix: new Float64Array(n),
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
    node.temp[i] = headTemperatureK(smp.velocityMS)
    node.glowR[i] = headGlowRadiusM(smp)
    node.trailR[i] = Math.max(trailRadiusM(smp), node.glowR[i]!)
    node.loss[i] = smp.energyLossJPerM
    node.mix[i] = maxLoss > 0 ? Math.sqrt(Math.max(0, smp.energyLossJPerM) / maxLoss) : 0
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
        blackbodyRadiance(headTemperatureK(smp.velocityMS), 1, col)
        const r = headGlowRadiusM(smp)
        const w = DISC_TO_SPRITE * r
        if (active.fragments) {
          // After breakup the light comes from a swarm spread over the current (pancake) diameter.
          const spread = 0.5 * smp.diameterM + r
          const fw = w / Math.sqrt(nf)
          for (const fr of frag) {
            const c = Math.cos(fr.phi) * fr.r * spread
            const sn = Math.sin(fr.phi) * fr.r * spread
            const al = fr.along * 1.5 * spread
            const fwi = fw * fr.size
            const cw = HEAD_WAKE * fwi
            glow.push(
              pt[0] + e1[0] * c + e2[0] * sn + u[0] * (al + cw),
              pt[1] + e1[1] * c + e2[1] * sn + u[1] * (al + cw),
              pt[2] + e1[2] * c + e2[2] * sn + u[2] * (al + cw),
              u[0] * (cw + fwi),
              u[1] * (cw + fwi),
              u[2] * (cw + fwi),
              fwi,
              col[0],
              col[1],
              col[2],
              1 / (fr.size * fr.size * HEAD_STRETCH_FLUX),
              0,
            )
          }
        } else {
          // Capsule from the shock front back along the wake, same total flux as the round head.
          const cw = HEAD_WAKE * w
          glow.push(pt[0] + u[0] * cw, pt[1] + u[1] * cw, pt[2] + u[2] * cw, u[0] * (cw + w), u[1] * (cw + w), u[2] * (cw + w), w, col[0], col[1], col[2], 1 / HEAD_STRETCH_FLUX, 0)
        }
        const wa = AUREOLE_SIZE * w
        glow.push(pt[0], pt[1], pt[2], 0, 0, 0, wa, col[0], col[1], col[2], AUREOLE_FRACTION, 0)
      }
      if (active.ionTrail) {
        for (let i = 0; i < n; i++) {
          const age = t - node.t[i]!
          if (age < 0) continue
          const eps = 0.5 * Math.exp(-age / VISUAL_ION_TAU_S)
          const T = TRAIN_FLOOR_K + (node.temp[i]! - TRAIN_FLOOR_K) * Math.exp(-age / VISUAL_TRAIN_COOL_TAU_S)
          blackbodyRadiance(T, eps, col)
          if (col[0] < 1e-3) continue
          // Capsules along the path at the gas radiance; the chain overlap keeps the column continuous.
          const w = DISC_TO_SPRITE * node.glowR[i]! * (1 + 0.6 * age)
          const hl = chainHalfLength(spacing, w, EMISSIVE_TAIL)
          glow.push(node.x[i]!, node.y[i]!, node.z[i]!, u[0] * hl, u[1] * hl, u[2] * hl, w, col[0], col[1], col[2], 1, 0)
        }
      }
      if (active.dustTrail) {
        for (let i = 0; i < n; i++) {
          const age = t - node.t[i]!
          if (age < 0) continue
          const r = node.trailR[i]! + VISUAL_DUST_SPREAD_MS * age
          // Capsules overlap where the trail is wider than the node spacing; the optical depth is split so the
          // overlapping sprites add up to tau (premultiplied over-blending multiplies transmittances).
          const hl = chainHalfLength(spacing, r, SMOKE_TAIL)
          const share = Math.min(1, spacing / (2 * (hl - r) + SMOKE_END_LENGTH * r))
          const tau = trailOpticalDepth(node.loss[i]!, r) * share
          const a = Math.min(0.97, 1 - Math.exp(-tau)) * smooth(0, 1.5, age) * Math.exp(-age / VISUAL_DUST_TRAIL_TAU_S)
          if (a < 0.004) continue
          const z = node.z[i]!
          const [wx, wy] = windAt(z)
          // Wind shear bends the trail: the axis follows the drifted neighbours.
          const j0 = Math.max(0, i - 1)
          const j1 = Math.min(n - 1, i + 1)
          const [w0x, w0y] = windAt(node.z[j0]!)
          const [w1x, w1y] = windAt(node.z[j1]!)
          const a0 = Math.max(0, t - node.t[j0]!)
          const a1 = Math.max(0, t - node.t[j1]!)
          const dx = node.x[j1]! + w1x * a1 - node.x[j0]! - w0x * a0
          const dy = node.y[j1]! + w1y * a1 - node.y[j0]! - w0y * a0
          const dz = node.z[j1]! - node.z[j0]!
          const dl = Math.hypot(dx, dy, dz)
          const k = dl > 0 ? hl / dl : 0
          const m = node.mix[i]!
          dust.push(
            node.x[i]! + wx * age,
            node.y[i]! + wy * age,
            z,
            dx * k,
            dy * k,
            dz * k,
            r,
            DUST_ALBEDO_HIGH[0] + (DUST_ALBEDO_LOW[0] - DUST_ALBEDO_HIGH[0]) * m,
            DUST_ALBEDO_HIGH[1] + (DUST_ALBEDO_LOW[1] - DUST_ALBEDO_HIGH[1]) * m,
            DUST_ALBEDO_HIGH[2] + (DUST_ALBEDO_LOW[2] - DUST_ALBEDO_HIGH[2]) * m,
            a,
            (i * 0.137) % 1,
          )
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

/** Impact or burst flash: glare around the fireball at its blackbody radiance, from the flash time curve. */
export function createFlash(env: PartEnv): Part {
  const s = env.schedule
  const group = new Group()
  group.name = 'flash'
  const batch = new SpriteBatch(2, cpuSpriteMaterial('emissive', env.shared), 'flash-glow')
  group.add(batch.mesh)
  const col: [number, number, number] = [0, 0, 0]
  const [px, py, pz] = s.flash.point
  const p = s.plume
  return {
    object: group,
    update(f: Frame): void {
      group.visible = f.active.flash
      batch.begin()
      if (f.active.flash) {
        const c = flashCurve(s, f.tS)
        const T = p ? fireballTemperatureK(p, f.tS) : 6000
        const r = p ? plumeState(p, f.tS).radiusH : s.flash.scaleM
        const z = pz > 0 ? pz : 0.6 * r
        blackbodyRadiance(T, 1, col)
        // Without a fireball volume the core itself is drawn here.
        if (!p) batch.push(px, py, z, 0, 0, 0, DISC_TO_SPRITE * r, col[0], col[1], col[2], c, 0)
        batch.push(px, py, z, 0, 0, 0, AUREOLE_SIZE * r, col[0], col[1], col[2], AUREOLE_FRACTION * c, 0)
      }
      batch.end()
    },
    dispose(): void {
      batch.dispose()
    },
  }
}
