import type { Front, ImpactResult } from '../contracts'
import { createScheduler } from './schedule'
import { createSynth } from './synth'

export interface AudioFrame {
  tS: number            // simulation time, 0 = impact/burst, negative during entry
  rate: number          // sim seconds per real second (1 real time, 0.1 slow motion, >1 time-lapse)
  playing: boolean
  listenerGroundDistanceM: number  // great-circle distance camera->target along the ground
  listenerAltitudeM: number        // camera altitude above the ellipsoid
}

export interface ImpactAudio {
  update(frame: AudioFrame): void   // called every rendered frame
  setMuted(muted: boolean): void
  dispose(): void
}

/** ctx is created by the caller on a user gesture (Launch click) and reused across impacts. */
export function createImpactAudio(
  ctx: AudioContext,
  result: ImpactResult,
  frontRadiusM: (front: Front, tS: number) => number | null,
): ImpactAudio {
  const scheduler = createScheduler(result, frontRadiusM)
  const synth = createSynth(ctx)
  let disposed = false
  return {
    update(frame) {
      if (disposed) return
      const out = scheduler.step(frame)
      if (out.cancelAll) synth.cancelAll()
      synth.setListener(out.listener.gain, out.listener.cutoffHz)
      synth.setPaused(out.paused)
      synth.bed(out.bed.level, out.bed.gain, out.bed.fadeS, out.pitch)
      for (const s of out.starts) synth.start(s)
    },
    setMuted: (muted) => synth.setMuted(muted),
    dispose() {
      if (disposed) return
      disposed = true
      synth.dispose()
    },
  }
}
