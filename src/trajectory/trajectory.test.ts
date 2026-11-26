import { describe, expect, it } from 'vitest'
import {
  GeoMoonState,
  KM_PER_AU,
  Observer,
  ObserverState,
  RotateVector,
  Rotation_HOR_EQJ,
  Vector,
  MakeTime,
} from 'astronomy-engine'
import type { ThrowInput, Vec3 } from '../contracts'
import { trajectory } from './index'
import { createTrajectory, integrate } from './propagator'
import { exactBodies, exactEqjToEcef, sampleEphemeris } from './ephemeris'
import { GM_EARTH, MOON_RADIUS_M, OMEGA_EARTH_RAD_S, WGS84_A_M } from './constants'

const twoBody = { moon: false, sun: false }
const EPOCH_MS = Date.UTC(2026, 10, 26, 12, 0, 0)
const AU_M = KM_PER_AU * 1000
const DAY_S = 86400

const norm = (v: Vec3) => Math.hypot(v[0], v[1], v[2])
const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const scale = (v: Vec3, s: number): Vec3 => [v[0] * s, v[1] * s, v[2] * s]
/** Great-circle distance on a sphere of radius a; enough for a 5 % check over ~150 km. */
function geodeticDistanceM(p: { latDeg: number; lonDeg: number }, q: { latDeg: number; lonDeg: number }): number {
  const d = Math.PI / 180
  const h =
    Math.sin(((q.latDeg - p.latDeg) * d) / 2) ** 2 +
    Math.cos(p.latDeg * d) * Math.cos(q.latDeg * d) * Math.sin(((q.lonDeg - p.lonDeg) * d) / 2) ** 2
  return 2 * WGS84_A_M * Math.asin(Math.sqrt(h))
}
const energy = (r: Vec3, v: Vec3) => 0.5 * norm(v) ** 2 - GM_EARTH / norm(r)

/** Radial Kepler free fall from rest at r0 to r (Battin), seconds. */
function radialFallTimeS(r0: number, r: number): number {
  const x = r / r0
  return Math.sqrt(r0 ** 3 / (2 * GM_EARTH)) * (Math.sqrt(x * (1 - x)) + Math.acos(Math.sqrt(x)))
}

/** Radial outward flight time from r0 at speed v0 to r1 (two-body), by Simpson quadrature. */
function radialFlightTimeS(r0: number, v0: number, r1: number): number {
  const n = 2000
  const speed = (r: number) => Math.sqrt(v0 * v0 - 2 * GM_EARTH * (1 / r0 - 1 / r))
  const h = (r1 - r0) / n
  let sum = 1 / speed(r0) + 1 / speed(r1)
  for (let i = 1; i < n; i++) sum += (i % 2 ? 4 : 2) / speed(r0 + i * h)
  return (sum * h) / 3
}

/** Earth-fixed point at rest in the rotating frame, as EQJ state (via astronomy-engine). */
function earthFixedState(epochMs: number, latDeg: number, lonDeg: number, heightM: number) {
  const s = ObserverState(new Date(epochMs), new Observer(latDeg, lonDeg, heightM), false)
  const r: Vec3 = [s.x * AU_M, s.y * AU_M, s.z * AU_M]
  const v: Vec3 = scale([s.vx, s.vy, s.vz], AU_M / DAY_S)
  return { r, v }
}

describe('two-body integrator', () => {
  const r0 = 7_000_000
  const v0 = Math.sqrt(GM_EARTH / r0)
  const periodS = 2 * Math.PI * Math.sqrt(r0 ** 3 / GM_EARTH)
  const input = (durationS: number): ThrowInput => ({
    epochMs: EPOCH_MS,
    positionEqjM: [r0, 0, 0],
    velocityEqjMS: [0, v0 * Math.cos(0.5), v0 * Math.sin(0.5)],
    maxDurationS: durationS,
  })

  it('returns to the start after one circular period within 1 km', () => {
    const run = integrate(input(periodS), twoBody)
    const last = run.samples[run.samples.length - 1]!
    expect(last.tS).toBeCloseTo(periodS, 6)
    expect(norm(sub(last.r, [r0, 0, 0]))).toBeLessThan(1000)
  })

  it('conserves specific energy to 1e-8 over 10 orbits', () => {
    const run = integrate(input(10 * periodS), twoBody)
    const first = run.samples[0]!
    const last = run.samples[run.samples.length - 1]!
    const e0 = energy(first.r, first.v)
    expect(Math.abs((energy(last.r, last.v) - e0) / e0)).toBeLessThan(1e-8)
  })

  it('matches the analytic radial free-fall time from 1e6 km within 0.1 %', () => {
    const r0Fall = 1e9
    const pole = exactEqjToEcef(EPOCH_MS).slice(6, 9) as unknown as Vec3
    // Equatorial (true-of-date) start direction, so 100 km altitude is radius a + 100 km.
    const dir: Vec3 = [pole[1], -pole[0], 0]
    const n = norm(dir)
    const out = createTrajectory(twoBody).propagate({
      epochMs: EPOCH_MS,
      positionEqjM: scale(dir, r0Fall / n),
      velocityEqjMS: [0, 0, 0],
      maxDurationS: 40 * DAY_S,
    })
    expect(out.kind).toBe('earth')
    if (out.kind !== 'earth') return
    const tS = (out.entryEpochMs - EPOCH_MS) / 1000
    const expected = radialFallTimeS(r0Fall, WGS84_A_M + 100_000)
    expect(Math.abs(tS - expected) / expected).toBeLessThan(1e-3)
  })

  it('reports a hyperbolic fly-by with 50,000 km perigee as a miss', () => {
    const rp = 5e7
    const vInf = 10_000
    const e = 1 + (rp * vInf * vInf) / GM_EARTH
    const p = (GM_EARTH / (vInf * vInf)) * (e * e - 1)
    const rStart = 1e8
    const nu = -Math.acos((p / rStart - 1) / e)
    const k = Math.sqrt(GM_EARTH / p)
    const vr = k * e * Math.sin(nu)
    const vt = k * (1 + e * Math.cos(nu))
    const throwIn: ThrowInput = {
      epochMs: EPOCH_MS,
      positionEqjM: [rStart * Math.cos(nu), rStart * Math.sin(nu), 0],
      velocityEqjMS: [vr * Math.cos(nu) - vt * Math.sin(nu), vr * Math.sin(nu) + vt * Math.cos(nu), 0],
      maxDurationS: 2 * DAY_S,
    }
    const pure = createTrajectory(twoBody).propagate(throwIn)
    const full = trajectory.propagate(throwIn)
    expect(pure.kind).toBe('miss')
    expect(full.kind).toBe('miss')
    if (pure.kind !== 'miss' || full.kind !== 'miss') return
    expect(Math.abs(pure.closestApproachM - rp) / rp).toBeLessThan(1e-5)
    expect(Math.abs(full.closestApproachM - rp) / rp).toBeLessThan(1e-2)
  })
})

describe('Earth entry', () => {
  it('lands a body dropped from rest 2000 km above the equator just east of the drop point', () => {
    const lonDeg = 30
    const h0 = 2_000_000
    const { r, v } = earthFixedState(EPOCH_MS, 0, lonDeg, h0)
    const out = trajectory.propagate({ epochMs: EPOCH_MS, positionEqjM: r, velocityEqjMS: v, maxDurationS: 3600 })
    expect(out.kind).toBe('earth')
    if (out.kind !== 'earth') return
    // Coriolis estimate: angular momentum w*r0^2 is conserved, so the body gains
    // w*(r0^2/r^2 - 1) on the ground; then the straight line adds dh * v_east / v_down.
    const r0 = WGS84_A_M + h0
    const r100 = WGS84_A_M + 100_000
    const n = 4000
    let excessRad = 0
    for (let i = 0; i < n; i++) {
      const ra = r0 - ((i + 0.5) / n) * (r0 - r100)
      const dt = radialFallTimeS(r0, ra - (r0 - r100) / (2 * n)) - radialFallTimeS(r0, ra + (r0 - r100) / (2 * n))
      excessRad += OMEGA_EARTH_RAD_S * ((r0 * r0) / (ra * ra) - 1) * dt
    }
    const vEast = (OMEGA_EARTH_RAD_S * (r0 * r0 - r100 * r100)) / r100
    const vDown = Math.sqrt(2 * GM_EARTH * (1 / r100 - 1 / r0))
    const expectedDriftDeg = ((excessRad + (100_000 * vEast) / vDown / WGS84_A_M) * 180) / Math.PI
    // Tolerance 10 %: the estimate uses a purely radial fall profile (centrifugal term ~1 %)
    // and a spherical Earth for the last 100 km.
    expect(Math.abs(out.point.latDeg)).toBeLessThan(0.01)
    expect(out.point.lonDeg - lonDeg).toBeGreaterThan(expectedDriftDeg * 0.9)
    expect(out.point.lonDeg - lonDeg).toBeLessThan(expectedDriftDeg * 1.1)
  })

  it('reports entry angle, azimuth and speed at the 100 km crossing', () => {
    const latDeg = 40
    const lonDeg = -100
    const angleDeg = 35
    const azimuthDeg = 120
    const speedMS = 12_000
    const { r, v } = earthFixedState(EPOCH_MS, latDeg, lonDeg, 100_050)
    const a = (angleDeg * Math.PI) / 180
    const az = (azimuthDeg * Math.PI) / 180
    const hor = new Vector(
      speedMS * Math.cos(a) * Math.cos(az),
      -speedMS * Math.cos(a) * Math.sin(az),
      -speedMS * Math.sin(a),
      MakeTime(new Date(EPOCH_MS)),
    )
    const rel = RotateVector(Rotation_HOR_EQJ(new Date(EPOCH_MS), new Observer(latDeg, lonDeg, 100_050)), hor)
    const out = trajectory.propagate({
      epochMs: EPOCH_MS,
      positionEqjM: r,
      velocityEqjMS: [v[0] + rel.x, v[1] + rel.y, v[2] + rel.z],
      maxDurationS: 60,
    })
    expect(out.kind).toBe('earth')
    if (out.kind !== 'earth') return
    expect(Math.abs(out.entry.angleDeg - angleDeg)).toBeLessThan(0.1)
    expect(Math.abs(out.entry.azimuthDeg - azimuthDeg)).toBeLessThan(0.1)
    expect(Math.abs(out.entry.velocityMS - speedMS) / speedMS).toBeLessThan(1e-3)
    const groundM = geodeticDistanceM({ latDeg, lonDeg }, out.point)
    const expectedGroundM = 100_000 / Math.tan(a)
    expect(Math.abs(groundM - expectedGroundM) / expectedGroundM).toBeLessThan(0.05)
  })
})

describe('Moon', () => {
  it('reports a radial throw aimed at the predicted Moon position as a Moon hit', () => {
    const r0 = 7_000_000
    const v0 = 30_000
    let tS = 0
    let aim: Vec3 = trajectory.bodies(EPOCH_MS).moonEqjM
    for (let i = 0; i < 4; i++) {
      tS = radialFlightTimeS(r0, v0, norm(aim) - MOON_RADIUS_M)
      aim = trajectory.bodies(EPOCH_MS + tS * 1000).moonEqjM
    }
    const dir = scale(aim, 1 / norm(aim))
    const out = trajectory.propagate({
      epochMs: EPOCH_MS,
      positionEqjM: scale(dir, r0),
      velocityEqjMS: scale(dir, v0),
      maxDurationS: DAY_S,
    })
    expect(out.kind).toBe('moon')
    if (out.kind !== 'moon') return
    expect(Math.abs((out.hitEpochMs - EPOCH_MS) / 1000 - tS)).toBeLessThan(120)
    const m = GeoMoonState(new Date(out.hitEpochMs))
    const vMoon = Math.hypot(m.vx, m.vy, m.vz) * (AU_M / DAY_S)
    expect(out.speedMS).toBeGreaterThan(v0 - 5000 - vMoon)
    expect(out.speedMS).toBeLessThan(v0 + vMoon)
    // A throw along the Earth-Moon line lands near the sub-Earth point (libration < 10 deg).
    expect(Math.abs(out.point.latDeg)).toBeLessThan(15)
    expect(Math.abs(out.point.lonDeg)).toBeLessThan(15)
  })
})

describe('bodies', () => {
  const dates = [Date.UTC(2024, 0, 1), Date.UTC(2025, 3, 15, 6), Date.UTC(2026, 6, 1, 18), EPOCH_MS, Date.UTC(2030, 8, 9)]

  it('returns Moon and Sun at physically plausible geocentric distances', () => {
    for (const d of dates) {
      const b = trajectory.bodies(d)
      expect(norm(b.moonEqjM)).toBeGreaterThan(356_000_000)
      expect(norm(b.moonEqjM)).toBeLessThan(407_000_000)
      expect(norm(b.sunEqjM)).toBeGreaterThan(1.47e11)
      expect(norm(b.sunEqjM)).toBeLessThan(1.53e11)
    }
  })

  it('interpolates the ephemeris and Earth frame close to the exact values', () => {
    for (let i = 0; i < 50; i++) {
      const t = EPOCH_MS + i * 2_345_678
      const exact = exactBodies(t)
      const s = sampleEphemeris(t)
      expect(norm(sub(s.moonEqjM, exact.moonEqjM))).toBeLessThan(50)
      expect(norm(sub(s.sunEqjM, exact.sunEqjM))).toBeLessThan(1000)
      const m = exactEqjToEcef(t)
      for (let j = 0; j < 9; j++) expect(Math.abs(s.eqjToEcef[j]! - m[j]!)).toBeLessThan(1e-9)
    }
  })

  it('uses the Sun as seen from Earth, not the Earth from the Sun', () => {
    const b = trajectory.bodies(EPOCH_MS)
    // Late November: the Sun is at a right ascension of about 16 h (negative x, negative y).
    expect(b.sunEqjM[0]).toBeLessThan(0)
    expect(b.sunEqjM[1]).toBeLessThan(0)
  })
})

describe('preview', () => {
  const leo: ThrowInput = {
    epochMs: EPOCH_MS,
    positionEqjM: [7_000_000, 0, 0],
    velocityEqjMS: [0, 7546 * Math.cos(0.9), 7546 * Math.sin(0.9)],
    maxDurationS: 3 * DAY_S,
  }

  it('returns at most maxSamples samples with ECEF positions', () => {
    const path = trajectory.preview(leo, 300)
    expect(path.length).toBeLessThanOrEqual(300)
    expect(path.length).toBeGreaterThan(100)
    expect(path[path.length - 1]!.tS).toBeCloseTo(3 * DAY_S, 3)
    for (const s of path) expect(Math.abs(norm(s.positionEcefM) - norm(s.positionEqjM))).toBeLessThan(1e-3)
  })

  it('computes a 3-day low orbit path fast', () => {
    trajectory.preview(leo, 500)
    const t0 = performance.now()
    trajectory.preview(leo, 500)
    const elapsedMs = performance.now() - t0
    console.info(`preview 3-day LEO: ${elapsedMs.toFixed(1)} ms`)
    // Loose bound: the full suite runs files in parallel workers, so wall-clock time varies a lot.
    expect(elapsedMs).toBeLessThan(400)
  })

  it('rejects invalid input', () => {
    expect(() => trajectory.preview({ ...leo, positionEqjM: [6_400_000, 0, 0] }, 100)).toThrow(RangeError)
    expect(() => trajectory.preview({ ...leo, maxDurationS: Number.NaN }, 100)).toThrow(RangeError)
    expect(() => trajectory.preview(leo, 1)).toThrow(RangeError)
  })
})
