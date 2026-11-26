import type { Object3D, Vector3 } from 'three'
import type { ImpactResult } from '../contracts'
import type { EffectBudget } from './budgets'
import type { SharedUniforms } from './materials'
import type { ActiveSet, FrontFn, Schedule } from './schedule'

export interface Frame {
  tS: number
  active: ActiveSet
  /** Camera position in the ENU frame of the effect group (metres). */
  camLocal: Vector3
}

export interface PartEnv {
  result: ImpactResult
  schedule: Schedule
  budget: EffectBudget
  shared: SharedUniforms
  front: FrontFn
}

/** One sub-effect: its objects live under `object`, its state is a pure function of tS. */
export interface Part {
  readonly object: Object3D
  update(frame: Frame): void
  dispose(): void
}
