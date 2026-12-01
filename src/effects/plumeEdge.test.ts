import { describe, expect, it } from 'vitest'
import { depthTwin, FX_DEPTH_ALPHA, FX_DEPTH_SHELL_ALPHA, type SharedUniforms, volumeMaterial } from './materials'

function shared(): SharedUniforms {
  const u = () => ({ value: null })
  return new Proxy({}, { get: () => u() }) as unknown as SharedUniforms
}

/** Body of the `#ifdef FX_DEPTH` branch at the end of the volume fragment shader. */
function depthBranch(src: string): string {
  const main = src.slice(src.lastIndexOf('void main()'))
  const start = main.indexOf('#ifdef FX_DEPTH')
  const end = main.indexOf('#else', start)
  expect(start).toBeGreaterThan(0)
  return main.slice(start, end)
}

describe('plume volume depth twin', () => {
  // The box around a wide haze layer can reach almost to the camera; its face depth would tell the aerial
  // perspective and the cloud shells that the whole layer sits there (dark sheet with box-face walls).
  it('writes the depth of the cloud where it turns opaque, not the depth of the box face', () => {
    const d = depthTwin(volumeMaterial(shared(), 36, 2, 3), FX_DEPTH_ALPHA)
    const branch = depthBranch(d.fragmentShader)
    expect(branch).toMatch(/gl_FragDepth\s*=/)
    expect(branch).toMatch(/tHalf/)
    // The march records the distance at which transmittance first drops below one half.
    expect(d.fragmentShader).toMatch(/if \(tHalf < 0\.0 && T < 0\.5\) tHalf = t;/)
  })

  // A binary depth mask over a soft cloud edge pops the aerial perspective from cloud to far ground along the
  // dome's limb (straight wall); at the mask edge the written depth must meet the ground behind the cloud.
  it('slides the written depth to the ground hit as the opacity falls to the mask threshold', () => {
    const d = depthTwin(volumeMaterial(shared(), 36, 2, 3), FX_DEPTH_ALPHA)
    const branch = depthBranch(d.fragmentShader)
    expect(branch).toMatch(/mix\(1\.0 \/ tBack, 1\.0 \/ tFront, smoothstep\(FX_DEPTH_CUT, max\(0\.5, FX_DEPTH_CUT \+ 0\.1\), alpha\)\)/)
    expect(d.fragmentShader).toMatch(/float groundHit\(vec3 ro, vec3 rd\)/)
  })

  // At cut 0.1 a cold dust layer seen from orbit gave the ground under its faint rim the layer's depth: that ground
  // lost the haze of the low air and the rim showed as a dark lip with streaks (B-land1k T+300).
  it('cuts the late twin of a cold cloud at the shell opacity, of a glowing one at the faint rim', () => {
    const late = depthTwin(volumeMaterial(shared(), 36, 2, 3), FX_DEPTH_ALPHA, true)
    expect(late.defines.FX_DEPTH_AERIAL).toBe(FX_DEPTH_SHELL_ALPHA.toFixed(3))
    expect(late.fragmentShader).toMatch(/#define FX_DEPTH_CUT mix\(FX_DEPTH_AERIAL, FX_DEPTH_ALPHA, clamp\(uHotness \* uGlowScale, 0\.0, 1\.0\)\)/)
    expect(depthTwin(volumeMaterial(shared(), 36, 2, 3), FX_DEPTH_SHELL_ALPHA).defines.FX_DEPTH_AERIAL).toBeUndefined()
  })
})
