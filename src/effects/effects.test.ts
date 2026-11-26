import { Group, Matrix4, Object3D, PerspectiveCamera, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import type { EffectContext, ImpactResult, QualityPreset } from '../contracts'
import { effectsFixtures, fixtureFrontRadiusM } from './fixtures'
import { createImpactVisual } from './index'
import { blackbodyLuminanceRel } from './blackbody'
import { billboardBasis, capsuleFlux, chainHalfLength, EMISSIVE_DISC_FLUX, EMISSIVE_LINE_FLUX, EMISSIVE_TAIL, emissiveFalloff, SMOKE_END_LENGTH, SMOKE_TAIL, smokeMeanDensity } from './sprites'
import { activeEffects, buildSchedule, curtainState, flashCurve, plumeState, type SubEffect, trailOpticalDepth, visualFireball } from './schedule'

function fixture(id: string): ImpactResult {
  const f = effectsFixtures().find((x) => x.id === id)
  if (!f) throw new Error(`missing fixture ${id}`)
  return f.result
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
    expect(frac(pc, 0.5)).toBeCloseTo(0.75, 6)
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
  for (const f of effectsFixtures()) {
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

  it('a chain of dust capsules stays continuous as the trail spreads past the node spacing', () => {
    let end = 0
    const N = 20000
    for (let i = 0; i < N; i++) end += (smokeMeanDensity(Math.pow(-1 + (2 * (i + 0.5)) / N, 2)) * 2) / N
    expect(SMOKE_END_LENGTH).toBeCloseTo(end, 1)
    // Node spacing 1140 m (Chelyabinsk-like path, medium budget) against trail radii from fresh to well spread.
    for (const r of [150, 400, 750, 1013, 2500]) {
      const spacing = 1140
      const core = chainHalfLength(spacing, r, SMOKE_TAIL) - r
      const along = (x: number): number => {
        let sum = 0
        for (let k = -8; k <= 8; k++) {
          const ux = Math.max(0, Math.abs(x - k * spacing) - core) / r
          sum += smokeMeanDensity(ux * ux)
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
      // No gap: the density never drops below one core; overlap ripple stays bounded (the mean is normalised by share).
      expect(lo).toBeGreaterThan(0.9)
      expect(hi).toBeLessThan(1.8 * lo)
    }
  })
})
