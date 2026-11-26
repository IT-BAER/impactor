import { describe, expect, it, vi } from 'vitest'
import { createSimClock, defaultRateSchedule } from './clock'

describe('defaultRateSchedule', () => {
  it('is 1x through entry and the first minute', () => {
    for (const t of [-300, -10, 0, 30, 60]) expect(defaultRateSchedule.rateAt(t)).toBe(1)
  })
  it('plateaus near 10x, 60x and 600x', () => {
    expect(defaultRateSchedule.rateAt(300)).toBeCloseTo(10, 6)
    expect(defaultRateSchedule.rateAt(1800)).toBeCloseTo(60, 6)
    expect(defaultRateSchedule.rateAt(20000)).toBeCloseTo(600, 6)
  })
  it('is continuous and non-decreasing after +60 s', () => {
    let prev = defaultRateSchedule.rateAt(60)
    for (let t = 60; t < 40000; t += 0.5) {
      const r = defaultRateSchedule.rateAt(t)
      expect(r).toBeGreaterThanOrEqual(prev - 1e-9)
      expect(r / prev).toBeLessThan(1.01)
      prev = r
    }
  })
})

describe('createSimClock', () => {
  it('starts paused at the range start', () => {
    const c = createSimClock()
    c.setRange(-100, 1000)
    expect(c.tS).toBe(-100)
    expect(c.playing).toBe(false)
    expect(c.tick(1)).toBe(0)
  })
  it('advances by dt times the schedule rate', () => {
    const c = createSimClock()
    c.setRange(-100, 1000)
    c.play()
    expect(c.tick(2)).toBe(2)
    expect(c.tS).toBe(-98)
    c.seek(300)
    expect(c.rate).toBeCloseTo(10, 6)
    expect(c.tick(1)).toBeCloseTo(10, 6)
  })
  it('manual rate and slow motion override the schedule', () => {
    const c = createSimClock()
    c.setRange(0, 1000)
    c.play()
    c.setRate(5)
    expect(c.tick(1)).toBe(5)
    c.setSlowMotion(true)
    expect(c.rate).toBe(0.1)
    expect(c.tick(1)).toBeCloseTo(0.1, 9)
    c.setSlowMotion(false)
    c.setRate(0)
    expect(c.rate).toBe(1)
  })
  it('clamps and pauses at the end', () => {
    const c = createSimClock()
    c.setRange(0, 10)
    c.play()
    expect(c.tick(50)).toBe(10)
    expect(c.tS).toBe(10)
    expect(c.playing).toBe(false)
  })
  it('seeks backwards while paused and clamps seeks', () => {
    const c = createSimClock()
    c.setRange(-50, 100)
    c.seek(80)
    c.seek(-20)
    expect(c.tS).toBe(-20)
    c.seek(-999)
    expect(c.tS).toBe(-50)
    c.seek(999)
    expect(c.tS).toBe(100)
  })
  it('notifies listeners and supports unsubscribe', () => {
    const c = createSimClock()
    c.setRange(0, 100)
    const fn = vi.fn()
    const off = c.onChange(fn)
    c.seek(5)
    c.play()
    c.play()
    expect(fn).toHaveBeenCalledTimes(2)
    c.tick(1)
    expect(fn).toHaveBeenCalledTimes(3)
    off()
    c.pause()
    expect(fn).toHaveBeenCalledTimes(3)
  })
})
