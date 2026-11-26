import type { Group, Matrix4, PerspectiveCamera, Vector3 } from 'three'
import type { QualityPreset } from './common'
import type { Front, ImpactResult } from './impact'

export interface EffectContext {
  /** Parent for all effect objects; world space is ECEF metres. */
  root: Group
  camera: PerspectiveCamera
  /** ENU frame at the target point (columns east, north, up; origin on the surface). */
  enu: Matrix4
  sunDirection: Vector3
  quality: QualityPreset
  /** Physics front radius; injected so effects never compute physics themselves. */
  frontRadiusM: (front: Front, tS: number) => number | null
}

export interface ImpactVisual {
  /** tS = simulation time (negative during entry); dtS = simulation time step, may be negative when scrubbing. */
  update(tS: number, dtS: number): void
  /** Overall flash brightness 0..1 at the camera, for exposure and the reduced-flash setting. */
  flashIntensity(tS: number): number
  dispose(): void
}

export type CreateImpactVisual = (ctx: EffectContext, result: ImpactResult) => ImpactVisual
