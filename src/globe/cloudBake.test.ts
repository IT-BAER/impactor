import { type ShaderMaterial, Vector3, type WebGLRenderer } from 'three'
import { describe, expect, it, vi } from 'vitest'
import { CloudMapBaker, needsRebake, REBAKE_DECLINATION_DEG, sunDeclinationDeg } from './cloudBake'

function fakeRenderer() {
  let resolve = () => {}
  const compiled = new Promise<void>((r) => (resolve = r))
  const r = {
    coordinateSystem: 2000,
    autoClear: true,
    xr: { enabled: false },
    compileAsync: vi.fn(() => compiled),
    render: vi.fn(),
    setRenderTarget: vi.fn(),
    getRenderTarget: () => null,
    getActiveCubeFace: () => 0,
    getActiveMipmapLevel: () => 0,
  }
  return { r, renderer: r as unknown as WebGLRenderer, finishCompile: () => resolve() }
}

// Measured on ANGLE/D3D11: with constant loop bounds the bake shader took 17.7 s to compile and froze the page.
describe('CloudMapBaker shader compile', () => {
  it('keeps every loop bound behind a zero uniform so the compiler cannot unroll it', () => {
    const m = (new CloudMapBaker() as unknown as { material: ShaderMaterial }).material
    expect(m.uniforms.uZero!.value).toBe(0)
    expect(m.fragmentShader).toMatch(/for \(int i = 0; i < octaves \+ uZero; \+\+i\)/)
    expect(m.fragmentShader).toMatch(/for \(int i = 0; i < 16 \+ uZero; \+\+i\)/)
    expect(m.fragmentShader).toMatch(/for \(int z = -1; z <= 1 \+ uZero; \+\+z\)/)
    expect(m.fragmentShader).not.toMatch(/i < 8;/)
  })

  it('compiles asynchronously and renders no strip before the program is ready', async () => {
    const { r, renderer, finishCompile } = fakeRenderer()
    const baker = new CloudMapBaker()
    baker.start(10)
    expect(baker.advance(renderer)).toBe(false)
    expect(baker.advance(renderer)).toBe(false)
    expect(r.compileAsync).toHaveBeenCalledTimes(1)
    expect(r.render).not.toHaveBeenCalled()
    finishCompile()
    await Promise.resolve()
    await Promise.resolve()
    baker.advance(renderer)
    expect(r.render).toHaveBeenCalledTimes(1)
    expect(baker.baking).toBe(true)
  })
})

describe('sunDeclinationDeg', () => {
  it('reads the declination from the ECEF z component', () => {
    expect(sunDeclinationDeg(new Vector3(1, 0, 0))).toBeCloseTo(0)
    const june = new Vector3(Math.cos(23.4 * (Math.PI / 180)), 0, Math.sin(23.4 * (Math.PI / 180)))
    expect(sunDeclinationDeg(june)).toBeCloseTo(23.4)
    expect(sunDeclinationDeg(new Vector3(0, 2, -2))).toBeCloseTo(-45)
  })
})

describe('needsRebake', () => {
  it('bakes when nothing was baked yet', () => {
    expect(needsRebake(null, 10)).toBe(true)
  })

  it('keeps the map while the season moves less than the threshold', () => {
    expect(needsRebake(10, 10)).toBe(false)
    expect(needsRebake(10, 10 + REBAKE_DECLINATION_DEG * 0.9)).toBe(false)
    expect(needsRebake(10, 10 - REBAKE_DECLINATION_DEG * 0.9)).toBe(false)
  })

  it('rebakes once the declination moved past the threshold', () => {
    expect(needsRebake(10, 10 + REBAKE_DECLINATION_DEG * 1.1)).toBe(true)
    expect(needsRebake(-20, 20)).toBe(true)
  })

  it('ignores a non-finite sun direction', () => {
    expect(needsRebake(10, Number.NaN)).toBe(false)
  })
})
