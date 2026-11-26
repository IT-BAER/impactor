// Pure timing decisions of the audio module: which sound events start when, how loud, how pitched.
// No Web Audio here. All propagation timing of the fronts comes from the injected frontRadiusM.
import type { Front, ImpactResult } from '../contracts'
import type { AudioFrame } from './index'

export const SPEED_OF_SOUND_MS = 343
export const MUFFLE_START_ALT_M = 30_000
export const SILENCE_ALT_M = 80_000
export const MAX_TRANSIENT_RATE = 1.5
export const MIN_PITCH = 0.25

export type TransientKind = 'boom' | 'blast' | 'seismic' | 'ejecta'

export interface TransientStart {
  kind: TransientKind
  /** Linear gain before the limiter, 0..1. */
  gain: number
  /** Playback rate multiplier, 0.25..1. */
  pitch: number
  /** Length at pitch 1, in seconds. */
  durationS: number
  /** Straight-line travel time of the sound; already included in the start time, informational. */
  travelS: number
}

export interface StepOutput {
  /** Scrub or discontinuity: stop everything that is playing. */
  cancelAll: boolean
  starts: TransientStart[]
  /** Entry trail bed: target gain 0..1 and fade time constant in real seconds. */
  bed: { gain: number; level: number; fadeS: number }
  /** Listener-dependent: overall gain (altitude) and low-pass cutoff in Hz. */
  listener: { gain: number; cutoffHz: number }
  pitch: number
  paused: boolean
}

type FrontFn = (front: Front, tS: number) => number | null

interface EventDef {
  id: string
  kind: TransientKind
  reached(tS: number, f: AudioFrame): boolean
  make(f: AudioFrame, pitch: number): TransientStart
}

const clamp = (x: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, x))
const smooth = (x: number): number => { const t = clamp(x, 0, 1); return t * t * (3 - 2 * t) }

/** 1 below 30 km, 0 at 80 km and above (thin air carries no sound). */
export function altitudeGain(altM: number): number {
  return 1 - smooth((altM - MUFFLE_START_ALT_M) / (SILENCE_ALT_M - MUFFLE_START_ALT_M))
}

/** Low-pass cutoff: open below 30 km, falling to 300 Hz at 80 km (log interpolation). */
export function altitudeCutoffHz(altM: number): number {
  const t = smooth((altM - MUFFLE_START_ALT_M) / (SILENCE_ALT_M - MUFFLE_START_ALT_M))
  return 20_000 * Math.pow(300 / 20_000, t)
}

export function pitchForRate(rate: number): number {
  return rate < 1 ? clamp(rate, MIN_PITCH, 1) : 1
}

export function createScheduler(result: ImpactResult, frontRadiusM: FrontFn) {
  const mt = Math.max(result.energyMt.value, 1e-6)
  const energyScale = clamp((Math.log10(mt) + 3) / 6, 0.05, 1)
  const r0 = Math.max(300, 2000 * Math.cbrt(mt))
  const mag = result.seismicMagnitude?.value ?? 5
  const profile = result.entry.profile
  const maxLoss = profile.reduce((m, s) => Math.max(m, s.energyLossJPerM), 0)
  const peak = profile.reduce<(typeof profile)[number] | null>(
    (best, s) => (best === null || s.energyLossJPerM > best.energyLossJPerM ? s : best), null)

  // Simplification: every profile sample is treated as lying on the vertical above the target
  // (ground offset 0), so slant distance = sqrt(ground^2 + (sampleAlt - listenerAlt)^2).
  const slant = (groundM: number, altM: number, listenerAltM: number): number =>
    Math.hypot(groundM, altM - listenerAltM)
  const atten = (dM: number, ref: number): number => clamp(ref / Math.max(dM, 1), 0.03, 1)
  const listenerSlant = (f: AudioFrame): number => Math.hypot(f.listenerGroundDistanceM, f.listenerAltitudeM)

  const frontReached = (front: Front) => (tS: number, f: AudioFrame): boolean => {
    const r = frontRadiusM(front, tS)
    return r !== null && r >= f.listenerGroundDistanceM
  }

  const events: EventDef[] = []
  const regime = result.regime
  if (regime === 'airburst' || regime === 'ground') {
    if (peak) {
      // Mach cone boom: heard when the sound from the strongest deceleration reaches the listener.
      events.push({
        id: 'boom', kind: 'boom',
        reached: (tS, f) => tS >= peak.tS + slant(f.listenerGroundDistanceM, peak.altitudeM, f.listenerAltitudeM) / SPEED_OF_SOUND_MS,
        make: (f, pitch) => {
          const d = slant(f.listenerGroundDistanceM, peak.altitudeM, f.listenerAltitudeM)
          return { kind: 'boom', gain: 0.8 * energyScale * atten(d, 4 * r0), pitch, durationS: 3, travelS: d / SPEED_OF_SOUND_MS }
        },
      })
    }
    events.push({
      id: 'blast', kind: 'blast', reached: frontReached('airblast'),
      make: (f, pitch) => {
        const d = listenerSlant(f)
        return { kind: 'blast', gain: energyScale * atten(d, r0), pitch, durationS: 4 + 6 * energyScale, travelS: 0 }
      },
    })
  }
  if (regime === 'ground') {
    events.push({
      id: 'seismic', kind: 'seismic', reached: frontReached('seismic'),
      make: (f, pitch) => ({
        kind: 'seismic', gain: 0.8 * energyScale * clamp((10 * r0) / Math.max(listenerSlant(f), 1), 0.1, 1),
        pitch, durationS: clamp(4 + 8 * (mag - 3), 4, 60), travelS: 0,
      }),
    })
    events.push({
      id: 'ejecta', kind: 'ejecta', reached: frontReached('ejecta'),
      make: (f, pitch) => ({
        kind: 'ejecta', gain: 0.5 * atten(listenerSlant(f), r0), pitch, durationS: 12, travelS: 0,
      }),
    })
  }
  if (regime === 'planetScale') {
    events.push({
      id: 'rumble', kind: 'seismic', reached: (tS) => tS >= 0,
      make: (_f, pitch) => ({ kind: 'seismic', gain: 0.9, pitch, durationS: 90, travelS: 0 }),
    })
  }

  const fired = new Set<string>()
  let prevT: number | null = null
  let lapseStartT: number | null = null

  /** Entry trail loudness 0..1 at the listener: latest sample whose sound has arrived. */
  function entryLevel(tS: number, f: AudioFrame): number {
    if (maxLoss <= 0) return 0
    let idx = -1
    let heardAt = 0
    for (let i = 0; i < profile.length; i++) {
      const s = profile[i]!
      const h = s.tS + slant(f.listenerGroundDistanceM, s.altitudeM, f.listenerAltitudeM) / SPEED_OF_SOUND_MS
      if (h <= tS) { idx = i; heardAt = h }
    }
    if (idx < 0) return 0
    const s = profile[idx]!
    let level = s.energyLossJPerM / maxLoss
    if (idx === profile.length - 1) level *= Math.exp(-Math.max(0, tS - heardAt) / 1.5)
    const d = slant(f.listenerGroundDistanceM, s.altitudeM, f.listenerAltitudeM)
    return level * atten(d, 30_000)
  }

  function step(f: AudioFrame): StepOutput {
    const tS = f.tS
    const pitch = pitchForRate(f.rate)
    const lapse = f.rate > MAX_TRANSIENT_RATE
    const altGain = altitudeGain(f.listenerAltitudeM)
    const out: StepOutput = {
      cancelAll: false, starts: [], pitch, paused: !f.playing,
      bed: { gain: 0, level: 0, fadeS: 0.15 },
      listener: { gain: altGain, cutoffHz: altitudeCutoffHz(f.listenerAltitudeM) },
    }

    const jump = prevT === null ? 0 : tS - prevT
    const scrubbed = prevT !== null && (jump < -1e-6 || jump > Math.max(2, 0.5 * f.rate))
    if (prevT === null || scrubbed) {
      // Re-arm: an event counts as past only if its time is at or before the new position.
      fired.clear()
      for (const e of events) if (e.reached(tS, f)) fired.add(e.id)
      if (scrubbed) out.cancelAll = true
    } else {
      for (const e of events) {
        if (fired.has(e.id) || !e.reached(tS, f)) continue
        fired.add(e.id)
        if (lapse || !f.playing || f.listenerAltitudeM >= SILENCE_ALT_M) continue
        out.starts.push(e.make(f, pitch))
      }
    }
    prevT = tS

    const level = f.playing ? entryLevel(tS, f) : 0
    let bedGain = level * altGain * 0.6
    if (lapse) {
      lapseStartT ??= tS
      bedGain *= 0.15 * Math.exp(-(tS - lapseStartT) / 10)
      out.bed.fadeS = 3
    } else {
      lapseStartT = null
    }
    out.bed.gain = bedGain
    out.bed.level = level
    return out
  }

  return { step, events: events.map((e) => e.id) }
}

export type Scheduler = ReturnType<typeof createScheduler>
