// Test helpers: tolerances derived from how the live calculator prints its numbers.

/**
 * Relative half unit of the last significant printed digit of a numeral such as "2.5", "52728" or "150.0".
 * A trailing ".0" is a template artefact of the live calculator (it prints 2 significant digits then ".0"),
 * so it is dropped; integers count at least 2 significant digits because trailing zeros are ambiguous.
 */
export function printedRelTol(numeral: string): number {
  let s = numeral.trim()
  if (/^\d+\.0+$/.test(s)) s = s.replace(/\.0+$/, '')
  const value = Math.abs(Number(s))
  if (!Number.isFinite(value) || value === 0) return Infinity
  let halfUnit: number
  const dot = s.indexOf('.')
  if (dot >= 0) {
    halfUnit = 0.5 * 10 ** -(s.length - dot - 1)
  } else {
    const digits = s.replace(/^0+/, '')
    const nonZeroTail = digits.replace(/0+$/, '').length
    const sig = Math.min(digits.length, Math.max(2, nonZeroTail))
    halfUnit = 0.5 * 10 ** (digits.length - sig)
  }
  return halfUnit / value
}

/** Tolerance rule of the reference test: max(1 %, half a unit of the last printed digit). */
export function tolFor(numeral: string): number {
  return Math.max(0.01, printedRelTol(numeral))
}

export function firstNumeral(raw: string): string {
  const m = raw.match(/\d+(?:\.\d+)?/)
  if (!m) throw new Error(`no numeral in "${raw}"`)
  return m[0]
}

const ROMAN: Record<string, number> = { I: 1, II: 2, III: 3, IV: 4, V: 5, VI: 6, VII: 7, VIII: 8, IX: 9, X: 10, XI: 11, XII: 12 }

/** "VI-VII" -> [6, 7]; "I" -> [1]. */
export function romanRange(label: string): number[] {
  return label.split('-').map((r) => {
    const n = ROMAN[r]
    if (n === undefined) throw new Error(`bad roman numeral ${r}`)
    return n
  })
}
