import {
  ShaderMaterial,
  Uniform,
  Vector2,
  Vector3,
  Vector4,
  type Data3DTexture,
  type Texture,
} from 'three'
import {
  AtmosphereParameters,
  IRRADIANCE_TEXTURE_HEIGHT,
  IRRADIANCE_TEXTURE_WIDTH,
  METER_TO_LENGTH_UNIT,
  SCATTERING_TEXTURE_MU_S_SIZE,
  SCATTERING_TEXTURE_MU_SIZE,
  SCATTERING_TEXTURE_NU_SIZE,
  SCATTERING_TEXTURE_R_SIZE,
  TRANSMITTANCE_TEXTURE_HEIGHT,
  TRANSMITTANCE_TEXTURE_WIDTH,
} from '@takram/three-atmosphere'
import { common, definitions, runtime } from '@takram/three-atmosphere/shaders/bruneton'
import { resolveIncludes } from '@takram/three-geospatial'
import type { FloodOverlay } from '../contracts'
import { MAX_SCARS, RIM_FALLOFF_LIMIT } from './scar'

/** Uniform objects shared by every tile material (one instance, referenced by all). */
export function createSharedTileUniforms(atmosphere = AtmosphereParameters.DEFAULT) {
  return {
    sunDirection: new Uniform(new Vector3(1, 0, 0)),
    altitudeCorrection: new Uniform(new Vector3()),
    uBlendRange: new Uniform(new Vector2(7e5, 2e6)),
    uNightIntensity: new Uniform(0.06),
    uNightAmbient: new Uniform(0.003),
    ATMOSPHERE: atmosphere.toUniform(),
    SUN_SPECTRAL_RADIANCE_TO_LUMINANCE: new Uniform(atmosphere.sunRadianceToRelativeLuminance),
    SKY_SPECTRAL_RADIANCE_TO_LUMINANCE: new Uniform(atmosphere.skyRadianceToRelativeLuminance),
    transmittance_texture: new Uniform<Texture | null>(null),
    irradiance_texture: new Uniform<Texture | null>(null),
    scattering_texture: new Uniform<Data3DTexture | null>(null),
    single_mie_scattering_texture: new Uniform<Data3DTexture | null>(null),
    higher_order_scattering_texture: new Uniform<Data3DTexture | null>(null),
    // Ocean overlay (solver packing: eta in r, max eta in g): mode 0 off, 1 eta, 2 max; bounds in degrees.
    uOceanMode: new Uniform(0),
    uOceanEta: new Uniform<Texture | null>(null),
    uOceanMax: new Uniform<Texture | null>(null),
    uOceanBounds: new Uniform(new Vector4()),
    // Flood overlay: byte atlas of log depth (0 = dry), per box bounds in degrees and slot in atlas texels.
    uFloodCount: new Uniform(0),
    uFloodAtlas: new Uniform<Texture | null>(null),
    uFloodBounds: new Uniform(Array.from({ length: MAX_FLOOD_OVERLAYS }, () => new Vector4())),
    uFloodSlot: new Uniform(Array.from({ length: MAX_FLOOD_OVERLAYS }, () => new Vector4())),
  }
}

export const MAX_FLOOD_OVERLAYS = 12
/** Atlas byte b > 0 encodes depth FLOOD_MIN_M * (FLOOD_MAX_M / FLOOD_MIN_M) ^ ((b - 1) / 254). */
export const FLOOD_MIN_M = 0.1
export const FLOOD_MAX_M = 20
const FLOOD_SLOT = 256
const FLOOD_ATLAS_COLS = 4

/** Packs flood grids into slots of a byte atlas (row 0 = north at the slot's first texel row). */
export function packFloodAtlas(overlays: readonly FloodOverlay[]): { data: Uint8Array; width: number; height: number; slots: [number, number, number, number][] } {
  if (overlays.length > MAX_FLOOD_OVERLAYS) throw new RangeError(`at most ${MAX_FLOOD_OVERLAYS} flood overlays`)
  const width = FLOOD_SLOT * FLOOD_ATLAS_COLS
  const height = FLOOD_SLOT * Math.max(1, Math.ceil(overlays.length / FLOOD_ATLAS_COLS))
  const data = new Uint8Array(width * height)
  const scale = 254 / Math.log(FLOOD_MAX_M / FLOOD_MIN_M)
  const slots = overlays.map(({ depth: g }, k): [number, number, number, number] => {
    if (g.width > FLOOD_SLOT || g.height > FLOOD_SLOT || g.data.length !== g.width * g.height) throw new RangeError('flood overlay grid must be at most 256 x 256')
    const x0 = (k % FLOOD_ATLAS_COLS) * FLOOD_SLOT
    const y0 = Math.floor(k / FLOOD_ATLAS_COLS) * FLOOD_SLOT
    for (let j = 0; j < g.height; j++) {
      for (let i = 0; i < g.width; i++) {
        const d = g.data[j * g.width + i]!
        if (d >= FLOOD_MIN_M) data[(y0 + j) * width + x0 + i] = 1 + Math.round(Math.min(254, Math.log(d / FLOOD_MIN_M) * scale))
      }
    }
    return [x0, y0, g.width, g.height]
  })
  return { data, width, height, slots }
}

/** Bruneton atmosphere uniforms and functions for fragment shaders that use the shared uniforms. */
export const brunetonHeader = /* glsl */ `
precision highp sampler3D;
#include "bruneton/definitions"
uniform AtmosphereParameters ATMOSPHERE;
uniform vec3 SUN_SPECTRAL_RADIANCE_TO_LUMINANCE;
uniform vec3 SKY_SPECTRAL_RADIANCE_TO_LUMINANCE;
uniform sampler2D transmittance_texture;
uniform sampler3D scattering_texture;
uniform sampler2D irradiance_texture;
uniform sampler3D single_mie_scattering_texture;
uniform sampler3D higher_order_scattering_texture;
#include "bruneton/common"
#include "bruneton/runtime"
`

export function resolveBruneton(source: string): string {
  return resolveIncludes(source, { bruneton: { common, definitions, runtime } })
}

export function brunetonDefines(): Record<string, string> {
  return {
    TRANSMITTANCE_TEXTURE_WIDTH: TRANSMITTANCE_TEXTURE_WIDTH.toFixed(0),
    TRANSMITTANCE_TEXTURE_HEIGHT: TRANSMITTANCE_TEXTURE_HEIGHT.toFixed(0),
    SCATTERING_TEXTURE_R_SIZE: SCATTERING_TEXTURE_R_SIZE.toFixed(0),
    SCATTERING_TEXTURE_MU_SIZE: SCATTERING_TEXTURE_MU_SIZE.toFixed(0),
    SCATTERING_TEXTURE_MU_S_SIZE: SCATTERING_TEXTURE_MU_S_SIZE.toFixed(0),
    SCATTERING_TEXTURE_NU_SIZE: SCATTERING_TEXTURE_NU_SIZE.toFixed(0),
    IRRADIANCE_TEXTURE_WIDTH: IRRADIANCE_TEXTURE_WIDTH.toFixed(0),
    IRRADIANCE_TEXTURE_HEIGHT: IRRADIANCE_TEXTURE_HEIGHT.toFixed(0),
    METER_TO_LENGTH_UNIT: METER_TO_LENGTH_UNIT.toFixed(7),
    COMBINED_SCATTERING_TEXTURES: '1',
  }
}
export type SharedTileUniforms = ReturnType<typeof createSharedTileUniforms>

function perTileUniforms() {
  return {
    uTileCenter: new Uniform(new Vector3()),
    uBounds: new Uniform(new Vector4()),
    uMorph: new Uniform(1),
    uEox: new Uniform<Texture | null>(null),
    uEoxST: new Uniform(new Vector4(1, 1, 0, 0)),
    uEoxParent: new Uniform<Texture | null>(null),
    uEoxParentST: new Uniform(new Vector4(1, 1, 0, 0)),
    uBm: new Uniform<Texture | null>(null),
    uBmST: new Uniform(new Vector4(1, 1, 0, 0)),
    uHasBm: new Uniform(0),
    uNight: new Uniform<Texture | null>(null),
    uNightST: new Uniform(new Vector4(1, 1, 0, 0)),
    uHasNight: new Uniform(0),
    uScarCount: new Uniform(0),
    uScarPos: new Uniform(Array.from({ length: MAX_SCARS }, () => new Vector3())),
    uScarUp: new Uniform(Array.from({ length: MAX_SCARS }, () => new Vector3(0, 0, 1))),
    uScarShape: new Uniform(Array.from({ length: MAX_SCARS }, () => new Vector4())),
    uScarTint: new Uniform(Array.from({ length: MAX_SCARS }, () => new Vector4())),
  }
}
export type TileUniforms = SharedTileUniforms & ReturnType<typeof perTileUniforms>

const scarGlsl = /* glsl */ `
uniform int uScarCount;
uniform vec3 uScarPos[MAX_SCARS];
uniform vec3 uScarUp[MAX_SCARS];
uniform vec4 uScarShape[MAX_SCARS]; // craterRadius, depth, rimHeight, unused
uniform vec4 uScarTint[MAX_SCARS]; // scorchRadius, ejectaRadius, seed, unused

// Same profile as scarProfile() in scar.ts; returns height and slope dh/dr.
vec2 scarProfile(float r, vec4 s) {
  float R = s.x;
  if (R <= 0.0) return vec2(0.0);
  float q = r / R;
  if (q <= 1.0) {
    return vec2(-s.y + (s.y + s.z) * q * q, (s.y + s.z) * 2.0 * q / R);
  }
  if (q >= RIM_LIMIT) return vec2(0.0);
  float t = (q - 1.0) / (RIM_LIMIT - 1.0);
  float taper = 1.0 - t * t * (3.0 - 2.0 * t);
  float dTaper = -6.0 * t * (1.0 - t) / (RIM_LIMIT - 1.0);
  float q3 = 1.0 / (q * q * q);
  float h = s.z * q3 * taper;
  float dh = s.z * (-3.0 * q3 / q * taper + q3 * dTaper) / R;
  return vec2(h, dh);
}
`

const vertexShader = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
attribute float terrainHeight;
attribute vec3 morphDelta;
uniform float uMorph;
${scarGlsl}
varying vec2 vUv;
varying vec3 vLocal;
varying vec3 vNormalW;
varying float vHeight;
varying vec3 vViewPos;

void main() {
  vec3 p = position + morphDelta * (1.0 - uMorph);
  vec3 n = normal;
  for (int i = 0; i < MAX_SCARS; ++i) {
    if (i >= uScarCount) break;
    vec3 up = uScarUp[i];
    vec3 d = p - uScarPos[i];
    vec3 hd = d - up * dot(d, up);
    float r = length(hd);
    vec2 hp = scarProfile(r, uScarShape[i]);
    p += up * hp.x;
    if (r > 1e-3) n = normalize(n - (hd / r) * hp.y);
  }
  vUv = uv;
  vLocal = p;
  vNormalW = n;
  vHeight = terrainHeight;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  vViewPos = mv.xyz;
  gl_Position = projectionMatrix * mv;
  #include <logdepthbuf_vertex>
}
`

const oceanGlsl = /* glsl */ `
uniform int uOceanMode;
uniform sampler2D uOceanEta;
uniform sampler2D uOceanMax;
uniform vec4 uOceanBounds;

// Bilinear over texel centres with texelFetch; solver float textures use NearestFilter.
float oceanSample(sampler2D tex, int channel, vec2 uv) {
  ivec2 size = textureSize(tex, 0);
  vec2 p = uv * vec2(size) - 0.5;
  ivec2 i0 = ivec2(floor(p));
  vec2 f = p - vec2(i0);
  ivec2 hi = size - 1;
  ivec2 a = clamp(i0, ivec2(0), hi);
  ivec2 b = clamp(i0 + 1, ivec2(0), hi);
  vec4 t00 = texelFetch(tex, a, 0);
  vec4 t10 = texelFetch(tex, ivec2(b.x, a.y), 0);
  vec4 t01 = texelFetch(tex, ivec2(a.x, b.y), 0);
  vec4 t11 = texelFetch(tex, b, 0);
  float v00 = channel == 1 ? t00.g : t00.r;
  float v10 = channel == 1 ? t10.g : t10.r;
  float v01 = channel == 1 ? t01.g : t01.r;
  float v11 = channel == 1 ? t11.g : t11.r;
  return mix(mix(v00, v10, f.x), mix(v01, v11, f.x), f.y);
}

// Overlay uv (row 0 = north) or a negative value outside the bounds.
vec2 oceanUv(float latDeg, float lonDeg) {
  float span = uOceanBounds.z - uOceanBounds.x;
  float u = mod(lonDeg - uOceanBounds.x, 360.0) / span;
  float v = (uOceanBounds.w - latDeg) / (uOceanBounds.w - uOceanBounds.y);
  return (u > 1.0 || v < 0.0 || v > 1.0) ? vec2(-1.0) : vec2(u, v);
}

uniform int uFloodCount;
uniform sampler2D uFloodAtlas;
uniform vec4 uFloodBounds[MAX_FLOODS];
uniform vec4 uFloodSlot[MAX_FLOODS];

// Encoded flood byte (0..1, 0 = dry) at a point; max over overlapping boxes. Slots are clamped to avoid atlas bleed.
float floodAt(float latDeg, float lonDeg) {
  float v = 0.0;
  vec2 size = vec2(textureSize(uFloodAtlas, 0));
  for (int i = 0; i < MAX_FLOODS; ++i) {
    if (i >= uFloodCount) break;
    vec4 b = uFloodBounds[i];
    vec2 uv = vec2((lonDeg - b.x) / (b.z - b.x), (b.w - latDeg) / (b.w - b.y));
    if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) continue;
    vec4 s = uFloodSlot[i];
    vec2 px = clamp(s.xy + uv * s.zw, s.xy + 0.5, s.xy + s.zw - 0.5);
    v = max(v, texture(uFloodAtlas, px / size).r);
  }
  return v;
}

vec3 oceanMaxRamp(float t) {
  vec3 c = mix(vec3(0.10, 0.17, 0.30), vec3(0.38, 0.52, 0.70), smoothstep(0.0, 0.6, t));
  return mix(c, vec3(0.95, 0.97, 1.0), smoothstep(0.6, 1.0, t));
}
`

const fragmentShader = resolveBruneton(
  /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
${brunetonHeader}
${oceanGlsl}

uniform vec3 sunDirection;
uniform vec3 altitudeCorrection;
uniform vec2 uBlendRange;
uniform float uNightIntensity;
uniform float uNightAmbient;
uniform vec3 uTileCenter;
uniform vec4 uBounds;
uniform float uMorph;
uniform sampler2D uEox;
uniform vec4 uEoxST;
uniform sampler2D uEoxParent;
uniform vec4 uEoxParentST;
uniform sampler2D uBm;
uniform vec4 uBmST;
uniform float uHasBm;
uniform sampler2D uNight;
uniform vec4 uNightST;
uniform float uHasNight;
${scarGlsl}

varying vec2 vUv;
varying vec3 vLocal;
varying vec3 vNormalW;
varying float vHeight;
varying vec3 vViewPos;

vec3 srgbToLinear(vec3 c) {
  return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c));
}

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float valueNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash12(i), hash12(i + vec2(1, 0)), f.x), mix(hash12(i + vec2(0, 1)), hash12(i + vec2(1, 1)), f.x), f.y);
}

float fbm(vec2 p) {
  return 0.5 * valueNoise(p) + 0.3 * valueNoise(p * 2.13) + 0.2 * valueNoise(p * 4.37);
}

void main() {
  #include <logdepthbuf_fragment>

  vec3 eox = texture(uEox, vUv * uEoxST.xy + uEoxST.zw).rgb;
  if (uMorph < 1.0) {
    eox = mix(texture(uEoxParent, vUv * uEoxParentST.xy + uEoxParentST.zw).rgb, eox, uMorph);
  }
  float dist = length(vViewPos);
  float lat = uBounds.w - vUv.y * (uBounds.w - uBounds.y);
  float mercatorFade = 1.0 - smoothstep(1.4591, 1.4835, abs(lat));
  float bmWeight = uHasBm * mercatorFade * smoothstep(uBlendRange.x, uBlendRange.y, dist);
  vec3 bm = texture(uBm, vUv * uBmST.xy + uBmST.zw).rgb;
  vec3 srgb = mix(eox, bm, bmWeight);
  vec3 albedo = srgbToLinear(srgb);

  vec3 posW = uTileCenter + vLocal;
  vec3 up = normalize(posW);

  // Scars: darkened crater floor, scorched disc and a light ejecta blanket.
  for (int i = 0; i < MAX_SCARS; ++i) {
    if (i >= uScarCount) break;
    vec3 sUp = uScarUp[i];
    vec3 d = vLocal - uScarPos[i];
    vec3 hd = d - sUp * dot(d, sUp);
    float r = length(hd);
    vec4 shape = uScarShape[i];
    vec4 tint = uScarTint[i];
    float R = max(shape.x, 1.0);
    vec3 t1 = normalize(abs(sUp.z) < 0.9 ? cross(sUp, vec3(0, 0, 1)) : cross(sUp, vec3(1, 0, 0)));
    vec3 t2 = cross(sUp, t1);
    vec2 pl = vec2(dot(hd, t1), dot(hd, t2));
    float n = fbm(pl / R * 2.5 + tint.z);
    if (tint.y > R) {
      float ej = (1.0 - smoothstep(R, tint.y * (0.8 + 0.4 * n), r)) * smoothstep(R * 0.85, R * 1.05, r);
      float rays = 0.6 + 0.4 * valueNoise(vec2(atan(pl.y, pl.x) * 9.0 + tint.z, 0.0));
      albedo = mix(albedo, vec3(0.30, 0.27, 0.24), ej * rays * 0.8);
    }
    if (tint.x > 0.0) {
      float sc = 1.0 - smoothstep(tint.x * 0.6, tint.x * (0.95 + 0.2 * n), r);
      albedo *= mix(1.0, 0.16 + 0.1 * n, sc);
    }
    float bowl = 1.0 - smoothstep(R * 0.9, R, r);
    albedo = mix(albedo, vec3(0.08, 0.075, 0.07) * (0.8 + 0.4 * n), bowl * 0.85);
  }

  // Water from elevation (<= 0 m) refined by the imagery colour (dark and bluish).
  float hWater = 1.0 - smoothstep(-2.0, 6.0, vHeight);
  float dark = 1.0 - smoothstep(0.3, 0.5, dot(srgb, vec3(0.3, 0.5, 0.2)));
  float bluish = smoothstep(-0.03, 0.06, srgb.b - max(srgb.r, srgb.g * 0.85));
  float water = hWater * clamp(dark * (0.45 + bluish), 0.0, 1.0);

  // Tsunami overlay, only where the terrain is at or below sea level.
  vec3 oceanTilt = vec3(0.0);
  vec3 oceanNight = vec3(0.0);
  if (uOceanMode > 0 && hWater > 0.0) {
    float lon = uBounds.x + vUv.x * (uBounds.z - uBounds.x);
    vec2 ouv = oceanUv(degrees(lat), degrees(lon));
    if (ouv.x >= 0.0) {
      if (uOceanMode == 1) {
        vec2 texel = 1.0 / vec2(textureSize(uOceanEta, 0));
        float eta = oceanSample(uOceanEta, 0, ouv);
        float eE = oceanSample(uOceanEta, 0, ouv + vec2(texel.x, 0.0));
        float eW = oceanSample(uOceanEta, 0, ouv - vec2(texel.x, 0.0));
        float eN = oceanSample(uOceanEta, 0, ouv - vec2(0.0, texel.y));
        float eS = oceanSample(uOceanEta, 0, ouv + vec2(0.0, texel.y));
        float ex = eE - eW;
        float ey = eN - eS;
        float amp = max(max(abs(eta), max(abs(eE), abs(eW))), max(abs(eN), abs(eS)));
        float dxM = 2.0 * texel.x * radians(uOceanBounds.z - uOceanBounds.x) * 6.371e6 * max(cos(lat), 0.05);
        float dyM = 2.0 * texel.y * radians(uOceanBounds.w - uOceanBounds.y) * 6.371e6;
        vec2 slope = vec2(ex / dxM, ey / dyM);
        vec3 east = normalize(vec3(-up.y, up.x, 0.0) + vec3(1e-9, 0.0, 0.0));
        vec3 north = cross(up, east);
        // Real tsunami slopes are ~1e-5; exaggerated so the wave reads in the glint and shading.
        oceanTilt = -(east * slope.x + north * slope.y) * 3000.0;
        float tl = length(oceanTilt);
        if (tl > 0.6) oceanTilt *= 0.6 / tl;
        // Centimetre solver noise would read as ripples after the exaggeration; only real wave crests tilt.
        oceanTilt *= hWater * smoothstep(0.03, 0.25, amp);
        float tint = smoothstep(0.05, 1.5, abs(eta)) * hWater * 0.5;
        albedo = mix(albedo, eta > 0.0 ? vec3(0.06, 0.10, 0.16) : vec3(0.004, 0.008, 0.016), tint);
        float foam = smoothstep(3e-4, 2e-3, length(slope)) * smoothstep(0.2, 1.0, eta) * hWater;
        albedo = mix(albedo, vec3(0.7), foam * 0.8);
        water *= 1.0 - foam;
      } else {
        float m = oceanSample(uOceanMax, 1, ouv);
        // Log ramp from 0.01 m to 30 m.
        float t = clamp((log(max(m, 1e-4)) / log(10.0) + 2.0) / 3.4771, 0.0, 1.0);
        float a = 0.6 * smoothstep(0.008, 0.012, m) * hWater;
        vec3 ramp = srgbToLinear(oceanMaxRamp(t));
        albedo = mix(albedo, ramp, a);
        water *= 1.0 - a;
        oceanNight = ramp * a;
      }
    }
  }

  // Flood overlay: muted blue, darker with depth; matte (no glint), dim at night.
  if (uFloodCount > 0) {
    float fv = floodAt(degrees(lat), degrees(uBounds.x + vUv.x * (uBounds.z - uBounds.x)));
    float fa = smoothstep(0.5 / 255.0, 2.0 / 255.0, fv);
    if (fa > 0.0) {
      float ft = clamp((fv * 255.0 - 1.0) / 254.0, 0.0, 1.0);
      vec3 fc = srgbToLinear(mix(vec3(0.32, 0.48, 0.70), vec3(0.10, 0.20, 0.38), ft));
      float fAlpha = fa * mix(0.75, 0.9, ft);
      albedo = mix(albedo, fc, fAlpha);
      oceanNight += fc * fAlpha;
    }
  }

  vec3 N = normalize(mix(normalize(vNormalW), up, water) + oceanTilt);
  vec3 V = normalize(transpose(mat3(viewMatrix)) * (-vViewPos));
  vec3 posKm = posW * METER_TO_LENGTH_UNIT + altitudeCorrection * METER_TO_LENGTH_UNIT;
  vec3 skyIrradiance;
  vec3 sunIrradiance = GetSunAndSkyIrradiance(posKm, N, sunDirection, skyIrradiance);

  float NoV = max(dot(N, V), 1e-3);
  float fresnelV = 0.02 + 0.98 * pow(1.0 - NoV, 5.0);
  vec3 diffuseAlbedo = albedo * (1.0 - water * fresnelV);
  vec3 radiance = diffuseAlbedo * RECIPROCAL_PI * (sunIrradiance + skyIrradiance);

  if (water > 0.0) {
    // GGX glint; unresolved waves widen the lobe with the pixel footprint.
    float rough = mix(0.07, 0.28, smoothstep(2e4, 4e6, dist));
    float a2 = rough * rough * rough * rough;
    vec3 L = sunDirection;
    vec3 H = normalize(L + V);
    float NoL = max(dot(N, L), 1e-3);
    float NoH = max(dot(N, H), 0.0);
    float VoH = max(dot(V, H), 0.0);
    float dd = NoH * NoH * (a2 - 1.0) + 1.0;
    float D = a2 / (PI * dd * dd);
    float k = rough * rough * 0.5;
    float G = (NoL / (NoL * (1.0 - k) + k)) * (NoV / (NoV * (1.0 - k) + k));
    float F = 0.02 + 0.98 * pow(1.0 - VoH, 5.0);
    vec3 spec = sunIrradiance * (D * G * F / (4.0 * NoL * NoV));
    vec3 skyReflection = skyIrradiance * RECIPROCAL_PI * fresnelV;
    radiance += water * (spec + skyReflection);
  }

  // City lights on the night side (Black Marble: warm bright pixels over a blue moonlit base).
  float sunUp = dot(up, sunDirection);
  float night = smoothstep(0.06, -0.14, sunUp);
  if (night > 0.0) {
    vec3 nl = texture(uNight, vUv * uNightST.xy + uNightST.zw).rgb;
    float lightMask = clamp((nl.r - nl.b * 0.85) * 3.5, 0.0, 1.0) * smoothstep(0.08, 0.45, nl.r);
    vec3 lights = srgbToLinear(nl) * lightMask * uHasNight * mercatorFade;
    radiance += night * (lights * uNightIntensity * (1.0 - water) + albedo * uNightAmbient + oceanNight * 0.01);
  }

  gl_FragColor = vec4(radiance, 1.0);
}
`,
)

export function createTileMaterial(shared: SharedTileUniforms): ShaderMaterial & { uniforms: TileUniforms } {
  const material = new ShaderMaterial({
    name: 'GlobeTileMaterial',
    vertexShader,
    fragmentShader,
    uniforms: { ...shared, ...perTileUniforms() },
    defines: {
      ...brunetonDefines(),
      MAX_SCARS: String(MAX_SCARS),
      MAX_FLOODS: String(MAX_FLOOD_OVERLAYS),
      RIM_LIMIT: RIM_FALLOFF_LIMIT.toFixed(1),
    },
    toneMapped: false,
  })
  return material as ShaderMaterial & { uniforms: TileUniforms }
}
