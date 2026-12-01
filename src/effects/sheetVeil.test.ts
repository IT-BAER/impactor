import { BufferGeometry, Mesh, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { VEIL_HEIGHT_M } from '../globe/veilShell'
import {
  addSheetVeilPasses,
  FX_DEPTH_ALPHA,
  FX_DEPTH_LATE_ORDER,
  FX_DEPTH_ORDER,
  FX_DEPTH_SHELL_ALPHA,
  type SharedUniforms,
  sheetMaterial,
  SHEET_TWIN_MARGIN_M,
  SHEET_VEIL_BAND_M,
  sheetVeilSide,
  VEIL_LAYER_M,
} from './materials'

function shared(): SharedUniforms {
  const u = () => ({ value: null })
  return new Proxy({}, { get: () => u() }) as unknown as SharedUniforms
}

describe('ejecta curtain through the veil shell', () => {
  // A curtain that rises through the veil hid the veil by depth from opacity one half: both edges of the band
  // above the veil were hard depth contours. The part on the camera's side of the veil must draw after the shells
  // and hand over across a soft band instead.
  it('splits the curtain at the veil height into a pass before and a pass after the shells', () => {
    expect(VEIL_LAYER_M).toBe(VEIL_HEIGHT_M)
    const m = sheetMaterial(shared(), new Vector3(0.5, 0.5, 0.5), 1, 1)
    const mesh = new Mesh(new BufferGeometry(), m)
    const [early, over, late] = addSheetVeilPasses(mesh, m, 'c')
    expect(mesh.children).toEqual([early, over, late])
    expect(m.defines.SHEET_VEIL_SPLIT).toBe(1)
    expect(over!.name).toBe('c-over')
    expect(over!.material.defines.SHEET_VEIL_SPLIT).toBe(2)
    expect(over!.material.uniforms).toBe(m.uniforms)
    expect(over!.material.blending).toBe(m.blending)
    expect(over!.material.depthWrite).toBe(false)
    // After the veil shell (11), before the late twin.
    expect(over!.renderOrder).toBeGreaterThan(11)
    expect(over!.renderOrder).toBeLessThan(FX_DEPTH_LATE_ORDER)
    // The early twin hides the cloud shell behind the far part only; the late twin keeps the whole curtain's depth.
    expect([early!.name, early!.renderOrder, early!.material.defines.FX_DEPTH_ALPHA, early!.material.defines.SHEET_VEIL_SPLIT]).toEqual([
      'c-depth',
      FX_DEPTH_ORDER,
      FX_DEPTH_SHELL_ALPHA.toFixed(3),
      3,
    ])
    expect([late!.name, late!.renderOrder, late!.material.defines.FX_DEPTH_ALPHA, late!.material.defines.SHEET_VEIL_SPLIT]).toEqual([
      'c-depth-late',
      FX_DEPTH_LATE_ORDER,
      FX_DEPTH_ALPHA.toFixed(3),
      undefined,
    ])
    expect(m.fragmentShader).toMatch(/smoothstep\(0\.0, SHEET_VEIL_BAND, uVeilSide \* \(vUV\.y \* uH - VEIL_LAYER\)\)/)
  })

  // The early twin ended exactly at the veil height; where it met the veil shell within the depth precision it hid
  // the veil in dashes along the curtain (H-100km, T+600). Measured: 3 km short left 1 dash pixel of 29, 10 km none.
  it('stops the early twin short of the veil layer on the far side', () => {
    expect(SHEET_TWIN_MARGIN_M).toBeGreaterThanOrEqual(3_000)
    expect(SHEET_TWIN_MARGIN_M).toBeLessThan(SHEET_VEIL_BAND_M)
    const m = sheetMaterial(shared(), new Vector3(0.5, 0.5, 0.5), 1, 1)
    const [early] = addSheetVeilPasses(new Mesh(new BufferGeometry(), m), m, 'c')
    expect(early!.material.defines.SHEET_TWIN_MARGIN).toBe(SHEET_TWIN_MARGIN_M.toFixed(1))
    expect(m.fragmentShader).toMatch(/if \(uVeilSide \* \(vUV\.y \* uH - VEIL_LAYER\) > -SHEET_TWIN_MARGIN\) discard;/)
  })

  it('tells which side of the veil the camera is on', () => {
    expect(sheetVeilSide(new Vector3(0, 0, 2_000))).toBe(-1)
    expect(sheetVeilSide(new Vector3(0, 0, 5_000_000))).toBe(1)
    // 1000 km out at 10 km height above the tangent plane is far above the curved ground.
    expect(sheetVeilSide(new Vector3(1_000_000, 0, 10_000))).toBe(1)
    expect(sheetVeilSide(new Vector3(100_000, 0, 0))).toBe(-1)
  })
})
