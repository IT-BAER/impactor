import type { QualityPreset } from '../contracts'

export interface EffectBudget {
  /** Nodes along the entry path for the ionised and the dust trail. */
  trailNodes: number
  /** Glowing fragments in the swarm after breakup. */
  fragments: number
  ejectaParticles: number
  skirtParticles: number
  sprayParticles: number
  /** Ray-march steps through a volume (fireball, plume, haze, steam). */
  volumeSteps: number
  /** Shadow steps towards the sun per volume sample; 0 = no self-shadowing. */
  lightSteps: number
  noiseOctaves: number
  /** Edge length of the tiling 3D noise texture. */
  noiseSize: number
  /** Radial segments of sheets, shells and the water cavity. */
  meshSegments: number
}

export const BUDGETS: Record<QualityPreset, EffectBudget> = {
  low: {
    trailNodes: 96,
    fragments: 16,
    ejectaParticles: 1200,
    skirtParticles: 256,
    sprayParticles: 400,
    volumeSteps: 20,
    lightSteps: 0,
    noiseOctaves: 2,
    noiseSize: 32,
    meshSegments: 32,
  },
  medium: {
    trailNodes: 192,
    fragments: 40,
    ejectaParticles: 4000,
    skirtParticles: 768,
    sprayParticles: 1500,
    volumeSteps: 36,
    lightSteps: 2,
    noiseOctaves: 3,
    noiseSize: 48,
    meshSegments: 48,
  },
  high: {
    trailNodes: 384,
    fragments: 80,
    ejectaParticles: 12_000,
    skirtParticles: 1536,
    sprayParticles: 4000,
    volumeSteps: 56,
    lightSteps: 4,
    noiseOctaves: 4,
    noiseSize: 64,
    meshSegments: 64,
  },
  ultra: {
    trailNodes: 768,
    fragments: 160,
    ejectaParticles: 32_000,
    skirtParticles: 3072,
    sprayParticles: 9000,
    volumeSteps: 80,
    lightSteps: 6,
    noiseOctaves: 5,
    noiseSize: 96,
    meshSegments: 96,
  },
}
