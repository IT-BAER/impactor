import { Body, GeoMoon, GeoVector, KM_PER_AU, Rotation_EQJ_EQD, SiderealTime } from 'astronomy-engine'
import type { BodyState } from '../contracts'
import type { Mat3, V3 } from './vec'

const AU_M = KM_PER_AU * 1000
const NODE_STEP_MS = 3_600_000
const MAX_CACHED_NODES = 50_000
const TWO_PI = 2 * Math.PI

interface Node {
  moon: V3
  sun: V3
  /** Precession-nutation matrix EQJ -> true equator and equinox of date (EQD). */
  pn: Mat3
  gastRad: number
}

/** Geometric geocentric EQJ positions of Moon and Sun from astronomy-engine. */
export function exactBodies(epochMs: number): BodyState {
  const date = new Date(epochMs)
  const m = GeoMoon(date)
  const s = GeoVector(Body.Sun, date, false)
  return { moonEqjM: [m.x * AU_M, m.y * AU_M, m.z * AU_M], sunEqjM: [s.x * AU_M, s.y * AU_M, s.z * AU_M] }
}

function precessionNutation(date: Date): Mat3 {
  // astronomy-engine applies rot as v'[j] = sum_i rot[i][j] * v[i].
  const r = Rotation_EQJ_EQD(date).rot
  const e = (i: number, j: number) => r[i]![j]!
  return [e(0, 0), e(1, 0), e(2, 0), e(0, 1), e(1, 1), e(2, 1), e(0, 2), e(1, 2), e(2, 2)]
}

/** Rotate EQD to Earth-fixed by Greenwich apparent sidereal time (no polar motion). */
function spinMatrix(pn: Mat3, gastRad: number): Mat3 {
  const c = Math.cos(gastRad)
  const s = Math.sin(gastRad)
  return [
    c * pn[0] + s * pn[3], c * pn[1] + s * pn[4], c * pn[2] + s * pn[5],
    -s * pn[0] + c * pn[3], -s * pn[1] + c * pn[4], -s * pn[2] + c * pn[5],
    pn[6], pn[7], pn[8],
  ]
}

/** EQJ -> ECEF rotation at epochMs: precession, nutation and GAST from astronomy-engine. */
export function exactEqjToEcef(epochMs: number): Mat3 {
  const date = new Date(epochMs)
  return spinMatrix(precessionNutation(date), (SiderealTime(date) / 24) * TWO_PI)
}

const nodes = new Map<number, Node>()

function node(k: number): Node {
  const cached = nodes.get(k)
  if (cached) return cached
  if (nodes.size >= MAX_CACHED_NODES) nodes.clear()
  const epochMs = k * NODE_STEP_MS
  const date = new Date(epochMs)
  const b = exactBodies(epochMs)
  const n: Node = {
    moon: [...b.moonEqjM],
    sun: [...b.sunEqjM],
    pn: precessionNutation(date),
    gastRad: (SiderealTime(date) / 24) * TWO_PI,
  }
  nodes.set(k, n)
  return n
}

function cubic(a: V3, b: V3, c: V3, d: V3, u: number): V3 {
  // Lagrange weights for nodes at -1, 0, 1, 2.
  const wa = (-u * (u - 1) * (u - 2)) / 6
  const wb = ((u + 1) * (u - 1) * (u - 2)) / 2
  const wc = (-(u + 1) * u * (u - 2)) / 2
  const wd = ((u + 1) * u * (u - 1)) / 6
  return [
    wa * a[0] + wb * b[0] + wc * c[0] + wd * d[0],
    wa * a[1] + wb * b[1] + wc * c[1] + wd * d[1],
    wa * a[2] + wb * b[2] + wc * c[2] + wd * d[2],
  ]
}

function locate(epochMs: number): [number, number] {
  const k = Math.floor(epochMs / NODE_STEP_MS)
  return [k, epochMs / NODE_STEP_MS - k]
}

let quartetK = Number.NaN
let quartet: [Node, Node, Node, Node] | null = null

function nodesAround(k: number): [Node, Node, Node, Node] {
  if (k !== quartetK || !quartet) {
    quartet = [node(k - 1), node(k), node(k + 1), node(k + 2)]
    quartetK = k
  }
  return quartet
}

/** Moon and Sun positions, cubic-interpolated from an hourly cache of exact values. */
export function bodyPositions(epochMs: number): { moon: V3; sun: V3 } {
  const [k, u] = locate(epochMs)
  const [a, b, c, d] = nodesAround(k)
  return { moon: cubic(a.moon, b.moon, c.moon, d.moon, u), sun: cubic(a.sun, b.sun, c.sun, d.sun, u) }
}

/** True celestial pole (ECEF z axis) in EQJ, linearly interpolated from the hourly cache. */
export function truePole(epochMs: number): V3 {
  const [k, u] = locate(epochMs)
  const [, a, b] = nodesAround(k)
  return [a.pn[6] + u * (b.pn[6] - a.pn[6]), a.pn[7] + u * (b.pn[7] - a.pn[7]), a.pn[8] + u * (b.pn[8] - a.pn[8])]
}

/** EQJ -> ECEF rotation, linearly interpolated from the hourly cache. */
export function earthFrame(epochMs: number): Mat3 {
  const [k, u] = locate(epochMs)
  const [, a, b] = nodesAround(k)
  const pn = a.pn.map((x, i) => x + u * (b.pn[i]! - x)) as Mat3
  const dGast = (((b.gastRad - a.gastRad) % TWO_PI) + TWO_PI) % TWO_PI
  return spinMatrix(pn, a.gastRad + u * dGast)
}

export function sampleEphemeris(epochMs: number): BodyState & { eqjToEcef: Mat3 } {
  const { moon, sun } = bodyPositions(epochMs)
  return { moonEqjM: moon, sunEqjM: sun, eqjToEcef: earthFrame(epochMs) }
}
