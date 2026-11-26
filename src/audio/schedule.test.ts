import { describe, expect, it } from 'vitest'
import type { AudioFrame } from './index'
import { constantSpeedFronts, scenarioResult } from './fixtures'
import { altitudeGain, createScheduler, pitchForRate } from './schedule'
import type { StepOutput } from './schedule'

const fronts = constantSpeedFronts()

function frame(tS: number, over: Partial<AudioFrame> = {}): AudioFrame {
  return { tS, rate: 1, playing: true, listenerGroundDistanceM: 10_000, listenerAltitudeM: 0, ...over }
}

/** Run frames of dt real seconds from t0 to t1 and return [tS, output] pairs. */
function run(sch: ReturnType<typeof createScheduler>, t0: number, t1: number, dt = 0.05, over: Partial<AudioFrame> = {}) {
  const outs: [number, StepOutput][] = []
  for (let t = t0; t <= t1 + 1e-9; t += dt * (over.rate ?? 1)) outs.push([t, sch.step(frame(t, over))])
  return outs
}
const starts = (outs: [number, StepOutput][], kind: string) =>
  outs.filter(([, o]) => o.starts.some((s) => s.kind === kind)).map(([t]) => t)

describe('schedule', () => {
  it('fires the blast exactly when the airblast front reaches the listener', () => {
    const sch = createScheduler(scenarioResult('ground'), fronts)
    const outs = run(sch, -20, 60, 0.05)
    const hits = starts(outs, 'blast')
    expect(hits).toHaveLength(1)
    const arrival = 10_000 / 340
    expect(hits[0]!).toBeGreaterThanOrEqual(arrival - 1e-6)
    expect(hits[0]!).toBeLessThan(arrival + 0.06)
  })

  it('fires each regime only its own events', () => {
    const kinds = (r: Parameters<typeof scenarioResult>[0]) => {
      const sch = createScheduler(scenarioResult(r), fronts)
      const k = new Set<string>()
      for (const [, o] of run(sch, -20, 300, 0.1)) o.starts.forEach((s) => k.add(s.kind))
      return [...k].sort()
    }
    expect(kinds('burnup')).toEqual([])
    expect(kinds('airburst')).toEqual(['blast', 'boom'])
    expect(kinds('ground')).toEqual(['blast', 'boom', 'ejecta', 'seismic'])
    expect(kinds('planetScale')).toEqual(['seismic'])
  })

  it('delays the boom by the slant travel time of the strongest deceleration', () => {
    const sch = createScheduler(scenarioResult('ground'), fronts)
    const outs = run(sch, -20, 100, 0.02)
    const boom = outs.flatMap(([, o]) => o.starts).find((s) => s.kind === 'boom')!
    expect(boom.travelS).toBeCloseTo(Math.hypot(10_000, 20_833) / 343, 0)
    expect(starts(outs, 'boom')[0]!).toBeGreaterThan(-2.5 + boom.travelS - 0.1)
  })

  it('starts no events above 80 km and silences the listener', () => {
    const sch = createScheduler(scenarioResult('ground'), fronts)
    const outs = run(sch, -20, 60, 0.1, { listenerAltitudeM: 90_000 })
    expect(outs.every(([, o]) => o.starts.length === 0)).toBe(true)
    expect(outs.every(([, o]) => o.listener.gain === 0 && o.bed.gain === 0)).toBe(true)
    expect(altitudeGain(30_000)).toBe(1)
    expect(altitudeGain(55_000)).toBeGreaterThan(0)
    expect(altitudeGain(55_000)).toBeLessThan(1)
  })

  it('starts no new transients during time-lapse and fades the bed', () => {
    const sch = createScheduler(scenarioResult('ground'), fronts)
    const outs = run(sch, -20, 200, 0.05, { rate: 60 })
    expect(outs.every(([, o]) => o.starts.length === 0)).toBe(true)
    expect(outs.some(([, o]) => o.bed.fadeS > 1)).toBe(true)
  })

  it('pitches down in slow motion, floored at 0.25', () => {
    expect(pitchForRate(1)).toBe(1)
    expect(pitchForRate(0.5)).toBe(0.5)
    expect(pitchForRate(0.1)).toBe(0.25)
    expect(pitchForRate(60)).toBe(1)
    const sch = createScheduler(scenarioResult('ground'), fronts)
    const outs = run(sch, 0, 40, 0.05, { rate: 0.1 })
    expect(outs.flatMap(([, o]) => o.starts).every((s) => s.pitch === 0.25)).toBe(true)
  })

  it('scrubbing backwards cancels and re-arms later events', () => {
    const sch = createScheduler(scenarioResult('ground'), fronts)
    const first = run(sch, -20, 100, 0.1)
    expect(starts(first, 'blast')).toHaveLength(1)
    expect(starts(first, 'boom')).toHaveLength(1)
    // Back to 50 s: blast (29 s) stays past, boom (about 63 s) is re-armed.
    expect(sch.step(frame(50)).cancelAll).toBe(true)
    const mid = run(sch, 50.05, 100, 0.05)
    expect(starts(mid, 'blast')).toHaveLength(0)
    expect(starts(mid, 'boom')).toHaveLength(1)
    expect(sch.step(frame(5)).cancelAll).toBe(true)
    expect(starts(run(sch, 5.05, 60, 0.05), 'blast')).toHaveLength(1)
  })

  it('a forward jump over 2 s cancels and consumes events passed over', () => {
    const sch = createScheduler(scenarioResult('ground'), fronts)
    run(sch, -20, 0, 0.1)
    const jump = sch.step(frame(500))
    expect(jump.cancelAll).toBe(true)
    expect(jump.starts).toEqual([])
    expect(starts(run(sch, 500.05, 600, 0.05), 'blast')).toHaveLength(0)
  })

  it('stays silent while paused', () => {
    const sch = createScheduler(scenarioResult('ground'), fronts)
    const outs = run(sch, -20, 60, 0.1, { playing: false })
    expect(outs.every(([, o]) => o.starts.length === 0 && o.paused)).toBe(true)
  })
})
