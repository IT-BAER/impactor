import {
  ShaderMaterial,
  Uniform,
  Vector2,
  Vector3,
  Vector4,
  type CubeTexture,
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
import { CIRRUS_TAU_SCALE, LOW_TAU_SCALE } from './cloudBake'
import { MAX_FLOOD_OVERLAYS, oceanFilterGlsl } from './oceanFilter'
import { MAX_SCARS, RIM_FALLOFF_LIMIT } from './scar'
import { TILE_GRID_VERTS } from './tileGeometry'

/** Uniform objects shared by every tile material (one instance, referenced by all). */
export function createSharedTileUniforms(atmosphere = AtmosphereParameters.DEFAULT) {
  return {
    sunDirection: new Uniform(new Vector3(1, 0, 0)),
    altitudeCorrection: new Uniform(new Vector3()),
    uBlendRange: new Uniform(new Vector2(7e5, 2e6)),
    uNightIntensity: new Uniform(0.06),
    // Equal to NIGHT_AMBIENT in effects/materials.ts: dust and ground share the night light.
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
    // Flood overlay: RG float atlas (r = max water surface m or depth, g = wet), per box bounds in degrees, slot in
    // atlas texels, and 1 where r is the water surface (else the depth).
    uFloodCount: new Uniform(0),
    uFloodAtlas: new Uniform<Texture | null>(null),
    uFloodBounds: new Uniform(Array.from({ length: MAX_FLOOD_OVERLAYS }, () => new Vector4())),
    uFloodSlot: new Uniform(Array.from({ length: MAX_FLOOD_OVERLAYS }, () => new Vector4())),
    uFloodSurface: new Uniform(Array.from({ length: MAX_FLOOD_OVERLAYS }, () => 0)),
    // Impact glow (ImpactGlow of the contracts): ground zero and light position in world space; uGlowLight =
    // irradiance x d^2 (rgb) and source radius squared; uGlowFire = inner radius, radius, strength, charred.
    uGlowOn: new Uniform(0),
    uGlowPos: new Uniform(new Vector3(1, 0, 0)),
    uGlowLightPos: new Uniform(new Vector3(1, 0, 0)),
    uGlowLight: new Uniform(new Vector4()),
    uGlowFire: new Uniform(new Vector4()),
    uGlowFlame: new Uniform(new Vector3()),
    uGlowMeltRadius: new Uniform(0),
    uGlowPlate: new Uniform(new Vector3()),
    uGlowCrack: new Uniform(new Vector3()),
    // Wall-clock seconds for the flicker of flames and melt.
    uGlowTime: new Uniform(0),
    // Curved veil: dust radius (m, great circle), dust and smoke vertical optical depth; radiance of hot dust.
    uVeil: new Uniform(new Vector3()),
    uVeilGlow: new Uniform(new Vector3()),
    // Rock-vapour layer of a giant impact: front distance from ground zero (m; 0 = none) and radiance of its top.
    uVapor: new Uniform(0),
    uVaporTemp: new Uniform(0),
    uVaporOpacity: new Uniform(0),
    uVaporGlow: new Uniform(new Vector3()),
    // Intact impactor for its shadow: centre (world, m) and radius (m; 0 = none).
    uBody: new Uniform(new Vector4()),
    // Baked cloud coverage (cloudBake) and the opacity of the orbital cloud shell drawn over it (0 = hidden).
    uCloudMap: new Uniform<CubeTexture | null>(null),
    uShellOpacity: new Uniform(0),
  }
}

export { MAX_FLOOD_OVERLAYS, packFloodAtlas } from './oceanFilter'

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

/**
 * Light from below that a cloud of opacity alpha passes on diffusely (two-stream, forward-peaked phase), on the
 * night side only: by day it is lost in the cloud's own reflection. The weight follows the city lights' night factor.
 */
export const cloudDiffuseGlsl = /* glsl */ `
float cloudDiffuseFromBelow(float alpha, float sunUp) {
  // alpha resolves an optical depth up to about 7; real decks are thicker, so 0.25 stands for 0.75 (1 - g).
  float tau = -log(max(1.0 - alpha, 1e-3));
  return max(0.0, 1.0 / (1.0 + 0.25 * tau) - (1.0 - alpha)) * (1.0 - smoothstep(-0.14, 0.06, sunUp));
}
`

/**
 * Optics of the cloud shell's two layers for the coverage map: optical depths (low, cirrus) and per layer the
 * reflectance and opacity at view cosine muV. Shared by the shell and the tiles below it.
 */
export const shellOpticsGlsl = /* glsl */ `
vec2 shellTau(vec4 map) {
  return vec2(-${LOW_TAU_SCALE.toFixed(1)} * log(max(1.0 - map.r, 1e-3)), -${CIRRUS_TAU_SCALE.toFixed(1)} * log(max(1.0 - map.g, 1e-3)));
}

// (reflL, alphaL, reflC, alphaC)
vec4 shellOptics(float tauL, float tauC, float muV) {
  float tauS = tauL / sqrt(muV);
  float reflL = 0.15 * tauS / (2.0 + 0.15 * tauS);
  float alphaL = max(reflL, 1.0 - exp(-0.25 * tauL / muV));
  float tauCs = tauC / muV;
  float reflC = 0.25 * tauCs / (2.0 + 0.25 * tauCs);
  return vec4(reflL, alphaL, reflC, min(reflC * 1.1, 1.0));
}
`

/** Optical depth of the impact veil (dust and fire smoke) over a point; needs uGlowOn, uGlowPos and uGlowFire. */
export const veilGlsl = /* glsl */ `
uniform vec3 uVeil;
uniform vec3 uVeilGlow;

// Great-circle distance (m) of the radial direction up from ground zero.
float veilArc(vec3 up) {
  // Chord form: acos of a dot product cannot resolve the first kilometres in float32.
  return 6371000.0 * 2.0 * asin(clamp(0.5 * length(up - normalize(uGlowPos)), 0.0, 1.0));
}
// Column of a flat ellipsoid: uVeil.y at ground zero, thinning to the edge.
float veilDust(float arc) {
  float x = arc / max(uVeil.x, 1.0);
  return uVeil.y * sqrt(max(1.0 - x * x, 0.0));
}
// Smoke rises over the burning ring, between the ejecta blanket and the ignition radius.
float veilSmoke(float arc) {
  return uVeil.z * smoothstep(0.8 * uGlowFire.x, 1.2 * uGlowFire.x + 1.0, arc) * (1.0 - smoothstep(0.75 * uGlowFire.y, 1.1 * uGlowFire.y, arc));
}

// Single-scattering albedo (RGB) and asymmetry of the mix. Desert dust: 0.944 and g 0.75 at 550 nm (AERONET,
// Lee et al. 2012), lower in the blue; mass-fire soot: 0.31 in the visible (Robock et al. 2007), g 0.6.
vec3 veilAlbedo(float tD, float tS) {
  return (tD * vec3(0.97, 0.944, 0.87) + tS * vec3(0.33, 0.31, 0.29)) / max(tD + tS, 1e-6);
}
float veilAsym(float tD, float tS) {
  return (tD * 0.75 + tS * 0.6) / max(tD + tS, 1e-6);
}
// Two-stream diffuse reflectance R and total transmittance T of a layer (all scattering orders, no ground).
void veilTwoStream(float tau, vec3 w, float g, out vec3 R, out vec3 T) {
  vec3 a = max(1.0 - w, 1e-4);
  vec3 b = 1.0 - w * g;
  vec3 s = sqrt(a / b);
  vec3 rInf = (1.0 - s) / (1.0 + s);
  vec3 e = exp(-sqrt(3.0 * a * b) * tau);
  vec3 d = 1.0 - rInf * rInf * e * e;
  R = rInf * (1.0 - e * e) / d;
  T = (1.0 - rInf * rInf) * e / d;
}
// Sunlight under the veil as shares of the light above it: direct beam, sunlight scattered down, skylight.
void veilBelow(float tD, float tS, float mu0, out float direct, out vec3 sunDiffuse, out vec3 sky) {
  float tau = tD + tS;
  vec3 w = veilAlbedo(tD, tS);
  float g = veilAsym(tD, tS);
  vec3 R;
  vec3 Tsun;
  float m = max(mu0, 0.05);
  direct = exp(-tau / m);
  veilTwoStream(tau / (1.732 * m), w, g, R, Tsun);
  sunDiffuse = max(Tsun - direct, 0.0);
  veilTwoStream(tau, w, g, R, sky);
}
`

/** Shadow of the intact impactor on the sunlight; needs sunDirection. */
export const bodyShadowGlsl = /* glsl */ `
uniform vec4 uBody;
// Share of the sun disc (angular radius 4.65 mrad) left visible past a sphere: umbra, penumbra and antumbra.
float bodySunShare(vec3 p) {
  if (uBody.w <= 0.0) return 1.0;
  vec3 d = uBody.xyz - p;
  float along = dot(d, sunDirection);
  if (along <= 0.0) return 1.0;
  float gap = atan(length(d - along * sunDirection), along);
  float body = asin(min(uBody.w / length(d), 1.0));
  const float SUN = 0.00465;
  float full = min(body * body / (SUN * SUN), 1.0);
  return 1.0 - full * (1.0 - smoothstep(abs(SUN - body), SUN + body, gap));
}
`

/** Impact light for fragment shaders that use the shared uniforms; needs brunetonHeader and altitudeCorrection. */
export const glowLightGlsl = /* glsl */ `
uniform float uGlowOn;
uniform vec3 uGlowLightPos;
uniform vec4 uGlowLight;

// Irradiance at the world point p on a surface that faces the light, through the clear air of the atmosphere
// model; lv = light position minus p (m). Half floats overflow at 65504, so it stops at 4000 (about 2300 times
// sunlight) and keeps its colour.
vec3 glowIrradiance(vec3 lv, vec3 p) {
  vec3 e = uGlowLight.rgb / (max(dot(lv, lv), 1.0) + uGlowLight.w);
  e *= min(1.0, 4000.0 / max(max(e.r, e.g), max(e.b, 1e-9)));
  // From the lower end upwards, so the lookup never needs its ground branch.
  vec3 a = (p + altitudeCorrection) * METER_TO_LENGTH_UNIT;
  vec3 b = a + lv * METER_TO_LENGTH_UNIT;
  if (dot(a, a) > dot(b, b)) { vec3 t = a; a = b; b = t; }
  vec3 v = b - a;
  float d = length(v);
  float ra = length(a);
  float mu = d > 1e-6 ? clamp(dot(a, v) / (ra * d), -1.0, 1.0) : 1.0;
  vec3 t = GetTransmittance(ATMOSPHERE, transmittance_texture, clamp(ra, ATMOSPHERE.bottom_radius, ATMOSPHERE.top_radius), mu, d, false);
  return any(isnan(t)) ? vec3(0.0) : e * t;
}
`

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

/** Scar uniforms and profile; needs the defines MAX_SCARS and RIM_LIMIT. */
export const scarGlsl = /* glsl */ `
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

// With MSAA a pixel is shaded once; at the pixel centre outside a nearly edge-on skirt the extrapolated log depth
// lands in front of the surface and wins the depth test (dashed lines along tile edges from orbit). Skirts take a
// centroid-sampled depth. The surface keeps the pixel-centre depth: the atmosphere rebuilds positions from depth at
// the pixel centre, and centroid depth on every triangle edge showed as a dot lattice at the limb and terminator.
const logDepthVaryings = /* glsl */ `
#ifdef USE_LOGARITHMIC_DEPTH_BUFFER
varying float vFragDepth;
varying float vIsPerspective;
centroid varying float vFragDepthC;
centroid varying float vSkirt;
#endif
`

const vertexShader = /* glsl */ `
#include <common>
${logDepthVaryings}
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
  #ifdef USE_LOGARITHMIC_DEPTH_BUFFER
  vFragDepthC = 1.0 + gl_Position.w;
  // Skirt vertices follow the grid vertices in the tile's vertex buffer. A huge value keeps the interpolated vSkirt
  // above 0 on every covered skirt sample, however close to the grid edge (flat would hang on the provoking vertex).
  vSkirt = gl_VertexID >= SKIRT_FIRST ? 1e20 : 0.0;
  #endif
}
`

const oceanGlsl = /* glsl */ `
uniform int uOceanMode;
uniform sampler2D uOceanEta;
uniform sampler2D uOceanMax;
uniform vec4 uOceanBounds;

${oceanFilterGlsl}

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

uniform float uFloodSurface[MAX_FLOODS];

// Flood water depth (m) at a point against the terrain height h, max over overlapping boxes, and the coverage of
// wet cells (0..1). Boxes with a water surface give surface - h, so the shoreline follows the fine terrain.
vec2 floodAt(float latDeg, float lonDeg, float h) {
  vec2 best = vec2(-1e9, 0.0);
  vec2 size = vec2(textureSize(uFloodAtlas, 0));
  for (int i = 0; i < MAX_FLOODS; ++i) {
    if (i >= uFloodCount) break;
    vec4 b = uFloodBounds[i];
    vec2 uv = vec2((lonDeg - b.x) / (b.z - b.x), (b.w - latDeg) / (b.w - b.y));
    if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) continue;
    vec4 s = uFloodSlot[i];
    ivec2 lo = ivec2(s.xy);
    vec4 r = maskedBspline(uFloodAtlas, s.xy + uv * s.zw, lo, lo + ivec2(s.zw) - 1, false, vec4(1, 0, 0, 0), vec4(0, 1, 0, 0));
    if (r.w <= 0.0) continue;
    float d = uFloodSurface[i] > 0.5 ? r.x - h : r.x;
    if (d > best.x) best = vec2(d, r.w);
  }
  return best;
}

vec3 oceanMaxRamp(float t) {
  vec3 c = mix(vec3(0.10, 0.17, 0.30), vec3(0.38, 0.52, 0.70), smoothstep(0.0, 0.6, t));
  return mix(c, vec3(0.95, 0.97, 1.0), smoothstep(0.6, 1.0, t));
}
`

const fragmentShader = resolveBruneton(
  /* glsl */ `
#include <common>
#ifdef USE_LOGARITHMIC_DEPTH_BUFFER
uniform float logDepthBufFC;
#endif
${logDepthVaryings}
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
uniform samplerCube uCloudMap;
uniform float uShellOpacity;
${cloudDiffuseGlsl}
${shellOpticsGlsl}
${glowLightGlsl}
uniform vec3 uGlowPos;
uniform vec4 uGlowFire;
uniform vec3 uGlowFlame;
uniform float uGlowMeltRadius;
uniform vec3 uGlowPlate;
uniform vec3 uGlowCrack;
uniform float uGlowTime;
${veilGlsl}
${bodyShadowGlsl}
${scarGlsl}

varying vec2 vUv;
varying vec3 vLocal;
varying vec3 vNormalW;
varying float vHeight;
varying vec3 vViewPos;

vec3 srgbToLinear(vec3 c) {
  return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c));
}

// Cubic B-spline sample from four bilinear taps. Explicit gradients, so it may run in non-uniform control flow.
vec3 textureBSpline(sampler2D tex, vec2 uv, vec2 dx, vec2 dy) {
  vec2 size = vec2(textureSize(tex, 0));
  vec2 st = uv * size - 0.5;
  vec2 i = floor(st);
  vec2 f = st - i;
  vec2 f2 = f * f;
  vec2 f3 = f2 * f;
  vec2 w0 = (1.0 - 3.0 * f + 3.0 * f2 - f3) / 6.0;
  vec2 w1 = (4.0 - 6.0 * f2 + 3.0 * f3) / 6.0;
  vec2 w3 = f3 / 6.0;
  vec2 g0 = w0 + w1;
  vec2 g1 = 1.0 - g0;
  vec2 h0 = (i - 0.5 + w1 / g0) / size;
  vec2 h1 = (i + 1.5 + w3 / g1) / size;
  vec3 a = textureGrad(tex, vec2(h0.x, h0.y), dx, dy).rgb * g0.x + textureGrad(tex, vec2(h1.x, h0.y), dx, dy).rgb * g1.x;
  vec3 b = textureGrad(tex, vec2(h0.x, h1.y), dx, dy).rgb * g0.x + textureGrad(tex, vec2(h1.x, h1.y), dx, dy).rgb * g1.x;
  return a * g0.y + b * g1.y;
}

// The same B-spline over one mip level.
vec3 textureBSplineLevel(sampler2D tex, vec2 uv, float lod) {
  vec2 size = vec2(textureSize(tex, int(lod)));
  vec2 st = uv * size - 0.5;
  vec2 i = floor(st);
  vec2 f = st - i;
  vec2 f2 = f * f;
  vec2 f3 = f2 * f;
  vec2 w0 = (1.0 - 3.0 * f + 3.0 * f2 - f3) / 6.0;
  vec2 w1 = (4.0 - 6.0 * f2 + 3.0 * f3) / 6.0;
  vec2 w3 = f3 / 6.0;
  vec2 g0 = w0 + w1;
  vec2 g1 = 1.0 - g0;
  vec2 h0 = (i - 0.5 + w1 / g0) / size;
  vec2 h1 = (i + 1.5 + w3 / g1) / size;
  vec3 a = textureLod(tex, vec2(h0.x, h0.y), lod).rgb * g0.x + textureLod(tex, vec2(h1.x, h0.y), lod).rgb * g1.x;
  vec3 b = textureLod(tex, vec2(h0.x, h1.y), lod).rgb * g0.x + textureLod(tex, vec2(h1.x, h1.y), lod).rgb * g1.x;
  return a * g0.y + b * g1.y;
}

// Distance (texels of level 0) from uv to the nearest edge texel centre of a baked texture: its taps beyond that
// edge clamp, while the neighbour tile sees real data there.
float bakeEdgeTexels(vec2 uv, float size) {
  vec2 x = uv * size - 0.5;
  vec2 e = min(x, size - 1.0 - x);
  return min(e.x, e.y);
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

// Fuel and ignition field of the ground fires: six octaves from 24 km down to 370 m, warped and rotated so no
// grid shows. An octave smaller than about two pixels drops to its mean.
float fireNoise(vec2 p, float footprintM) {
  vec2 q = p / 24000.0;
  q += 0.35 * vec2(valueNoise(q * 1.7 + 3.1), valueNoise(q * 1.7 + 8.7));
  float n = 0.0;
  float amp = 0.4;
  float wl = 24000.0;
  for (int i = 0; i < 6; ++i) {
    n += amp * mix(valueNoise(q), 0.5, smoothstep(0.2, 0.5, footprintM / wl));
    q = mat2(0.8, 0.6, -0.6, 0.8) * q * 2.3 + 17.0;
    wl /= 2.3;
    amp *= 0.62;
  }
  return n;
}

// Spot fires: one round dot of random size in about half the cells of a grid; p in cells. Unresolved dots give
// their mean cover.
float spotFires(vec2 p, float footprintCells) {
  vec2 i = floor(p);
  float size = 0.05 + 0.08 * hash12(i + 11.1);
  float d = length(fract(p) - 0.15 - 0.7 * vec2(hash12(i), hash12(i + 57.3)));
  float dot_ = (1.0 - smoothstep(0.5 * size, size, d)) * step(0.45, hash12(i + 23.7));
  return mix(dot_, 0.012, smoothstep(0.03, 0.12, footprintCells));
}

// Distance to the nearest cell border of a jittered grid (F2 - F1): small on the cracks between crust plates.
float crackDistance(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  float f1 = 8.0;
  float f2 = 8.0;
  for (int y = -1; y <= 1; ++y) {
    for (int x = -1; x <= 1; ++x) {
      vec2 g = vec2(float(x), float(y));
      vec2 o = vec2(hash12(i + g), hash12(i + g + 57.3));
      float d = length(g + o - f);
      if (d < f1) { f2 = f1; f1 = d; } else if (d < f2) { f2 = d; }
    }
  }
  return f2 - f1;
}

// GGX specular lobe with the visibility term: D G F / (4 NoL NoV).
float ggxLobe(vec3 N, vec3 V, vec3 L, float rough, float NoV) {
  float a2 = rough * rough * rough * rough;
  vec3 H = normalize(L + V);
  float NoL = max(dot(N, L), 1e-3);
  float NoH = max(dot(N, H), 0.0);
  float VoH = max(dot(V, H), 0.0);
  float dd = NoH * NoH * (a2 - 1.0) + 1.0;
  float D = a2 / (PI * dd * dd);
  float k = rough * rough * 0.5;
  float G = (NoL / (NoL * (1.0 - k) + k)) * (NoV / (NoV * (1.0 - k) + k));
  float F = 0.02 + 0.98 * pow(1.0 - VoH, 5.0);
  return D * G * F / (4.0 * NoL * NoV);
}

void main() {
  #ifdef USE_LOGARITHMIC_DEPTH_BUFFER
  gl_FragDepth = vIsPerspective == 0.0 ? gl_FragCoord.z : log2(vSkirt > 0.0 ? vFragDepthC : vFragDepth) * logDepthBufFC * 0.5;
  #endif

  vec2 eoxUv = vUv * uEoxST.xy + uEoxST.zw;
  vec3 eox = texture(uEox, eoxUv).rgb;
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
      // Noise along a circle of radius 9 (about 57 cells per turn); the angle from atan would jump at -pi.
      vec2 dir = pl / max(r, 1e-3);
      float rays = 0.6 + 0.4 * valueNoise(dir * 9.0 + tint.z);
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
  // Blue Marble stores inland lakes near black (Lake Victoria 1, 8, 2 of 255; the ocean 2, 5, 20; its darkest land
  // about 50): above sea level, where the long-range blend shows them, such pixels are open water as well.
  water = max(water, bmWeight * (1.0 - hWater) * (1.0 - smoothstep(0.03, 0.06, dot(bm, vec3(0.3, 0.5, 0.2)))));

  // Pixel footprint (m) for the wave tilt fade; derivatives are taken here, in uniform control flow.
  float footprintM = length(fwidth(vLocal));
  vec2 nightUv = vUv * uNightST.xy + uNightST.zw;
  vec2 nightDx = dFdx(nightUv);
  vec2 nightDy = dFdy(nightUv);
  float nightTexelsPerPx = max(length(nightDx), length(nightDy)) * float(textureSize(uNight, 0).x);
  float eoxLod = log2(max(max(length(dFdx(eoxUv)), length(dFdy(eoxUv))) * float(textureSize(uEox, 0).x), 1e-4));

  // Tsunami overlay, only where the terrain is at or below sea level. Masked B-spline over the solver cells: smooth
  // slopes at any zoom, and land cells of the wave grid drop out instead of pulling the surface to 0.
  vec3 oceanTilt = vec3(0.0);
  vec3 oceanNight = vec3(0.0);
  if (uOceanMode > 0 && hWater > 0.0) {
    float lon = uBounds.x + vUv.x * (uBounds.z - uBounds.x);
    vec2 ouv = oceanUv(degrees(lat), degrees(lon));
    if (ouv.x >= 0.0) {
      ivec2 osize = textureSize(uOceanEta, 0);
      bool periodic = uOceanBounds.z - uOceanBounds.x > 359.99;
      vec2 oxy = ouv * vec2(osize);
      if (uOceanMode == 1) {
        vec4 s = maskedBspline(uOceanEta, oxy, ivec2(0), osize - 1, periodic, vec4(1, 0, 0, 0), vec4(0, 0, 0, 1));
        float cover = smoothstep(0.15, 0.5, s.w) * hWater;
        float eta = s.x;
        float dxM = radians((uOceanBounds.z - uOceanBounds.x) / float(osize.x)) * 6.371e6 * max(cos(lat), 0.05);
        float dyM = radians((uOceanBounds.w - uOceanBounds.y) / float(osize.y)) * 6.371e6;
        // Rows grow southward, so the north slope is minus the row derivative.
        vec2 slope = vec2(s.y / dxM, -s.z / dyM);
        vec3 east = normalize(vec3(-up.y, up.x, 0.0) + vec3(1e-9, 0.0, 0.0));
        vec3 north = cross(up, east);
        // Real tsunami slopes are ~1e-5; exaggerated so the wave reads in the glint and shading.
        oceanTilt = -(east * slope.x + north * slope.y) * 3000.0;
        // Soft limit near 0.15 (about 8 degrees): a hard cap saturates every pixel near islands, and the glint
        // then sweeps fan shapes as the slope direction turns.
        oceanTilt *= 0.15 / (0.15 + length(oceanTilt));
        // Centimetre solver noise would read as ripples after the exaggeration; only real waves tilt. Once a pixel
        // spans wave cells the tilt pattern would alias, so it fades with the footprint.
        // Gate on a local envelope (eta and its per-cell slope), not on eta alone, so zero crossings stay tilted.
        float amp = length(s.xyz);
        oceanTilt *= cover * smoothstep(0.03, 0.25, amp) * tiltFootprintFade(footprintM / min(dxM, dyM));
        float tint = smoothstep(0.05, 1.5, abs(eta)) * cover * 0.5;
        // No foam here: a tsunami only breaks in the last metres of depth, far below the solver cell size; the
        // flood layer carries the onshore water.
        albedo = mix(albedo, eta > 0.0 ? vec3(0.06, 0.10, 0.16) : vec3(0.004, 0.008, 0.016), tint);
      } else {
        vec4 s = maskedBspline(uOceanMax, oxy, ivec2(0), osize - 1, periodic, vec4(0, 1, 0, 0), vec4(0, 0, 0, 1));
        float m = s.x;
        // Log ramp from 0.01 m to 30 m.
        float t = clamp((log(max(m, 1e-4)) / log(10.0) + 2.0) / 3.4771, 0.0, 1.0);
        float a = 0.6 * smoothstep(0.008, 0.012, m) * hWater * smoothstep(0.15, 0.5, s.w);
        vec3 ramp = srgbToLinear(oceanMaxRamp(t));
        albedo = mix(albedo, ramp, a);
        water *= 1.0 - a;
        oceanNight = ramp * a;
      }
    }
  }

  // Flood overlay: water surface from the flood run against the fine terrain, so the wet/dry line follows the
  // terrain; anti-aliased over one pixel. Shallow sheets darken the wet ground, deeper water turns to turbid,
  // sediment-laden water (1/e transmission per ~0.8 m), with the sky reflection and glint of open water.
  if (uFloodCount > 0) {
    vec2 fl = floodAt(degrees(lat), degrees(uBounds.x + vUv.x * (uBounds.z - uBounds.x)), vHeight);
    float fd = clamp(fl.x, -5.0, 50.0);
    float aa = max(fwidth(fd), 1e-3);
    float wet = clamp((fd - 0.05) / aa + 0.5, 0.0, 1.0) * smoothstep(0.1, 0.45, fl.y) * (1.0 - hWater);
    if (wet > 0.0) {
      float dd = max(fd, 0.0);
      vec3 turbid = vec3(0.050, 0.052, 0.042);
      vec3 fc = mix(turbid, albedo * 0.55, exp(-dd / 0.8));
      albedo = mix(albedo, fc, wet);
      water = max(water, wet * smoothstep(0.02, 0.4, dd));
      oceanNight += fc * wet;
    }
  }

  // Impact glow: ground fires on land that carries fuel, and the melt lake on the crater floor.
  vec3 glowEmission = vec3(0.0);
  float meltCover = 0.0;
  vec3 glowUp = up;
  if (uGlowOn > 0.5) {
    glowUp = normalize(uGlowPos);
    vec3 gd = vLocal - (uGlowPos - uTileCenter);
    vec3 gh = gd - glowUp * dot(gd, glowUp);
    float gr = length(gh);
    vec3 g1 = normalize(abs(glowUp.z) < 0.9 ? cross(glowUp, vec3(0, 0, 1)) : cross(glowUp, vec3(1, 0, 0)));
    vec2 gp = vec2(dot(gh, g1), dot(gh, cross(glowUp, g1)));
    // gr is a tangent-plane distance, which repeats on the far hemisphere.
    if (dot(up, glowUp) < 0.0) gr = 1e30;
    if (gr < uGlowFire.y && (uGlowFire.z > 0.0 || uGlowFire.w > 0.0)) {
      // Fuel: vegetation and built-up land are dark in the imagery; snow, ice and bare sand are bright.
      float fuel = (1.0 - smoothstep(0.30, 0.62, dot(srgb, vec3(0.2126, 0.7152, 0.0722)))) * (1.0 - water);
      float ring = smoothstep(uGlowFire.x, uGlowFire.x * 1.15 + 1.0, gr);
      // The exposure falls towards the ignition radius, so fewer and fewer patches catch fire there.
      float reach = 1.0 - smoothstep(0.7, 1.0, gr / uGlowFire.y);
      float n = fireNoise(gp, footprintM);
      float heat = uGlowFire.z * reach;
      // The fire starts where the field is highest and eats its way down the field as the burned share grows:
      // x > 0 is burned ground, x = 0 the fire front, which so moves at about walking speed.
      float x = n - mix(0.9, 0.22, uGlowFire.w * reach);
      float burned = smoothstep(0.0, 0.02, x) * ring * fuel;
      // Flames stand on the front; behind it single trees and blocks keep burning and thin out.
      float flicker = mix(0.7 + 0.6 * valueNoise(gp / 120.0 + vec2(0.9, -0.6) * uGlowTime), 1.0, smoothstep(0.2, 0.5, footprintM / 120.0));
      float flames = exp(-max(x, 0.0) / 0.02) * (0.4 + 1.2 * valueNoise(gp / 700.0 + 5.0)) * flicker;
      float spots = (spotFires(gp / 1500.0, footprintM / 1500.0) + spotFires(gp / 400.0 + 9.0, footprintM / 400.0)) * exp(-max(x, 0.0) / 0.15);
      glowEmission += uGlowFlame * burned * sqrt(heat) * (0.003 + flames + spots);
      albedo *= mix(1.0, 0.3, burned);
    }
    if (uGlowMeltRadius > 0.0 && gr < uGlowMeltRadius * 1.05) {
      float edge = uGlowMeltRadius * (0.95 + 0.05 * valueNoise(gp / uGlowMeltRadius * 5.0 + 11.0));
      meltCover = 1.0 - smoothstep(edge - max(2.0 * footprintM, 0.02 * uGlowMeltRadius), edge, gr);
      // Crust plates on convection cells of a tenth and a quarter of the lake radius, melt in the cracks between.
      float cell = uGlowMeltRadius * 0.1;
      vec2 cp = gp / cell + 0.02 * uGlowTime;
      float crack = max(0.7 * (1.0 - smoothstep(0.02, 0.08, crackDistance(cp))), 1.0 - smoothstep(0.03, 0.14, crackDistance(cp * 0.37 + 4.0)));
      crack = mix(crack, 0.12, smoothstep(0.1, 0.4, footprintM / cell));
      float shimmer = 0.8 + 0.4 * valueNoise(cp * 3.0 + 0.6 * uGlowTime);
      glowEmission = mix(glowEmission, mix(uGlowPlate, uGlowCrack * shimmer, crack), meltCover);
      albedo = mix(albedo, vec3(0.03), meltCover);
    }
  }

  vec3 N = normalize(mix(normalize(vNormalW), up, water) + oceanTilt);
  N = normalize(mix(N, glowUp, meltCover));
  vec3 V = normalize(transpose(mat3(viewMatrix)) * (-vViewPos));
  vec3 posKm = posW * METER_TO_LENGTH_UNIT + altitudeCorrection * METER_TO_LENGTH_UNIT;
  vec3 skyIrradiance;
  vec3 sunIrradiance = GetSunAndSkyIrradiance(posKm, N, sunDirection, skyIrradiance);
  sunIrradiance *= bodySunShare(posW);
  if (uGlowOn > 0.5 && uVeil.y + uVeil.z > 0.0) {
    // Dust and smoke overhead take the direct beam; what they scatter forward arrives as diffuse light.
    float arc = veilArc(up);
    float vDirect;
    vec3 vSunDiffuse;
    vec3 vSky;
    veilBelow(veilDust(arc), veilSmoke(arc), dot(up, sunDirection), vDirect, vSunDiffuse, vSky);
    vec3 skyFlat;
    vec3 sunFlat = GetSunAndSkyIrradiance(posKm, up, sunDirection, skyFlat);
    sunIrradiance *= vDirect;
    skyIrradiance = skyIrradiance * vSky + sunFlat * vSunDiffuse;
  }

  float NoV = max(dot(N, V), 1e-3);
  float fresnelV = 0.02 + 0.98 * pow(1.0 - NoV, 5.0);
  vec3 diffuseAlbedo = albedo * (1.0 - water * fresnelV);
  vec3 radiance = diffuseAlbedo * RECIPROCAL_PI * (sunIrradiance + skyIrradiance);

  // GGX glint; unresolved waves widen the lobe with the pixel footprint. From orbit it reaches the Cox-Munk width
  // of a 7 m/s wind (mean square slope 0.039, GGX alpha 0.2 = rough^2).
  float rough = mix(0.07, 0.45, smoothstep(2e4, 4e6, dist));
  if (water > 0.0) {
    vec3 spec = sunIrradiance * ggxLobe(N, V, sunDirection, rough, NoV);
    vec3 skyReflection = skyIrradiance * RECIPROCAL_PI * fresnelV;
    radiance += water * (spec + skyReflection);
  }

  // Light of the bolide head or the fireball: a point light with a soft core of the source radius.
  if (uGlowOn > 0.5 && uGlowLight.r + uGlowLight.g + uGlowLight.b > 0.0) {
    vec3 lv = (uGlowLightPos - uTileCenter) - vLocal;
    float d2 = max(dot(lv, lv), 1.0);
    vec3 L = lv * inversesqrt(d2);
    // Land is rough below the pixel size (trees, buildings, relief): facets of all tilts catch a quarter of
    // a grazing beam on average, where a flat plane catches none. Water stays flat.
    float facets = 0.5 * (1.0 - water) * smoothstep(-0.01, 0.04, dot(up, L));
    float cosL = mix(max(dot(N, L), 0.0), 0.25, facets);
    if (cosL > 0.0) {
      vec3 e = glowIrradiance(lv, posW);
      radiance += diffuseAlbedo * RECIPROCAL_PI * e * cosL;
      if (water > 0.0) {
        // The lobe is at least as wide as the source looks from here.
        float roughL = clamp(0.5 * sqrt(uGlowLight.w / d2), rough, 0.6);
        radiance += water * min(e * max(dot(N, L), 0.0) * ggxLobe(N, V, L, roughL, NoV), vec3(4000.0));
      }
    }
  }
  radiance += glowEmission;

  // City lights on the night side: the bake holds Black Marble's lights, masked, as linear light.
  float sunUp = dot(up, sunDirection);
  float night = smoothstep(0.06, -0.14, sunUp);
  if (night > 0.0) {
    // Magnified texels get the B-spline; at a texel per pixel or more the mip chain already smooths, one tap is enough.
    vec3 nl = textureGrad(uNight, nightUv, nightDx, nightDy).rgb;
    float nightSize = float(textureSize(uNight, 0).x);
    float nightEdge = bakeEdgeTexels(nightUv, nightSize);
    if (nightTexelsPerPx < 1.0) {
      // Within a texel of the baked tile's edge the B-spline reads clamped texels; bilinear there equals the
      // neighbour's value, since both tiles hold a texel centred on the shared edge.
      nl = mix(textureBSpline(uNight, nightUv, nightDx, nightDy), nl, max(smoothstep(0.7, 1.0, nightTexelsPerPx), 1.0 - smoothstep(0.0, 1.0, nightEdge)));
    }
    // Under the orbital cloud shell part of the light leaves the deck diffusely, spread over about a kilometre
    // (CLOUD_GLOW_SPREAD_M in atmosphere.ts). The shell passes that share on as is, so it is blurred here, with the
    // weight diffuse / (direct + diffuse). Near the baked edge the blurred levels would read clamped texels.
    if (uShellOpacity > 0.0 && uHasNight > 0.0) {
      vec2 tau = shellTau(textureLod(uCloudMap, up, max(log2(footprintM / 6500.0), 0.0)));
      if (tau.x + tau.y >= 0.02) {
        vec4 o = shellOptics(tau.x, tau.y, max(abs(dot(up, V)), 0.08));
        float a = o.w + (1.0 - o.w) * o.y;
        float diffuse = uShellOpacity * cloudDiffuseFromBelow(a, sunUp);
        // A B-spline over mip level L spreads by about 0.6 * 2^L texels of level 0.
        float lod = clamp(log2(1000.0 * nightTexelsPerPx / (0.6 * footprintM)), 0.0, 5.0);
        float w = diffuse / max(1.0 - uShellOpacity * a + diffuse, 1e-3) * smoothstep(0.0, exp2(lod + 1.0), nightEdge);
        if (w > 0.0) {
          float l0 = floor(lod);
          vec3 blur = mix(textureBSplineLevel(uNight, nightUv, l0), textureBSplineLevel(uNight, nightUv, l0 + 1.0), lod - l0);
          nl = mix(nl, blur, w);
        }
      }
    }
    vec3 lights = nl * uHasNight * mercatorFade;
    // The data has 400 to 600 m pixels. Closer in, the light takes a sodium/LED lamp colour (luminance 1): the data's
    // own hue is a false-colour ramp with white cores.
    float I = dot(lights, vec3(0.2126, 0.7152, 0.0722));
    lights = mix(lights, I * vec3(1.0, 0.56, 0.24) / 0.630, 1.0 - smoothstep(150.0, 600.0, footprintM));
    // Green ground (parks, fields) and teal ground (rivers, lakes; blue and green above red) of the daytime image
    // dim it. Darken only: bright ground is no sign of a city (desert), and dusty cities are not grey.
    // The colour is blurred over 8 pixels (8 texels at least), so JPEG blocks and small tile-to-tile differences do not flip the
    // mask. Mips cannot blur across a tile edge: within that blur width of one the blur runs along the edge only.
    float px = exp2(max(eoxLod, 0.0));
    vec2 esz = vec2(textureSize(uEox, 0));
    vec2 ee = min(eoxUv * esz, esz - eoxUv * esz);
    float edgeK = smoothstep(px, 8.0 * px, min(ee.x, ee.y));
    vec3 cm = textureLod(uEox, eoxUv, max(eoxLod, 0.0) + 3.0).rgb;
    if (edgeK < 1.0) {
      vec2 st = (ee.x < ee.y ? vec2(0.0, 3.0) : vec2(3.0, 0.0)) * px / esz;
      vec3 e = vec3(0.0);
      for (int i = -3; i <= 3; i++) e += textureLod(uEox, eoxUv + float(i) * st, max(eoxLod, 0.0) + 1.5).rgb;
      cm = mix(e / 7.0, cm, edgeK);
    }
    float unlit = max(smoothstep(0.02, 0.07, cm.g - max(cm.r, cm.b)), smoothstep(0.05, 0.09, min(cm.b, cm.g) - cm.r));
    lights *= 1.0 - 0.8 * unlit * (1.0 - smoothstep(100.0, 400.0, footprintM));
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
      SKIRT_FIRST: String(TILE_GRID_VERTS),
    },
    toneMapped: false,
  })
  return material as ShaderMaterial & { uniforms: TileUniforms }
}
