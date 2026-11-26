import { describe, expect, it } from 'vitest'
import { runExamples, within } from './examples'

describe('live comparison table', () => {
  it('applies the tolerance rule', () => {
    expect(within({ ref: 100, half: 0 }, 100.9)).toBe(true)
    expect(within({ ref: 100, half: 0 }, 101.1)).toBe(false)
    expect(within({ ref: 0.1, half: 0.05 }, 0.14)).toBe(true)
    expect(within({ ref: 93, half: 0, truncated: true }, 93.9)).toBe(true)
    expect(within({ ref: 93, half: 0, truncated: true }, 94.0)).toBe(false)
  })

  it('every example row is computed and matches the printed live value', () => {
    const bad = runExamples().flatMap((ex) => ex.compared.filter((r) => !r.ok && !r.differs).map((r) => `${ex.id}: ${r.label} ours=${r.ours} printed=${r.printed}`))
    expect(bad).toEqual([])
  })
})
