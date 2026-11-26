import type { TrajectoryApi } from '../contracts'
import { createTrajectory } from './propagator'

export const trajectory: TrajectoryApi = createTrajectory()
