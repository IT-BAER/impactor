// Procedural Web Audio voices. Everything is generated: noise buffers, oscillators, filters, a noise-built reverb.
import type { TransientStart } from './schedule'

export interface Voice {
  out: GainNode
  sources: AudioScheduledSourceNode[]
  endAt: number
}

/** Deterministic noise so every run sounds the same. */
function makeNoise(ctx: BaseAudioContext, seconds: number, brown: boolean, channels = 1): AudioBuffer {
  const buf = ctx.createBuffer(channels, Math.floor(ctx.sampleRate * seconds), ctx.sampleRate)
  let seed = brown ? 7 : 12345
  for (let c = 0; c < channels; c++) {
    const d = buf.getChannelData(c)
    let last = 0
    for (let i = 0; i < d.length; i++) {
      seed = (seed * 1664525 + 1013904223) >>> 0
      const w = seed / 2147483648 - 1
      if (brown) { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5 } else d[i] = w
    }
  }
  return buf
}

/** Exponentially decaying noise impulse response, generated (no samples). */
function makeReverbIr(ctx: BaseAudioContext, seconds: number): AudioBuffer {
  const buf = makeNoise(ctx, seconds, false, 2)
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c)
    for (let i = 0; i < d.length; i++) d[i]! *= Math.pow(1 - i / d.length, 3.5)
  }
  return buf
}

export interface Synth {
  bed(level: number, gain: number, fadeS: number, pitch: number): void
  setListener(gain: number, cutoffHz: number): void
  setPaused(paused: boolean): void
  setMuted(muted: boolean): void
  start(t: TransientStart): void
  cancelAll(): void
  dispose(): void
}

export function createSynth(ctx: AudioContext): Synth {
  const white = makeNoise(ctx, 4, false)
  const brown = makeNoise(ctx, 6, true)

  // Chain: voices -> listener low-pass -> listener gain -> pause -> mute -> limiter -> destination.
  const listenerLp = ctx.createBiquadFilter(); listenerLp.type = 'lowpass'; listenerLp.frequency.value = 20000
  const listenerGain = ctx.createGain()
  const pauseGain = ctx.createGain()
  const muteGain = ctx.createGain()
  const limiter = ctx.createDynamicsCompressor()
  limiter.threshold.value = -14; limiter.knee.value = 6; limiter.ratio.value = 20
  limiter.attack.value = 0.003; limiter.release.value = 0.25
  const master = ctx.createGain(); master.gain.value = 0.8
  listenerLp.connect(listenerGain).connect(pauseGain).connect(muteGain).connect(limiter).connect(master).connect(ctx.destination)

  const reverb = ctx.createConvolver(); reverb.buffer = makeReverbIr(ctx, 3)
  const reverbSend = ctx.createGain(); reverbSend.gain.value = 0.35
  reverbSend.connect(reverb).connect(listenerLp)

  const voices = new Set<Voice>()
  const noiseSrc = (buf: AudioBuffer, rate: number, loop = true): AudioBufferSourceNode => {
    const s = ctx.createBufferSource(); s.buffer = buf; s.loop = loop; s.playbackRate.value = rate; return s
  }
  const filt = (type: BiquadFilterType, f: number, q = 0.7): BiquadFilterNode => {
    const n = ctx.createBiquadFilter(); n.type = type; n.frequency.value = f; n.Q.value = q; return n
  }
  const register = (v: Voice): void => {
    voices.add(v)
    v.sources[0]?.addEventListener('ended', () => { voices.delete(v); v.out.disconnect() })
  }
  const dry = (v: Voice, wet: number): void => {
    v.out.connect(listenerLp)
    if (wet > 0) { const w = ctx.createGain(); w.gain.value = wet; v.out.connect(w).connect(reverbSend) }
  }

  // Entry trail bed: air roar (band-passed noise), hiss (high-passed noise) and a low body.
  const bedOut = ctx.createGain(); bedOut.gain.value = 0; bedOut.connect(listenerLp)
  const roarSrc = noiseSrc(white, 1); const roar = filt('bandpass', 700, 0.5)
  const hissSrc = noiseSrc(white, 1.3); const hiss = filt('highpass', 4500); const hissG = ctx.createGain(); hissG.gain.value = 0.25
  const bodySrc = noiseSrc(brown, 1); const body = filt('lowpass', 140); const bodyG = ctx.createGain(); bodyG.gain.value = 1.2
  roarSrc.connect(roar).connect(bedOut)
  hissSrc.connect(hiss).connect(hissG).connect(bedOut)
  bodySrc.connect(body).connect(bodyG).connect(bedOut)
  for (const s of [roarSrc, hissSrc, bodySrc]) s.start()

  function boom(t: TransientStart, now: number): Voice {
    // N-wave: two sharp cracks about 90 ms apart over a low thump.
    const d = t.durationS / t.pitch
    const out = ctx.createGain(); out.gain.value = t.gain
    const src = noiseSrc(white, t.pitch); const lp = filt('lowpass', 900 * t.pitch)
    const env = ctx.createGain()
    env.gain.setValueAtTime(0, now)
    for (const [dt, a] of [[0, 1], [0.09, 0.8]] as const) {
      env.gain.setValueAtTime(0, now + dt); env.gain.linearRampToValueAtTime(a, now + dt + 0.004)
      env.gain.exponentialRampToValueAtTime(0.001, now + dt + 0.5 / t.pitch)
    }
    const osc = ctx.createOscillator(); osc.frequency.setValueAtTime(70 * t.pitch, now)
    osc.frequency.exponentialRampToValueAtTime(28 * t.pitch, now + 1.2 / t.pitch)
    const og = ctx.createGain(); og.gain.setValueAtTime(0.7, now); og.gain.exponentialRampToValueAtTime(0.001, now + 1.5 / t.pitch)
    src.connect(lp).connect(env).connect(out); osc.connect(og).connect(out)
    src.start(now); osc.start(now); src.stop(now + d); osc.stop(now + d)
    return { out, sources: [src, osc], endAt: now + d }
  }

  function blast(t: TransientStart, now: number): Voice {
    const d = t.durationS / t.pitch
    const out = ctx.createGain(); out.gain.value = t.gain
    const src = noiseSrc(white, t.pitch); const lp = filt('lowpass', 1800 * t.pitch)
    lp.frequency.setValueAtTime(1800 * t.pitch, now); lp.frequency.exponentialRampToValueAtTime(120 * t.pitch, now + d * 0.8)
    const env = ctx.createGain()
    env.gain.setValueAtTime(0, now); env.gain.linearRampToValueAtTime(1, now + 0.015)
    env.gain.exponentialRampToValueAtTime(0.001, now + d)
    const crack = noiseSrc(white, t.pitch); const hp = filt('highpass', 2500)
    const cg = ctx.createGain(); cg.gain.setValueAtTime(0.6, now); cg.gain.exponentialRampToValueAtTime(0.001, now + 0.25 / t.pitch)
    const osc = ctx.createOscillator(); osc.frequency.setValueAtTime(48 * t.pitch, now)
    osc.frequency.exponentialRampToValueAtTime(20 * t.pitch, now + d * 0.7)
    const og = ctx.createGain(); og.gain.setValueAtTime(0.9, now); og.gain.exponentialRampToValueAtTime(0.001, now + d * 0.9)
    src.connect(lp).connect(env).connect(out); crack.connect(hp).connect(cg).connect(out); osc.connect(og).connect(out)
    for (const s of [src, crack, osc]) { s.start(now); s.stop(now + d) }
    return { out, sources: [src, crack, osc], endAt: now + d }
  }

  function seismic(t: TransientStart, now: number): Voice {
    // Everything below 60 Hz: brown noise through a 50 Hz low-pass plus a slow-tremolo 26 Hz sine.
    const d = t.durationS / t.pitch
    const out = ctx.createGain(); out.gain.value = t.gain
    const src = noiseSrc(brown, t.pitch); const lp = filt('lowpass', 50)
    const env = ctx.createGain()
    env.gain.setValueAtTime(0, now); env.gain.linearRampToValueAtTime(1, now + d * 0.2)
    env.gain.linearRampToValueAtTime(0.5, now + d * 0.6); env.gain.exponentialRampToValueAtTime(0.001, now + d)
    const osc = ctx.createOscillator(); osc.frequency.value = 26 * t.pitch
    const trem = ctx.createGain(); trem.gain.value = 0.6
    const lfo = ctx.createOscillator(); lfo.frequency.value = 3.2 * t.pitch
    const lfoG = ctx.createGain(); lfoG.gain.value = 0.4
    lfo.connect(lfoG).connect(trem.gain)
    const boost = ctx.createGain(); boost.gain.value = 3
    src.connect(lp).connect(env); osc.connect(trem).connect(env); env.connect(boost).connect(out)
    for (const s of [src, osc, lfo]) { s.start(now); s.stop(now + d) }
    return { out, sources: [src, osc, lfo], endAt: now + d }
  }

  function ejecta(t: TransientStart, now: number): Voice {
    // Patter: band-passed noise gated by random ticks whose density decays over the fall.
    const d = t.durationS / t.pitch
    const out = ctx.createGain(); out.gain.value = t.gain
    const src = noiseSrc(white, t.pitch); const bp = filt('bandpass', 2200 * t.pitch, 1.2)
    const g = ctx.createGain(); g.gain.value = 0
    let seed = 99
    const rnd = (): number => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296 }
    let at = 0
    while (at < d) {
      const a = (0.2 + 0.8 * rnd()) * Math.exp(-at / (d * 0.5))
      g.gain.setValueAtTime(0, now + at); g.gain.linearRampToValueAtTime(a, now + at + 0.002)
      g.gain.exponentialRampToValueAtTime(0.001, now + at + 0.03 + 0.04 * rnd())
      at += (0.02 + 0.25 * rnd()) * (0.4 + at / d * 2)
    }
    src.connect(bp).connect(g).connect(out)
    src.start(now); src.stop(now + d)
    return { out, sources: [src], endAt: now + d }
  }

  function setTarget(p: AudioParam, v: number, tc: number): void {
    p.setTargetAtTime(v, ctx.currentTime, Math.max(tc, 0.01))
  }

  return {
    bed(level, gain, fadeS, pitch) {
      setTarget(bedOut.gain, gain, fadeS)
      setTarget(roar.frequency, (500 + 1800 * level) * pitch, 0.2)
      setTarget(roarSrc.playbackRate, pitch, 0.2); setTarget(hissSrc.playbackRate, 1.3 * pitch, 0.2)
      setTarget(bodySrc.playbackRate, pitch, 0.2)
    },
    setListener(gain, cutoffHz) { setTarget(listenerGain.gain, gain, 0.4); setTarget(listenerLp.frequency, cutoffHz, 0.4) },
    setPaused(paused) { setTarget(pauseGain.gain, paused ? 0 : 1, 0.1) },
    setMuted(muted) { setTarget(muteGain.gain, muted ? 0 : 1, 0.05) },
    start(t) {
      const now = ctx.currentTime
      const make = { boom, blast, seismic, ejecta }[t.kind]
      const v = make(t, now)
      dry(v, t.kind === 'seismic' ? 0 : t.kind === 'ejecta' ? 0.15 : 1)
      register(v)
    },
    cancelAll() {
      const now = ctx.currentTime
      for (const v of voices) {
        v.out.gain.cancelScheduledValues(now); v.out.gain.setTargetAtTime(0, now, 0.02)
        for (const s of v.sources) { try { s.stop(now + 0.12) } catch { /* already stopped */ } }
      }
    },
    dispose() {
      this.cancelAll()
      for (const s of [roarSrc, hissSrc, bodySrc]) { try { s.stop() } catch { /* already stopped */ } }
      setTimeout(() => { limiter.disconnect(); master.disconnect(); bedOut.disconnect(); reverb.disconnect() }, 300)
    },
  }
}
