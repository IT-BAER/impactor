export { createCpuWaveSolverFactory, type CpuWaveSimulation, type CpuWaveSolverFactory } from './cpu/solver'
export { createGpuWaveSolverFactory, isGpuWaveSimulation, type GpuWaveSimulation } from './gpu/solver'
export { cavityInitialEta } from './source'
export type { InitialCondition, SolverConfig } from './grid'
