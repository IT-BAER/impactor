/**
 * Takram volumetric clouds do not support views from space; they hand over to the cloud shell.
 * From about 40 km their thin edges turn into pixel grain, so the shell carries the clouds from 45 km.
 */
export const VOLUMETRIC_FADE_START_M = 25_000
export const VOLUMETRIC_FADE_END_M = 45_000
export const VOLUMETRIC_ON_BELOW_M = 45_000
export const VOLUMETRIC_OFF_ABOVE_M = 50_000
const SHELL_ONLY_START_M = 15_000
const SHELL_ONLY_END_M = 60_000

export interface CloudFades {
  shell: number
  volumetric: number
  volumetricActive: boolean
}

function smoothstep(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

/** Opacity of the shell and density factor of the volumetric layer for a camera altitude. */
export function cloudFades(altitudeM: number, hasVolumetric: boolean, volumetricWasActive: boolean): CloudFades {
  if (!hasVolumetric) {
    return { shell: smoothstep(SHELL_ONLY_START_M, SHELL_ONLY_END_M, altitudeM), volumetric: 0, volumetricActive: false }
  }
  const volumetricActive = volumetricWasActive ? altitudeM <= VOLUMETRIC_OFF_ABOVE_M : altitudeM < VOLUMETRIC_ON_BELOW_M
  const shell = smoothstep(VOLUMETRIC_FADE_START_M, VOLUMETRIC_FADE_END_M, altitudeM)
  return { shell, volumetric: volumetricActive ? 1 - shell : 0, volumetricActive }
}
