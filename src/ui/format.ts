import type { Quantity, Source } from '../contracts'

export type UnitSystem = 'metric' | 'imperial'

const J_PER_MT = 4.184e15
const M_PER_FT = 0.3048
const M_PER_MI = 1609.344
const PA_PER_PSI = 6894.757
const KG_PER_LB = 0.45359237

/** 3 significant digits; scientific form below 1e-3 or from 1e6. */
export function sig3(x: number): string {
  if (!Number.isFinite(x)) return String(x)
  if (x === 0) return '0'
  const rounded = Number(x.toPrecision(3))
  const abs = Math.abs(rounded)
  if (abs >= 1e6 || abs < 1e-3) return rounded.toExponential(2).replace('e+', 'e')
  const decimals = Math.max(0, 2 - Math.floor(Math.log10(abs)))
  return rounded.toFixed(decimals)
}

export function formatLength(m: number, system: UnitSystem): string {
  if (system === 'imperial') {
    return Math.abs(m) < M_PER_MI ? `${sig3(m / M_PER_FT)} ft` : `${sig3(m / M_PER_MI)} mi`
  }
  return Math.abs(m) < 1000 ? `${sig3(m)} m` : `${sig3(m / 1000)} km`
}

export function formatDuration(s: number): string {
  const a = Math.abs(s)
  if (a < 60) return `${sig3(s)} s`
  if (a < 3600) return `${sig3(s / 60)} min`
  if (a < 2 * 86400) return `${sig3(s / 3600)} h`
  if (a < 31_557_600) return `${sig3(s / 86400)} d`
  return `${sig3(s / 31_557_600)} yr`
}

export function formatTnt(mt: number): string {
  return mt >= 1 ? `${sig3(mt)} Mt` : `${sig3(mt * 1000)} kt`
}

export function formatQuantity(q: Quantity, system: UnitSystem = 'metric'): string {
  const v = q.value
  switch (q.unit) {
    case 'm':
      return formatLength(v, system)
    case 's':
      return formatDuration(v)
    case 'J':
      return `${sig3(v)} J (${formatTnt(v / J_PER_MT)} TNT)`
    case 'Mt':
      return formatTnt(v)
    case 'Pa':
      if (system === 'imperial') return `${sig3(v / PA_PER_PSI)} psi`
      return Math.abs(v) < 1000 ? `${sig3(v)} Pa` : `${sig3(v / 1000)} kPa`
    case 'J/m^2':
      return Math.abs(v) < 1e3 ? `${sig3(v)} J/m²` : Math.abs(v) < 1e6 ? `${sig3(v / 1e3)} kJ/m²` : `${sig3(v / 1e6)} MJ/m²`
    case 'm/s':
      if (system === 'imperial') return `${sig3((v / M_PER_MI) * 3600)} mph`
      return Math.abs(v) < 1000 ? `${sig3(v)} m/s` : `${sig3(v / 1000)} km/s`
    case 'kg':
      return system === 'imperial' ? `${sig3(v / KG_PER_LB)} lb` : `${sig3(v)} kg`
    case 'kg/m^3':
      return system === 'imperial' ? `${sig3(v * 0.062428)} lb/ft³` : `${sig3(v)} kg/m³`
    case 'm^3':
      if (system === 'imperial') {
        const ft3 = v / M_PER_FT ** 3
        return Math.abs(v) < M_PER_MI ** 3 ? `${sig3(ft3)} ft³` : `${sig3(v / M_PER_MI ** 3)} mi³`
      }
      return Math.abs(v) < 1e9 ? `${sig3(v)} m³` : `${sig3(v / 1e9)} km³`
    case 'yr':
      return `${sig3(v)} yr`
    case 'deg':
      return `${sig3(v)}°`
    case 'K':
      return `${sig3(v)} K`
    case '':
      return sig3(v)
  }
}

export function formatSource(source: Source): string {
  return source.id + (source.eq ? ` ${source.eq}` : '') + (source.note ? `: ${source.note}` : '')
}

/** Simulation time label: T-12.3 s, T+4 min 10 s, T+1 h 5 min. */
export function formatSimTime(tS: number): string {
  const sign = tS < 0 ? '-' : '+'
  const a = Math.abs(tS)
  if (a < 60) return `T${sign}${a.toFixed(1)} s`
  const whole = Math.round(a)
  const h = Math.floor(whole / 3600)
  const min = Math.floor((whole % 3600) / 60)
  const s = whole % 60
  if (h > 0) return `T${sign}${h} h ${min} min`
  return `T${sign}${min} min ${s} s`
}
