import type { FloodJob, FloodResult, GeoGrid, GeoPoint, GlobeApi } from '../contracts'
import type { ElevationService } from '../data/elevation'
import type { GpuWaveSimulation } from '../ocean'
import { floodSurfaceM, type FloodRunInput } from '../ocean/flood/job'
import type { FloodWorkerReply } from '../ocean/flood/worker'
import type { CoastProbe } from './coasts'
import type { PopulationService } from '../data/population'
import { admitFlood, type FloodBox, floodBoxes, FLOOD_CELL_DEG } from './floodPlan'

/** Recorded candidate boxes and probes per box; bounds the probe gather and readback size. */
const MAX_CANDIDATES = 24
const MAX_PROBES_PER_BOX = 16
/** Boxes flooded per impact (spec story 34): the most populous qualifying coasts, largest first. */
const MAX_FLOODS = 12
/** Same arrival threshold as the global run (src/app/tsunami.ts). */
const ARRIVAL_M = 0.1
/**
 * A coast is flooded only when the offshore max wave reaches this. PTWC threat messages start at 0.3 m (minor
 * threat, 0.3-1 m; NOAA PTWC enhanced products 2014); 0.5 m keeps the queue to coasts where inundation is plausible.
 */
const MIN_OFFSHORE_M = 0.5
/** The fine run starts this long before the first arrival at the box edge and lasts this long after it (s). */
const LEAD_S = 600
const WINDOW_S = 3600

export interface FloodCoast {
  job: FloodJob
  result: FloodResult
  /** Max water surface elevation per cell of result.depth (m), for the overlay's shoreline; null if unknown. */
  surfaceM: Float32Array | null
}

export interface FloodStatus {
  /** Box being computed: k of n (1-based, n = boxes queued so far), percent of its run. */
  running: { index: number; total: number; percent: number; label: string } | null
  done: readonly FloodCoast[]
  /** Boxes that qualified and still wait for their window or the worker. */
  waiting: number
}

export interface FloodRun {
  /** Call once per frame after the tsunami update; drains the probe history (one GPU readback). */
  update(): void
  readonly status: FloodStatus
  /** Mean wall time per update spent draining and recording probes (ms). */
  readonly recordMsPerFrame: number
  dispose(): void
}

/** Source of the global wave; `sim` may be replaced when the clock goes back. */
export interface FloodWaveSource {
  readonly sim: GpuWaveSimulation
  readonly grid: GeoGrid
  /** Amplitude calibration factor at a probe (src/app/tsunami.ts); null while it is computed. Absent = 1. */
  amplitudeFactor?(point: GeoPoint): number | null
}

interface Candidate {
  box: FloodBox
  offset: number
  arrivalS: number | null
  /** Largest calibrated eta over the box probes, set when the window has been recorded. */
  peakM: number
  /** Calibration factor per box probe, fixed when the box is queued. */
  factors: Float32Array | null
  state: 'recording' | 'queued' | 'running' | 'done' | 'skipped' | 'failed'
  series: { timesS: Float64Array; etaM: Float32Array } | null
  /** Copy of the fine elevation sent to the worker (its buffer is transferred). */
  bedM: Float32Array | null
}

/** With a population service the results count people in flooded cells (FloodResult.floodedPeople). */
export function startFlood(globe: GlobeApi, source: FloodWaveSource, elevation: ElevationService, coastal: CoastProbe[], population?: PopulationService): FloodRun {
  const boxes = floodBoxes(source.grid, coastal, MAX_CANDIDATES, MAX_PROBES_PER_BOX)
  let offset = 0
  const cands: Candidate[] = boxes.map((box) => {
    const c: Candidate = { box, offset, arrivalS: null, peakM: 0, factors: null, state: 'recording', series: null, bedM: null }
    offset += box.probes.length
    return c
  })
  const probes = boxes.flatMap((b) => b.probes)
  const p = probes.length
  /** Running max of the uncalibrated eta per probe. */
  const rawPeak = new Float32Array(p)
  let times: number[] = []
  let chunks: Float32Array[] = []
  let bound: GpuWaveSimulation | null = null
  let worker: Worker | null = null
  let running: Candidate | null = null
  let percent = 0
  /** Boxes admitted and started (running, done or failed); waiting boxes are state 'queued'. */
  let started = 0
  const done: FloodCoast[] = []
  let recordMs = 0
  let frames = 0
  let disposed = false

  const resetRecording = () => {
    times = []
    chunks = []
    for (const c of cands) {
      if (c.state !== 'recording') continue
      c.arrivalS = null
      c.peakM = 0
      rawPeak.fill(0, c.offset, c.offset + c.box.probes.length)
    }
  }

  const record = (sim: GpuWaveSimulation) => {
    if (sim !== bound) {
      bound = sim
      sim.setProbes(probes)
      resetRecording()
    }
    const { timesS, etaM } = sim.drainProbes()
    if (!timesS.length) return
    for (let r = 0; r < timesS.length; r++) times.push(timesS[r]!)
    chunks.push(etaM)
    for (const c of cands) {
      if (c.state !== 'recording') continue
      for (let r = 0; r < timesS.length; r++) {
        for (let q = 0; q < c.box.probes.length; q++) {
          const v = etaM[r * p + c.offset + q]!
          if (v > rawPeak[c.offset + q]!) rawPeak[c.offset + q] = v
          if (c.arrivalS === null && Math.abs(v) > ARRIVAL_M) c.arrivalS = timesS[r]!
        }
      }
    }
  }

  const seriesFor = (c: Candidate, startS: number, endS: number) => {
    const n = c.box.probes.length
    const rows: number[] = []
    const vals: number[] = []
    let r = 0
    for (const chunk of chunks) {
      const steps = chunk.length / p
      for (let s = 0; s < steps; s++, r++) {
        const t = times[r]!
        if (t < startS - 60 || t > endS + 60) continue
        rows.push(t)
        for (let q = 0; q < n; q++) vals.push(chunk[s * p + c.offset + q]! * c.factors![q]!)
      }
    }
    return { timesS: Float64Array.from(rows), etaM: Float32Array.from(vals) }
  }

  const finish = (c: Candidate, result: FloodResult | null) => {
    c.state = result ? 'done' : 'failed'
    c.series = null
    const bed = c.bedM
    c.bedM = null
    running = null
    if (!result) return
    done.push({ job: c.box, result, surfaceM: bed ? floodSurfaceM(bed, result.depth.data) : null })
    globe.setFloodOverlays(done.map((d) => (d.surfaceM ? { depth: d.result.depth, surfaceM: d.surfaceM } : { depth: d.result.depth })))
  }

  const launch = async (c: Candidate) => {
    running = c
    c.state = 'running'
    started++
    percent = 0
    const startS = (c.arrivalS ?? 0) - LEAD_S
    const endS = (c.arrivalS ?? 0) + WINDOW_S
    try {
      const [elev, people] = await Promise.all([
        elevation.coastGrid(c.box.bounds, FLOOD_CELL_DEG),
        population?.peopleGrid(c.box.bounds, FLOOD_CELL_DEG).catch((e: Error) => {
          console.warn('[flood] population', c.box.label, e.message)
          return null
        }) ?? null,
      ])
      if (disposed) return
      c.bedM = Float32Array.from(elev.data)
      const input: FloodRunInput = { id: c.box.id, elevation: elev, forcing: { probes: c.box.probes, ...c.series! }, startS, endS }
      const transfer: Transferable[] = [elev.data.buffer, input.forcing.timesS.buffer, input.forcing.etaM.buffer]
      if (people && people.width === elev.width && people.height === elev.height) {
        input.people = people.data
        transfer.push(people.data.buffer)
      }
      worker ??= createWorker()
      worker.postMessage(input, transfer)
    } catch (e) {
      console.warn('[flood]', c.box.label, (e as Error).message)
      finish(c, null)
    }
  }

  const createWorker = () => {
    const w = new Worker(new URL('../ocean/flood/worker.ts', import.meta.url), { type: 'module' })
    w.onmessage = (e: MessageEvent<FloodWorkerReply>) => {
      const msg = e.data
      const c = running
      if (!c) return
      if (msg.type === 'progress') percent = Math.round(msg.fraction * 100)
      else if (msg.type === 'done') finish(c, msg.result)
      else {
        console.warn('[flood]', c.box.label, msg.message)
        finish(c, null)
      }
    }
    w.onerror = (e) => {
      console.warn('[flood] worker failed:', e.message)
      if (running) finish(running, null)
      worker?.terminate()
      worker = null
    }
    return w
  }

  return {
    update() {
      if (disposed || !p) return
      const sim = source.sim
      const t0 = performance.now()
      record(sim)
      recordMs += performance.now() - t0
      frames++
      for (const c of cands) {
        if (c.state !== 'recording' || c.arrivalS === null || sim.timeS < c.arrivalS + WINDOW_S) continue
        const factors = c.box.probes.map((q) => (source.amplitudeFactor ? source.amplitudeFactor(q) : 1))
        // Wait for the calibration; the raw history is kept meanwhile.
        if (factors.some((f) => f === null)) continue
        c.factors = Float32Array.from(factors as number[])
        c.peakM = 0
        for (let q = 0; q < c.box.probes.length; q++) c.peakM = Math.max(c.peakM, rawPeak[c.offset + q]! * c.factors[q]!)
        const waiting = cands.filter((q) => q.state === 'queued')
        const slot = c.peakM < MIN_OFFSHORE_M ? null : admitFlood(waiting.map((q) => q.box), started, c.box, MAX_FLOODS)
        if (!slot?.admitted) {
          c.state = 'skipped'
          continue
        }
        const out = slot.evicted && waiting.find((q) => q.box === slot.evicted)
        if (out) {
          out.state = 'skipped'
          out.series = null
        }
        c.state = 'queued'
        c.series = seriesFor(c, c.arrivalS - LEAD_S, c.arrivalS + WINDOW_S)
      }
      if (!running) {
        const next = cands.filter((c) => c.state === 'queued').sort((a, b) => b.box.population - a.box.population)[0]
        if (next) void launch(next)
      }
    },
    get status(): FloodStatus {
      const waiting = cands.filter((c) => c.state === 'queued').length
      const r = running
      return {
        running: r ? { index: done.length + cands.filter((c) => c.state === 'failed').length + 1, total: started + waiting, percent, label: r.box.label } : null,
        done,
        waiting,
      }
    },
    get recordMsPerFrame() {
      return frames ? recordMs / frames : 0
    },
    dispose() {
      disposed = true
      worker?.terminate()
      worker = null
      globe.setFloodOverlays([])
    },
  }
}
