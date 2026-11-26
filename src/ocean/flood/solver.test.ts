import { describe, expect, it } from 'vitest'
import { GRAVITY_M_S2 } from '../constants'
import { FloodSolver, type FloodGridSpec } from './solver'

function cartesian(width: number, height: number, dxM: number, bed: (i: number, j: number) => number, manning = 0): FloodGridSpec {
  const bedM = new Float64Array(width * height)
  const depthM = new Float64Array(width * height)
  for (let j = 0; j < height; j++) {
    for (let i = 0; i < width; i++) {
      const z = bed(i, j)
      bedM[j * width + i] = z
      depthM[j * width + i] = Math.max(0, -z)
    }
  }
  return {
    width,
    height,
    bedM,
    depthM,
    dxM: new Float64Array(height).fill(dxM),
    dyM: dxM,
    faceWidthM: new Float64Array(height + 1).fill(dxM),
    manningN: new Float64Array(width * height).fill(manning),
  }
}

describe('flood solver', () => {
  it('conserves volume to rounding while a hump floods a sloping beach (closed basin, friction on)', () => {
    // 80 x 60 cells of 100 m; sea 20 m deep in the west, beach rising 1:100 to +10 m in the east.
    const spec = cartesian(80, 60, 100, (i) => Math.min(10, -20 + Math.max(0, i - 40) * 1))
    for (let j = 0; j < 60; j++) {
      for (let i = 0; i < 40; i++) {
        const r2 = ((i - 20) ** 2 + (j - 30) ** 2) / 36
        spec.depthM[j * 80 + i]! += 4 * Math.exp(-r2)
      }
    }
    spec.manningN.fill(0.025)
    const s = new FloodSolver(spec)
    const v0 = s.volumeM3()
    let dryBefore = 0
    for (let k = 0; k < spec.bedM.length; k++) if (spec.bedM[k]! >= 0) dryBefore++
    s.advance(3000)
    const v1 = s.volumeM3()
    expect(Math.abs(v1 - v0) / v0).toBeLessThan(1e-12)
    expect(Math.min(...s.h)).toBeGreaterThanOrEqual(0)
    let wetted = 0
    for (let k = 0; k < spec.bedM.length; k++) if (spec.bedM[k]! >= 0 && s.maxDepth[k]! > 0.01) wetted++
    expect(dryBefore).toBeGreaterThan(0)
    expect(wetted).toBeGreaterThan(0)
  })

  it('solitary wave run-up on a 1:19.85 plane beach matches Synolakis (1987) within 15 %', () => {
    // Synolakis 1987, J. Fluid Mech. 185:523-545: R/d = 2.831 sqrt(cot b) (H/d)^(5/4), non-breaking, H/d = 0.019.
    const d = 10
    const hOverD = 0.019
    const cot = 19.85
    const dx = 0.5
    const x0 = d * cot
    const gamma = Math.sqrt((3 * hOverD) / (4 * d * d))
    const x1 = x0 + Math.acosh(Math.sqrt(20)) / gamma
    const xMax = x1 + 250
    const xMin = -40
    const width = Math.round((xMax - xMin) / dx)
    // i = 0 is offshore; xs = distance seaward of the still-water shoreline at the cell centre.
    const xs = (i: number) => xMax - (i + 0.5) * dx
    const spec = cartesian(width, 1, dx, (i) => -Math.min(d, xs(i) / cot))
    const eta = (x: number) => hOverD * d / Math.cosh(gamma * (x - x1)) ** 2
    for (let i = 0; i < width; i++) if (xs(i) > x0) spec.depthM[i] = d + eta(xs(i))
    spec.maxDepthM = d * (1 + hOverD)
    const s = new FloodSolver(spec)
    // Shoreward velocity u = sqrt(g/d) eta (Synolakis 1987, eq. 2.9) at the faces.
    const m = new Float64Array(width + 1)
    for (let f = 1; f < width; f++) {
      const x = xMax - f * dx
      if (x > x0) m[f] = Math.sqrt(GRAVITY_M_S2 / d) * eta(x) * (d + eta(x))
    }
    s.setFluxX(m)
    const tEnd = 100 * Math.sqrt(d / GRAVITY_M_S2)
    let runup = -Infinity
    while (s.timeS < tEnd) {
      s.advance(10)
      for (let i = width - 1; i >= 0; i--) {
        if (s.h[i]! > 1e-3) {
          runup = Math.max(runup, spec.bedM[i]!)
          break
        }
      }
    }
    console.info(`run-up ${runup.toFixed(4)} m`)
    const analytic = 2.831 * Math.sqrt(cot) * hOverD ** 1.25 * d
    expect(Math.abs(runup - analytic) / analytic).toBeLessThan(0.15)
  })
})
