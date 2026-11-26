/** Rates are simulation seconds per real second. */
export interface SimClock {
  readonly tS: number
  readonly rate: number
  readonly playing: boolean
  readonly startS: number
  readonly endS: number
  setRange(startS: number, endS: number): void
  setRate(rate: number): void
  seek(tS: number): void
  play(): void
  pause(): void
  /** Advance by real seconds; returns the simulation step taken. */
  tick(realDtS: number): number
  onChange(callback: (clock: SimClock) => void): () => void
}

/**
 * Default rate schedule: real time (1x) from entry to +60 s, then time-lapse.
 * The UI may override with slow motion (< 1) or a manual rate.
 */
export interface RateSchedule {
  rateAt(tS: number): number
}
