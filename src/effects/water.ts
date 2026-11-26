import { Group, Mesh, Vector3 } from 'three'
import { ballisticMaterial, cavityMaterial, sheetMaterial } from './materials'
import type { Frame, Part, PartEnv } from './part'
import { mulberry32, seedFrom } from './rng'
import { cavityState, crownHeightM, G, steamState } from './schedule'
import { gpuSprites, polarGeometry, sheetGeometry } from './sprites'
import { VolumeObject } from './volume'

const STEAM_ALBEDO = [0.92, 0.93, 0.95] as const

/** Water impact: transient cavity, crown splash, spray and the steam column. */
export function createWater(env: PartEnv): Part | null {
  const w = env.schedule.water
  if (!w) return null
  const { budget, shared } = env
  const group = new Group()
  group.name = 'water'
  const seg = budget.meshSegments

  const cavMat = cavityMaterial(shared)
  const cavity = new Mesh(polarGeometry(seg, Math.max(8, seg >> 1), 1), cavMat)
  cavity.name = 'water-cavity'
  cavity.frustumCulled = false
  cavity.renderOrder = -1

  const crownMat = sheetMaterial(shared, new Vector3(0.78, 0.84, 0.9), 0.9, 10)
  const crown = new Mesh(sheetGeometry(seg * 2, 16), crownMat)
  crown.name = 'water-crown'
  crown.frustumCulled = false

  const n = budget.sprayParticles
  const launch = new Float32Array(n * 4)
  const land = new Float32Array(n * 4)
  const rng = mulberry32(seedFrom(`spray:${w.cavityRadiusM}`))
  for (let i = 0; i < n; i++) {
    const tl = w.formS * Math.pow(rng(), 0.7)
    const r0 = w.cavityRadiusM * Math.pow(tl / w.formS, 0.4) * (0.95 + 0.1 * rng())
    const D = r0 * (1.15 + 1.5 * rng() * rng())
    const apex = w.crownHeightM * (0.3 + rng())
    const phi = rng() * Math.PI * 2
    const c = Math.cos(phi)
    const s = Math.sin(phi)
    launch[i * 4] = c * r0
    launch[i * 4 + 1] = s * r0
    launch[i * 4 + 2] = tl
    launch[i * 4 + 3] = w.cavityRadiusM * 0.025 * (0.6 + 0.8 * rng())
    land[i * 4] = c * D
    land[i * 4 + 1] = s * D
    land[i * 4 + 2] = Math.sqrt((8 * apex) / G)
    land[i * 4 + 3] = rng()
  }
  const sprayMat = ballisticMaterial(shared, new Vector3(0.86, 0.88, 0.9))
  sprayMat.uniforms.uFade!.value = 90
  sprayMat.uniforms.uGrowth!.value = 0.01 * w.cavityRadiusM
  const spray = gpuSprites({ iLaunch: { data: launch, size: 4 }, iLand: { data: land, size: 4 } }, n, sprayMat, 'water-spray')

  const steam = new VolumeObject(shared, budget, 'water-steam', STEAM_ALBEDO)
  group.add(cavity, crown, spray, steam.mesh)

  return {
    object: group,
    update(f: Frame): void {
      const a = f.active
      const t = f.tS
      group.visible = a.waterCavity || a.crown || a.steam
      const cs = cavityState(w, t)
      cavity.visible = a.waterCavity
      cavMat.uniforms.uR!.value = cs.radiusM
      cavMat.uniforms.uDepth!.value = cs.depthM
      cavMat.uniforms.uPhase!.value = (0.2 * Math.max(0, t)) / w.formS

      const h = crownHeightM(w, t)
      crown.visible = a.crown && h > 1
      crownMat.uniforms.uR0!.value = cs.radiusM
      crownMat.uniforms.uFlare!.value = 0.35 * h
      crownMat.uniforms.uH!.value = h
      crownMat.uniforms.uAlpha!.value = 0.8
      crownMat.uniforms.uPhase!.value = (0.1 * Math.max(0, t)) / w.formS

      spray.visible = a.crown || a.steam
      sprayMat.uniforms.uTime!.value = t
      sprayMat.uniforms.uAlpha!.value = 0.6

      steam.mesh.visible = a.steam
      steam.set(steamState(w, t), (0.6 * (t - w.steamStartS)) / w.steamRiseS, f.camLocal)
    },
    dispose(): void {
      cavity.geometry.dispose()
      cavMat.dispose()
      crown.geometry.dispose()
      crownMat.dispose()
      spray.geometry.dispose()
      sprayMat.dispose()
      steam.dispose()
    },
  }
}
