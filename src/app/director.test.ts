import { describe, expect, it } from 'vitest'
import type { ImpactResult, SharedState } from '../contracts'
import { physics } from '../physics'
import { decodeShared } from '../ui/codec'
import { fixtureResult } from '../ui/fixtures'
import { buildSchedule, EARTH_RADIUS_M, plumeState } from '../effects/schedule'
import { approachShot, type FramingView, framingRangeM, framingView, postBurstShot, simulationWindowS } from './director'

const q = (value: number) => ({ value, unit: 'm' as const, source: { id: 't' } })
const variant = (patch: Partial<ImpactResult>): ImpactResult => ({ ...fixtureResult, ...patch })

describe('framingRangeM', () => {
  it('frames a ground impact by its fireball and crater', () => {
    // fixture: fireball 1800 m, crater 2400 m, 45 degree entry -> max(21.6 km, 96 km, 30 km trail)
    expect(framingRangeM(fixtureResult)).toBeCloseTo(96e3, -2)
  })

  it('frames an airburst by its altitude and keeps a shallow trail in view', () => {
    const r = variant({
      regime: 'airburst',
      crater: null,
      fireball: null,
      entry: { ...fixtureResult.entry, airburstAltitudeM: q(8000) },
      scenario: { ...fixtureResult.scenario, entry: { ...fixtureResult.scenario.entry, angleDeg: 10 } },
    })
    expect(framingRangeM(r)).toBeCloseTo(150e3, -2)
  })

  it('uses the whole-Earth view for planet-scale and clamps small events', () => {
    expect(framingRangeM(variant({ regime: 'planetScale' }))).toBe(2.2e7)
    const tiny = variant({
      regime: 'ground',
      fireball: null,
      crater: { ...fixtureResult.crater!, finalDiameterM: q(5) },
      scenario: { ...fixtureResult.scenario, entry: { ...fixtureResult.scenario.entry, angleDeg: 90 } },
    })
    expect(framingRangeM(tiny)).toBe(15e3)
  })
})

describe('approachShot', () => {
  const body = (diameterM: number) =>
    variant({ entry: { ...fixtureResult.entry, profile: [{ tS: -7, altitudeM: 1e5, velocityMS: 2e4, diameterM, energyLossJPerM: 0 }] } })

  it('is skipped for bodies too small to see', () => {
    expect(approachShot(body(2e3))).toBeNull()
  })

  it('aims at the body halfway through its approach and hands over before entry', () => {
    const r = body(20e3)
    const shot = approachShot(r)!
    expect(shot).not.toBeNull()
    const s = buildSchedule(r, () => null)
    const tMid = (simulationWindowS(r).startS + -7) / 2
    const p = s.path.point(s.path.lengthAtAltitude(1e5) + 2e4 * (-7 - tMid), [0, 0, 0])
    const rad = Math.hypot(p[0], p[1], p[2] + EARTH_RADIUS_M)
    expect(shot.view.targetHeightM).toBeCloseTo(rad - EARTH_RADIUS_M, -1)
    expect(shot.groundDistanceM).toBeCloseTo(EARTH_RADIUS_M * Math.atan2(Math.hypot(p[0], p[1]), p[2] + EARTH_RADIUS_M), -1)
    expect(shot.bearingDeg).toBeCloseTo(((Math.atan2(p[0], p[1]) * 180) / Math.PI + 360) % 360, 6)
    expect(shot.rangeM).toBe(7 * 20e3)
    expect(shot.endS).toBeLessThan(-7)
  })
})

describe('simulationWindowS', () => {
  it('starts before the first entry sample and runs a day when a tsunami exists', () => {
    const r = variant({ entry: { ...fixtureResult.entry, profile: [{ tS: -9, altitudeM: 1e5, velocityMS: 2e4, diameterM: 100, energyLossJPerM: 0 }] } })
    expect(simulationWindowS(r)).toEqual({ startS: -11, endS: 86400 })
    expect(simulationWindowS(variant({ tsunami: null })).endS).toBe(21600)
  })

  it('gives a large body a longer approach, ten diameters of flight, at most a minute', () => {
    const body = (diameterM: number) =>
      variant({ entry: { ...fixtureResult.entry, profile: [{ tS: -7, altitudeM: 1e5, velocityMS: 2e4, diameterM, energyLossJPerM: 0 }] } })
    expect(simulationWindowS(body(20e3)).startS).toBeCloseTo(-17, 9)
    expect(simulationWindowS(body(500e3)).startS).toBeCloseTo(-67, 9)
  })
})

/** Case A: 60 m stony at 17 km/s, 35 degrees, airburst at 7.88 km releasing 11.7 Mt; straight entry at constant speed. */
function caseA(): ImpactResult {
  const angle = (35 * Math.PI) / 180
  const v = 17_000
  const burst = 7880
  const profile = Array.from({ length: 41 }, (_, i) => {
    const alt = 100e3 - (i / 40) * (100e3 - burst)
    return { tS: -(alt - burst) / (v * Math.sin(angle)), altitudeM: alt, velocityMS: v, diameterM: 60, energyLossJPerM: 1e9 }
  })
  return variant({
    regime: 'airburst',
    crater: null,
    fireball: null,
    scenario: { ...fixtureResult.scenario, entry: { velocityMS: v, angleDeg: 35, azimuthDeg: 90 } },
    entry: { ...fixtureResult.entry, airburstAltitudeM: q(burst), releasedEnergyJ: { ...q(4.9e16), unit: 'J' }, profile },
  })
}

/**
 * Whether a point is inside the launch frame: `lateralM` across the view (the entry path runs across it), at height
 * `heightM` above the target. Camera: 45 degree vertical field of view, 16:9, looking at targetHeightM from rangeM.
 */
function inFrame(r: ImpactResult, lateralM: number, heightM: number, halfWidth = 1): boolean {
  return inShot(framingRangeM(r), framingView(r)!, lateralM, heightM, halfWidth)
}

function inShot(range: number, v: FramingView, lateralM: number, heightM: number, halfWidth = 1, halfHeight = 1, aspect = 16 / 9): boolean {
  const p = (-v.pitchDeg * Math.PI) / 180
  const camZ = v.targetHeightM + range * Math.sin(p)
  const d = range * Math.cos(p)
  const dz = heightM - camZ
  const depth = d * Math.cos(p) - dz * Math.sin(p)
  const ys = (d * Math.sin(p) + dz * Math.cos(p)) / depth
  const t = Math.tan((22.5 * Math.PI) / 180)
  return depth > 0 && Math.abs(ys) <= t * halfHeight && Math.abs(lateralM / depth) <= t * aspect * halfWidth
}

/** Share of the half width left clear by the side panels (app.css grid 320 px | 1fr | 380 px) at 1366 to 1920 px. */
const CLEAR = 0.45
/** Share of the half height left clear by the top bar and the timeline. */
const CLEAR_V = 0.75

describe('framingView', () => {
  it('frames the airburst entry from 4 s before the burst, the ground and the cloud top at the end of its rise', () => {
    const r = caseA()
    const angle = (35 * Math.PI) / 180
    const headAlt = 7880 + 4 * 17_000 * Math.sin(angle)
    // The head 4 s out lies between the side panels, not under the results panel.
    expect(inFrame(r, 4 * 17_000 * Math.cos(angle), headAlt, CLEAR)).toBe(true)
    expect(inFrame(r, 0, 0)).toBe(true)
    const p = buildSchedule(r, () => null).plume!
    const end = plumeState(p, p.stabS)
    expect(inFrame(r, 0, end.centerZ + 1.3 * end.radiusV)).toBe(true)
    expect(inFrame(r, 1.3 * end.radiusH, end.centerZ, CLEAR)).toBe(true)
    // Not wider than needed: the head 6 s out is already beyond the clear band.
    expect(inFrame(r, 6 * 17_000 * Math.cos(angle), 7880 + 6 * 17_000 * Math.sin(angle), CLEAR)).toBe(false)
  })

  it('looks across the entry path at a shallow pitch for an airburst', () => {
    const v = framingView(caseA())!
    expect(v.headingDeg).toBe(180)
    expect(v.pitchDeg).toBe(-15)
  })

  it('has no side view at planet scale and steepens for regional events', () => {
    expect(framingView(variant({ regime: 'planetScale' }))).toBeUndefined()
    const big = variant({ fireball: { ...fixtureResult.fireball!, radiusM: q(200e3) } })
    expect(framingView(big)!.pitchDeg).toBe(-45)
    expect(framingView(big)!.targetHeightM).toBe(20e3)
  })
})

describe('postBurstShot', () => {
  it('moves in on the airburst cloud once the head is gone, keeping it between the side panels', () => {
    const r = caseA()
    const shot = postBurstShot(r)!
    expect(shot.atS).toBeGreaterThanOrEqual(0)
    expect(shot.durationS).toBeGreaterThan(1)
    expect(shot.rangeM).toBeLessThan(0.6 * framingRangeM(r))
    expect(shot.rangeM).toBeLessThan(75e3)
    expect(shot.view.headingDeg).toBe(framingView(r)!.headingDeg)
    const p = buildSchedule(r, () => null).plume!
    const end = plumeState(p, p.stabS)
    expect(inShot(shot.rangeM, shot.view, 0, 0, 1, CLEAR_V)).toBe(true)
    expect(inShot(shot.rangeM, shot.view, 0, end.centerZ + 1.3 * end.radiusV, 1, CLEAR_V)).toBe(true)
    expect(inShot(shot.rangeM, shot.view, 1.3 * end.radiusH, end.centerZ, CLEAR)).toBe(true)
  })

  it('has no second shot for a ground impact whose cloud stays narrower than the launch frame', () => {
    expect(postBurstShot(fixtureResult)).toBeNull()
  })
})

describe('ground plume shot', () => {
  const scenario = (q: string) => (decodeShared(q) as SharedState).scenario
  // O: 1 km stony at 20 km/s into 4 km of ocean; B: the same body on land.
  const O = physics.computeImpact(scenario('v=1&d=1000&rho=3000&u=20000&a=45&az=0&lat=36&lon=-20&w=4000&rk=s&e=1782043200000'))
  const B = physics.computeImpact(scenario('v=1&d=1000&rho=3000&u=20000&a=45&az=90&lat=38.5&lon=-100&w=0&rk=s&e=1780311600000'))
  /** Camera outside the 1.3-radius box of the cloud (src/effects/volume.ts). */
  const outside = (range: number, v: FramingView, c: { centerZ: number; radiusH: number; radiusV: number }) => {
    const p = (-v.pitchDeg * Math.PI) / 180
    const d = range * Math.cos(p)
    const z = v.targetHeightM + range * Math.sin(p)
    return (d / (1.3 * c.radiusH)) ** 2 + ((z - c.centerZ) / (1.3 * c.radiusV)) ** 2 > 1
  }
  const fits = (range: number, v: FramingView, c: { centerZ: number; radiusH: number; radiusV: number }, w = 1, h = 1) =>
    inShot(range, v, 1.3 * c.radiusH, c.centerZ, w) && inShot(range, v, 0, c.centerZ + 1.3 * c.radiusV, 1, h)

  it.each([['O', O], ['B', B]] as const)('%s: launch frame holds the growing dome until the move, the move frame holds it from outside after', (_, r) => {
    const shot = postBurstShot(r)!
    expect(shot).not.toBeNull()
    const p = buildSchedule(r, () => null).plume!
    const launchR = framingRangeM(r)
    const launchV = framingView(r)!
    expect(shot.rangeM).toBeGreaterThan(launchR)
    expect(shot.view.headingDeg).toBe(launchV.headingDeg)
    // The fireball is seen from the launch frame first.
    expect(shot.atS).toBeGreaterThan(1)
    for (let t = 0; t <= shot.atS + shot.durationS / 2; t += 0.5) {
      expect(outside(launchR, launchV, plumeState(p, t))).toBe(true)
      expect(fits(launchR, launchV, plumeState(p, t))).toBe(true)
    }
    for (let t = shot.atS; t <= p.liftS + 2 * p.riseS; t += 2) {
      expect(outside(shot.rangeM, shot.view, plumeState(p, t))).toBe(true)
    }
    for (let t = shot.atS; t <= p.stabS; t += 2) {
      expect(fits(shot.rangeM, shot.view, plumeState(p, t), CLEAR, CLEAR_V)).toBe(true)
    }
  })
})

describe('measured frame', () => {
  const angle = (35 * Math.PI) / 180
  const headLat = 4 * 17_000 * Math.cos(angle)
  const headAlt = 7880 + 4 * 17_000 * Math.sin(angle)
  const frames = [
    { aspect: 4 / 3, clearHalfWidth: 0.36, clearHalfHeight: 0.75 },
    { aspect: 1, clearHalfWidth: 0.25, clearHalfHeight: 0.75 },
  ]

  it.each(frames)('keeps the launch frame and the post-burst shot inside the clear band of %o', (f) => {
    const r = caseA()
    const p = buildSchedule(r, () => null).plume!
    const end = plumeState(p, p.stabS)
    const range = framingRangeM(r, f)
    const view = framingView(r, f)!
    const inL = (lat: number, h: number, w: number, v: number) => inShot(range, view, lat, h, w, v, f.aspect)
    expect(inL(headLat, headAlt, f.clearHalfWidth, 1)).toBe(true)
    expect(inL(1.3 * end.radiusH, end.centerZ, f.clearHalfWidth, 1)).toBe(true)
    expect(inL(0, 0, 1, f.clearHalfHeight)).toBe(true)
    expect(inL(0, end.centerZ + 1.3 * end.radiusV, 1, f.clearHalfHeight)).toBe(true)
    const shot = postBurstShot(r, f)!
    const inS = (lat: number, h: number, w: number, v: number) => inShot(shot.rangeM, shot.view, lat, h, w, v, f.aspect)
    expect(inS(1.3 * end.radiusH, end.centerZ, f.clearHalfWidth, 1)).toBe(true)
    expect(inS(0, 0, 1, f.clearHalfHeight)).toBe(true)
    expect(inS(0, end.centerZ + 1.3 * end.radiusV, 1, f.clearHalfHeight)).toBe(true)
  })

  it('frames closer when the whole screen is free', () => {
    const r = caseA()
    expect(framingRangeM(r, { aspect: 16 / 9, clearHalfWidth: 1, clearHalfHeight: 1 })).toBeLessThan(framingRangeM(r))
  })

  it('without a frame keeps the 16:9, 0.45, 0.75 values', () => {
    const r = caseA()
    expect(framingRangeM(r)).toBeCloseTo(184906.3456595202, 3)
    expect(framingView(r)!.targetHeightM).toBeCloseTo(29481.312638839165, 3)
    expect(postBurstShot(r)!.rangeM).toBeCloseTo(71558.10803358557, 3)
    expect(framingRangeM(r, { aspect: 16 / 9, clearHalfWidth: 0.45, clearHalfHeight: 0.75 })).toBeCloseTo(framingRangeM(r), 3)
  })

  it('rejects an invalid frame', () => {
    const r = caseA()
    const ok = { aspect: 1.5, clearHalfWidth: 0.5, clearHalfHeight: 0.5 }
    for (const bad of [{ ...ok, aspect: 0 }, { ...ok, aspect: NaN }, { ...ok, clearHalfWidth: 0 }, { ...ok, clearHalfWidth: 1.1 }, { ...ok, clearHalfHeight: Infinity }, { ...ok, clearHalfHeight: -0.2 }]) {
      expect(() => framingRangeM(r, bad)).toThrow(RangeError)
      expect(() => framingView(r, bad)).toThrow(RangeError)
      expect(() => postBurstShot(r, bad)).toThrow(RangeError)
    }
  })
})
