import { BoxGeometry, Mesh, type ShaderMaterial, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import {
  addDepthTwins,
  FX_DEPTH_ALPHA,
  FX_DEPTH_LATE_ORDER,
  FX_DEPTH_ORDER,
  FX_DEPTH_SHELL_ALPHA,
  type SharedUniforms,
  sheetMaterial,
  trailMaterial,
  volumeMaterial,
} from './materials'

function shared(): SharedUniforms {
  const u = () => ({ value: null })
  return new Proxy({}, { get: () => u() }) as unknown as SharedUniforms
}

/** Every `#ifdef FX_DEPTH` block of a fragment shader, up to its #else or #endif. */
function depthBlocks(src: string): string[] {
  const out: string[] = []
  for (let i = src.indexOf('#ifdef FX_DEPTH'); i >= 0; i = src.indexOf('#ifdef FX_DEPTH', i + 1)) {
    const end = Math.min(...['#else', '#endif'].map((k) => src.indexOf(k, i)).filter((j) => j > 0))
    out.push(src.slice(i, end))
  }
  return out
}

const materials = (): [string, ShaderMaterial][] => [
  ['trail', trailMaterial(shared(), [0.5, 0.5, 0.5], [0.3, 0.3, 0.3])],
  ['sheet', sheetMaterial(shared(), new Vector3(0.5, 0.5, 0.5), 1, 1)],
  ['volume', volumeMaterial(shared(), 36, 2, 3)],
]

describe('depth twins', () => {
  // The shells (cloud 10, veil 11) write no depth and test against the twins. A low cut before them showed its
  // edge as a hard veil step inside a soft fireball rim; without a low cut after them, the aerial perspective hazed
  // a bright rim of opacity 0.3 with the far ground's depth (a terrain-coloured strip below the horizon).
  it('hide the shells from opacity one half, then give the aerial perspective the faint rim', () => {
    expect(FX_DEPTH_ORDER).toBeLessThan(10)
    expect(FX_DEPTH_LATE_ORDER).toBeGreaterThan(11)
    expect(FX_DEPTH_SHELL_ALPHA).toBe(0.5)
    expect(FX_DEPTH_ALPHA).toBeGreaterThan(0)
    expect(FX_DEPTH_ALPHA).toBeLessThan(0.3)
    for (const [name, m] of materials()) {
      const mesh = new Mesh(new BoxGeometry(), m)
      const [early, late] = addDepthTwins(mesh, m, name)
      expect(mesh.children, name).toEqual([early, late])
      expect([early!.renderOrder, early!.material.defines.FX_DEPTH_ALPHA], name).toEqual([FX_DEPTH_ORDER, '0.500'])
      expect([late!.renderOrder, late!.material.defines.FX_DEPTH_ALPHA], name).toEqual([FX_DEPTH_LATE_ORDER, FX_DEPTH_ALPHA.toFixed(3)])
      for (const t of [early!, late!]) {
        expect(t.material.colorWrite, name).toBe(false)
        const cuts = depthBlocks(t.material.fragmentShader).filter((b) => b.includes('discard'))
        expect(cuts.length, name).toBeGreaterThan(0)
        // The volume's late twin cuts at FX_DEPTH_CUT, which is FX_DEPTH_ALPHA while the cloud glows (plumeEdge.test.ts).
        for (const b of cuts) expect(b, name).toMatch(/< FX_DEPTH_(ALPHA|CUT)\b/)
      }
    }
  })
})
