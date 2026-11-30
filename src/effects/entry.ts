import { Group, type Vector3 } from 'three'
import type { EntrySample } from '../contracts'
import { blackbodyRadiance } from './blackbody'
import { cpuSpriteMaterial, trailMaterial } from './materials'
import type { Frame, Part, PartEnv } from './part'
import { mulberry32, seedFrom } from './rng'
import {
  fireballTemperatureK,
  flashCurve,
  headGlowFluxFactor,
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
  VISUAL_TRAIL_TAPER,
  VISUAL_TRAIN_COOL_TAU_S,
} from './schedule'
import { capsuleFlux, chainHalfLength, EMISSIVE_TAIL, SpriteBatch } from './sprites'
import { limitRadiusSlope, TrailNodes, TrailTube } from './trail'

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
  // Dust nodes: the path nodes, the burst point (L = 0) and the head while it flies.
  const nd = n > 0 ? n + 1 : 0
  const dust = new TrailTube(nd + 3, trailMaterial(shared, DUST_ALBEDO_HIGH, DUST_ALBEDO_LOW), 'entry-dust')
  const dustNodes = new TrailNodes(nd + 3)
  const dustU = dust.mesh.material.uniforms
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
    x: new Float64Array(nd),
    y: new Float64Array(nd),
    z: new Float64Array(nd),
    len: new Float64Array(nd),
    t: new Float64Array(nd),
    temp: new Float64Array(nd),
    glowR: new Float64Array(nd),
    glowF: new Float64Array(nd),
    trailR: new Float64Array(nd),
    loss: new Float64Array(nd),
    mix: new Float64Array(nd),
  }
  const pt: [number, number, number] = [0, 0, 0]
  for (let i = 0; i < nd; i++) {
    const L = i < n ? lengthTop * (1 - (i + 0.5) / n) : 0
    const alt = path.altitudeAtLength(L)
    const t = timeAtAltitude(profile, alt) ?? (alt >= topAlt ? (first?.tS ?? 0) : (last?.tS ?? 0))
    sampleProfile(profile, t, smp)
    path.point(L, pt)
    node.x[i] = pt[0]
    node.y[i] = pt[1]
    node.z[i] = pt[2]
    node.len[i] = L
    node.t[i] = t
    node.temp[i] = headTemperatureK(smp.velocityMS)
    node.glowR[i] = headGlowRadiusM(smp)
    node.glowF[i] = headGlowFluxFactor(smp)
    node.trailR[i] = Math.max(trailRadiusM(smp), node.glowR[i]!)
    node.loss[i] = smp.energyLossJPerM
    node.mix[i] = maxLoss > 0 ? Math.sqrt(Math.max(0, smp.energyLossJPerM) / maxLoss) : 0
  }
  limitRadiusSlope(node.len, node.trailR, VISUAL_TRAIL_TAPER)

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
      dustNodes.clear()
      if (active.entryHead && sampleProfile(profile, t, smp)) {
        path.point(path.lengthAtAltitude(smp.altitudeM), pt)
        blackbodyRadiance(headTemperatureK(smp.velocityMS), 1, col)
        const r = headGlowRadiusM(smp)
        const flux = headGlowFluxFactor(smp)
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
              flux / (fr.size * fr.size * HEAD_STRETCH_FLUX),
              0,
            )
          }
        } else {
          // Capsule from the shock front back along the wake, same total flux as the round head.
          const cw = HEAD_WAKE * w
          glow.push(pt[0] + u[0] * cw, pt[1] + u[1] * cw, pt[2] + u[2] * cw, u[0] * (cw + w), u[1] * (cw + w), u[2] * (cw + w), w, col[0], col[1], col[2], flux / HEAD_STRETCH_FLUX, 0)
        }
        const wa = AUREOLE_SIZE * w
        glow.push(pt[0], pt[1], pt[2], 0, 0, 0, wa, col[0], col[1], col[2], AUREOLE_FRACTION * flux, 0)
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
          glow.push(node.x[i]!, node.y[i]!, node.z[i]!, u[0] * hl, u[1] * hl, u[2] * hl, w, col[0], col[1], col[2], node.glowF[i]!, 0)
        }
      }
      if (active.dustTrail) {
        // The rising airburst cloud carries the low end of the trail (the burst point, L = 0) into its centre;
        // the pull fades up the path over a few rise heights, so the tube bends instead of breaking.
        let jx = 0
        let jy = 0
        let jz = 0
        let jl = 1
        let cloudR = 0
        // The part of the trail drawn into the cloud is the cloud's dust and fades with its optical depth.
        let cloudVis = 1
        // A ballistic vapour plume rises through the low-density wake and sweeps the trail away inside it.
        let sweepH = 0
        let sweepV = 0
        let sweepZ = 0
        const pl = s.plume
        const ageEnd = t - (node.t[nd - 1] ?? 0)
        if (pl && t > 0 && ageEnd > 0) {
          const st = plumeState(pl, t)
          if (pl.ballistic) {
            // Swept dust stays gone after the dome falls back: sweep with its largest extent so far (apex, far ring).
            for (const ts of [t, pl.liftS + pl.riseS, pl.liftS + Math.SQRT2 * pl.riseS]) {
              if (ts > t) continue
              const e = ts === t ? st : plumeState(pl, ts)
              sweepH = Math.max(sweepH, e.radiusH)
              sweepV = Math.max(sweepV, e.radiusV)
            }
            sweepZ = st.centerZ
          }
          const [wx, wy] = windAt(node.z[nd - 1]!)
          jx = -node.x[nd - 1]! - wx * ageEnd
          jy = -node.y[nd - 1]! - wy * ageEnd
          jz = st.centerZ - node.z[nd - 1]!
          jl = Math.max(3 * pl.radiusM, 3 * Math.hypot(jx, jy, jz))
          cloudR = 0.5 * st.radiusV
          if (!pl.ballistic) cloudVis = Math.min(1, st.sigma * st.radiusV)
        }
        for (let i = 0; i < nd; i++) {
          const age = t - node.t[i]!
          if (age < 0) continue
          const k = 1 - smooth(0, jl, node.len[i]!)
          const r0 = node.trailR[i]! + VISUAL_DUST_SPREAD_MS * age
          // Dust drawn into the cloud takes its thickness, also when the cloud has flattened below the trail width.
          const r = cloudR > 0 ? r0 + k * k * (cloudR - r0) : r0
          const z = node.z[i]!
          let fade = smooth(0, 1.5, age) * Math.exp(-age / VISUAL_DUST_TRAIL_TAU_S) * (1 - k * k * (1 - cloudVis))
          if (sweepH > 0) {
            const dz = Math.max(0, z - sweepZ) / sweepV
            fade *= smooth(0.8, 1.2, Math.hypot(node.x[i]! / sweepH, node.y[i]! / sweepH, dz))
          }
          const [wx, wy] = windAt(z)
          dustNodes.push(
            node.x[i]! + wx * age + k * jx,
            node.y[i]! + wy * age + k * jy,
            z + k * jz,
            node.x[i]!,
            node.y[i]!,
            z,
            r,
            trailOpticalDepth(node.loss[i]!, r),
            fade,
            node.mix[i]!,
          )
        }
        // Fresh dust right behind the head, transparent at age 0, so the tube ends at the head without a step.
        if (active.entryHead && sampleProfile(profile, t, smp)) {
          path.point(path.lengthAtAltitude(smp.altitudeM), pt)
          const r = Math.max(trailRadiusM(smp), headGlowRadiusM(smp))
          const m = maxLoss > 0 ? Math.sqrt(Math.max(0, smp.energyLossJPerM) / maxLoss) : 0
          dustNodes.push(pt[0], pt[1], pt[2], pt[0], pt[1], pt[2], r, trailOpticalDepth(smp.energyLossJPerM, r), 0, m)
        }
      }
      dustNodes.capEnds()
      dust.update(dustNodes, [f.camLocal.x, f.camLocal.y, f.camLocal.z])
      ;(dustU.uCamLocal!.value as Vector3).copy(f.camLocal)
      dustU.uTime!.value = t
      glow.end()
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
