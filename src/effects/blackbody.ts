// Blackbody chromaticity: Planck spectrum integrated against the CIE 1931 2-degree observer
// (analytic fit of Wyman, Sloan and Shirley 2013), converted to linear sRGB.

const H = 6.62607015e-34
const C = 2.99792458e8
const K = 1.380649e-23

function lobe(x: number, mu: number, s1: number, s2: number): number {
  const t = (x - mu) / (x < mu ? s1 : s2)
  return Math.exp(-0.5 * t * t)
}

function planckXyz(tempK: number): [number, number, number] {
  let X = 0
  let Y = 0
  let Z = 0
  for (let nm = 380; nm <= 780; nm += 5) {
    const lambda = nm * 1e-9
    const b = 1 / (Math.pow(lambda, 5) * (Math.exp((H * C) / (lambda * K * tempK)) - 1))
    const xb = 1.056 * lobe(nm, 599.8, 37.9, 31.0) + 0.362 * lobe(nm, 442.0, 16.0, 26.7) - 0.065 * lobe(nm, 501.1, 20.4, 26.2)
    const yb = 0.821 * lobe(nm, 568.8, 46.9, 40.5) + 0.286 * lobe(nm, 530.9, 16.3, 31.1)
    const zb = 1.217 * lobe(nm, 437.0, 11.8, 36.0) + 0.681 * lobe(nm, 459.0, 26.0, 13.8)
    X += b * xb
    Y += b * yb
    Z += b * zb
  }
  return [X, Y, Z]
}

const LUT_MIN_K = 500
const LUT_MAX_K = 40_000
const LUT_SIZE = 256
const lut = new Float32Array(LUT_SIZE * 3)
const lumLut = new Float64Array(LUT_SIZE)
export const SUN_TEMPERATURE_K = 5772

for (let i = 0; i < LUT_SIZE; i++) {
  const t = LUT_MIN_K * Math.pow(LUT_MAX_K / LUT_MIN_K, i / (LUT_SIZE - 1))
  const [X, Y, Z] = planckXyz(t)
  const r = Math.max(0, 3.2406 * X - 1.5372 * Y - 0.4986 * Z)
  const g = Math.max(0, -0.9689 * X + 1.8758 * Y + 0.0415 * Z)
  const b = Math.max(0, 0.0557 * X - 0.204 * Y + 1.057 * Z)
  const m = Math.max(r, g, b) || 1
  lut[i * 3] = r / m
  lut[i * 3 + 1] = g / m
  lut[i * 3 + 2] = b / m
  lumLut[i] = Math.log(Math.max(1e-300, Y))
}
const SUN_Y = planckXyz(SUN_TEMPERATURE_K)[1]

function lutPos(tempK: number): [number, number] {
  const t = Math.min(LUT_MAX_K, Math.max(LUT_MIN_K, tempK))
  const f = (Math.log(t / LUT_MIN_K) / Math.log(LUT_MAX_K / LUT_MIN_K)) * (LUT_SIZE - 1)
  const i = Math.min(LUT_SIZE - 2, Math.floor(f))
  return [i, f - i]
}

/** Linear sRGB colour of a blackbody, normalised so the largest channel is 1. */
export function blackbodyRgb(tempK: number, out: [number, number, number] = [0, 0, 0]): [number, number, number] {
  const [i, w] = lutPos(tempK)
  for (let c = 0; c < 3; c++) out[c] = lut[i * 3 + c]! * (1 - w) + lut[(i + 1) * 3 + c]! * w
  return out
}

/** Photometric luminance of a blackbody relative to one at the solar photosphere temperature. */
export function blackbodyLuminanceRel(tempK: number): number {
  if (tempK < LUT_MIN_K) return 0
  const [i, w] = lutPos(tempK)
  return Math.exp(lumLut[i]! * (1 - w) + lumLut[i + 1]! * w) / SUN_Y
}

/**
 * Sun irradiance at the top of the atmosphere in the globe's radiance units (Takram relative luminance):
 * AtmosphereParameters.DEFAULT solarIrradiance x sunRadianceToRelativeLuminance. Luminance 1.75 = 132 klx.
 */
export const SUN_IRRADIANCE_TOA = [1.912, 1.71, 1.679] as const
/** Luminance of the solar disc in the same units: 1.75 / (pi x 4.675e-3^2 sr). */
export const SUN_DISC_LUMINANCE = 2.55e4
/** Half-float frame buffers overflow at 65504; emission is clamped well below that. */
export const MAX_RADIANCE = 2e4

/** Linear sRGB radiance of an emissivity-1 blackbody surface in the globe's units, clamped to MAX_RADIANCE. */
export function blackbodyRadiance(tempK: number, emissivity = 1, out: [number, number, number] = [0, 0, 0]): [number, number, number] {
  blackbodyRgb(tempK, out)
  const lum = 0.2126 * out[0] + 0.7152 * out[1] + 0.0722 * out[2]
  const L = Math.min(MAX_RADIANCE, SUN_DISC_LUMINANCE * blackbodyLuminanceRel(tempK) * emissivity)
  const k = lum > 0 ? L / lum : 0
  out[0] *= k
  out[1] *= k
  out[2] *= k
  return out
}
