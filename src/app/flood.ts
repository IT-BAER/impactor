import type { FloodJob, FloodResult, GeoGrid, GeoPoint, GlobeApi } from '../contracts'
import type { ElevationService } from '../data/elevation'
import type { GpuWaveSimulation } from '../ocean'
import type { CalibrationTable } from '../ocean/calibration'
import { breakingDepthM, deepWaterWavelengthM } from '../ocean/flood/breaking'
import { floodSurfaceM, incidentWaveHeight, outerShelfSlope, spreadingToCoast, waveDirection, type FloodRunInput, type FloodRunReport, type FloodWave } from '../ocean/flood/job'
import { cellIndexOf } from '../ocean/grid'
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
  /** Its period sets the impact wave's breaking-limited run-up (FloodRunInput.wave); none = no limit. */
  readonly calibration?: CalibrationTable | null
  /** Impact point; with it H0 is carried from the box edge to the coast (spreadingToCoast). */
  readonly center?: GeoPoint
}

/** Probe drain; the velocity arrays are present when the global solver records them (same layout as etaM). */
interface ProbeDrain {
  timesS: Float64Array
  etaM: Float32Array
  uEastMS?: Float32Array
  uNorthMS?: Float32Array
}

interface Candidate {
  box: FloodBox
  offset: number
  arrivalS: number | null
  /** Largest calibrated eta over the box probes, set when the window has been recorded. */
  peakM: number
  /** Calibration factor per box probe, fixed once the calibration is ready; arrivals wait for it. */
  factors: Float32Array | null
  state: 'recording' | 'queued' | 'running' | 'done' | 'skipped' | 'failed'
  series: { timesS: Float64Array; etaM: Float32Array; uEastMS?: Float32Array; uNorthMS?: Float32Array } | null
  wave: FloodWave | null
  /** H0 from the total recorded wave (reflection included), and incident H0 at the box edge, for the run log. */
  totalHeightM: number
  edgeHeightM: number
  /** Copy of the fine elevation sent to the worker (its buffer is transferred). */
  bedM: Float32Array | null
}

/** With a population service the results count people in flooded cells (FloodResult.floodedPeople). */
export function startFlood(globe: GlobeApi, source: FloodWaveSource, elevation: ElevationService, coastal: CoastProbe[], population?: PopulationService): FloodRun {
  const boxes = floodBoxes(source.grid, coastal, MAX_CANDIDATES, MAX_PROBES_PER_BOX)
  let offset = 0
  const cands: Candidate[] = boxes.map((box) => {
    const c: Candidate = { box, offset, arrivalS: null, peakM: 0, factors: null, state: 'recording', series: null, wave: null, totalHeightM: 0, edgeHeightM: 0, bedM: null }
    offset += box.probes.length
    return c
  })
  const probes = boxes.flatMap((b) => b.probes)
  const p = probes.length
  /** Running max of the uncalibrated eta per probe. */
  const rawPeak = new Float32Array(p)
  let times: number[] = []
  let chunks: Float32Array[] = []
  /** Velocity chunks parallel to chunks; null once a drain came without velocity. */
  let uChunks: Float32Array[] | null = []
  let vChunks: Float32Array[] | null = []
  let bound: GpuWaveSimulation | null = null
  let worker: Worker | null = null
  let running: Candidate | null = null
  let percent = 0
  const done: FloodCoast[] = []
  let recordMs = 0
  let frames = 0
  let disposed = false

  const resetRecording = () => {
    times = []
    chunks = []
    uChunks = []
    vChunks = []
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
    const { timesS, etaM, uEastMS, uNorthMS } = sim.drainProbes() as ProbeDrain
    if (!timesS.length) return
    const first = times.length
    for (let r = 0; r < timesS.length; r++) times.push(timesS[r]!)
    chunks.push(etaM)
    if (uEastMS && uNorthMS && uChunks && vChunks) {
      uChunks.push(uEastMS)
      vChunks.push(uNorthMS)
    } else {
      uChunks = null
      vChunks = null
    }
    for (const c of cands) {
      if (c.state !== 'recording') continue
      for (let r = 0; r < timesS.length; r++) {
        for (let q = 0; q < c.box.probes.length; q++) {
          const v = etaM[r * p + c.offset + q]!
          if (v > rawPeak[c.offset + q]!) rawPeak[c.offset + q] = v
        }
      }
      if (c.arrivalS !== null) continue
      // Arrival on the calibrated eta; the whole history is scanned when the factors have just become known.
      if (!c.factors) {
        const f = c.box.probes.map((q) => (source.amplitudeFactor ? source.amplitudeFactor(q) : 1))
        if (f.some((v) => v === null)) continue
        c.factors = Float32Array.from(f as number[])
        scanArrival(c, 0)
      } else scanArrival(c, first)
    }
  }

  /** First time from history row `from` on at which a box probe's calibrated |eta| exceeds ARRIVAL_M. */
  const scanArrival = (c: Candidate, from: number) => {
    let r = 0
    for (const chunk of chunks) {
      const steps = chunk.length / p
      if (r + steps <= from) {
        r += steps
        continue
      }
      for (let s = Math.max(0, from - r); s < steps; s++) {
        for (let q = 0; q < c.box.probes.length; q++) {
          if (Math.abs(chunk[s * p + c.offset + q]! * c.factors![q]!) > ARRIVAL_M) {
            c.arrivalS = times[r + s]!
            return
          }
        }
      }
      r += steps
    }
  }

  /**
   * Deep-water impact wave of a box: H0 of the incident wave over the recorded window (incidentWaveHeight), carried
   * from the box edge to the coast, with the shelf slope around the box on the global grid.
   */
  const waveFor = (c: Candidate): FloodWave | null => {
    const periodS = source.calibration?.periodS
    if (!(periodS && periodS > 0) || !c.series) return null
    const depthM = c.box.probes.map((q) => {
      const k = cellIndexOf(source.grid, q)
      return k < 0 ? 0 : -source.grid.data[k]!
    })
    const forcing = { probes: c.box.probes, ...c.series }
    const dir = waveDirection(forcing)
    const spreading = source.center ? spreadingToCoast(source.grid, c.box.bounds, source.center, c.box.probes) : undefined
    const h0 = incidentWaveHeight(forcing, depthM, periodS, dir, spreading)
    c.totalHeightM = h0.totalM
    c.edgeHeightM = spreading ? incidentWaveHeight(forcing, depthM, periodS, dir).incidentM : h0.incidentM
    if (!(h0.incidentM > 0)) return null
    const outer = outerShelfSlope(source.grid, c.box.bounds, breakingDepthM(h0.incidentM, deepWaterWavelengthM(periodS)))
    return { periodS, deepHeightM: h0.incidentM, ...(Number.isFinite(outer) ? { outerSlope: outer } : {}) }
  }

  const seriesFor = (c: Candidate, startS: number, endS: number) => {
    const n = c.box.probes.length
    const rows: number[] = []
    const vals: number[] = []
    const us: number[] = []
    const vs: number[] = []
    let r = 0
    chunks.forEach((chunk, ci) => {
      const steps = chunk.length / p
      for (let s = 0; s < steps; s++, r++) {
        const t = times[r]!
        if (t < startS - 60 || t > endS + 60) continue
        rows.push(t)
        for (let q = 0; q < n; q++) {
          const f = c.factors![q]!
          const o = s * p + c.offset + q
          vals.push(chunk[o]! * f)
          // Linear waves: the velocity scales with the amplitude.
          if (uChunks && vChunks) {
            us.push(uChunks[ci]![o]! * f)
            vs.push(vChunks[ci]![o]! * f)
          }
        }
      }
    })
    const series = { timesS: Float64Array.from(rows), etaM: Float32Array.from(vals) }
    return uChunks && vChunks ? { ...series, uEastMS: Float32Array.from(us), uNorthMS: Float32Array.from(vs) } : series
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
      if (c.wave) input.wave = c.wave
      const transfer: Transferable[] = [elev.data.buffer, input.forcing.timesS.buffer, input.forcing.etaM.buffer]
      if (input.forcing.uEastMS && input.forcing.uNorthMS) transfer.push(input.forcing.uEastMS.buffer, input.forcing.uNorthMS.buffer)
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

  const logRun = (c: Candidate, r: FloodResult, report: FloodRunReport | undefined) => {
    const cap = report?.cap
    const n = (v: number | undefined, d: number) => (v === undefined ? null : Number.isFinite(v) ? Number(v.toFixed(d)) : String(v))
    console.info('[flood] ' + JSON.stringify({
      label: c.box.label, periodS: n(c.wave?.periodS, 1), h0TotalM: n(c.totalHeightM, 2), h0EdgeM: n(c.edgeHeightM, 2), h0M: n(c.wave?.deepHeightM, 2),
      l0M: n(cap?.l0M, 0), breakingDepthM: n(cap?.breakingDepthM, 1), boxSlope: n(cap?.boxSlope, 5), outerSlope: n(c.wave?.outerSlope, 5),
      xi: n(cap?.xi, 3), capM: n(cap?.capM, 2), areaKm2: n(r.floodedAreaM2 / 1e6, 1), maxDepthM: n(r.maxDepthM, 1),
      people: n(r.floodedPeople, 0), peakForcingM: n(r.peakForcingM, 2),
      passes: report?.passes.map((p) => ({ scale: n(p.scale, 3), maxM: n(p.maxM, 2), p95M: n(p.p95M, 2), medianM: n(p.medianM, 2) })),
    }))
  }

  const createWorker = () => {
    const w = new Worker(new URL('../ocean/flood/worker.ts', import.meta.url), { type: 'module' })
    w.onmessage = (e: MessageEvent<FloodWorkerReply>) => {
      const msg = e.data
      const c = running
      if (!c) return
      if (msg.type === 'progress') percent = Math.round(msg.fraction * 100)
      else if (msg.type === 'done') {
        logRun(c, msg.result, msg.report)
        finish(c, msg.result)
      }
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
        // An arrival is found only once the calibration factors are known (record), so c.factors is set here.
        if (c.state !== 'recording' || c.arrivalS === null || !c.factors || sim.timeS < c.arrivalS + WINDOW_S) continue
        c.peakM = 0
        for (let q = 0; q < c.box.probes.length; q++) c.peakM = Math.max(c.peakM, rawPeak[c.offset + q]! * c.factors[q]!)
        const waiting = cands.filter((q) => q.state === 'queued')
        const started = cands.filter((q) => q.state === 'running' || q.state === 'done' || q.state === 'failed')
        const slot = c.peakM < MIN_OFFSHORE_M ? null : admitFlood(waiting.map((q) => q.box), started.map((q) => q.box), c.box, MAX_FLOODS)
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
        c.wave = waveFor(c)
      }
      if (!running) {
        const next = cands.filter((c) => c.state === 'queued').sort((a, b) => b.box.population - a.box.population)[0]
        if (next) void launch(next)
      }
    },
    get status(): FloodStatus {
      const waiting = cands.filter((c) => c.state === 'queued').length
      const started = cands.filter((c) => c.state === 'running' || c.state === 'done' || c.state === 'failed').length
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
