import { describe, expect, it } from 'vitest'
import { initialQuality, QualityGovernor } from './autoQuality'

describe('initialQuality', () => {
  it('starts integrated GPUs on Medium and discrete ones on High', () => {
    expect(initialQuality('ANGLE (Intel, Intel(R) Arc(TM) 140T GPU (16GB) Direct3D11 vs_5_0 ps_5_0, D3D11)', null)).toBe('medium')
    expect(initialQuality('ANGLE (NVIDIA, NVIDIA GeForce RTX 4070 Laptop GPU Direct3D11)', null)).toBe('high')
    expect(initialQuality('ANGLE (AMD, AMD Radeon RX 7800 XT Direct3D11)', null)).toBe('high')
    expect(initialQuality('Google SwiftShader', null)).toBe('low')
    expect(initialQuality(null, null)).toBe('medium')
  })

  it('keeps a valid stored choice and ignores a broken one', () => {
    expect(initialQuality('NVIDIA GeForce RTX 4090', 'medium')).toBe('medium')
    expect(initialQuality('NVIDIA GeForce RTX 4090', 'extreme')).toBe('high')
  })
})

describe('QualityGovernor', () => {
  const run = (fps: number, current: 'medium' | 'low', seconds = 12) => {
    const g = new QualityGovernor(4, 6, 45)
    const results: (string | null)[] = []
    for (let t = 0; t < seconds; t += 1 / fps) results.push(g.tick(1 / fps, current))
    return results.filter((r) => r !== null)
  }

  it('steps down once when the frame rate stays low after warm-up', () => {
    expect(run(30, 'medium')).toEqual(['low'])
  })

  it('does nothing at a good frame rate or at the lowest preset', () => {
    expect(run(60, 'medium')).toEqual([])
    expect(run(20, 'low')).toEqual([])
  })
})
