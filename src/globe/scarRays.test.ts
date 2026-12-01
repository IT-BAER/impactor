import { describe, expect, it } from 'vitest'
import { createSharedTileUniforms, createTileMaterial } from './tileMaterial'

describe('ejecta blanket rays', () => {
  // atan(y, x) jumps from -pi to +pi on the -x axis; noise sampled along the angle then shows a radial seam.
  it('samples the ray noise along a circle, not along the angle', () => {
    const src = createTileMaterial(createSharedTileUniforms()).fragmentShader
    const line = src.split('\n').find((l) => l.includes('float rays'))
    expect(line).toBeDefined()
    expect(line).not.toMatch(/atan/)
    expect(line).toMatch(/valueNoise\(dir \* 9\.0/)
  })
})
