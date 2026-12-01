import { describe, expect, it } from 'vitest'
import { CLOUD_SHELL_HEIGHT_M, createCloudShell, SCAR_CLOUD_FADE_M, scarCloudCover, setCloudShellScars } from './cloudShell'
import { DEG, geodeticToEcef } from './ellipsoid'
import { createSharedTileUniforms } from './tileMaterial'

describe('cloud shell over impact scars', () => {
  // The shell sits at a fixed height and writes no depth; where a crater rim lifts the ground through it, the
  // terrain cuts the clouds along the height contour (toothed ring). The clouds must be gone before that contour.
  it('keeps clouds over flat ground and clears them before the raised ground reaches the shell', () => {
    expect(scarCloudCover(0)).toBe(1)
    expect(scarCloudCover(SCAR_CLOUD_FADE_M[0])).toBe(1)
    expect(scarCloudCover(SCAR_CLOUD_FADE_M[1])).toBe(0)
    expect(scarCloudCover(CLOUD_SHELL_HEIGHT_M)).toBe(0)
    const mid = scarCloudCover((SCAR_CLOUD_FADE_M[0] + SCAR_CLOUD_FADE_M[1]) / 2)
    expect(mid).toBeGreaterThan(0.4)
    expect(mid).toBeLessThan(0.6)
    // Room for ordinary lowland relief under the uplift.
    expect(SCAR_CLOUD_FADE_M[1]).toBeLessThanOrEqual(CLOUD_SHELL_HEIGHT_M - 800)
  })

  it('falls monotonically with the uplift', () => {
    let last = 1
    for (let h = 0; h <= CLOUD_SHELL_HEIGHT_M; h += 50) {
      const c = scarCloudCover(h)
      expect(c).toBeLessThanOrEqual(last)
      last = c
    }
  })

  it('passes the scars to the shell in world (ECEF) coordinates and fades by the scar profile', () => {
    const mesh = createCloudShell(createSharedTileUniforms())
    const u = mesh.material.uniforms
    setCloudShellScars(mesh, [
      { point: { latDeg: 10, lonDeg: 20 }, craterDiameterM: 400_000, craterDepthM: 5_000, rimHeightM: 4_000, scorchRadiusM: 0, ejectaRadiusM: 0 },
    ])
    expect(u.uScarCount!.value).toBe(1)
    const p = geodeticToEcef(10 * DEG, 20 * DEG, 0)
    expect(u.uScarPos!.value[0].x).toBeCloseTo(p.x, 0)
    expect(u.uScarPos!.value[0].z).toBeCloseTo(p.z, 0)
    expect(u.uScarShape!.value[0].toArray()).toEqual([200_000, 5_000, 4_000, 0])
    expect(mesh.material.fragmentShader).toMatch(/scarProfile\(/)
    expect(mesh.material.fragmentShader).toMatch(/scarCloudCover\(/)
    setCloudShellScars(mesh, [])
    expect(u.uScarCount!.value).toBe(0)
  })
})
