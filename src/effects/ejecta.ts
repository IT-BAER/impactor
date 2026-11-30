import { Group, Mesh, Vector3 } from 'three'
import { ballisticMaterial, depthTwin, FX_DEPTH_ORDER, SHEET_RAYS, sheetMaterial } from './materials'
import { blackbodyRadiance } from './blackbody'
import { vaporEmissivity } from './ground'
import type { Frame, Part, PartEnv } from './part'
import { mulberry32, seedFrom } from './rng'
import { ballisticTimeS, curtainState, ejectaArrivalS } from './schedule'
import { gpuSprites, sheetGeometry } from './sprites'

/** Ejecta curtain (inverted cone from the rim), ballistic particles and fallback dust. */
export function createEjecta(env: PartEnv): Part | null {
  const e = env.schedule.ejecta
  if (!e) return null
  const { budget, shared, front } = env
  const group = new Group()
  group.name = 'ejecta'
  const Rt = e.transientRadiusM
  const n = Math.max(1, Math.round(budget.ejectaParticles * e.strength))
  const launch = new Float32Array(n * 4)
  const land = new Float32Array(n * 4)
  const rng = mulberry32(seedFrom(`ejecta:${Rt}`))
  const rays = Array.from({ length: SHEET_RAYS }, () => rng() * Math.PI * 2)
  const rMin = 1.05 * Rt
  const rMax = e.maxRangeM
  for (let i = 0; i < n; i++) {
    // Equal-mass particles for a blanket thinning as r^-3: range density falls as r^-2.
    const D = rMin / (1 - rng() * (1 - rMin / rMax))
    const phi = rng() < 0.35 ? rays[Math.floor(rng() * rays.length)]! + (rng() - 0.5) * 0.06 : rng() * Math.PI * 2
    const q = Math.min(0.95, Math.max(0.15, 0.2 + 0.75 * Math.pow(rMin / D, 0.7)))
    const r0 = Rt * q
    const tl = e.excavationS * Math.pow(q, 2.2)
    const T = Math.max(ejectaArrivalS(e, D) - tl, 0.6 * ballisticTimeS(D - r0), 0.2)
    const c = Math.cos(phi)
    const s = Math.sin(phi)
    launch[i * 4] = c * r0
    launch[i * 4 + 1] = s * r0
    launch[i * 4 + 2] = tl
    launch[i * 4 + 3] = Rt * 0.04 * Math.sqrt(D / Rt) * (0.6 + 0.8 * rng())
    land[i * 4] = c * D
    land[i * 4 + 1] = s * D
    land[i * 4 + 2] = T
    land[i * 4 + 3] = rng()
  }
  // Pulverised target rock: fine powders reflect more than the bulk rock (pale limestone and sandstone,
  // grey granite); wet ejecta from the seafloor greyer.
  const albedo = env.schedule.water
    ? new Vector3(0.4, 0.4, 0.41)
    : env.result.scenario.target.rock === 'sedimentary'
      ? new Vector3(0.5, 0.45, 0.38)
      : new Vector3(0.4, 0.38, 0.36)
  const pMat = ballisticMaterial(shared, albedo)
  pMat.uniforms.uFade!.value = e.fallbackFadeS
  pMat.uniforms.uGrowth!.value = 0.012 * Rt
  const particles = gpuSprites({ iLaunch: { data: launch, size: 4 }, iLand: { data: land, size: 4 } }, n, pMat, 'ejecta-particles')

  const cMat = sheetMaterial(shared, albedo.clone(), 0.6, 6)
  const curtain = new Mesh(sheetGeometry(budget.meshSegments * 2, 12), cMat)
  curtain.name = 'ejecta-curtain'
  curtain.frustumCulled = false
  // The curtain carries the same rays as the particles.
  cMat.uniforms.uRays!.value = rays.map((a) => a / (Math.PI * 2))
  cMat.uniforms.uRayAmp!.value = 1
  const curtainDepth = new Mesh(curtain.geometry, depthTwin(cMat))
  curtainDepth.name = 'ejecta-curtain-depth'
  curtainDepth.frustumCulled = false
  curtainDepth.renderOrder = FX_DEPTH_ORDER
  curtain.add(curtainDepth)
  group.add(curtain, particles)
  // In a giant impact the ejecta fly inside the rock-vapour atmosphere and glow at its temperature.
  const vapor = env.result.vapor
  const emit: [number, number, number] = [0, 0, 0]

  return {
    object: group,
    update(f: Frame): void {
      group.visible = f.active.ejecta
      pMat.uniforms.uTime!.value = f.tS
      pMat.uniforms.uAlpha!.value = 0.55 * e.strength
      if (vapor) blackbodyRadiance(vapor.temperatureK.value, vaporEmissivity(vapor.glowS.value, f.tS), emit)
      ;(pMat.uniforms.uEmit!.value as Vector3).set(...emit)
      ;(cMat.uniforms.uEmit!.value as Vector3).set(...emit)
      const cs = curtainState(e, f.tS, front)
      const u = cMat.uniforms
      u.uR0!.value = cs.baseRadiusM
      u.uFlare!.value = cs.heightM
      u.uH!.value = cs.heightM
      u.uAlpha!.value = cs.alpha
      u.uTau!.value = cs.tau
      u.uPhase!.value = (0.05 * Math.max(0, f.tS)) / e.excavationS
      curtain.visible = cs.alpha > 0.003
    },
    dispose(): void {
      particles.geometry.dispose()
      pMat.dispose()
      curtain.geometry.dispose()
      cMat.dispose()
      curtainDepth.material.dispose()
    },
  }
}
