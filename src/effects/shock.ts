import { Group, Mesh, SphereGeometry, Vector3 } from 'three'
import { ringMaterial, shellMaterial } from './materials'
import type { Frame, Part, PartEnv } from './part'
import { mulberry32, seedFrom } from './rng'
import { shockShellRadiusM } from './schedule'
import { gpuSprites } from './sprites'

/** Peak opacity of the condensation shell (Wilson cloud) at its Fresnel edge. */
const SHELL_PEAK_ALPHA = 0.16
/** The shell is a hemisphere in the flat ENU frame; beyond a few hundred km the curved ground breaks that. */
const SHELL_MAX_M = 400_000

function smooth(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

/** Condensation and shock shell around the burst point, and the ground-level dust skirt. */
export function createShock(env: PartEnv): Part | null {
  const sp = env.schedule.shock
  if (!sp) return null
  const { budget, shared, front } = env
  const group = new Group()
  group.name = 'shock'
  const seg = budget.meshSegments
  const shellMat = shellMaterial(shared)
  const shell = new Mesh(new SphereGeometry(1, seg, Math.max(8, seg >> 1)), shellMat)
  shell.name = 'shock-shell'
  shell.frustumCulled = false

  const n = budget.skirtParticles
  const ring = new Float32Array(n * 4)
  const rng = mulberry32(seedFrom('skirt'))
  for (let i = 0; i < n; i++) {
    ring[i * 4] = ((i + rng()) / n) * Math.PI * 2
    ring[i * 4 + 1] = rng()
    ring[i * 4 + 2] = rng() * rng()
    ring[i * 4 + 3] = rng()
  }
  const albedo = env.result.water ? new Vector3(0.82, 0.85, 0.88) : new Vector3(0.5, 0.45, 0.4)
  const skirtMat = ringMaterial(shared, albedo)
  const skirt = gpuSprites({ iRing: { data: ring, size: 4 } }, n, skirtMat, 'shock-skirt')
  group.add(skirt, shell)
  const L = sp.scaleM

  return {
    object: group,
    update(f: Frame): void {
      group.visible = f.active.shock
      const t = f.tS
      const rs = shockShellRadiusM(sp, t, front)
      // The air shock itself is nearly invisible: only a thin, short-lived condensation shell shows.
      const shellAlpha =
        rs === null ? 0 : SHELL_PEAK_ALPHA * smooth(L, 1.6 * L, rs) * Math.exp(-Math.max(0, rs - 1.6 * L) / (6 * L)) * (1 - smooth(0.5 * SHELL_MAX_M, SHELL_MAX_M, rs))
      shell.visible = shellAlpha > 0.003
      shell.position.set(0, 0, sp.burstAltM)
      shell.scale.setScalar(rs ?? 1)
      ;(shellMat.uniforms.uCenter!.value as Vector3).set(0, 0, sp.burstAltM)
      shellMat.uniforms.uRadius!.value = rs ?? 1
      shellMat.uniforms.uAlpha!.value = shellAlpha

      const rg = front('airblast', t) ?? 0
      const u = skirtMat.uniforms
      if (rg > 0) {
        const w = 0.06 * rg + 0.3 * L
        u.uR!.value = rg
        u.uW!.value = w
        u.uH!.value = 0.5 * L * Math.pow(L / Math.max(rg, L), 0.25)
        u.uSize!.value = Math.max(0.5 * w, 0.15 * L)
        u.uAlpha!.value = sp.skirtStrength * 0.6 * Math.pow(Math.min(1, (8 * L) / rg), 1.2) * smooth(0.5 * L, 1.5 * L, rg)
      } else {
        u.uR!.value = 0
        u.uW!.value = 0
        u.uH!.value = 0
        u.uSize!.value = 0
        u.uAlpha!.value = 0
      }
      skirt.visible = (u.uAlpha!.value as number) > 0.003
    },
    dispose(): void {
      shell.geometry.dispose()
      shellMat.dispose()
      skirt.geometry.dispose()
      skirtMat.dispose()
    },
  }
}
