import { Group, Matrix4, Object3D, PerspectiveCamera, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import type { EffectContext, ImpactResult, QualityPreset, Quantity, Unit } from '../contracts'
import { physics } from '../physics'
import { modelOf } from '../physics/impact'
import { effectsFixtures, fixtureFrontRadiusM } from './fixtures'
import { createImpactVisual } from './index'
import { blackbodyLuminanceRel, blackbodyRadiance, SUN_IRRADIANCE_TOA } from './blackbody'
import { NIGHT_AMBIENT, type SharedUniforms, updateLighting } from './materials'
import { billboardBasis, capsuleFlux, chainHalfLength, EMISSIVE_DISC_FLUX, EMISSIVE_LINE_FLUX, EMISSIVE_TAIL, emissiveFalloff } from './sprites'
import { limitRadiusSlope, TRAIL_SEG_STRIDE, trailColumn, TrailNodes, trailSegments } from './trail'
import {
  activeEffects,
  buildSchedule,
  condensationShellAlpha,
  curtainState,
  EARTH_RADIUS_M,
  ejectaArrivalS,
  flashCurve,
  FLAT_HAZE_LIMIT_M,
  G,
  headGlowFluxFactor,
  headGlowRadiusM,
  headGlowUncappedRadiusM,
  plumeState,
  plumeVeilShare,
  shockShellRadiusM,
  type SubEffect,
  trailOpticalDepth,
  trailRadiusM,
  VISUAL_DUST_SPREAD_MS,
  VISUAL_GLOW_SCALE_HEIGHTS,
  VISUAL_TRAIL_WIDTH_FRAC,
  visualFireball,
} from './schedule'

function fixture(id: string): ImpactResult {
  const f = effectsFixtures().find((x) => x.id === id)
  if (!f) throw new Error(`missing fixture ${id}`)
  return f.result
}

function q(value: number, unit: Unit): Quantity {
  return { value, unit, source: { id: 'fixture', note: 'test data' } }
}

function burnup(): ImpactResult {
  const r = structuredClone(fixture('airburst20m'))
  r.regime = 'burnup'
  r.entry.airburstAltitudeM = null
  r.fireball = null
  r.entry.profile = r.entry.profile.filter((p) => p.altitudeM >= 60_000)
  const last = r.entry.profile[r.entry.profile.length - 1]!.tS
  for (const p of r.entry.profile) p.tS -= last
  return r
}

/** A 1000 km body at 20 km/s: outside the scaling laws, so no crater or fireball. */
function planetScale(): ImpactResult {
  const r = structuredClone(fixture('chicxulub10km'))
  r.regime = 'planetScale'
  r.scenario.impactor.diameterM = 1e6
  r.scenario.entry.velocityMS = 20_000
  r.crater = null
  r.fireball = null
  r.entry.surfaceVelocityMS = null
  return r
}

function on(result: ImpactResult, tS: number): SubEffect[] {
  const s = buildSchedule(result, fixtureFrontRadiusM(result))
  const a = activeEffects(s, tS)
  return (Object.keys(a) as SubEffect[]).filter((k) => a[k]).sort()
}

function makeCtx(result: ImpactResult, quality: QualityPreset = 'medium'): EffectContext {
  const camera = new PerspectiveCamera(50, 16 / 9, 1, 1e8)
  // ENU at lat 0 / lon 0: east = +Y, north = +Z, up = +X, origin on the equator.
  const enu = new Matrix4().set(0, 0, 1, 6378137, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1)
  camera.position.set(6378137 + 3000, -40_000, 2000)
  camera.lookAt(6378137, 0, 0)
  camera.updateMatrixWorld()
  return {
    root: new Group(),
    camera,
    enu,
    sunDirection: new Vector3(0.6, -0.5, 0.62).normalize(),
    quality,
    frontRadiusM: fixtureFrontRadiusM(result),
  }
}

function snapshot(root: Object3D): unknown[] {
  const out: unknown[] = []
  root.traverse((o) => {
    const entry: Record<string, unknown> = {
      name: o.name,
      visible: o.visible,
      p: o.position.toArray(),
      s: o.scale.toArray(),
    }
    const m = o as Object3D & {
      material?: { uniforms?: Record<string, { value: unknown }>; side?: number; depthTest?: boolean }
      geometry?: { attributes: Record<string, { array: ArrayLike<number> }>; instanceCount?: number }
    }
    if (m.material?.uniforms) {
      const u: Record<string, unknown> = {}
      for (const [k, v] of Object.entries(m.material.uniforms)) {
        const val = v.value as { toArray?: () => number[]; isTexture?: boolean } | number
        if (typeof val === 'number') u[k] = val
        else if (val && typeof val === 'object' && 'toArray' in val && !val.isTexture) u[k] = val.toArray!()
      }
      entry.u = u
      entry.side = m.material.side
      entry.depthTest = m.material.depthTest
    }
    if (m.geometry?.instanceCount !== undefined) {
      const n = m.geometry.instanceCount
      entry.n = n
      for (const [k, a] of Object.entries(m.geometry.attributes)) {
        if (k === 'position' || k === 'uv' || k === 'normal') continue
        const itemSize = (a as unknown as { itemSize: number }).itemSize
        entry[k] = Array.from(a.array).slice(0, n * itemSize)
      }
    }
    out.push(entry)
  })
  return out
}

describe('sub-effect timing per regime', () => {
  it('airburst: entry before 0, flash and fireball after, no crater effects', () => {
    const r = fixture('airburst20m')
    expect(on(r, -3)).toEqual(expect.arrayContaining(['entryHead', 'ionTrail', 'dustTrail', 'fragments']))
    expect(on(r, -3)).not.toContain('flash')
    const early = on(r, 0.01)
    expect(early).toEqual(expect.arrayContaining(['flash', 'fireball', 'shock']))
    expect(early).not.toContain('entryHead')
    for (const t of [0.01, 10, 600]) {
      const a = on(r, t)
      expect(a).not.toContain('ejecta')
      expect(a).not.toContain('waterCavity')
      expect(a).not.toContain('haze')
    }
    expect(on(r, 120)).toContain('dustTrail')
    expect(on(r, 120)).not.toContain('flash')
  })

  it('ground on land: ejecta, shock, then dust column and haze for hours', () => {
    const r = fixture('stony1kmLand')
    expect(on(r, -1)).toContain('entryHead')
    const a = on(r, 1)
    expect(a).toEqual(expect.arrayContaining(['flash', 'fireball', 'ejecta', 'shock']))
    expect(a).not.toContain('waterCavity')
    expect(on(r, 3 * 3600)).toContain('haze')
    expect(on(r, 3 * 3600)).not.toContain('fireball')
    expect(on(r, 30 * 3600)).toEqual([])
  })

  it('ocean: water cavity, crown and steam; reduced ejecta', () => {
    const r = fixture('stony1kmOcean')
    const a = on(r, 5)
    expect(a).toEqual(expect.arrayContaining(['waterCavity', 'crown', 'fireball']))
    const s = buildSchedule(r, fixtureFrontRadiusM(r))
    expect(s.water).not.toBeNull()
    expect(on(r, s.water!.steamStartS + 1)).toContain('steam')
    expect(s.ejecta?.strength ?? 0).toBeLessThan(1)
    expect(on(fixture('stony1kmLand'), 5)).not.toContain('crown')
  })

  it('burnup: entry only, no fireball, shock or crater effects', () => {
    const r = burnup()
    expect(on(r, -1)).toContain('entryHead')
    for (const t of [0.01, 5, 100]) {
      const a = on(r, t)
      for (const k of ['fireball', 'shock', 'ejecta', 'haze', 'waterCavity'] as const) expect(a).not.toContain(k)
    }
  })

  it('planet scale: no meteor dust trail, and a flash of body size for the contact time L/v', () => {
    const r = planetScale()
    for (const t of [r.entry.profile[0]!.tS + 1, -0.5, 0, 60, 3600]) expect(on(r, t)).not.toContain('dustTrail')
    const s = buildSchedule(r, fixtureFrontRadiusM(r))
    expect(s.flash.scaleM).toBeCloseTo(0.5e6, 0)
    expect(s.flash.tau2S).toBeCloseTo(1e6 / 20_000, 6)
    expect(on(r, 40)).toContain('flash')
  })

  it('planet scale: glowing ejecta from a capped Eq. 21 transient crater, front at the circular speed sqrt(gR)', () => {
    const r = planetScale()
    const front = fixtureFrontRadiusM(r)
    const e = buildSchedule(r, front).ejecta!
    expect(e).not.toBeNull()
    const Rt = Math.min(modelOf(r).bareTransientM / 2, EARTH_RADIUS_M / 4)
    expect(e.transientRadiusM).toBeCloseTo(Rt, 3)
    expect(e.maxRangeM).toBeCloseTo(Math.min(8 * Rt, EARTH_RADIUS_M / 2), 3)
    expect(e.strength).toBe(1)
    const vc = Math.sqrt(G * EARTH_RADIUS_M)
    expect(ejectaArrivalS(e, 2e6)).toBeCloseTo(2e6 / vc, 6)
    for (const v of [e.excavationS, e.fallbackFadeS, e.endS]) expect(Number.isFinite(v) && v > 0).toBe(true)
    expect(curtainState(e, 250, front).baseRadiusM).toBeCloseTo(250 * vc, 0)
    expect(on(r, 60)).toContain('ejecta')
    expect(on(r, 600)).toContain('ejecta')
  })

  it('nothing from the impact is active before entry starts', () => {
    const r = fixture('iron50m')
    const s = buildSchedule(r, fixtureFrontRadiusM(r))
    expect(on(r, s.entryStartS - 1)).toEqual([])
  })
})

describe('physical visual quantities', () => {
  it('blackbody luminance is 1 at the solar temperature and falls steeply when cooling', () => {
    expect(blackbodyLuminanceRel(5772)).toBeCloseTo(1, 3)
    expect(blackbodyLuminanceRel(10_000)).toBeGreaterThan(3)
    expect(blackbodyLuminanceRel(1500)).toBeLessThan(1e-4)
    expect(blackbodyLuminanceRel(2000)).toBeGreaterThan(blackbodyLuminanceRel(1500))
  })

  it('airburst without a physics fireball gets the Glasstone-Dolan estimate', () => {
    const r = structuredClone(fixture('airburst20m'))
    r.fireball = null
    r.entry.releasedEnergyJ.value = 11_700 * 4.184e12
    const fb = visualFireball(r)!
    expect(fb.radiusM.value).toBeCloseTo(61 * Math.pow(11_700, 0.4), 0)
    expect(fb.maxRadiationTimeS.value).toBeCloseTo(0.0417 * Math.pow(11_700, 0.44), 3)
    expect(buildSchedule(r, fixtureFrontRadiusM(r)).plume).not.toBeNull()
    expect(visualFireball(fixture('iron50m'))).toEqual(fixture('iron50m').fireball)
  })

  it('a giant impact hands the fireball glow to the rock-vapour layer once its front passes the fireball', () => {
    const r = structuredClone(fixture('chicxulub10km'))
    const fb = r.fireball!
    fb.radiusM.value = 6.8e6
    fb.maxRadiationTimeS.value = 340
    fb.irradiationDurationS.value = 88_000
    expect(visualFireball(r)!.irradiationDurationS.value).toBe(88_000)
    r.vapor = {
      energyJ: q(1.2e27, 'J'),
      temperatureK: q(2300, 'K'),
      glowS: q(1.5e6, 's'),
      oceanShare: q(0.25, ''),
      meltShare: q(0, ''),
    }
    const handoverS = 6.8e6 / Math.sqrt(G * 6_371_000)
    expect(visualFireball(r)!.irradiationDurationS.value).toBeCloseTo(handoverS, 6)
    expect(visualFireball(r)!.radiusM).toEqual(fb.radiusM)
    const plume = buildSchedule(r, fixtureFrontRadiusM(r)).plume!
    expect(plumeState(plume, 1200).temperatureK).toBeLessThan(2500)
  })

  it('a water layer far thinner than the impactor has no water phase', () => {
    const r = structuredClone(fixture('stony1kmOcean'))
    r.water!.depthM = 0.75
    expect(buildSchedule(r, fixtureFrontRadiusM(r)).water).toBeNull()
    expect(buildSchedule(fixture('stony1kmOcean'), fixtureFrontRadiusM(fixture('stony1kmOcean'))).water).not.toBeNull()
  })

  it('trail opacity grows with energy deposition and thins as it spreads', () => {
    expect(trailOpticalDepth(1e12, 800)).toBeGreaterThan(1)
    expect(trailOpticalDepth(1e6, 800)).toBeLessThan(0.05)
    expect(trailOpticalDepth(1e10, 2000)).toBeLessThan(trailOpticalDepth(1e10, 500))
  })

  it('a buoyant cloud rises fast first and settles (Glasstone-Dolan 1 Mt table shape); a blown-out plume rises ballistically', () => {
    const r = structuredClone(fixture('airburst20m'))
    r.fireball = null
    r.entry.releasedEnergyJ.value = 11_700 * 4.184e12
    const p = buildSchedule(r, fixtureFrontRadiusM(r)).plume!
    expect(p.ballistic).toBe(false)
    const frac = (pp: typeof p, x: number): number => (plumeState(pp, pp.liftS + x * pp.riseS).centerZ - pp.burstAltM) / (pp.stabHeightM - pp.burstAltM)
    expect(frac(p, 0.25)).toBeGreaterThan(0.45)
    expect(frac(p, 0.25)).toBeLessThan(0.65)
    expect(frac(p, 0.55)).toBeGreaterThan(0.75)
    expect(frac(p, 1)).toBeCloseTo(1, 6)
    const c = fixture('chicxulub10km')
    const pc = buildSchedule(c, fixtureFrontRadiusM(c)).plume!
    expect(pc.ballistic).toBe(true)
    // Ballistic dome at the apex: base sqrt(3) H and top H above the fireball radius.
    const apex = plumeState(pc, pc.liftS + pc.riseS)
    expect((apex.radiusH - apex.radiusV) / (pc.stabHeightM - pc.burstAltM)).toBeCloseTo(Math.sqrt(3) - 1, 6)
  })

  it('the ejecta curtain is optically thick near the crater and fades out before the last ejecta land', () => {
    const r = fixture('stony1kmLand')
    const front = fixtureFrontRadiusM(r)
    const e = buildSchedule(r, front).ejecta!
    const at = (k: number) => curtainState(e, e.table!.timeAtRadius(k * e.maxRangeM)!, front)
    const near = curtainState(e, e.table!.timeAtRadius(3 * e.transientRadiusM)!, front)
    expect(near.tau).toBeGreaterThan(10)
    expect(at(0.9).tau).toBeLessThan(near.tau)
    expect(at(0.97).alpha).toBeLessThan(0.5 * at(0.6).alpha)
    expect(at(0.6).alpha).toBeGreaterThan(0.5)
  })

  it('the ejecta curtain never shrinks back to the crater and is gone once the last ballistic ejecta have landed', () => {
    for (const [d, rho, u] of [
      [50, 7800, 12_800],
      [1000, 3000, 20_000],
    ] as const) {
      const r = physics.computeImpact({
        impactor: { diameterM: d, densityKgM3: rho },
        entry: { velocityMS: u, angleDeg: 45, azimuthDeg: 60 },
        target: { point: { latDeg: 35, lonDeg: -111 }, rock: 'sedimentary', waterDepthM: 0 },
      })
      const front = (f: Parameters<typeof physics.frontRadiusM>[1], t: number) => physics.frontRadiusM(r, f, t)
      const e = buildSchedule(r, front).ejecta!
      let prev = 0
      for (let t = 0.5; t < e.endS; t *= 1.05) {
        const b = curtainState(e, t, front).baseRadiusM
        expect(b).toBeGreaterThanOrEqual(prev)
        prev = b
      }
      const end = physics.timeline(r).find((ev) => ev.id === 'ejecta-end')!.tS
      expect(curtainState(e, end * 1.01, front).alpha).toBe(0)
    }
  })

  it('the ejecta curtain is a 45 degree ballistic cone whose top holds the fastest quarter of the ejecta in flight', () => {
    const r = fixture('stony1kmLand')
    const front = fixtureFrontRadiusM(r)
    const e = buildSchedule(r, front).ejecta!
    // Base particles have flown g t^2 / 2; speeds up to k v_base with k = 0.25^(-1 / 3 mu), mu = 0.4.
    const k = Math.pow(0.25, -1 / 1.2)
    for (const t of [10, 25, 40]) {
      const cs = curtainState(e, t, front)
      expect(cs.heightM / ((k - 1) * 0.5 * G * t * t)).toBeCloseTo(1, 6)
    }
    expect(curtainState(e, 0, front).heightM).toBe(0)
  })

  it('the condensation (Wilson) cloud is gone after its few-second lifetime, scaled by the cube root of the yield', () => {
    const r = structuredClone(fixture('airburst20m'))
    r.fireball = null
    r.entry.releasedEnergyJ.value = 11_700 * 4.184e12
    const front = fixtureFrontRadiusM(r)
    const sp = buildSchedule(r, front).shock!
    expect(sp.shellEndS).toBeCloseTo(10 * Math.cbrt(11_700 / 21), 6)
    const alpha = (t: number) => condensationShellAlpha(sp, shockShellRadiusM(sp, t, front), t)
    const peak = Math.max(...[2, 4, 8, 16, 24].map(alpha))
    expect(peak).toBeGreaterThan(0.05)
    expect(alpha(sp.shellEndS)).toBe(0)
    expect(alpha(120)).toBe(0)
  })
})

describe('ground glow', () => {
  it('reports the light, the fires and the melt lake in world space', () => {
    const r = fixture('stony1kmLand')
    const v = createImpactVisual(makeCtx(r), r)
    const g = v.groundGlow(r.fireball!.maxRadiationTimeS.value)
    // The ENU frame of makeCtx has its origin at (6378137, 0, 0) and up = +X.
    expect(g.center.toArray()).toEqual([6378137, 0, 0])
    expect(g.light.position.x).toBeGreaterThan(6378137)
    expect(g.light.position.y).toBeCloseTo(0, 6)
    expect(g.light.position.z).toBeCloseTo(0, 6)
    expect(g.light.radiusM).toBeGreaterThan(0)
    expect(g.light.intensity[0]).toBeGreaterThan(g.light.intensity[2])
    expect(g.fire.radiusM).toBe(r.fireball!.ignitionRadiusM!.value)
    expect(g.fire.radiance[0]).toBeGreaterThan(g.fire.radiance[2])
    expect(g.melt.radiusM).toBe(0)
    const late = v.groundGlow(r.crater!.formationTimeS.value + 600)
    expect(late).toBe(g)
    expect(late.melt.radiusM).toBeGreaterThan(0)
    expect(late.fire.strength).toBeGreaterThan(0)
    // During entry the light is the head, away from the vertical through ground zero.
    const head = v.groundGlow(r.entry.profile[Math.floor(r.entry.profile.length / 2)]!.tS)
    expect(Math.hypot(head.light.position.y, head.light.position.z)).toBeGreaterThan(1)
    expect(head.light.intensity[1]).toBeGreaterThan(0)
    v.dispose()
  })
})

describe('ejecta in a rock-vapour atmosphere', () => {
  it('glow at its temperature in a giant impact and not otherwise', () => {
    const emitOf = (r: ImpactResult, tS: number) => {
      const ctx = makeCtx(r)
      const v = createImpactVisual(ctx, r)
      v.update(tS, 0)
      const out: Record<string, number[]> = {}
      ctx.root.traverse((o) => {
        const u = (o as Object3D & { material?: { uniforms?: Record<string, { value: Vector3 }> } }).material?.uniforms
        if (u?.uEmit && (o.name === 'ejecta-curtain' || o.name === 'ejecta-particles')) out[o.name] = u.uEmit.value.toArray()
      })
      v.dispose()
      return out
    }
    const plain = fixture('chicxulub10km')
    const giant = structuredClone(plain)
    giant.vapor = { energyJ: q(1e27, 'J'), temperatureK: q(2300, 'K'), glowS: q(86_400, 's'), oceanShare: q(0.2, ''), meltShare: q(0, '') }
    const ref = blackbodyRadiance(2300, 1, [0, 0, 0])
    const hot = emitOf(giant, 60)
    expect(hot['ejecta-curtain']![0]).toBeCloseTo(ref[0], 6)
    expect(hot['ejecta-particles']![1]).toBeCloseTo(ref[1], 6)
    expect(emitOf(plain, 60)['ejecta-curtain']).toEqual([0, 0, 0])
  })
})

describe('flash', () => {
  for (const f of effectsFixtures()) {
    it(`${f.id}: 0 before impact, peaks at 0, decays monotonically`, () => {
      const s = buildSchedule(f.result, fixtureFrontRadiusM(f.result))
      expect(flashCurve(s, -0.5)).toBe(0)
      expect(flashCurve(s, -1e-6)).toBe(0)
      expect(flashCurve(s, 0)).toBeCloseTo(1, 6)
      const ctx = makeCtx(f.result)
      const v = createImpactVisual(ctx, f.result)
      expect(v.flashIntensity(-10)).toBe(0)
      expect(v.flashIntensity(-1e-6)).toBe(0)
      const peak = v.flashIntensity(0)
      expect(peak).toBeGreaterThan(0)
      expect(peak).toBeLessThanOrEqual(1)
      let prev = peak
      for (let t = 1e-4; t < 1e5; t *= 1.5) {
        const x = v.flashIntensity(t)
        expect(x).toBeLessThanOrEqual(prev + 1e-12)
        expect(x).toBeGreaterThanOrEqual(0)
        prev = x
      }
      expect(prev).toBeLessThan(1e-3)
      v.dispose()
    })
  }
})

describe('determinism', () => {
  for (const f of [...effectsFixtures(), { id: 'planetScale', result: planetScale() }]) {
    it(`${f.id}: state after scrubbing equals a fresh update`, () => {
      const s = buildSchedule(f.result, fixtureFrontRadiusM(f.result))
      const probes = [s.entryStartS * 0.5, -0.2, 0.05, 3, 45, 900]
      const ctxA = makeCtx(f.result, 'low')
      const a = createImpactVisual(ctxA, f.result)
      let prev = 0
      for (const t of [s.entryStartS, -2, 1, 30, 4000, 100, -5, 600, 2]) {
        a.update(t, t - prev)
        prev = t
      }
      for (const t of probes) {
        a.update(t, t - prev)
        prev = t
        const ctxB = makeCtx(f.result, 'low')
        const b = createImpactVisual(ctxB, f.result)
        b.update(t, 0)
        expect(snapshot(ctxA.root)).toEqual(snapshot(ctxB.root))
        b.dispose()
      }
      a.dispose()
      expect(ctxA.root.children.length).toBe(0)
    })
  }

  it('sub-effect visibility follows the schedule', () => {
    const r = fixture('stony1kmLand')
    const ctx = makeCtx(r)
    const v = createImpactVisual(ctx, r)
    const visibleNames = (): string[] => {
      const out: string[] = []
      ctx.root.children[0]!.children.forEach((c) => c.visible && out.push(c.name))
      return out.sort()
    }
    v.update(-2, 0)
    expect(visibleNames()).toContain('entry')
    expect(visibleNames()).not.toContain('ejecta')
    v.update(5, 0)
    expect(visibleNames()).toEqual(expect.arrayContaining(['ejecta', 'plume', 'shock']))
    v.dispose()
  })
})

describe('billboard basis', () => {
  // Quad corners (-1,-1), (1,-1), (1,1) in (ax, side): the triangle normal must point at the camera (view origin).
  const facesCamera = (c: [number, number, number], a: [number, number, number]): number => {
    const { ax, side } = billboardBasis(c, a, 10, 0)
    const nx = ax[1] * side[2] - ax[2] * side[1]
    const ny = ax[2] * side[0] - ax[0] * side[2]
    const nz = ax[0] * side[1] - ax[1] * side[0]
    return -(nx * c[0] + ny * c[1] + nz * c[2])
  }

  it('round and elongated quads both wind towards the camera', () => {
    expect(facesCamera([0, 0, -1000], [0, 0, 0])).toBeGreaterThan(0)
    expect(facesCamera([0, 0, -1000], [100, 0, 0])).toBeGreaterThan(0)
    expect(facesCamera([300, -200, -1000], [30, 80, -50])).toBeGreaterThan(0)
    expect(facesCamera([-500, 400, -2000], [-60, 10, 200])).toBeGreaterThan(0)
  })

  it('elongated half length foreshortens the capsule core only, not its round ends', () => {
    const b = billboardBasis([0, 0, -1000], [60, 0, 80], 5, 0)
    // Axis (60, 0, 80): half length 100, core 95, sin(theta) = 0.6 across the view ray.
    expect(b.l).toBeCloseTo(0.6 * 95 + 5, 6)
    expect(b.w).toBe(5)
    // Axis along the view ray collapses to a round sprite.
    expect(billboardBasis([0, 0, -1000], [0, 0, 80], 5, 0).l).toBe(5)
  })

  it('emissive flux constants match the falloff integrals', () => {
    let disc = 0
    let line = 0
    const N = 20000
    for (let i = 0; i < N; i++) {
      const r = (i + 0.5) / N
      disc += (2 * Math.PI * emissiveFalloff(r * r) * r) / N
      const v = -1 + (2 * (i + 0.5)) / N
      line += (emissiveFalloff(v * v) * 2) / N
    }
    expect(EMISSIVE_DISC_FLUX).toBeCloseTo(disc, 4)
    expect(EMISSIVE_LINE_FLUX).toBeCloseTo(line, 4)
    expect(capsuleFlux(2, 2)).toBeCloseTo(4 * disc, 4)
    expect(capsuleFlux(2, 5)).toBeCloseTo(4 * disc + 2 * 3 * 2 * line, 4)
  })

  it('a chain of emissive capsules is continuous along its axis', () => {
    for (const [spacing, w] of [
      [100, 10],
      [100, 40],
      [100, 140],
    ] as const) {
      const core = chainHalfLength(spacing, w, EMISSIVE_TAIL) - w
      const along = (x: number): number => {
        let sum = 0
        for (let k = -3; k <= 3; k++) {
          const ux = Math.max(0, Math.abs(x - k * spacing) - core) / w
          sum += emissiveFalloff(ux * ux)
        }
        return sum
      }
      let lo = Infinity
      let hi = 0
      for (let i = 0; i <= 100; i++) {
        const v = along((i / 100) * spacing)
        lo = Math.min(lo, v)
        hi = Math.max(hi, v)
      }
      expect(hi / lo).toBeLessThan(1.25)
    }
  })

})

describe('trail end caps', () => {
  it('adds a faded node of half the radius one radius beyond each end, so the tube ends soft and round', () => {
    const b = new TrailNodes(6)
    b.push(0, 0, 10_000, 0, 0, 10_000, 400, 0.5, 0.8, 0.1)
    b.push(1000, 0, 10_000, 1000, 0, 10_000, 500, 0.5, 0.9, 0.2)
    b.push(2000, 0, 10_000, 2000, 0, 10_000, 600, 0.5, 1, 0.3)
    b.capEnds()
    expect(b.count).toBe(5)
    expect([b.p[0], b.p[1], b.p[2]]).toEqual([-400, 0, 10_000])
    expect([b.m[0], b.m[2]]).toEqual([-400, 10_000])
    expect([b.r[0], b.fade[0], b.tau[0], b.mix[0]]).toEqual([200, 0, 0.5, 0.1])
    expect([b.p[3], b.r[1], b.fade[1]]).toEqual([0, 400, 0.8])
    expect([b.p[12], b.p[14], b.r[4], b.fade[4], b.mix[4]]).toEqual([2600, 10_000, 300, 0, 0.3])
  })

  it('leaves a trail alone when it has fewer than two nodes or no room for the caps', () => {
    const one = new TrailNodes(3)
    one.push(0, 0, 0, 0, 0, 0, 100, 1, 1, 0)
    one.capEnds()
    expect(one.count).toBe(1)
    const full = new TrailNodes(2)
    full.push(0, 0, 0, 0, 0, 0, 100, 1, 1, 0)
    full.push(500, 0, 0, 500, 0, 0, 100, 1, 1, 0)
    full.capEnds()
    expect(full.count).toBe(2)
  })
})

describe('dust trail tube', () => {
  type V = [number, number, number]
  const SPACING = 1140
  // Nodes along a path in the x-z plane at 30 km; bend = heading change per node (rad).
  const nodes = (count: number, r: (i: number) => number, tau: number, bend = 0): TrailNodes => {
    const b = new TrailNodes(count)
    let x = 0
    let z = 30_000
    let h = 0
    for (let i = 0; i < count; i++) {
      b.push(x, 0, z, x, 0, z, r(i), tau, 1, i / count)
      x += SPACING * Math.cos(h)
      z += SPACING * Math.sin(h)
      h += bend
    }
    return b
  }
  const column = (seg: Float32Array, count: number, ro: V, rd: V): number => {
    let s = 0
    for (let k = 0; k < count; k++) s += trailColumn(seg, k, ro, rd)
    return s
  }
  const at = (seg: Float32Array, k: number, o: number): number => seg[k * TRAIL_SEG_STRIDE + o]!

  it('segments chain node to node: each joint shares position, radius, plane, tau, anchor and fade', () => {
    const b = nodes(12, (i) => 300 + 40 * i, 2, 0.03)
    const seg = new Float32Array(12 * TRAIL_SEG_STRIDE)
    const n = trailSegments(b, seg)
    expect(n).toBe(11)
    for (let k = 0; k < n; k++) {
      expect([at(seg, k, 0), at(seg, k, 1), at(seg, k, 2)]).toEqual([b.p[3 * k]!, b.p[3 * k + 1]!, b.p[3 * k + 2]!].map((x) => Math.fround(x)))
      // Joint planes face along the path on both sides of the joint.
      const ex = at(seg, k, 4) - at(seg, k, 0)
      const ez = at(seg, k, 6) - at(seg, k, 2)
      expect(ex * at(seg, k, 8) + ez * at(seg, k, 10)).toBeGreaterThan(0)
      expect(ex * at(seg, k, 12) + ez * at(seg, k, 14)).toBeGreaterThan(0)
      expect(Math.hypot(at(seg, k, 8), at(seg, k, 9), at(seg, k, 10))).toBeCloseTo(1, 6)
      if (k + 1 < n) {
        // End of segment k (offsets 4..7, 12..15, 20..23, 25) equals the start of segment k + 1 (0..3, 8..11, 16..19, 24).
        for (const [eo, so] of [[4, 0], [5, 1], [6, 2], [7, 3], [12, 8], [13, 9], [14, 10], [15, 11], [20, 16], [21, 17], [22, 18], [23, 19], [25, 24]] as const) {
          expect(at(seg, k, eo)).toBe(at(seg, k + 1, so))
        }
      }
    }
  })

  it('segments are ordered back to front for the camera, so premultiplied blending composites them correctly', () => {
    const b = nodes(12, (i) => 300 + 40 * i, 2, 0.03)
    const mid = (seg: Float32Array, k: number, c: V): number =>
      Math.hypot(0.5 * (at(seg, k, 0) + at(seg, k, 4)) - c[0], 0.5 * (at(seg, k, 1) + at(seg, k, 5)) - c[1], 0.5 * (at(seg, k, 2) + at(seg, k, 6)) - c[2])
    for (const cam of [[-20_000, 0, 30_000], [40_000, 3_000, 33_000], [6_000, -50_000, 30_000]] as V[]) {
      const ref = new Float32Array(12 * TRAIL_SEG_STRIDE)
      trailSegments(b, ref)
      const seg = new Float32Array(12 * TRAIL_SEG_STRIDE)
      const n = trailSegments(b, seg, cam)
      expect(n).toBe(11)
      for (let k = 1; k < n; k++) expect(mid(seg, k, cam)).toBeLessThanOrEqual(mid(seg, k - 1, cam))
      // Same segments, only reordered: each one appears once with all its fields.
      const key = (s: Float32Array, k: number) => s.subarray(k * TRAIL_SEG_STRIDE, (k + 1) * TRAIL_SEG_STRIDE).join(',')
      expect(Array.from({ length: n }, (_, k) => key(seg, k)).sort()).toEqual(Array.from({ length: n }, (_, k) => key(ref, k)).sort())
    }
  })

  it('a straight tube shows the same column at every point along it, joints included', () => {
    const r = 750
    const tau = 1.5
    const b = nodes(10, () => r, tau)
    const seg = new Float32Array(10 * TRAIL_SEG_STRIDE)
    const n = trailSegments(b, seg)
    // Perpendicular through the axis of a parabolic-density cylinder: 16 tau / (3 pi).
    const centre = (16 * tau) / (3 * Math.PI)
    for (let i = 0; i <= 60; i++) {
      const x = 2 * SPACING + (i / 60) * 3 * SPACING
      expect(column(seg, n, [x, -200_000, 30_000], [0, 1, 0]) / centre).toBeCloseTo(1, 4)
    }
  })

  it('the width-integrated column equals 2 r times the trail optical-depth model (mass is kept)', () => {
    const r = 900
    const tau = trailOpticalDepth(5e11, r)
    const b = nodes(6, () => r, tau)
    const seg = new Float32Array(6 * TRAIL_SEG_STRIDE)
    const n = trailSegments(b, seg)
    let sum = 0
    const N = 4000
    for (let i = 0; i < N; i++) {
      const d = -r + (2 * r * (i + 0.5)) / N
      sum += (column(seg, n, [2.5 * SPACING, -200_000, 30_000 + d], [0, 1, 0]) * 2 * r) / N
    }
    expect(sum / (2 * r) / tau).toBeCloseTo(1, 3)
  })

  it('end-on, the column is the axial integral of the whole tube, without gaps or double counting', () => {
    const r = 600
    const tau = 0.8
    const count = 9
    const b = nodes(count, () => r, tau)
    const seg = new Float32Array(count * TRAIL_SEG_STRIDE)
    const n = trailSegments(b, seg)
    const sigma0 = (4 * tau) / (Math.PI * r)
    const len = (count - 1) * SPACING
    expect(column(seg, n, [-50_000, 0, 30_000], [1, 0, 0]) / (sigma0 * len)).toBeCloseTo(1, 4)
    // Off axis at d = r / 2: density 1 - 1/4.
    expect(column(seg, n, [-50_000, 0, 30_000 + r / 2], [1, 0, 0]) / (0.75 * sigma0 * len)).toBeCloseTo(1, 4)
  })

  it('a bent tube stays continuous across its joints for oblique rays', () => {
    const b = nodes(14, (i) => 500 + 30 * i, 1, 0.035)
    const seg = new Float32Array(14 * TRAIL_SEG_STRIDE)
    const n = trailSegments(b, seg)
    const dir: V = [0.35, 0.9, -0.25]
    const l = Math.hypot(...dir)
    const rd: V = [dir[0] / l, dir[1] / l, dir[2] / l]
    // March the ray's target point along the axis across several joints in 5 m steps.
    let prev = -1
    let worst = 0
    for (let k = 4; k < 9; k++) {
      for (let s = 0; s < SPACING; s += 5) {
        const f = s / SPACING
        const px = b.p[3 * k]! + (b.p[3 * k + 3]! - b.p[3 * k]!) * f
        const pz = b.p[3 * k + 2]! + (b.p[3 * k + 5]! - b.p[3 * k + 2]!) * f
        const ro: V = [px - rd[0] * 1e5, -rd[1] * 1e5, pz - rd[2] * 1e5]
        const c = column(seg, n, ro, rd)
        expect(c).toBeGreaterThan(0.5)
        if (prev > 0) worst = Math.max(worst, Math.abs(c / prev - 1))
        prev = c
      }
    }
    expect(worst).toBeLessThan(0.01)
  })

  it('the Chelyabinsk-like dust trail is one tube from its top into the rising airburst cloud', () => {
    const r = fixture('airburst20m')
    const s = buildSchedule(r, fixtureFrontRadiusM(r))
    const ctx = makeCtx(r)
    const v = createImpactVisual(ctx, r)
    for (const t of [30, 120, 300]) {
      v.update(t, 0)
      let mesh: (Object3D & { geometry: { instanceCount: number; attributes: Record<string, { array: Float32Array }> } }) | null = null
      ctx.root.traverse((o) => {
        if (o.name === 'entry-dust') mesh = o as typeof mesh
      })
      expect(mesh).not.toBeNull()
      const m = mesh!
      const seg = m.geometry.attributes.iA!.array
      const n = m.geometry.instanceCount
      expect(n).toBeGreaterThan(50)
      for (let k = 0; k + 1 < n; k++) {
        for (let c = 0; c < 4; c++) expect(at(seg, k, 4 + c)).toBe(at(seg, k + 1, c))
        const len = Math.hypot(at(seg, k, 4) - at(seg, k, 0), at(seg, k, 5) - at(seg, k, 1), at(seg, k, 6) - at(seg, k, 2))
        expect(len).toBeLessThan(2 * SPACING)
      }
      // The lower end sits in the cloud centre (the plume volume is centred on the burst axis); the last
      // segment is the faded end cap beyond it.
      const st = plumeState(s.plume!, t)
      expect(at(seg, n - 1, 25)).toBe(0)
      const e = (n - 2) * TRAIL_SEG_STRIDE
      expect(Math.hypot(seg[e + 4]!, seg[e + 5]!, seg[e + 6]! - st.centerZ)).toBeLessThan(1)
    }
    v.dispose()
  })

  it('the trail end drawn into an airburst cloud fades with the cloud instead of outliving it', () => {
    const r = fixture('airburst20m')
    const p = buildSchedule(r, fixtureFrontRadiusM(r)).plume!
    const ctx = makeCtx(r)
    const v = createImpactVisual(ctx, r)
    for (const t of [p.stabS + 4 * p.fadeS, p.stabS + 6 * p.fadeS]) {
      v.update(t, 0)
      let mesh: { visible: boolean; geometry: { instanceCount: number; attributes: Record<string, { array: Float32Array }> } } | null = null
      ctx.root.traverse((o) => {
        if (o.name === 'entry-dust') mesh = o as unknown as typeof mesh
      })
      const m = mesh!
      expect(m.visible && m.geometry.instanceCount > 2).toBe(true)
      const st = plumeState(p, t)
      expect(at(m.geometry.attributes.iA!.array, m.geometry.instanceCount - 2, 25)).toBeLessThanOrEqual(Math.min(1, st.sigma * st.radiusV) + 1e-6)
    }
    v.dispose()
  })

  it('the trail end inside a flattened airburst cloud is no thicker than the cloud', () => {
    const r = physics.computeImpact({
      impactor: { diameterM: 200, densityKgM3: 600 },
      entry: { velocityMS: 50_000, angleDeg: 30, azimuthDeg: 60 },
      target: { point: { latDeg: 48.85, lonDeg: 2.35 }, rock: 'crystalline', waterDepthM: 0 },
    })
    expect(r.regime).toBe('airburst')
    const p = buildSchedule(r, fixtureFrontRadiusM(r)).plume!
    const ctx = makeCtx(r)
    const v = createImpactVisual(ctx, r)
    const t = 7200
    v.update(t, 0)
    let mesh: { visible: boolean; geometry: { instanceCount: number; attributes: Record<string, { array: Float32Array }> } } | null = null
    ctx.root.traverse((o) => {
      if (o.name === 'entry-dust') mesh = o as unknown as typeof mesh
    })
    const m = mesh!
    expect(m.visible && m.geometry.instanceCount > 2).toBe(true)
    const cloudHalf = 0.5 * plumeState(p, t).radiusV
    expect(VISUAL_DUST_SPREAD_MS * t).toBeGreaterThan(cloudHalf)
    expect(at(m.geometry.attributes.iA!.array, m.geometry.instanceCount - 2, 7)).toBeLessThanOrEqual(cloudHalf * 1.001)
    v.dispose()
  })

  it('trail dust that a blown-out dome swept away stays gone after the dome settles', () => {
    const r = fixture('stony1kmLand')
    const p = buildSchedule(r, fixtureFrontRadiusM(r)).plume!
    expect(p.ballistic).toBe(true)
    const ctx = makeCtx(r)
    const v = createImpactVisual(ctx, r)
    const drawn = (t: number): number => {
      v.update(t, 0)
      let n = 0
      ctx.root.traverse((o) => {
        if (o.name === 'entry-dust' && o.visible) n = (o as unknown as { geometry: { instanceCount: number } }).geometry.instanceCount
      })
      return n
    }
    expect(drawn(-1)).toBeGreaterThan(50)
    for (const t of [p.liftS + p.riseS, 1800, 7200]) expect(drawn(t)).toBe(0)
    v.dispose()
  })
})

describe('entry glow size ceiling', () => {
  const big = { tS: 0, altitudeM: 60_000, velocityMS: 20_000, diameterM: 1e6, energyLossJPerM: 1e18 }

  it('caps a 1000 km body at half its diameter plus three scale heights', () => {
    expect(headGlowUncappedRadiusM(big)).toBeGreaterThan(0.5e6 + 24_000)
    expect(VISUAL_GLOW_SCALE_HEIGHTS).toBe(3)
    expect(headGlowRadiusM(big)).toBe(0.5e6 + 24_000)
  })

  it('leaves a 20 m airburst body unchanged', () => {
    for (const p of fixture('airburst20m').entry.profile) {
      expect(headGlowRadiusM(p)).toBe(headGlowUncappedRadiusM(p))
      expect(headGlowFluxFactor(p)).toBe(1)
    }
  })

  it('keeps the dust trail of a 100 km body within its diameter instead of the unbounded blast radius', () => {
    const s = { tS: 0, altitudeM: 90_000, velocityMS: 20_000, diameterM: 1e5, energyLossJPerM: 4e13 }
    expect(trailRadiusM(s)).toBe(1e5)
    const small = { tS: 0, altitudeM: 90_000, velocityMS: 20_000, diameterM: 1000, energyLossJPerM: 4e9 }
    expect(trailRadiusM(small)).toBeCloseTo(VISUAL_TRAIL_WIDTH_FRAC * Math.sqrt(4e9 / (101_325 * Math.exp(-90_000 / 7400))), 3)
  })

  it('limits the radius slope along the path from both sides and never widens a node', () => {
    const len = Float64Array.from([100, 90, 80, 70, 60, 50, 40, 30, 20, 10, 0])
    const r = Float64Array.from([12, 12, 12, 12, 12, 8, 8, 8, 8, 8, 8])
    const orig = Float64Array.from(r)
    limitRadiusSlope(len, r, 0.25)
    for (let i = 0; i < r.length; i++) expect(r[i]!).toBeLessThanOrEqual(orig[i]! + 1e-12)
    for (let i = 1; i < r.length; i++) expect(Math.abs(r[i]! - r[i - 1]!)).toBeLessThanOrEqual(0.25 * 10 + 1e-12)
    expect(r[0]).toBe(12)
    expect(r[10]).toBe(8)
  })

  it('restores the removed flux as (uncapped / capped)^2', () => {
    const ratio = headGlowUncappedRadiusM(big) / headGlowRadiusM(big)
    expect(headGlowFluxFactor(big)).toBeGreaterThanOrEqual(1)
    expect(headGlowFluxFactor(big)).toBeCloseTo(ratio * ratio, 9)
  })
})

describe('blown-out plume and haze handover', () => {
  const sched = (r: ImpactResult) => buildSchedule(r, fixtureFrontRadiusM(r))
  /** stony1kmLand with a fireball below the scale height: a buoyant mushroom over a ground impact. */
  function buoyantGround(): ImpactResult {
    const r = structuredClone(fixture('stony1kmLand'))
    r.fireball!.radiusM.value = 4000
    return r
  }

  it('a blown-out plume is a broad ground-centred dome with no stem or vortex cap', () => {
    for (const id of ['stony1kmLand', 'stony1kmOcean', 'chicxulub10km']) {
      const p = sched(fixture(id)).plume!
      expect(p.ballistic).toBe(true)
      expect(p.stem).toBe(false)
      const H = p.stabHeightM - p.burstAltM
      for (const x of [0.1, 0.5, 1, 1.4, 2, 4]) {
        const st = plumeState(p, p.liftS + x * p.riseS)
        expect(st.centerZ).toBe(p.burstAltM)
        expect(st.stemSigma).toBe(0)
        expect(st.torus).toBe(0)
        expect(st.radiusH).toBeGreaterThanOrEqual(0.95 * st.radiusV)
      }
      // Apex top H above the fireball, fall-back ring out to the ballistic range 2H.
      const apex = plumeState(p, p.liftS + p.riseS)
      const r = apex.radiusH - Math.sqrt(3) * H
      expect(apex.radiusV - r).toBeCloseTo(H, 0)
      const far = plumeState(p, p.liftS + Math.SQRT2 * p.riseS)
      expect(far.radiusH - r).toBeGreaterThan(1.99 * H)
      const down = plumeState(p, p.liftS + 2 * p.riseS)
      expect(down.radiusV).toBeLessThan(0.5 * apex.radiusV)
      expect(down.radiusH).toBeGreaterThan(2 * H)
    }
  })

  it('a buoyant ground mushroom keeps its stem, vortex cap and stabilisation height', () => {
    const p = sched(buoyantGround()).plume!
    expect(p.ballistic).toBe(false)
    expect(p.stem).toBe(true)
    const st = plumeState(p, p.stabS)
    expect(st.centerZ).toBeCloseTo(p.stabHeightM, 6)
    expect(st.stemSigma).toBeGreaterThan(0)
    expect(st.torus).toBeGreaterThan(0.8)
  })

  it('the veil carries all of a ground haze before the flat frame clamps it', () => {
    for (const r of [fixture('stony1kmLand'), fixture('stony1kmOcean'), fixture('chicxulub10km'), buoyantGround()]) {
      const p = sched(r).plume!
      const settled = p.ballistic ? p.stabS + p.riseS : p.stabS
      for (let t = settled; t < p.endS; t *= 1.1) {
        const st = plumeState(p, t)
        if (st.radiusH >= 1.5 * FLAT_HAZE_LIMIT_M) expect(plumeVeilShare(p, st, t)).toBe(1)
        if (st.radiusH <= FLAT_HAZE_LIMIT_M) expect(plumeVeilShare(p, st, t)).toBe(0)
      }
    }
  })

  it('a rising blown-out dome stays in the volume until its material falls back', () => {
    const p = sched(fixture('chicxulub10km')).plume!
    const rising = plumeState(p, 0.95 * p.stabS)
    expect(rising.radiusH).toBeGreaterThan(1.5 * FLAT_HAZE_LIMIT_M)
    expect(plumeVeilShare(p, rising, 0.95 * p.stabS)).toBe(0)
    const t = p.stabS + p.riseS
    expect(plumeVeilShare(p, plumeState(p, t), t)).toBe(1)
  })

  it('under a rock-vapour layer the blown-out dome is that layer and hands over to the veil without delay', () => {
    const r = physics.computeImpact({
      impactor: { diameterM: 100_000, densityKgM3: 3000 },
      entry: { velocityMS: 20_000, angleDeg: 45, azimuthDeg: 60 },
      target: { point: { latDeg: 48.85, lonDeg: 2.35 }, rock: 'crystalline', waterDepthM: 0 },
    })
    expect(r.vapor).not.toBeNull()
    const p = sched(r).plume!
    expect(p.ballistic).toBe(true)
    const st = plumeState(p, 300)
    expect(st.radiusH).toBeGreaterThan(1.5 * FLAT_HAZE_LIMIT_M)
    expect(plumeVeilShare(p, st, 300)).toBe(1)
  })

  it('a dome larger than the fireball spreads the fireball glow over its surface instead of multiplying it', () => {
    const p = sched(fixture('chicxulub10km')).plume!
    for (const t of [30, 300, 1200]) {
      const st = plumeState(p, t)
      expect(st.glowScale).toBeLessThanOrEqual(1)
      expect(st.glowScale * st.radiusH * Math.max(st.radiusV, p.radiusM)).toBeLessThanOrEqual((1.4 * p.radiusM) ** 2 * 1.0001)
    }
    expect(plumeState(p, 300).glowScale).toBeLessThan(0.2)
    const b = sched(buoyantGround()).plume!
    expect(plumeState(b, b.stabS).glowScale).toBe(1)
  })

  it('the 1 km land plume has handed its haze to the veil by T+1800 s', () => {
    const p = sched(fixture('stony1kmLand')).plume!
    expect(plumeVeilShare(p, plumeState(p, 1800), 1800)).toBe(1)
  })

  it('an airburst cloud fades out before it outgrows the flat frame', () => {
    const r = structuredClone(fixture('airburst20m'))
    r.entry.releasedEnergyJ.value = 1e4 * 4.184e15
    for (const res of [fixture('airburst20m'), r]) {
      const p = sched(res).plume!
      expect(p.ground).toBe(false)
      expect(plumeState(p, p.endS).radiusH).toBeLessThan(FLAT_HAZE_LIMIT_M)
    }
  })
})

describe('effect lighting', () => {
  const light = (el: number): SharedUniforms => {
    const u = { uSunLocal: { value: new Vector3() }, uSunColor: { value: new Vector3() }, uSkyColor: { value: new Vector3() } }
    updateLighting(u as unknown as SharedUniforms, new Vector3(Math.sqrt(1 - el * el), 0, el))
    return u as unknown as SharedUniforms
  }

  it('at night dust gets the night ambient of the ground, so a plume is not a black hole in a visible landscape', () => {
    const u = light(-0.5)
    expect(u.uSunColor.value.length()).toBe(0)
    for (const c of u.uSkyColor.value.toArray()) expect(c).toBeCloseTo(NIGHT_AMBIENT, 6)
  })

  it('in daylight the night ambient is off', () => {
    const noon = light(0.9).uSkyColor.value
    const sky = light(0.9).uSunColor.value
    expect(noon.x).toBeGreaterThan(0)
    expect(sky.x).toBeGreaterThan(0)
    const k = 0.9 * (1 / Math.PI)
    expect(noon.x).toBeCloseTo(SUN_IRRADIANCE_TOA[0] * 0.1 * k, 6)
  })
})
