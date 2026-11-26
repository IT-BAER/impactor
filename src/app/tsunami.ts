import type { GeoGrid, GeoPoint, GlobeApi, TsunamiSource, WaveSolverFactory } from '../contracts'
import { createGpuWaveSolverFactory, isGpuWaveSimulation, type GpuWaveSimulation } from '../ocean'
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
  /** Current GPU simulation; replaced when the clock goes back. */
  readonly sim: GpuWaveSimulation
  /** One GPU readback per call; keep the call rate low. */
  sample(point: GeoPoint): { etaM: number; maxEtaM: number; arrivalS: number | null }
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
  let mode: 'eta' | 'max' = 'eta'
  const bounds = { westDeg: grid.westDeg, southDeg: grid.southDeg, eastDeg: grid.eastDeg, northDeg: grid.northDeg }
  const show = () => globe.setOceanOverlay({ etaTexture: sim.etaTexture, maxEtaTexture: sim.maxEtaTexture, bounds, mode })

  return {
    get simTimeS() {
      return sim.timeS
    },
    grid,
    get sim() {
      return sim
    },
    sample: (point) => sim.sample(point),
    sampleAsync: (points) => sim.sampleAsync(points),
    update(tS) {
      if (tS < 0) {
        globe.setOceanOverlay(null)
        return
      }
      if (tS < sim.timeS - sim.dtS) {
        sim.dispose()
        sim = make()
      }
      const goal = Math.min(tS, sim.timeS + MAX_STEPS_PER_FRAME * sim.dtS)
      if (goal > sim.timeS) sim.advanceTo(goal)
      show()
    },
    setMode(m) {
      mode = m
    },
    dispose() {
      globe.setOceanOverlay(null)
      sim.dispose()
    },
  }
}
