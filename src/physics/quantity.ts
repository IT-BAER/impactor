import type { Quantity, Source, Unit } from '../contracts'

export function src(id: string, eq?: string, note?: string): Source {
  const s: Source = { id }
  if (eq !== undefined) s.eq = eq
  if (note !== undefined) s.note = note
  return s
}

export function q(value: number, unit: Unit, source: Source): Quantity {
  return { value, unit, source }
}

/** Smallest x in [lo, hi] where f(x) < threshold, for f non-increasing in x; f(lo) >= threshold assumed. */
export function bisectDown(f: (x: number) => number, threshold: number, lo: number, hi: number, iterations = 80): number {
  let a = lo
  let b = hi
  for (let i = 0; i < iterations; i++) {
    const m = Math.sqrt(a * b)
    if (f(m) >= threshold) a = m
    else b = m
  }
  return a
}
