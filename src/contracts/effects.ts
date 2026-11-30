import type { Group, Matrix4, Object3D, PerspectiveCamera, Vector3 } from 'three'
import type { QualityPreset } from './common'
import type { ImpactGlow } from './globe'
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
  /** Light and heat on the terrain at tS, for GlobeApi.setImpactGlow; the returned object is reused between calls. */
  groundGlow(tS: number): ImpactGlow
  /** Shape of the impactor: a model normalised to bounding radius 1 drawn at boundingRadiusM; null = procedural rock. */
  setBodyShape(model: Object3D | null, boundingRadiusM: number): void
  dispose(): void
}

export type CreateImpactVisual = (ctx: EffectContext, result: ImpactResult) => ImpactVisual
