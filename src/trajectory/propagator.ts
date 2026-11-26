import type { PathSample, ThrowInput, ThrowOutcome, TrajectoryApi } from '../contracts'
import { ENTRY_HEIGHT_M, GM_EARTH, GM_MOON, GM_SUN, MOON_RADIUS_M, MS_PER_S, WGS84_A_M, WGS84_F } from './constants'
import { bodyPositions, earthFrame, exactBodies, truePole } from './ephemeris'
import { heightAboveEllipsoidM } from './geodesy'
import { dp45Step, type Deriv, type State6 } from './integrator'
import { earthEntry, moonImpact } from './outcome'
import { mulMat, norm, sub, type V3 } from './vec'

// Model limit: point-mass Earth, Moon and Sun; no Earth oblateness (J2), no drag, no radiation
// pressure. Valid above the 100 km entry height, where the propagation stops.

export interface PropagationOptions {
  moon?: boolean
  sun?: boolean
  /** Relative tolerance on the per-step position error. */
  rtol?: number
}

export interface StateSample {
  tS: number
  r: V3
  v: V3
}

export type Termination =
  | { kind: 'earth'; at: StateSample }
  | { kind: 'moon'; at: StateSample; moonEqjM: V3 }
  | { kind: 'miss'; closest: StateSample }

export interface Integration {
  samples: StateSample[]
  end: Termination
}

const DEFAULT_RTOL = 1e-11
/** Looser tolerance for the aiming line: metre-level drift per orbit, invisible at globe scale. */
const PREVIEW_RTOL = 1e-9
const ATOL_M = 1e-3
const EVENT_TOL_M = 1
/** Shortest chord allowed near a surface; a 20 km chord sags under 10 m at Earth radius. */
const MIN_CHORD_M = 20_000
/** Upper bound of the Moon's geocentric speed, used to bound the closing speed. */
const MOON_SPEED_BOUND_MS = 1_100
const MAX_BISECTIONS = 80
const FLATTENING_DROP_M = WGS84_A_M * WGS84_F

function thirdBody(gm: number, body: V3, r: readonly number[], a: number[]): void {
  const d = sub(body, r)
  const dd = norm(d)
  const bb = norm(body)
  const kd = gm / (dd * dd * dd)
  const kb = gm / (bb * bb * bb)
  for (let i = 0; i < 3; i++) a[i] = a[i]! + kd * d[i]! - kb * body[i]!
}

/** Acceleration in the geocentric frame, with the indirect terms of the Moon and the Sun. */
function makeDeriv(epochMs: number, moon: boolean, sun: boolean): Deriv {
  return (tS, y) => {
    const rr = Math.hypot(y[0], y[1], y[2])
    const k = -GM_EARTH / (rr * rr * rr)
    const a = [k * y[0], k * y[1], k * y[2]]
    if (moon || sun) {
      const b = bodyPositions(epochMs + tS * MS_PER_S)
      if (moon) thirdBody(GM_MOON, b.moon, y, a)
      if (sun) thirdBody(GM_SUN, b.sun, y, a)
    }
    return [y[3], y[4], y[5], a[0]!, a[1]!, a[2]!]
  }
}

function heightM(epochMs: number, tS: number, y: State6): number {
  const p = truePole(epochMs + tS * MS_PER_S)
  const z = p[0] * y[0] + p[1] * y[1] + p[2] * y[2]
  const rr = y[0] * y[0] + y[1] * y[1] + y[2] * y[2]
  return heightAboveEllipsoidM(Math.sqrt(Math.max(0, rr - z * z)), z)
}

function moonDistanceM(epochMs: number, tS: number, y: State6): number {
  return norm(sub(y, bodyPositions(epochMs + tS * MS_PER_S).moon))
}

const finite = (v: readonly number[]) => v.length === 3 && v.every(Number.isFinite)

function validate(input: ThrowInput, moon: boolean): void {
  if (!Number.isFinite(input.epochMs)) throw new RangeError('epochMs must be finite')
  if (!finite(input.positionEqjM) || !finite(input.velocityEqjMS)) {
    throw new RangeError('position and velocity must be finite 3-vectors')
  }
  if (!(input.maxDurationS > 0) || !Number.isFinite(input.maxDurationS)) {
    throw new RangeError('maxDurationS must be positive and finite')
  }
  const y = [...input.positionEqjM, ...input.velocityEqjMS] as State6
  if (heightM(input.epochMs, 0, y) <= ENTRY_HEIGHT_M) throw new RangeError('start lies below 100 km altitude')
  if (moon && moonDistanceM(input.epochMs, 0, y) <= MOON_RADIUS_M) throw new RangeError('start lies inside the Moon')
}

/**
 * Bisects the first sign change of g on (0, hS] by re-stepping from (tS, y).
 * Returns the state just past the change, within EVENT_TOL_M of it along the path.
 */
function bisect(f: Deriv, tS: number, y: State6, k1: State6, hS: number, yEnd: State6, g: (t: number, y: State6) => number): StateSample {
  const sign0 = Math.sign(g(tS, y))
  const speed = Math.max(norm([y[3], y[4], y[5]]), norm([yEnd[3], yEnd[4], yEnd[5]]))
  let lo = 0
  let hi = hS
  let yHi = yEnd
  for (let i = 0; i < MAX_BISECTIONS && (hi - lo) * speed > EVENT_TOL_M; i++) {
    const mid = 0.5 * (lo + hi)
    const ym = dp45Step(f, tS, y, k1, mid).y
    if (Math.sign(g(tS + mid, ym)) === sign0) lo = mid
    else {
      hi = mid
      yHi = ym
    }
  }
  return toSample(tS + hi, yHi)
}

/**
 * Time the body needs at least to lose gapM of ellipsoidal height: inward radial speed,
 * gravity and the polar flattening (height changes by a - b over a quarter turn).
 */
function earthApproachS(y: State6, gapM: number): number {
  const rr = norm(y)
  const closingMS = Math.max(0, -radialRate(0, y) / rr) + (FLATTENING_DROP_M * norm([y[3], y[4], y[5]])) / rr
  const g = GM_EARTH / (rr * rr)
  return (-closingMS + Math.sqrt(closingMS * closingMS + 2 * g * gapM)) / g
}

const toSample = (tS: number, y: State6): StateSample => ({ tS, r: [y[0], y[1], y[2]], v: [y[3], y[4], y[5]] })
const radialRate = (_t: number, y: State6) => y[0] * y[3] + y[1] * y[4] + y[2] * y[5]

export function integrate(input: ThrowInput, options: PropagationOptions = {}): Integration {
  const moon = options.moon ?? true
  const sun = options.sun ?? true
  const rtol = options.rtol ?? DEFAULT_RTOL
  validate(input, moon)
  const epochMs = input.epochMs
  const endS = input.maxDurationS
  const f = makeDeriv(epochMs, moon, sun)
  const entryG = (t: number, y: State6) => heightM(epochMs, t, y) - ENTRY_HEIGHT_M
  const moonG = (t: number, y: State6) => moonDistanceM(epochMs, t, y) - MOON_RADIUS_M

  let tS = 0
  let y = [...input.positionEqjM, ...input.velocityEqjMS] as State6
  let k1 = f(0, y)
  let entryGap = entryG(0, y)
  let moonGap = moon ? moonG(0, y) : Infinity
  const samples = [toSample(0, y)]
  let closest = samples[0]!
  let hS = Math.min(60, (0.01 * norm(y)) / Math.max(norm([y[3], y[4], y[5]]), 1))

  while (tS < endS) {
    const speed = norm([y[3], y[4], y[5]])
    const hLimitS = Math.min(
      Math.max(earthApproachS(y, 0.5 * entryGap), MIN_CHORD_M / speed),
      Math.max(0.5 * moonGap, MIN_CHORD_M) / (speed + MOON_SPEED_BOUND_MS),
    )
    const h = Math.min(hS, hLimitS, endS - tS)
    const step = dp45Step(f, tS, y, k1, h)
    const errRatio = step.errPosM / (ATOL_M + rtol * norm(y))
    if (errRatio > 1) {
      hS = h * Math.max(0.2, 0.9 * errRatio ** -0.2)
      continue
    }
    const tNew = h === endS - tS ? endS : tS + h
    const newEntryGap = entryG(tNew, step.y)
    const newMoonGap = moon ? moonG(tNew, step.y) : Infinity
    const hitEarth = newEntryGap <= 0 ? bisect(f, tS, y, k1, h, step.y, entryG) : null
    const hitMoon = newMoonGap <= 0 ? bisect(f, tS, y, k1, h, step.y, moonG) : null
    if (hitMoon && (!hitEarth || hitMoon.tS < hitEarth.tS)) {
      samples.push(hitMoon)
      return { samples, end: { kind: 'moon', at: hitMoon, moonEqjM: bodyPositions(epochMs + hitMoon.tS * MS_PER_S).moon } }
    }
    if (hitEarth) {
      samples.push(hitEarth)
      return { samples, end: { kind: 'earth', at: hitEarth } }
    }
    if (radialRate(tS, y) < 0 && radialRate(tNew, step.y) >= 0) {
      const perigee = bisect(f, tS, y, k1, h, step.y, radialRate)
      if (norm(perigee.r) < norm(closest.r)) closest = perigee
    }
    tS = tNew
    y = step.y
    k1 = step.k7
    entryGap = newEntryGap
    moonGap = newMoonGap
    const sample = toSample(tS, y)
    samples.push(sample)
    if (norm(sample.r) < norm(closest.r)) closest = sample
    hS = h * Math.min(5, 0.9 * Math.max(errRatio, 1e-10) ** -0.2)
  }
  return { samples, end: { kind: 'miss', closest } }
}

function toPath(epochMs: number, samples: readonly StateSample[]): PathSample[] {
  return samples.map((s) => ({
    tS: s.tS,
    positionEqjM: s.r,
    positionEcefM: mulMat(earthFrame(epochMs + s.tS * MS_PER_S), s.r),
  }))
}

/** Every stride-th sample, always keeping the first and the last. */
function decimate<T>(items: readonly T[], maxItems: number): T[] {
  if (items.length <= maxItems) return [...items]
  const stride = (items.length - 1) / (maxItems - 1)
  return Array.from({ length: maxItems }, (_, i) => items[Math.round(i * stride)]!)
}

export function createTrajectory(options: PropagationOptions = {}): TrajectoryApi {
  return {
    propagate(input: ThrowInput): ThrowOutcome {
      const { samples, end } = integrate(input, options)
      const path = toPath(input.epochMs, samples)
      if (end.kind === 'earth') {
        const entryEpochMs = input.epochMs + end.at.tS * MS_PER_S
        return { kind: 'earth', entryEpochMs, ...earthEntry(entryEpochMs, end.at.r, end.at.v), path }
      }
      if (end.kind === 'moon') {
        const hitEpochMs = input.epochMs + end.at.tS * MS_PER_S
        return { kind: 'moon', hitEpochMs, ...moonImpact(hitEpochMs, end.at.r, end.at.v, end.moonEqjM), path }
      }
      // Closest approach is measured to the Earth centre.
      return {
        kind: 'miss',
        closestApproachM: norm(end.closest.r),
        closestEpochMs: input.epochMs + end.closest.tS * MS_PER_S,
        path,
      }
    },
    preview(input: ThrowInput, maxSamples: number): PathSample[] {
      if (!Number.isInteger(maxSamples) || maxSamples < 2) throw new RangeError('maxSamples must be an integer >= 2')
      const run = integrate(input, { rtol: PREVIEW_RTOL, ...options })
      return toPath(input.epochMs, decimate(run.samples, maxSamples))
    },
    bodies: exactBodies,
  }
}
