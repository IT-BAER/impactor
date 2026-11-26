import { WebGLRenderer } from 'three'
import type { GeoGrid, WaveSimulation } from '../src/contracts/ocean'
import { createCpuWaveSolverFactory } from '../src/ocean/cpu/solver'
import { createGpuWaveSolverFactory, isGpuWaveSimulation } from '../src/ocean/gpu/solver'
import { HARNESS_HEIGHT, HARNESS_WIDTH, harnessBasin, harnessSource } from '../src/ocean/testGrids'

const W = HARNESS_WIDTH
const H = HARNESS_HEIGHT

const source = harnessSource()
const options = { arrivalThresholdM: 0.1, manningN: 0.025 }

function draw(canvasId: string, grid: GeoGrid, eta: Float32Array, scaleM: number): void {
  const canvas = document.getElementById(canvasId) as HTMLCanvasElement
  const ctx = canvas.getContext('2d')!
  const img = ctx.createImageData(W, H)
  for (let k = 0; k < W * H; k++) {
    let rgb: [number, number, number]
    if (grid.data[k]! >= 0) rgb = [34, 38, 43]
    else {
      const t = Math.max(-1, Math.min(1, eta[k]! / scaleM))
      const base: [number, number, number] = [11, 13, 16]
      const tip: [number, number, number] = t < 0 ? [70, 110, 170] : [210, 220, 232]
      const a = Math.abs(t)
      rgb = [0, 1, 2].map((c) => base[c]! + (tip[c]! - base[c]!) * a) as [number, number, number]
    }
    img.data.set([rgb[0], rgb[1], rgb[2], 255], 4 * k)
  }
  ctx.putImageData(img, 0, 0)
}

function timedRun(sim: WaveSimulation, steps: number, dtS: number): { stepsPerS: number; eta: Float32Array } {
  sim.advanceTo(dtS)
  sim.readEta()
  const t0 = performance.now()
  sim.advanceTo(steps * dtS)
  const eta = sim.readEta()
  const elapsedS = (performance.now() - t0) / 1000
  return { stepsPerS: (steps - 1) / elapsedS, eta }
}

function run(): void {
  const steps = Number(new URLSearchParams(location.search).get('steps') ?? 400)
  const grid = harnessBasin()
  const cpu = createCpuWaveSolverFactory().create(grid, source, options)
  const renderer = new WebGLRenderer({ antialias: false })
  const gpu = createGpuWaveSolverFactory(renderer).create(grid, source, options)
  const gpuActive = isGpuWaveSimulation(gpu)

  const a = timedRun(cpu, steps, cpu.dtS)
  const b = timedRun(gpu, steps, cpu.dtS)
  const cpuMax = cpu.readMaxEta()
  const gpuMax = gpu.readMaxEta()
  const cpuArr = cpu.readArrival()
  const gpuArr = gpu.readArrival()
  let maxAbsDiffEtaM = 0
  let maxAbsEtaM = 0
  let maxAbsDiffMaxEtaM = 0
  let maxArrivalDiffS = 0
  let arrivalReachedMismatch = 0
  for (let k = 0; k < W * H; k++) {
    maxAbsDiffEtaM = Math.max(maxAbsDiffEtaM, Math.abs(a.eta[k]! - b.eta[k]!))
    maxAbsEtaM = Math.max(maxAbsEtaM, Math.abs(a.eta[k]!))
    maxAbsDiffMaxEtaM = Math.max(maxAbsDiffMaxEtaM, Math.abs(cpuMax[k]! - gpuMax[k]!))
    const ca = cpuArr[k]!
    const ga = gpuArr[k]!
    if (Number.isNaN(ca) !== Number.isNaN(ga)) arrivalReachedMismatch++
    else if (!Number.isNaN(ca)) maxArrivalDiffS = Math.max(maxArrivalDiffS, Math.abs(ca - ga))
  }
  const finite = Array.from(b.eta).every(Number.isFinite)
  const check = {
    gpuActive,
    finite,
    width: W,
    height: H,
    steps,
    dtS: cpu.dtS,
    timeS: cpu.timeS,
    maxAbsEtaM,
    maxAbsDiffEtaM,
    relDiffEta: maxAbsDiffEtaM / maxAbsEtaM,
    maxAbsDiffMaxEtaM,
    maxArrivalDiffS,
    arrivalReachedMismatch,
    cpuStepsPerS: a.stepsPerS,
    gpuStepsPerS: b.stepsPerS,
  }
  const scale = 0.25 * maxAbsEtaM
  draw('cpu', grid, a.eta, scale)
  draw('gpu', grid, b.eta, scale)
  console.log(`OCEAN_CHECK ${JSON.stringify(check)}`)
  document.getElementById('status')!.textContent = gpuActive
    ? `done: ${steps} steps, max |CPU - GPU| = ${maxAbsDiffEtaM.toExponential(3)} m (${(100 * check.relDiffEta).toFixed(4)} % of max |eta|)`
    : 'done, but EXT_color_buffer_float is missing: the GPU column is the CPU fallback'
  document.getElementById('out')!.textContent = JSON.stringify(check, null, 2)
  cpu.dispose()
  gpu.dispose()
  renderer.dispose()
}

try {
  run()
} catch (e) {
  console.error(e)
  console.log(`OCEAN_CHECK ${JSON.stringify({ error: String(e) })}`)
  document.getElementById('status')!.textContent = `error: ${String(e)}`
}
