import type { RateSchedule, SimClock } from '../contracts'

/** SimClock plus the slow-motion toggle used by the timeline bar. */
export interface UiClock extends SimClock {
  readonly slowMotion: boolean
  setSlowMotion(on: boolean): void
}

export const SLOW_MOTION_RATE = 0.1

// [tS, rate] breakpoints, interpolated linearly in log(rate): no jumps.
const BREAKS: readonly (readonly [number, number])[] = [
  [60, 1],
  [180, 10],
  [600, 10],
  [1800, 60],
  [3600, 60],
  [7200, 600],
]

export const defaultRateSchedule: RateSchedule = {
  rateAt(tS) {
    const first = BREAKS[0]!
    if (tS <= first[0]) return first[1]
    for (let i = 1; i < BREAKS.length; i++) {
      const [t1, r1] = BREAKS[i]!
      if (tS <= t1) {
        const [t0, r0] = BREAKS[i - 1]!
        return r0 * Math.pow(r1 / r0, (tS - t0) / (t1 - t0))
      }
    }
    return BREAKS[BREAKS.length - 1]![1]
  },
}

export function createSimClock(schedule: RateSchedule = defaultRateSchedule): UiClock {
  let tS = 0
  let startS = 0
  let endS = 0
  let playing = false
  let manualRate = 0
  let slow = false
  const listeners = new Set<(clock: SimClock) => void>()

  const clamp = (t: number) => Math.min(endS, Math.max(startS, t))
  const currentRate = () => (slow ? SLOW_MOTION_RATE : manualRate > 0 ? manualRate : schedule.rateAt(tS))

  const clock: UiClock = {
    get tS() {
      return tS
    },
    get rate() {
      return currentRate()
    },
    get playing() {
      return playing
    },
    get startS() {
      return startS
    },
    get endS() {
      return endS
    },
    get slowMotion() {
      return slow
    },
    setRange(s, e) {
      startS = s
      endS = Math.max(s, e)
      tS = startS
      notify()
    },
    setRate(rate) {
      manualRate = Number.isFinite(rate) && rate > 0 ? rate : 0
      notify()
    },
    setSlowMotion(on) {
      slow = on
      notify()
    },
    seek(t) {
      tS = clamp(t)
      notify()
    },
    play() {
      if (playing) return
      if (tS >= endS) tS = startS
      playing = true
      notify()
    },
    pause() {
      if (!playing) return
      playing = false
      notify()
    },
    tick(realDtS) {
      if (!playing || !(realDtS > 0)) return 0
      const before = tS
      tS = clamp(tS + realDtS * currentRate())
      if (tS >= endS) playing = false
      notify()
      return tS - before
    },
    onChange(callback) {
      listeners.add(callback)
      return () => listeners.delete(callback)
    },
  }

  function notify() {
    for (const l of [...listeners]) l(clock)
  }
  return clock
}
