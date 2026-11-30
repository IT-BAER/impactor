import { Group, MathUtils, Matrix4, Vector3 } from 'three'
import type { CreateImpactVisual, ImpactGlow, ImpactVisual } from '../contracts'
import { createBody } from './body'
import { BUDGETS } from './budgets'
import { createEjecta } from './ejecta'
import { createEntry, createFlash } from './entry'
import { fireState, FLAME_RADIANCE, groundLight, groundModel, meltState, vaporState, veilState, type GroundLight } from './ground'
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
  const body = createBody(env)
  parts.push(body)
  group.add(body.object)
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
    // Forced: copying into group.matrix does not flag the world matrix as stale.
    group.updateWorldMatrix(true, false, true)
    inv.copy(group.matrixWorld).invert()
    ctx.camera.getWorldPosition(camLocal).applyMatrix4(inv)
    sunLocal.copy(ctx.sunDirection).transformDirection(inv)
  }

  const ground = groundModel(result, schedule)
  const light: GroundLight = { x: 0, y: 0, z: 0, radiusM: 1, rgb: [0, 0, 0] }
  const glow: ImpactGlow = {
    center: new Vector3(),
    light: { position: new Vector3(), radiusM: 1, intensity: light.rgb },
    fire: { innerRadiusM: 0, radiusM: 0, strength: 0, charred: 0, radiance: [...FLAME_RADIANCE], smokeTau: 0 },
    veil: { radiusM: 0, tau: 0, radiance: [0, 0, 0] },
    vapor: { frontM: 0, temperatureK: 0, opacity: 0, radiance: [0, 0, 0] },
    melt: { radiusM: 0, plate: [0, 0, 0], crack: [0, 0, 0] },
    body: { position: new Vector3(), radiusM: 0 },
  }

  let disposed = false
  return {
    update(tS: number): void {
      if (disposed || !Number.isFinite(tS)) return
      refresh()
      updateLighting(shared, sunLocal)
      groundLight(ground, tS, light)
      shared.uImpactLightPos.value.set(light.x, light.y, light.z)
      shared.uImpactLight.value.set(light.rgb[0], light.rgb[1], light.rgb[2], light.radiusM * light.radiusM)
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
    groundGlow(tS: number): ImpactGlow {
      refresh()
      groundLight(ground, tS, light)
      glow.center.setFromMatrixPosition(group.matrixWorld)
      glow.light.position.set(light.x, light.y, light.z).applyMatrix4(group.matrixWorld)
      glow.light.radiusM = light.radiusM
      fireState(ground, tS, glow.fire)
      meltState(ground, tS, glow.melt)
      veilState(ground, tS, glow.veil)
      vaporState(ground, tS, glow.vapor)
      body.update({ tS, active: activeEffects(schedule, tS), camLocal })
      const b = body.state
      glow.body.radiusM = b.visible ? body.radiusM : 0
      glow.body.position.set(b.x, b.y, b.z).applyMatrix4(group.matrixWorld)
      return glow
    },
    setBodyShape(model, boundingRadiusM): void {
      if (!disposed) body.setShape(model, boundingRadiusM)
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
