import type { RockType, SharedState } from '../contracts'

const VERSION = '1'
const EPOCH_MIN = Date.UTC(1900, 0, 1)
const EPOCH_MAX = Date.UTC(2200, 11, 31, 23, 59, 59, 999)
const ROCK_CODE: Record<RockType, string> = { sedimentary: 's', crystalline: 'c' }

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x))
const sig = (x: number) => String(Number(x.toPrecision(6)))
const deg5 = (x: number) => x.toFixed(5)

export function encodeShared(state: SharedState): string {
  const { impactor, entry, target } = state.scenario
  const p = new URLSearchParams()
  p.set('v', VERSION)
  p.set('d', sig(impactor.diameterM))
  p.set('rho', sig(impactor.densityKgM3))
  if (impactor.strengthPa !== undefined) p.set('st', sig(impactor.strengthPa))
  p.set('u', sig(entry.velocityMS))
  p.set('a', sig(entry.angleDeg))
  p.set('az', sig(entry.azimuthDeg))
  p.set('lat', deg5(target.point.latDeg))
  p.set('lon', deg5(target.point.lonDeg))
  p.set('w', sig(target.waterDepthM))
  p.set('rk', ROCK_CODE[target.rock])
  p.set('e', String(Math.round(state.epochMs)))
  const c = state.camera
  if (c) {
    p.set('cla', deg5(c.point.latDeg))
    p.set('clo', deg5(c.point.lonDeg))
    p.set('cr', sig(c.rangeM))
    p.set('ch', sig(c.headingDeg))
    p.set('cp', sig(c.pitchDeg))
  }
  return p.toString()
}

/** Strict number parse; null for missing, empty or non-finite input. */
function num(p: URLSearchParams, key: string): number | null {
  const raw = p.get(key)
  if (raw === null || raw.trim() === '') return null
  const x = Number(raw)
  return Number.isFinite(x) ? x : null
}

const wrap360 = (x: number) => ((x % 360) + 360) % 360

export function decodeShared(query: string): SharedState | { error: string } {
  const p = new URLSearchParams(query.startsWith('?') ? query.slice(1) : query)
  if (p.get('v') !== VERSION) return { error: `unsupported or missing version (v=${p.get('v') ?? ''})` }

  const required = ['d', 'rho', 'u', 'a', 'az', 'lat', 'lon', 'e'] as const
  const v: Record<string, number> = {}
  for (const k of required) {
    const x = num(p, k)
    if (x === null) return { error: `missing or invalid value for "${k}"` }
    v[k] = x
  }

  let waterDepthM = 0
  if (p.has('w')) {
    const w = num(p, 'w')
    if (w === null) return { error: 'invalid value for "w"' }
    waterDepthM = clamp(w, 0, 11000)
  }
  let rock: RockType = 'sedimentary'
  const rk = p.get('rk')
  if (rk !== null) {
    if (rk === 's') rock = 'sedimentary'
    else if (rk === 'c') rock = 'crystalline'
    else return { error: 'invalid value for "rk"' }
  }
  let strengthPa: number | undefined
  if (p.has('st')) {
    const st = num(p, 'st')
    if (st === null) return { error: 'invalid value for "st"' }
    strengthPa = clamp(st, 1, 1e12)
  }

  const state: SharedState = {
    scenario: {
      impactor: {
        diameterM: clamp(v.d!, 0.01, 1e7),
        densityKgM3: clamp(v.rho!, 100, 25000),
        ...(strengthPa !== undefined ? { strengthPa } : {}),
      },
      entry: {
        velocityMS: clamp(v.u!, 1000, 80000),
        angleDeg: clamp(v.a!, 0.01, 90),
        azimuthDeg: wrap360(v.az!),
      },
      target: {
        point: { latDeg: clamp(v.lat!, -90, 90), lonDeg: clamp(v.lon!, -180, 180) },
        rock,
        waterDepthM,
      },
    },
    epochMs: clamp(Math.round(v.e!), EPOCH_MIN, EPOCH_MAX),
  }

  const cam = ['cla', 'clo', 'cr', 'ch', 'cp'].map((k) => num(p, k))
  if (cam.every((x) => x !== null)) {
    const [cla, clo, cr, ch, cp] = cam as number[]
    state.camera = {
      point: { latDeg: clamp(cla!, -90, 90), lonDeg: clamp(clo!, -180, 180) },
      rangeM: clamp(cr!, 1, 1e9),
      headingDeg: wrap360(ch!),
      pitchDeg: clamp(cp!, -90, 90),
    }
  }
  return state
}
