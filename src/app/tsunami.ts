import type { GeoGrid, GeoPoint, GlobeApi, TsunamiSource, WaveSolverFactory } from '../contracts'
import { createGpuWaveSolverFactory, isGpuWaveSimulation, type GpuWaveSimulation } from '../ocean'
import { cellIndexOf } from '../ocean/grid'
import type { CalibrationTable } from '../ocean/calibration'
import type { CalibrationReply, CalibrationRequest } from '../ocean/calibration.worker'
import { blockAverage, waveDomain } from './waveDomain'

/** Below this the wave is not counted as arrived; matches the ocean harness. */
const ARRIVAL_THRESHOLD_M = 0.1
/** Manning roughness for open ocean and shelf (Imamura et al. 2006, TUNAMI-N2 manual). */
const MANNING_N = 0.025
/** Solver steps per frame; bounds the frame cost while the clock runs ahead in time-lapse. */
const MAX_STEPS_PER_FRAME = 40

export interface TsunamiRun {
  readonly simTimeS: number
  /** Solver grid (elevation, negative = sea). */
  readonly grid: GeoGrid
  /** Impact point. */
  readonly center: GeoPoint
  /** Current GPU simulation; replaced when the clock goes back. */
  readonly sim: GpuWaveSimulation
  /** One GPU readback per call; keep the call rate low. */
  sample(point: GeoPoint): { etaM: number; maxEtaM: number; arrivalS: number | null }
  /**
   * Amplitude calibration of the solver to the Collins & Melosh 2013 rim-wave law (src/ocean/calibration.ts), built in a
   * worker; null until it is ready. The wave does not advance until the worker replies (about 0.5 s), so the overlay,
   * the arrival test and every sample are calibrated from the first step; on a worker failure it runs uncalibrated.
   */
  readonly calibration: CalibrationTable | null
  /** Calibration factor of the cell containing the point; null until ready (1 outside the grid). */
  amplitudeFactor(point: GeoPoint): number | null
  /** Asynchronous readbacks; use this from the frame loop. */
  sampleAsync(points: readonly GeoPoint[]): Promise<{ etaM: number; maxEtaM: number; arrivalS: number | null }[]>
  /** Advance the wave towards the clock; restarts from 0 when the clock moves back. */
  update(tS: number): void
  setMode(mode: 'eta' | 'max'): void
  dispose(): void
}

export async function startTsunami(globe: GlobeApi, source: TsunamiSource, globalGrid: () => Promise<GeoGrid>): Promise<TsunamiRun> {
  const base = await globalGrid()
  const baseCell = (base.eastDeg - base.westDeg) / base.width
  const domain = waveDomain(source.center, source.cavityRadiusM, baseCell)
  const grid = blockAverage(base, domain)
  const factory: WaveSolverFactory = createGpuWaveSolverFactory(globe.renderer)
  const options = { arrivalThresholdM: ARRIVAL_THRESHOLD_M, manningN: MANNING_N }
  const make = (): GpuWaveSimulation => {
    const s = factory.create(grid, source, options)
    if (!isGpuWaveSimulation(s)) throw new Error('wave solver did not return a GPU simulation')
    return s
  }
  let sim = make()
  let calibration: CalibrationTable | null = null
  let scale: Float32Array | null = null
  let waiting = true
  const worker = new Worker(new URL('../ocean/calibration.worker.ts', import.meta.url), { type: 'module' })
  worker.onmessage = (e: MessageEvent<CalibrationReply>) => {
    worker.terminate()
    waiting = false
    if (e.data.type === 'error') {
      console.warn('tsunami: amplitude calibration failed:', e.data.message)
      return
    }
    calibration = e.data.table
    scale = e.data.scale
    console.info(`tsunami: amplitude calibration ready in ${e.data.ms.toFixed(0)} ms (worker)`)
    sim.setDisplayScale(scale)
  }
  worker.onerror = (e) => {
    console.warn('tsunami: amplitude calibration worker failed:', e.message)
    worker.terminate()
    waiting = false
  }
  const request: CalibrationRequest = { source, grid: { width: grid.width, height: grid.height, westDeg: grid.westDeg, southDeg: grid.southDeg, eastDeg: grid.eastDeg, northDeg: grid.northDeg }, dtS: sim.dtS }
  worker.postMessage(request)
  const factorAt = (point: GeoPoint): number | null => {
    if (!scale) return null
    const k = cellIndexOf(grid, point)
    return k < 0 ? 1 : scale[k]!
  }
  const scaled = (point: GeoPoint, v: { etaM: number; maxEtaM: number; arrivalS: number | null }) => {
    const f = factorAt(point) ?? 1
    const delay = calibration?.arrivalDelayS ?? 0
    return { etaM: v.etaM * f, maxEtaM: v.maxEtaM * f, arrivalS: v.arrivalS === null ? null : v.arrivalS + delay }
  }
  let mode: 'eta' | 'max' = 'eta'
  const bounds = { westDeg: grid.westDeg, southDeg: grid.southDeg, eastDeg: grid.eastDeg, northDeg: grid.northDeg }
  const show = () => globe.setOceanOverlay({ etaTexture: sim.etaTexture, maxEtaTexture: sim.maxEtaTexture, bounds, mode })

  return {
    get simTimeS() {
      return sim.timeS
    },
    grid,
    center: source.center,
    get sim() {
      return sim
    },
    get calibration() {
      return calibration
    },
    amplitudeFactor: factorAt,
    sample: (point) => scaled(point, sim.sample(point)),
    sampleAsync: async (points) => (await sim.sampleAsync(points)).map((v, i) => scaled(points[i]!, v)),
    update(tS) {
      if (tS < 0) {
        globe.setOceanOverlay(null)
        return
      }
      if (waiting) return
      if (tS < sim.timeS - sim.dtS) {
        sim.dispose()
        sim = make()
        if (scale) sim.setDisplayScale(scale)
      }
      const goal = Math.min(tS, sim.timeS + MAX_STEPS_PER_FRAME * sim.dtS)
      if (goal > sim.timeS) sim.advanceTo(goal)
      show()
    },
    setMode(m) {
      mode = m
    },
    dispose() {
      worker.terminate()
      globe.setOceanOverlay(null)
      sim.dispose()
    },
  }
}
