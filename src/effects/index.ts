import { Group, MathUtils, Matrix4, Vector3 } from 'three'
import type { CreateImpactVisual, ImpactVisual } from '../contracts'
import { BUDGETS } from './budgets'
import { createEjecta } from './ejecta'
import { createEntry, createFlash } from './entry'
import { createSharedUniforms, updateLighting } from './materials'
import { createNoiseTexture } from './noise'
import type { Part, PartEnv } from './part'
import { createPlume } from './plume'
import { activeEffects, buildSchedule, flashCurve } from './schedule'
import { createShock } from './shock'
import { createWater } from './water'

/** Screen height assumed for the minimum sprite size; the contract carries no viewport. */
const ASSUMED_VIEWPORT_PX = 1080

export const createImpactVisual: CreateImpactVisual = (ctx, result): ImpactVisual => {
  const budget = BUDGETS[ctx.quality] ?? BUDGETS.medium
  const schedule = buildSchedule(result, ctx.frontRadiusM)
  const noise = createNoiseTexture(budget.noiseSize)
  const shared = createSharedUniforms(noise)
  const group = new Group()
  group.name = 'impact-visual'
  group.matrixAutoUpdate = false
  group.matrix.copy(ctx.enu)
  ctx.root.add(group)

  const env: PartEnv = { result, schedule, budget, shared, front: ctx.frontRadiusM }
  const parts: Part[] = []
  for (const make of [createEntry, createFlash, createPlume, createShock, createEjecta, createWater]) {
    const p = make(env)
    if (p) {
      parts.push(p)
      group.add(p.object)
    }
  }

  const inv = new Matrix4()
  const camLocal = new Vector3()
  const sunLocal = new Vector3()
  const burst = new Vector3(...schedule.flash.point)

  const refresh = (): void => {
    group.matrix.copy(ctx.enu)
    group.updateWorldMatrix(true, false)
    inv.copy(group.matrixWorld).invert()
    ctx.camera.getWorldPosition(camLocal).applyMatrix4(inv)
    sunLocal.copy(ctx.sunDirection).transformDirection(inv)
  }

  let disposed = false
  return {
    update(tS: number): void {
      if (disposed || !Number.isFinite(tS)) return
      refresh()
      updateLighting(shared, sunLocal)
      shared.uPxAngle.value = (2 * Math.tan(MathUtils.degToRad(ctx.camera.fov) / 2)) / ASSUMED_VIEWPORT_PX
      const frame = { tS, active: activeEffects(schedule, tS), camLocal }
      for (const p of parts) p.update(frame)
    },
    flashIntensity(tS: number): number {
      const c = flashCurve(schedule, tS)
      if (!(c > 0)) return 0
      refresh()
      const d = Math.max(1, camLocal.distanceTo(burst))
      return Math.min(1, Math.max(0, c * (1 - Math.exp((-12 * schedule.flash.scaleM) / d))))
    },
    dispose(): void {
      if (disposed) return
      disposed = true
      for (const p of parts) p.dispose()
      noise.dispose()
      ctx.root.remove(group)
    },
  }
}
