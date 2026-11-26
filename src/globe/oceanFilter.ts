import type { FloodOverlay } from '../contracts'

/**
 * Masked cubic B-spline reconstruction of solver grids for the tile shader; the TypeScript functions are the
 * reference for the GLSL in `oceanFilterGlsl` (keep both in step). The B-spline is C2, so slopes taken from it
 * have no facets at cell edges, and masked cells (land in the wave grid, dry land in a flood box) drop out of the
 * weighted sum instead of pulling the surface towards their content.
 */

/** Uniform cubic B-spline weights of the four taps i0 - 1 .. i0 + 2 for the fraction t in [0, 1). */
export function bsplineWeights(t: number): [number, number, number, number] {
  const s = 1 - t
  const t2 = t * t
  const t3 = t2 * t
  return [(s * s * s) / 6, (3 * t3 - 6 * t2 + 4) / 6, (-3 * t3 + 3 * t2 + 3 * t + 1) / 6, t3 / 6]
}

/** d/dt of bsplineWeights. */
export function bsplineDerivs(t: number): [number, number, number, number] {
  const s = 1 - t
  return [-0.5 * s * s, 1.5 * t * t - 2 * t, -1.5 * t * t + t + 0.5, 0.5 * t * t]
}

export interface MaskedSample {
  /** Weighted mean over unmasked taps; 0 when coverage is 0. */
  value: number
  /** Gradient of value per texel along +x (columns) and +y (rows). */
  dx: number
  dy: number
  /** Sum of the weights of unmasked taps, 0..1. */
  coverage: number
}

/**
 * Sample at texel coordinates (x, y) (texel (i, j) spans [i, i + 1)); mask > 0.5 marks valid cells. Columns wrap
 * when periodic, rows and non-periodic columns clamp.
 */
export function maskedBspline(values: ArrayLike<number>, mask: ArrayLike<number>, width: number, height: number, x: number, y: number, periodic: boolean): MaskedSample {
  const px = x - 0.5
  const py = y - 0.5
  const ix = Math.floor(px)
  const iy = Math.floor(py)
  const wx = bsplineWeights(px - ix)
  const wy = bsplineWeights(py - iy)
  const dwx = bsplineDerivs(px - ix)
  const dwy = bsplineDerivs(py - iy)
  let sw = 0
  let swx = 0
  let swy = 0
  let sv = 0
  let svx = 0
  let svy = 0
  for (let b = 0; b < 4; b++) {
    const j = Math.min(height - 1, Math.max(0, iy - 1 + b))
    for (let a = 0; a < 4; a++) {
      let i = ix - 1 + a
      i = periodic ? ((i % width) + width) % width : Math.min(width - 1, Math.max(0, i))
      const k = j * width + i
      if (!(mask[k]! > 0.5)) continue
      const v = values[k]!
      const w = wx[a]! * wy[b]!
      const gx = dwx[a]! * wy[b]!
      const gy = wx[a]! * dwy[b]!
      sw += w
      swx += gx
      swy += gy
      sv += w * v
      svx += gx * v
      svy += gy * v
    }
  }
  if (sw <= 0) return { value: 0, dx: 0, dy: 0, coverage: 0 }
  const value = sv / sw
  return { value, dx: (svx - value * swx) / sw, dy: (svy - value * swy) / sw, coverage: sw }
}

/** Pixel footprint over wave cell size above which the tilt pattern would alias into the pixel grid. */
export const TILT_FADE_START = 1
export const TILT_FADE_END = 3

/** Fade of the wave tilt for the ratio pixel footprint / wave cell size. */
export function tiltFootprintFade(ratio: number): number {
  const t = Math.min(1, Math.max(0, (ratio - TILT_FADE_START) / (TILT_FADE_END - TILT_FADE_START)))
  return 1 - t * t * (3 - 2 * t)
}

/**
 * GLSL of maskedBspline over a sub-rectangle [lo, hi] of a texture. Returns (value, d/dx, d/dy, coverage); the
 * value is dot(texel, sel), the mask dot(texel, maskSel) > 0.5.
 */
export const oceanFilterGlsl = /* glsl */ `
vec4 bsW(float t) {
  float s = 1.0 - t;
  float t2 = t * t;
  float t3 = t2 * t;
  return vec4(s * s * s, 3.0 * t3 - 6.0 * t2 + 4.0, -3.0 * t3 + 3.0 * t2 + 3.0 * t + 1.0, t3) / 6.0;
}
vec4 bsD(float t) {
  float s = 1.0 - t;
  return vec4(-0.5 * s * s, 1.5 * t * t - 2.0 * t, -1.5 * t * t + t + 0.5, 0.5 * t * t);
}
vec4 maskedBspline(sampler2D tex, vec2 xy, ivec2 lo, ivec2 hi, bool periodic, vec4 sel, vec4 maskSel) {
  vec2 p = xy - 0.5;
  vec2 fl = floor(p);
  vec2 f = p - fl;
  ivec2 i0 = ivec2(fl) - 1;
  vec4 wx = bsW(f.x);
  vec4 wy = bsW(f.y);
  vec4 dx = bsD(f.x);
  vec4 dy = bsD(f.y);
  int span = hi.x - lo.x + 1;
  float sw = 0.0, swx = 0.0, swy = 0.0, sv = 0.0, svx = 0.0, svy = 0.0;
  for (int b = 0; b < 4; ++b) {
    int j = clamp(i0.y + b, lo.y, hi.y);
    for (int a = 0; a < 4; ++a) {
      int i = i0.x + a;
      if (periodic) i = i < lo.x ? i + span : (i > hi.x ? i - span : i);
      i = clamp(i, lo.x, hi.x);
      vec4 t = texelFetch(tex, ivec2(i, j), 0);
      float m = step(0.5, dot(t, maskSel));
      float v = dot(t, sel);
      float w = wx[a] * wy[b] * m;
      float gx = dx[a] * wy[b] * m;
      float gy = wx[a] * dy[b] * m;
      sw += w;
      swx += gx;
      swy += gy;
      sv += w * v;
      svx += gx * v;
      svy += gy * v;
    }
  }
  if (sw <= 1e-6) return vec4(0.0);
  float value = sv / sw;
  return vec4(value, (svx - value * swx) / sw, (svy - value * swy) / sw, sw);
}

float tiltFootprintFade(float ratio) {
  return 1.0 - smoothstep(${TILT_FADE_START.toFixed(1)}, ${TILT_FADE_END.toFixed(1)}, ratio);
}
`

export const MAX_FLOOD_OVERLAYS = 12
/** Cells shallower than this count as dry (matches the flood job's 0.1 m land threshold). */
export const FLOOD_MIN_M = 0.1
const FLOOD_SLOT = 256
const FLOOD_ATLAS_COLS = 4

/** FloodOverlay plus the max water surface elevation per cell (m above sea level, same layout as depth). */
export type FloodSurfaceOverlay = FloodOverlay & { surfaceM?: Float32Array }

/**
 * Packs flood grids into slots of an RG float atlas (row 0 = north at the slot's first texel row): r = max water
 * surface elevation (or the depth when the box has no surface data), g = 1 on cells with water. `surface[k]` tells
 * which of the two r holds.
 */
export function packFloodAtlas(overlays: readonly FloodSurfaceOverlay[]): { data: Float32Array; width: number; height: number; slots: [number, number, number, number][]; surface: boolean[] } {
  if (overlays.length > MAX_FLOOD_OVERLAYS) throw new RangeError(`at most ${MAX_FLOOD_OVERLAYS} flood overlays`)
  const width = FLOOD_SLOT * FLOOD_ATLAS_COLS
  const height = FLOOD_SLOT * Math.max(1, Math.ceil(overlays.length / FLOOD_ATLAS_COLS))
  const data = new Float32Array(width * height * 2)
  const surface: boolean[] = []
  const slots = overlays.map(({ depth: g, surfaceM }, k): [number, number, number, number] => {
    if (g.width > FLOOD_SLOT || g.height > FLOOD_SLOT || g.data.length !== g.width * g.height) throw new RangeError('flood overlay grid must be at most 256 x 256')
    if (surfaceM && surfaceM.length !== g.data.length) throw new RangeError('flood surface must match the depth grid')
    surface.push(!!surfaceM)
    const x0 = (k % FLOOD_ATLAS_COLS) * FLOOD_SLOT
    const y0 = Math.floor(k / FLOOD_ATLAS_COLS) * FLOOD_SLOT
    for (let j = 0; j < g.height; j++) {
      for (let i = 0; i < g.width; i++) {
        const c = j * g.width + i
        const d = g.data[c]!
        if (!(d >= FLOOD_MIN_M)) continue
        const o = 2 * ((y0 + j) * width + x0 + i)
        data[o] = surfaceM ? surfaceM[c]! : d
        data[o + 1] = 1
      }
    }
    return [x0, y0, g.width, g.height]
  })
  return { data, width, height, slots, surface }
}
