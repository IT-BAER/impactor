import { Group } from 'three'
import type { Frame, Part, PartEnv } from './part'
import { FLAT_HAZE_LIMIT_M, plumeState, plumeVeilShare } from './schedule'
import { VolumeObject } from './volume'

/** Rock dust and soot of an impact plume: dark brown-grey. */
const ALBEDO_DUST = [0.34, 0.29, 0.24] as const
/** Airburst cloud: condensed water in the rising cap with some meteoritic dust and soot, off-white. */
const ALBEDO_SMOKE = [0.62, 0.58, 0.53] as const
const ALBEDO_STEAM = [0.85, 0.86, 0.88] as const

/** Fireball, buoyant rise, mushroom cloud or dust column, and the spreading long-term haze. */
export function createPlume(env: PartEnv): Part | null {
  const p = env.schedule.plume
  if (!p) return null
  const group = new Group()
  group.name = 'plume'
  const albedo = p.water ? ALBEDO_STEAM : p.ground ? ALBEDO_DUST : ALBEDO_SMOKE
  const vol = new VolumeObject(env.shared, env.budget, 'plume-volume', albedo)
  group.add(vol.mesh)
  return {
    object: group,
    update(f: Frame): void {
      const a = f.active
      group.visible = a.fireball || a.plume || a.haze
      const st = plumeState(p, f.tS)
      if (p.ground) {
        // The curved veil on the globe takes the haze over before the flat frame breaks down.
        const w = plumeVeilShare(p, st, f.tS)
        st.radiusH = Math.min(st.radiusH, 1.5 * FLAT_HAZE_LIMIT_M)
        st.sigma *= 1 - w
        st.stemSigma *= 1 - w
      }
      // Noise drift scaled to the cloud's own rise time so small and large clouds roll alike.
      const phase = (0.6 * Math.max(0, f.tS)) / (p.riseS + p.tDurS)
      vol.set(st, phase, f.camLocal)
    },
    dispose(): void {
      vol.dispose()
    },
  }
}
