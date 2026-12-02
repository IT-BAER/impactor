// Shaders of the impact visuals. All positions are ENU metres of the effect group, so the
// GPU only sees small coordinates; modelViewMatrix carries the ECEF placement.
import {
  AddEquation,
  type BufferGeometry,
  CustomBlending,
  type Data3DTexture,
  DoubleSide,
  Mesh,
  OneFactor,
  OneMinusSrcAlphaFactor,
  ShaderMaterial,
  type Texture,
  Vector3,
  Vector4,
} from 'three'
import { G_E } from '../physics/constants'
import { MAX_RADIANCE, SUN_IRRADIANCE_TOA } from './blackbody'
import { EMISSIVE_DISC_FLUX, EMISSIVE_LINE_FLUX } from './sprites'
import { fxTexture } from './textures'

/** Mean Earth radius; effect shaders drop positions by r^2 / 2R so wide effects follow the curved ground. */
const EARTH_R = '6371000.0'
const GLSL_CONSTS = /* glsl */ `
const float EARTH_R = ${EARTH_R};
const float MAX_RADIANCE = ${MAX_RADIANCE.toFixed(1)};
float groundZ(vec2 xy) { return -dot(xy, xy) / (2.0 * EARTH_R); }
// Elongated sprites are capsules: a core of half length (l - w) with round ends of radius w.
// q is the sprite coordinate in units of w with the core removed; cap = (l - w) / l.
vec2 capsuleUv(vec2 uv, float cap) { return vec2(max(0.0, abs(uv.x) - cap) / (1.0 - cap), uv.y); }
`

export interface SharedUniforms {
  uSunLocal: { value: Vector3 }
  uSunColor: { value: Vector3 }
  uSkyColor: { value: Vector3 }
  /** Radians per screen pixel (vertical), for the minimum sprite size. */
  uPxAngle: { value: number }
  uNoise: { value: Data3DTexture }
  /** Optional 8x8 atlas of smoke puffs (alpha = density) and tileable curtain streaks; *On = 1 once loaded. */
  uSmokeAtlas: { value: Texture | null }
  uSmokeAtlasOn: { value: number }
  uStreakTex: { value: Texture | null }
  uStreakTexOn: { value: number }
  /** Impact light (entry head or fireball) in the ENU frame: position, and rgb = irradiance x m^2, w = radius^2. */
  uImpactLightPos: { value: Vector3 }
  uImpactLight: { value: Vector4 }
}

export function createSharedUniforms(noise: Data3DTexture): SharedUniforms {
  const smoke = fxTexture('fx_smoke_atlas.png', false)
  const streak = fxTexture('fx_ejecta_streaks.png', true)
  return {
    uSunLocal: { value: new Vector3(0, 0, 1) },
    uSunColor: { value: new Vector3(0.5, 0.5, 0.5) },
    uSkyColor: { value: new Vector3(0.05, 0.06, 0.08) },
    uPxAngle: { value: 1e-3 },
    uNoise: { value: noise },
    uSmokeAtlas: smoke.tex,
    uSmokeAtlasOn: smoke.on,
    uStreakTex: streak.tex,
    uStreakTexOn: streak.on,
    uImpactLightPos: { value: new Vector3() },
    uImpactLight: { value: new Vector4() },
  }
}

/** Vertical optical depth of the clear atmosphere (Rayleigh, Takram default coefficients x 8 km, plus 0.03 aerosol). */
const ZENITH_OPTICAL_DEPTH = [0.076, 0.138, 0.295] as const
/** Clear-sky diffuse irradiance on a horizontal surface as a fraction of the direct beam, per channel (blue sky). */
const SKY_FRACTION = [0.1, 0.15, 0.26] as const
/** Moon- and airglow-lit radiance per unit albedo on the night side; equals the globe's uNightAmbient and its ramp. */
export const NIGHT_AMBIENT = 0.003

/**
 * uSunColor = E_sun / pi: radiance of a white Lambertian surface facing the sun, in the globe's units
 * (see SUN_IRRADIANCE_TOA), so lit smoke matches the brightness of the terrain under the same sun.
 */
export function updateLighting(u: SharedUniforms, sunLocal: Vector3): void {
  u.uSunLocal.value.copy(sunLocal)
  const el = sunLocal.z
  const day = Math.min(1, Math.max(0, (el + 0.08) / 0.2))
  const s = (day * day * (3 - 2 * day)) / Math.PI
  const air = 1 / Math.max(0.06, el + 0.06)
  const E = SUN_IRRADIANCE_TOA
  const T = ZENITH_OPTICAL_DEPTH
  u.uSunColor.value.set(E[0] * Math.exp(-T[0] * air), E[1] * Math.exp(-T[1] * air), E[2] * Math.exp(-T[2] * air)).multiplyScalar(s)
  const k = Math.max(0, el) * s
  const n = Math.min(1, Math.max(0, (0.06 - el) / 0.2))
  u.uSkyColor.value.set(E[0] * SKY_FRACTION[0] * k, E[1] * SKY_FRACTION[1] * k, E[2] * SKY_FRACTION[2] * k).addScalar(NIGHT_AMBIENT * n * n * (3 - 2 * n))
}

function premultiplied(m: ShaderMaterial): ShaderMaterial {
  m.blending = CustomBlending
  m.blendEquation = AddEquation
  m.blendSrc = OneFactor
  m.blendDst = OneMinusSrcAlphaFactor
  m.blendSrcAlpha = OneFactor
  m.blendDstAlpha = OneMinusSrcAlphaFactor
  m.transparent = true
  m.depthWrite = false
  return m
}

function additive(m: ShaderMaterial): ShaderMaterial {
  m.blending = CustomBlending
  m.blendEquation = AddEquation
  m.blendSrc = OneFactor
  m.blendDst = OneFactor
  m.transparent = true
  m.depthWrite = false
  return m
}

const CULL = 'gl_Position = vec4(0.0, 0.0, 2.0, 1.0); return;'

const BILLBOARD = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
${GLSL_CONSTS}
uniform float uPxAngle;
uniform float uMinPx;
uniform vec3 uSunLocal;
varying vec2 vUv;
varying float vLocalZ;
varying float vHalfW;
varying float vEnergy;
varying float vCap;
varying vec3 vAxV;
varying vec3 vSideV;
varying vec3 vToCamV;
varying vec3 vSunV;
varying vec4 vColor;
varying float vSeed;

// Flux of the emissive falloff over a capsule of half width w and half length l (see sprites.ts).
float capsuleFlux(float w, float l) { return w * w * ${EMISSIVE_DISC_FLUX.toFixed(5)} + 2.0 * max(l - w, 0.0) * w * ${EMISSIVE_LINE_FLUX.toFixed(5)}; }

vec4 billboard(vec3 center, vec3 axisL, float halfW) {
  vec4 c = modelViewMatrix * vec4(center, 1.0);
  float dist = length(c.xyz);
  vec3 n = c.xyz / max(dist, 1e-6);
  float halfL = length(axisL);
  float minHalf = uPxAngle * dist * uMinPx;
  float w = max(halfW, minHalf);
  float l = max(max(halfL, halfW), minHalf);
  vec3 ax = vec3(1.0, 0.0, 0.0);
  vec3 side = vec3(0.0, 1.0, 0.0);
  if (halfL > 0.0) {
    vec3 a = (modelViewMatrix * vec4(axisL, 0.0)).xyz;
    vec3 ap = a - dot(a, n) * n;
    if (length(ap) > 1e-3 * length(a)) {
      ax = normalize(ap);
      side = normalize(cross(ax, n));
      // A capsule seen at an angle: the core foreshortens, the round ends of radius w do not.
      l = w + max(halfL - halfW, 0.0) * length(ap) / halfL;
    } else {
      l = w;
    }
  }
  vEnergy = capsuleFlux(halfW, max(halfL, halfW)) / max(capsuleFlux(w, l), 1e-30);
  vCap = (l - w) / l;
  vec3 pos = c.xyz + ax * position.x * l + side * position.y * w;
  vec3 upV = normalize((modelViewMatrix * vec4(0.0, 0.0, 1.0, 0.0)).xyz);
  vUv = position.xy;
  vLocalZ = center.z - groundZ(center.xy) + dot(pos - c.xyz, upV);
  vHalfW = w;
  vAxV = ax;
  vSideV = side;
  vToCamV = -n;
  vSunV = normalize((modelViewMatrix * vec4(uSunLocal, 0.0)).xyz);
  return projectionMatrix * vec4(pos, 1.0);
}
`

const FRAG_HEAD = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
${GLSL_CONSTS}
uniform sampler3D uNoise;
uniform vec3 uSunColor;
uniform vec3 uSkyColor;
varying vec2 vUv;
varying float vLocalZ;
varying float vHalfW;
varying float vEnergy;
varying float vCap;
varying vec3 vAxV;
varying vec3 vSideV;
varying vec3 vToCamV;
varying vec3 vSunV;
varying vec4 vColor;
varying float vSeed;
`

const EMISSIVE_FRAG = /* glsl */ `
${FRAG_HEAD}
void main() {
  #include <logdepthbuf_fragment>
  vec2 q = capsuleUv(vUv, vCap);
  float r2 = dot(q, q);
  if (r2 >= 1.0) discard;
  float fall = (exp(-r2 * 6.0) + 0.08 * exp(-r2 * 1.5)) * (1.0 - r2);
  float ground = smoothstep(-0.3 * vHalfW, 0.3 * vHalfW, vLocalZ);
  gl_FragColor = vec4(min(vColor.rgb * vColor.a * fall * vEnergy * ground, vec3(MAX_RADIANCE)), 0.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`

const SMOKE_FRAG = /* glsl */ `
${FRAG_HEAD}
uniform sampler2D uSmokeAtlas;
uniform float uSmokeAtlasOn;
uniform vec3 uEmit;
void main() {
  #include <logdepthbuf_fragment>
  vec2 q = capsuleUv(vUv, vCap);
  float r2 = dot(q, q);
  if (r2 >= 1.0) discard;
  float d = 1.0 - r2;
  float dens;
  if (uSmokeAtlasOn > 0.5) {
    // One puff tile per sprite, picked and mirrored by the seed.
    float tile = floor(fract(vSeed * 7.31 + 0.13) * 64.0);
    vec2 st = vUv * vec2(fract(vSeed * 3.7) < 0.5 ? -0.5 : 0.5, 0.5) + 0.5;
    dens = texture(uSmokeAtlas, (vec2(mod(tile, 8.0), floor(tile / 8.0)) + st) / 8.0).a;
  } else {
    // Fallback before the atlas loads: 3D noise in units of the half width erodes the outline.
    vec3 np = vec3(vec2(vUv.x / (1.0 - vCap), vUv.y) * 0.42, 0.0) + vec3(vSeed, vSeed * 1.31, vSeed * 0.77);
    float n = texture(uNoise, np).r * 0.65 + texture(uNoise, np * 2.07 + 0.37).r * 0.35;
    dens = smoothstep(0.0, 0.7, d * (0.35 + 1.2 * n) - 0.12);
  }
  float a = clamp(vColor.a * dens, 0.0, 1.0) * smoothstep(0.0, 0.35 * vHalfW, vLocalZ);
  if (a < 0.002) discard;
  vec3 nrm = normalize(vAxV * sign(vUv.x) * q.x + vSideV * q.y + vToCamV * sqrt(d));
  float lam = clamp(dot(nrm, vSunV) * 0.8 + 0.2, 0.0, 1.0);
  float fwd = pow(max(0.0, dot(-vToCamV, vSunV)), 8.0) * 0.6 * (1.0 - a);
  vec3 col = vColor.rgb * (uSkyColor * (0.7 + 0.3 * nrm.z) + uSunColor * (lam + fwd)) + uEmit;
  gl_FragColor = vec4(col * a, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`

const CPU_SPRITE_VERT = /* glsl */ `
${BILLBOARD}
attribute vec3 iPos;
attribute vec4 iAxis;
attribute vec4 iColor;
attribute float iSeed;
void main() {
  if (iAxis.w <= 0.0 || iColor.a <= 0.0) { ${CULL} }
  vColor = iColor;
  vSeed = iSeed;
  gl_Position = billboard(iPos, iAxis.xyz, iAxis.w);
  #include <logdepthbuf_vertex>
}
`

const BALLISTIC_VERT = /* glsl */ `
${BILLBOARD}
attribute vec4 iLaunch;
attribute vec4 iLand;
uniform float uTime;
uniform float uG;
uniform float uFade;
uniform float uGrowth;
uniform float uRise;
uniform float uAlpha;
uniform vec3 uAlbedo;
void main() {
  float tau = uTime - iLaunch.z;
  float T = iLand.z;
  if (tau <= 0.0 || uAlpha <= 0.0) { ${CULL} }
  vec3 p;
  vec3 axis = vec3(0.0);
  float size = iLaunch.w;
  float a = uAlpha;
  if (tau < T) {
    float f = tau / T;
    p.xy = mix(iLaunch.xy, iLand.xy, f);
    p.z = 0.5 * uG * T * tau - 0.5 * uG * tau * tau;
    size *= 0.6 + 0.6 * f;
    a *= smoothstep(0.0, 0.05 * T + 0.05, tau);
    // A clump strings out along its path (launch speeds spread by about 5 %, capped at four widths) and
    // thins as it does: the same mass over a longer sprite.
    vec3 v = vec3((iLand.xy - iLaunch.xy) / T, 0.5 * uG * T - uG * tau);
    float speed = length(v);
    if (speed > 0.0) {
      float halfL = min(size + 0.05 * speed * tau, 4.0 * size);
      axis = v / speed * halfL;
      a *= size / halfL;
    }
  } else {
    float age = tau - T;
    p.xy = iLand.xy;
    size = size * 1.4 + uGrowth * sqrt(age);
    p.z = 0.5 * size + uRise * age;
    a *= exp(-age / uFade);
  }
  if (a < 0.003) { ${CULL} }
  p.z += groundZ(p.xy);
  vColor = vec4(uAlbedo * (0.75 + 0.5 * fract(iLand.w * 7.31)), a);
  vSeed = iLand.w;
  gl_Position = billboard(p, axis, size);
  #include <logdepthbuf_vertex>
}
`

const RING_VERT = /* glsl */ `
${BILLBOARD}
attribute vec4 iRing;
uniform float uR;
uniform float uW;
uniform float uH;
uniform float uSize;
uniform float uAlpha;
uniform vec3 uAlbedo;
void main() {
  if (uAlpha <= 0.0 || uR <= 0.0) { ${CULL} }
  float r = max(0.0, uR - iRing.y * uW);
  float s = uSize * (0.6 + 0.8 * fract(iRing.w * 13.7));
  vec3 p = vec3(cos(iRing.x) * r, sin(iRing.x) * r, 0.35 * s + iRing.z * uH);
  p.z += groundZ(p.xy);
  vColor = vec4(uAlbedo * (0.8 + 0.4 * fract(iRing.w * 5.1)), uAlpha * (1.0 - 0.7 * iRing.y) * (1.0 - 0.6 * iRing.z));
  vSeed = iRing.w;
  gl_Position = billboard(p, vec3(0.0), s);
  #include <logdepthbuf_vertex>
}
`

export type SpriteKind = 'emissive' | 'smoke'

function spriteMaterial(vertexShader: string, kind: SpriteKind, shared: SharedUniforms, extra: Record<string, { value: unknown }>, minPx: number): ShaderMaterial {
  const m = new ShaderMaterial({
    vertexShader,
    fragmentShader: kind === 'emissive' ? EMISSIVE_FRAG : SMOKE_FRAG,
    uniforms: {
      uPxAngle: shared.uPxAngle,
      uSunLocal: shared.uSunLocal,
      uSunColor: shared.uSunColor,
      uSkyColor: shared.uSkyColor,
      uNoise: shared.uNoise,
      uSmokeAtlas: shared.uSmokeAtlas,
      uSmokeAtlasOn: shared.uSmokeAtlasOn,
      uMinPx: { value: minPx },
      // Thermal radiance of hot smoke or ejecta (globe radiance units); emissive sprites ignore it.
      uEmit: { value: new Vector3() },
      ...extra,
    },
  })
  return kind === 'emissive' ? additive(m) : premultiplied(m)
}

export function cpuSpriteMaterial(kind: SpriteKind, shared: SharedUniforms): ShaderMaterial {
  return spriteMaterial(CPU_SPRITE_VERT, kind, shared, {}, kind === 'emissive' ? 1.5 : 0)
}

export function ballisticMaterial(shared: SharedUniforms, albedo: Vector3): ShaderMaterial {
  return spriteMaterial(
    BALLISTIC_VERT,
    'smoke',
    shared,
    {
      uTime: { value: 0 },
      uG: { value: G_E },
      uFade: { value: 60 },
      uGrowth: { value: 1 },
      uRise: { value: 0 },
      uAlpha: { value: 0 },
      uAlbedo: { value: albedo },
    },
    0,
  )
}

export function ringMaterial(shared: SharedUniforms, albedo: Vector3): ShaderMaterial {
  return spriteMaterial(
    RING_VERT,
    'smoke',
    shared,
    {
      uR: { value: 0 },
      uW: { value: 0 },
      uH: { value: 0 },
      uSize: { value: 0 },
      uAlpha: { value: 0 },
      uAlbedo: { value: albedo },
    },
    0,
  )
}

const TRAIL_VARYINGS = /* glsl */ `
varying vec3 vRel;
varying vec4 vA;
varying vec4 vB;
varying vec4 vNa;
varying vec4 vNb;
varying vec4 vMa;
varying vec4 vMb;
varying vec2 vF;
`

// Bounding quad of a tube segment in radii: room for the noisy outline (up to 1.25 r) and tilted joint planes.
const TRAIL_BOUND = '1.45'

// Positions are relative to the camera (uCamLocal), so the fragment ray starts at the origin.
const TRAIL_VERT = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
attribute vec4 iA;
attribute vec4 iB;
attribute vec4 iNa;
attribute vec4 iNb;
attribute vec4 iMa;
attribute vec4 iMb;
attribute vec2 iF;
uniform vec3 uCamLocal;
uniform float uPxAngle;
uniform float uMinPx;
${TRAIL_VARYINGS}
void main() {
  vec3 a = iA.xyz - uCamLocal;
  vec3 b = iB.xyz - uCamLocal;
  // Below the pixel floor the tube is drawn wider and thinner, so its width-integrated column is kept.
  float ra = max(iA.w, uPxAngle * length(a) * uMinPx);
  float rb = max(iB.w, uPxAngle * length(b) * uMinPx);
  vec3 nm = normalize(a + b);
  vec3 d = b - a;
  vec3 ax = d - dot(d, nm) * nm;
  if (dot(ax, ax) < 1e-8 * dot(d, d) + 1e-6) ax = cross(nm, abs(nm.z) < 0.9 ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0));
  ax = normalize(ax);
  vec3 side = normalize(cross(ax, nm));
  float R = ${TRAIL_BOUND} * max(ra, rb);
  vRel = (position.x < 0.0 ? a : b) + (ax * position.x + side * position.y) * R;
  vA = vec4(a, ra);
  vB = vec4(b, rb);
  vNa = vec4(iNa.xyz, iNa.w * iA.w / ra);
  vNb = vec4(iNb.xyz, iNb.w * iB.w / rb);
  vMa = iMa;
  vMb = iMb;
  vF = iF;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(vRel + uCamLocal, 1.0);
  #include <logdepthbuf_vertex>
}
`

// Tube: density sigma0 (1 - d^2/r^2) marched along the view ray, clipped to the slab between the segment's joint
// planes (noise-free analytic reference: trailColumn in trail.ts). The noise lives in material
// coordinates (undrifted path position plus the offset across the tube in radii), rotated off the texture axes so
// the tiling noise never repeats along the trail.
const TRAIL_FRAG = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
${GLSL_CONSTS}
uniform sampler3D uNoise;
uniform vec3 uSunLocal;
uniform vec3 uSunColor;
uniform vec3 uSkyColor;
uniform vec3 uCamLocal;
uniform vec3 uAlbedoHigh;
uniform vec3 uAlbedoLow;
uniform float uTime;
uniform vec3 uImpactLightPos;
uniform vec4 uImpactLight;
${TRAIL_VARYINGS}
const mat3 NOISE_ROT = mat3(0.4926, 0.7926, -0.3593, -0.6365, 0.6097, 0.4724, 0.5935, -0.0040, 0.8049);
// Material metres across the tube per tube radius, for tubes thinner than this.
const float CROSS_M = 900.0;
const int TRAIL_STEPS = 8;

void clipPlane(float g0, float g1, bool open, inout vec2 u) {
  if (abs(g1) < 1e-9) {
    if (open ? g0 <= 0.0 : g0 < 0.0) u.y = -1e30;
  } else if (g1 > 0.0) {
    u.x = max(u.x, -g0 / g1);
  } else {
    u.y = min(u.y, -g0 / g1);
  }
}

// Ray interval (u from tm) inside radius r and between the segment's joint planes; false if empty.
bool chord(float r, float tm, vec3 rd, vec3 a, vec3 b, float A, float B, float C, out vec2 u) {
  u = vec2(-tm, 1e30);
  if (A > 1e-8) {
    float disc = B * B - 4.0 * A * (C - r * r);
    if (disc <= 0.0) return false;
    float q = sqrt(disc);
    u = vec2(max(u.x, (-B - q) / (2.0 * A)), (-B + q) / (2.0 * A));
  } else if (C >= r * r) {
    return false;
  }
  clipPlane(tm * dot(rd, vNa.xyz) - dot(a, vNa.xyz), dot(rd, vNa.xyz), false, u);
  clipPlane(dot(b, vNb.xyz) - tm * dot(rd, vNb.xyz), -dot(rd, vNb.xyz), true, u);
  return u.y > u.x;
}

float billow(vec3 m) {
  vec3 q = NOISE_ROT * (m + vec3(0.0, 0.0, 2.0 * uTime));
  return texture(uNoise, q / 2300.0).r * 0.6 + texture(uNoise, q.yzx / 870.0 + 0.37).r * 0.4;
}

// Lobes in proportion to the tube radius: cross-fade between the power-of-two zooms around CROSS_M / r. Fixed zoom
// steps keep the pattern in place while the tube grows; a zoom that followed r would slide it along the trail.
float billowAt(vec3 m, float r) {
  float lv = log2(max(r, CROSS_M) / CROSS_M);
  float fl = floor(lv);
  float g = exp2(-fl);
  return mix(billow(m * g), billow(m * (0.5 * g)), lv - fl);
}

// Material coordinate of a camera-relative point p near the segment.
vec3 material(vec3 p, vec3 a, vec3 d, float L, out float f) {
  f = clamp(dot(p - a, d) / (L * L), 0.0, 1.0);
  vec3 rad = p - (a + d * f);
  // Never fewer material metres across than along: a tube wider than CROSS_M would get stripes across its axis.
  return mix(vMa.xyz, vMb.xyz, f) + rad * max(1.0, CROSS_M / mix(vA.w, vB.w, f));
}

void main() {
  #include <logdepthbuf_fragment>
  vec3 rd = normalize(vRel);
  vec3 a = vA.xyz;
  vec3 b = vB.xyz;
  vec3 d = b - a;
  float L = length(d);
  vec3 e = d / L;
  float tm = 0.5 * (dot(a, rd) + dot(b, rd));
  vec3 w = rd * tm - 0.5 * (a + b);
  float we = dot(w, e);
  float be = dot(rd, e);
  vec3 wp = w - we * e;
  vec3 rp = rd - be * e;
  float A = dot(rp, rp);
  float B = 2.0 * dot(wp, rp);
  float C = dot(wp, wp);
  vec2 u;
  // Bound of the noisy outline (radius x 1.3), clipped to this segment's slab.
  if (!chord(1.3 * max(vA.w, vB.w), tm, rd, a, b, A, B, C, u)) discard;
  // Midpoint march through the slab. Every sample takes radius, tau and noise from its own position, so the
  // density is one continuous field of position and the joints between segments cannot show.
  float du = u.y - u.x;
  float col = 0.0;
  float nsum = 0.0;
  float f = 0.0;
  float rn = 0.0;
  // Impact light intensity gathered per sample, weighted by its dust: the source can sit next to the tube, and one
  // light position per slab (its chord middle) gives every segment its own brightness step.
  float lw = 0.0;
  float wtot = 0.0;
  float lfwd = 0.0;
  for (int i = 0; i < TRAIL_STEPS; i++) {
    vec3 p = rd * (tm + u.x + (float(i) + 0.5) / float(TRAIL_STEPS) * du);
    float fi;
    vec3 m = material(p, a, d, L, fi);
    float ri = mix(vA.w, vB.w, fi);
    vec3 rad = p - (a + d * fi);
    float nl = billowAt(m, ri);
    // Outline noise scales the local radius by s; sigma0 / s^2 keeps the width-integrated mass of the model.
    float s = 0.7 + 0.6 * nl;
    float prof = max(0.0, 1.0 - dot(rad, rad) / (ri * ri * s * s));
    float sigma0 = 4.0 * mix(vNa.w, vNb.w, fi) / (PI * ri * s * s);
    float wi = sigma0 * prof * max(0.0, 1.0 + 2.6 * (nl - 0.5));
    col += wi;
    wtot += wi;
    vec3 toLi = uImpactLightPos - (p + uCamLocal);
    float d2 = dot(toLi, toLi);
    vec3 dli = toLi * inversesqrt(max(d2, 1e-6));
    float ei = wi / (d2 + uImpactLight.w);
    lw += ei;
    lfwd += ei * pow(max(0.0, dot(rd, dli)), 8.0);
    nsum += nl;
    f += fi;
    rn += ri;
  }
  col *= du / float(TRAIL_STEPS);
  f /= float(TRAIL_STEPS);
  rn /= float(TRAIL_STEPS);
  float n0 = nsum / float(TRAIL_STEPS);
  float r = rn;
  // Fades scale the density, not the alpha: a ray crossing two slabs would otherwise get more opacity than one
  // crossing a single slab, and the trail shows a rib per segment.
  vec3 pm = rd * (tm + u.x + 0.5 * du) + uCamLocal;
  col *= mix(vF.x, vF.y, f) * smoothstep(0.0, 0.35 * r, pm.z - groundZ(pm.xy));
  float alpha = 1.0 - exp(-col);
  #ifdef FX_DEPTH
  if (alpha < FX_DEPTH_ALPHA) discard;
  gl_FragColor = vec4(0.0);
  return;
  #endif
  if (alpha < 0.002) discard;
  // Lit like the smoke sprites: normal of the infinite cylinder where the ray enters it. The slab entry point
  // would lie on a joint plane for oblique rays and give every segment its own brightness step.
  float uc = A > 1e-8 ? -0.5 * B / A : 0.0;
  vec3 radial = (wp + rp * uc) / (1.3 * r);
  float q2 = min(dot(radial, radial), 1.0);
  vec3 rpn = A > 1e-8 ? rp / sqrt(A) : rd;
  vec3 nrm = normalize(radial - rpn * sqrt(1.0 - q2));
  float lam = clamp(dot(nrm, uSunLocal) * 0.8 + 0.2, 0.0, 1.0);
  float fwd = pow(max(0.0, dot(rd, uSunLocal)), 8.0) * 0.6 * (1.0 - alpha);
  vec3 alb = mix(uAlbedoHigh, uAlbedoLow, mix(vMa.w, vMb.w, f)) * (0.8 + 0.4 * n0);
  // Sunlight reflected by the ground reaches the underside (Lambertian ground, albedo about 0.3 for land);
  // without it the shadow side is lit by the sky alone and reads as a dark blue band.
  // (1 - nz) / 2 is the view factor from the surface to the ground plane: a side facing the horizon sees half ground.
  float bounce = 0.3 * max(uSunLocal.z, 0.0) * 0.5 * (1.0 - nrm.z);
  vec3 c = alb * (uSkyColor * (0.7 + 0.3 * nrm.z) + uSunColor * (lam + fwd + bounce));
  // The entry head or the fireball lights the dust near it, many times brighter than the sun close by.
  vec3 eL = uImpactLight.rgb * (lw / max(wtot, 1e-30));
  // Direction from the ray's closest point to the axis, the point the normal belongs to: the same for every slab
  // the ray crosses, where a per-slab sample average steps at each joint. Wrapped with a floor: thin edge dust and
  // multiple scattering light the far side too, and the exposure near the head leaves no sun or sky to fill it.
  float hl = 0.5 + 0.5 * dot(nrm, normalize(uImpactLightPos - (rd * (tm + uc) + uCamLocal)));
  float lamL = 0.15 + 0.85 * hl * hl;
  float fwdL = lfwd / max(lw, 1e-30) * 0.6 * (1.0 - alpha);
  c += alb * eL * RECIPROCAL_PI * (lamL + fwdL);
  gl_FragColor = vec4(c * alpha, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`

/**
 * Depth-only twin of a ray-marched effect material: writes depth where the effect opacity reaches `cut`.
 * The effects blend without depth, so the aerial-perspective pass would otherwise haze them with the depth of
 * whatever lies behind (near the limb the far ground, so the effect fades into the haze). It shares the uniforms
 * of the colour material; addDepthTwins draws it in the two passes an effect needs.
 */
export function depthTwin(m: ShaderMaterial, cut: number, aerial = false): ShaderMaterial {
  const d = new ShaderMaterial({
    vertexShader: m.vertexShader,
    fragmentShader: m.fragmentShader,
    uniforms: m.uniforms,
    defines: { ...m.defines, FX_DEPTH: 1, FX_DEPTH_ALPHA: cut.toFixed(3), ...(aerial ? { FX_DEPTH_AERIAL: FX_DEPTH_SHELL_ALPHA.toFixed(3) } : {}) },
    side: m.side,
  })
  d.colorWrite = false
  d.depthWrite = true
  d.transparent = true
  return d
}

/**
 * Render order of depth twins: after every blended effect (the atmosphere runs as a post pass) and before the
 * globe's cloud (10) and veil (11) shells, so depth decides whether a shell covers an effect.
 */
export const FX_DEPTH_ORDER = 9

/** Render order of the late depth twins: after the cloud and veil shells, which write no depth themselves. */
export const FX_DEPTH_LATE_ORDER = 12

/**
 * Opacity from which the late twin writes depth for the aerial-perspective pass. A hot fireball rim is bright at
 * low opacity; left at the ground depth behind it, the strip below the horizon gets the grazing far-ground haze
 * and turns into terrain colour.
 */
export const FX_DEPTH_ALPHA = 0.1

/** Opacity from which the early twin hides the shells: a lower cut shows its edge as a hard veil step in a soft rim. */
export const FX_DEPTH_SHELL_ALPHA = 0.5

/**
 * Adds both depth twins of an effect as children of its mesh: the early one decides whether the shells cover the
 * effect, the late one gives the aerial-perspective pass the effect's depth down to its faint rim.
 */
export function addDepthTwins(mesh: Mesh, m: ShaderMaterial, name: string): Mesh<BufferGeometry, ShaderMaterial>[] {
  const twins = [
    [FX_DEPTH_SHELL_ALPHA, FX_DEPTH_ORDER, `${name}-depth`],
    [FX_DEPTH_ALPHA, FX_DEPTH_LATE_ORDER, `${name}-depth-late`],
  ] as const
  return twins.map(([cut, order, n]) => {
    const d = new Mesh(mesh.geometry, depthTwin(m, cut, order === FX_DEPTH_LATE_ORDER))
    d.name = n
    d.frustumCulled = false
    d.renderOrder = order
    mesh.add(d)
    return d
  })
}

/** Dust trail tube (TrailTube in trail.ts); uCamLocal and uTime are set by the owner every update. */
export function trailMaterial(shared: SharedUniforms, albedoHigh: readonly number[], albedoLow: readonly number[]): ShaderMaterial {
  const m = new ShaderMaterial({
    vertexShader: TRAIL_VERT,
    fragmentShader: TRAIL_FRAG,
    side: DoubleSide,
    uniforms: {
      uSunLocal: shared.uSunLocal,
      uSunColor: shared.uSunColor,
      uSkyColor: shared.uSkyColor,
      uPxAngle: shared.uPxAngle,
      uNoise: shared.uNoise,
      uImpactLightPos: shared.uImpactLightPos,
      uImpactLight: shared.uImpactLight,
      uMinPx: { value: 1 },
      uCamLocal: { value: new Vector3() },
      uTime: { value: 0 },
      uAlbedoHigh: { value: new Vector3(albedoHigh[0], albedoHigh[1], albedoHigh[2]) },
      uAlbedoLow: { value: new Vector3(albedoLow[0], albedoLow[1], albedoLow[2]) },
    },
  })
  return premultiplied(m)
}

const SURFACE_VARYINGS = /* glsl */ `
varying vec3 vLocal;
varying vec3 vNormalV;
varying vec3 vViewV;
varying vec3 vSunV;
varying vec2 vUV;
`

const SHEET_VERT = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
${GLSL_CONSTS}
uniform float uR0;
uniform float uFlare;
uniform float uH;
uniform vec3 uSunLocal;
${SURFACE_VARYINGS}
void main() {
  float ang = position.x * 6.28318530718;
  float v = position.y;
  float r = uR0 + v * uFlare;
  vec3 p = vec3(cos(ang) * r, sin(ang) * r, v * uH);
  p.z += groundZ(p.xy);
  vec3 nL = normalize(vec3(cos(ang) * uH, sin(ang) * uH, -uFlare));
  vec4 c = modelViewMatrix * vec4(p, 1.0);
  vLocal = p;
  vNormalV = normalize((modelViewMatrix * vec4(nL, 0.0)).xyz);
  vViewV = -normalize(c.xyz);
  vSunV = normalize((modelViewMatrix * vec4(uSunLocal, 0.0)).xyz);
  vUV = vec2(position.x, v);
  gl_Position = projectionMatrix * c;
  #include <logdepthbuf_vertex>
}
`

const SHEET_FRAG = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
uniform sampler3D uNoise;
uniform sampler2D uStreakTex;
uniform float uStreakTexOn;
uniform vec3 uSunColor;
uniform vec3 uSkyColor;
uniform vec3 uAlbedo;
uniform float uAlpha;
uniform float uTau;
uniform float uJag;
uniform float uStreak;
uniform float uPhase;
uniform float uRays[SHEET_RAYS];
uniform float uRayAmp;
uniform vec3 uEmit;
uniform float uH;
uniform float uVeilSide;
${SURFACE_VARYINGS}
void main() {
  #include <logdepthbuf_fragment>
  // Noise is sampled on a circle (radius k = cycles / 2 pi) so the tiled texture never repeats around the ring.
  vec2 ring = vec2(cos(vUV.x * 6.28318530718), sin(vUV.x * 6.28318530718));
  float lobe = texture(uNoise, vec3(ring * 0.45 + 0.5, 0.37 + 0.2 * uPhase)).r;
  // The streak image tiles in x only; the low-frequency warp keeps its whole-number repeats from lining up.
  float streak = uStreakTexOn > 0.5
    ? texture(uStreakTex, vec2(vUV.x * max(1.0, floor(0.5 * uStreak)) + 0.6 * (lobe - 0.5), vUV.y)).a
    : texture(uNoise, vec3(ring * (uStreak * 0.159), vUV.y * 0.5 + uPhase)).r;
  float fine = texture(uNoise, vec3(ring * (uStreak * 0.477), vUV.y * 2.0 + uPhase + 0.21)).r;
  // Rays: narrow azimuths of denser, faster ejecta (Kadono et al. 2015, Icarus 250, 215); between them the rim
  // stands lower and its height wanders with the low-frequency lobes.
  float ray = 0.0;
  for (int i = 0; i < SHEET_RAYS; i++) {
    float d = abs(fract(vUV.x - uRays[i] + 0.5) - 0.5);
    float w = 0.004 + 0.008 * fract(uRays[i] * 41.7);
    ray = max(ray, (0.5 + 0.5 * fract(uRays[i] * 17.3)) * exp(-d * d / (w * w)));
  }
  float edge = (1.0 - vUV.y) - uJag * (fine - 0.3) - uRayAmp * (0.3 * (1.0 - ray) + 0.25 * (lobe - 0.5));
  float top = smoothstep(0.0, 0.25, edge);
  float dens = top * (0.3 + 0.9 * streak) * (1.0 + uRayAmp * 0.6 * ray) * smoothstep(0.0, 0.04, vUV.y);
  vec3 n = normalize(vNormalV);
  vec3 v = normalize(vViewV);
  float facing = abs(dot(n, v));
  float a;
  float lam;
  vec3 tint = vec3(1.0);
  if (uTau > 0.0) {
    // Optically thick dust sheet. Fine dust kicked up where the curtain lands thickens and pales the base.
    // Above tau 20 the sheet is opaque anyway; the cap only keeps the ragged top edge soft.
    float base = 1.0 - smoothstep(0.0, 0.18, vUV.y);
    dens += 0.8 * base * top;
    a = uAlpha * (1.0 - exp(-min(uTau, 20.0) * dens / max(facing, 0.05)));
    tint = mix(vec3(1.0), vec3(1.3, 1.26, 1.2), base);
    // Lit like a surface on the side facing the camera; thin parts let forward-scattered light through.
    float ndl = dot(n * sign(dot(n, v)), vSunV);
    lam = 0.15 + 0.85 * max(ndl, 0.0) + 0.5 * (1.0 - a) * max(-ndl, 0.0);
  } else {
    a = 1.0 - pow(1.0 - clamp(uAlpha * dens, 0.0, 0.97), 1.0 / max(facing, 0.2));
    lam = abs(dot(n, vSunV)) * 0.65 + 0.35;
  }
  // Ray-carrying curtains: the foot frays like the top, so seen from above the inner edge is no clean circle.
  float foot = vUV.y + 0.05 - 0.25 * (fine - 0.3) - 0.15 * (lobe - 0.5);
  a *= mix(1.0, smoothstep(0.0, 0.15, foot), uRayAmp);
  #ifdef SHEET_VEIL_SPLIT
  // The veil shell is a thin layer at VEIL_LAYER: the part of the curtain on the camera's side of it draws after
  // the shells (2), the rest before them (1), handing over across a band instead of along a depth contour.
  float nearSide = smoothstep(0.0, SHEET_VEIL_BAND, uVeilSide * (vUV.y * uH - VEIL_LAYER));
  #if SHEET_VEIL_SPLIT == 1
  a *= 1.0 - nearSide;
  #elif SHEET_VEIL_SPLIT == 2
  a *= nearSide;
  #else
  // Early depth twin: hides the cloud shell behind the far part only. It stops short of the veil layer: ending at
  // it, the twin met the veil shell within the depth precision and hid the veil in dashes along the curtain.
  if (uVeilSide * (vUV.y * uH - VEIL_LAYER) > -SHEET_TWIN_MARGIN) discard;
  #endif
  #endif
  #ifdef FX_DEPTH
  if (a < FX_DEPTH_ALPHA) discard;
  gl_FragColor = vec4(0.0);
  return;
  #endif
  if (a < 0.002) discard;
  vec3 col = uAlbedo * tint * (0.75 + 0.5 * fine) * (uSkyColor + uSunColor * lam) + uEmit * (0.8 + 0.4 * fine);
  gl_FragColor = vec4(col * a, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`

/** Ray azimuths a curtain sheet can carry (uRays, fractions of a turn; uRayAmp 0 = none). */
export const SHEET_RAYS = 12

/** Height of the globe's veil shell (VEIL_HEIGHT_M in globe/veilShell.ts). */
export const VEIL_LAYER_M = 15_000
/** Height band over which a sheet hands over from under the veil shell to over it. */
export const SHEET_VEIL_BAND_M = 30_000
/** Distance on the far side of the veil layer at which a sheet's early depth twin ends. */
export const SHEET_TWIN_MARGIN_M = 5_000

/** +1 when the camera (ENU of the effect, metres) is above the veil shell, -1 below it (uVeilSide). */
export function sheetVeilSide(camLocal: Vector3): number {
  const R = Number(EARTH_R)
  const alt = Math.hypot(camLocal.x, camLocal.y, camLocal.z + R) - R
  return alt > VEIL_LAYER_M ? 1 : -1
}

/** Render order of the part of a sheet on the camera's side of the veil: after the veil shell (11). */
export const FX_SHEET_OVER_ORDER = 11.5

/**
 * Passes of a sheet that rises through the veil shell, as children of its mesh. The colour material keeps the part
 * behind the veil (the shells cover it), a copy after the shells draws the part on the camera's side; the early
 * twin hides the cloud shell behind the far part only, and the late twin gives the aerial perspective the depth.
 * With the plain early twin the veil was cut along the curtain's veil-height contour from opacity one half.
 */
export function addSheetVeilPasses(mesh: Mesh, m: ShaderMaterial, name: string): Mesh<BufferGeometry, ShaderMaterial>[] {
  const early = depthTwin(m, FX_DEPTH_SHELL_ALPHA)
  early.defines = { ...early.defines, SHEET_VEIL_SPLIT: 3, SHEET_TWIN_MARGIN: SHEET_TWIN_MARGIN_M.toFixed(1) }
  const late = depthTwin(m, FX_DEPTH_ALPHA)
  const over = m.clone()
  over.uniforms = m.uniforms
  over.defines = { ...m.defines, SHEET_VEIL_SPLIT: 2 }
  m.defines = { ...m.defines, SHEET_VEIL_SPLIT: 1 }
  m.needsUpdate = true
  const parts = [
    [early, FX_DEPTH_ORDER, `${name}-depth`],
    [over, FX_SHEET_OVER_ORDER, `${name}-over`],
    [late, FX_DEPTH_LATE_ORDER, `${name}-depth-late`],
  ] as const
  return parts.map(([mat, order, n]) => {
    const d = new Mesh(mesh.geometry, mat)
    d.name = n
    d.frustumCulled = false
    d.renderOrder = order
    mesh.add(d)
    return d
  })
}

export function sheetMaterial(shared: SharedUniforms, albedo: Vector3, jag: number, streak: number): ShaderMaterial {
  const m = new ShaderMaterial({
    vertexShader: SHEET_VERT,
    fragmentShader: SHEET_FRAG,
    side: DoubleSide,
    defines: { SHEET_RAYS, VEIL_LAYER: VEIL_LAYER_M.toFixed(1), SHEET_VEIL_BAND: SHEET_VEIL_BAND_M.toFixed(1) },
    uniforms: {
      uRays: { value: new Array<number>(SHEET_RAYS).fill(0) },
      uRayAmp: { value: 0 },
      uVeilSide: { value: 1 },
      uSunLocal: shared.uSunLocal,
      uSunColor: shared.uSunColor,
      uSkyColor: shared.uSkyColor,
      uNoise: shared.uNoise,
      uStreakTex: shared.uStreakTex,
      uStreakTexOn: shared.uStreakTexOn,
      uR0: { value: 0 },
      uFlare: { value: 0 },
      uH: { value: 0 },
      uAlpha: { value: 0 },
      uTau: { value: 0 },
      uAlbedo: { value: albedo },
      uJag: { value: jag },
      uStreak: { value: streak },
      uPhase: { value: 0 },
      // Thermal radiance of hot ejecta (globe radiance units).
      uEmit: { value: new Vector3() },
    },
  })
  return premultiplied(m)
}

const CAVITY_VERT = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
${GLSL_CONSTS}
uniform float uR;
uniform float uDepth;
uniform vec3 uSunLocal;
${SURFACE_VARYINGS}
void main() {
  float rho = position.x;
  float ang = position.y * 6.28318530718;
  float z = -uDepth * (1.0 - rho * rho);
  float dzdr = 2.0 * uDepth * rho / max(uR, 1.0);
  vec3 p = vec3(cos(ang) * rho * uR, sin(ang) * rho * uR, z);
  p.z += groundZ(p.xy);
  vec3 nL = normalize(vec3(-dzdr * cos(ang), -dzdr * sin(ang), 1.0));
  vec4 c = modelViewMatrix * vec4(p, 1.0);
  vLocal = p;
  vNormalV = normalize((modelViewMatrix * vec4(nL, 0.0)).xyz);
  vViewV = -normalize(c.xyz);
  vSunV = normalize((modelViewMatrix * vec4(uSunLocal, 0.0)).xyz);
  vUV = vec2(rho, position.y);
  gl_Position = projectionMatrix * c;
  #include <logdepthbuf_vertex>
}
`

const CAVITY_FRAG = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
uniform sampler3D uNoise;
uniform vec3 uSunColor;
uniform vec3 uSkyColor;
uniform float uPhase;
${SURFACE_VARYINGS}
void main() {
  #include <logdepthbuf_fragment>
  vec3 n = normalize(vNormalV);
  vec3 v = normalize(vViewV);
  float ndv = max(dot(n, v), 0.0);
  float fres = 0.02 + 0.98 * pow(1.0 - ndv, 5.0);
  vec3 r = reflect(-v, n);
  float spec = pow(max(dot(r, vSunV), 0.0), 180.0);
  vec3 deep = vec3(0.004, 0.022, 0.032) * (uSkyColor * 2.0 + uSunColor * 0.25);
  vec3 col = mix(deep, uSkyColor * 1.6, fres) + uSunColor * spec * 2.5;
  float rho = vUV.x;
  float n1 = texture(uNoise, vec3(vUV.y * 8.0, rho * 1.5 + uPhase, 0.3)).r;
  float foam = smoothstep(0.75, 0.98, rho) * smoothstep(0.35, 0.75, n1);
  col = mix(col, vec3(0.8, 0.84, 0.86) * (uSkyColor + uSunColor * 0.6), foam);
  float a = smoothstep(1.0, 0.96, rho);
  gl_FragColor = vec4(col * a, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`

export function cavityMaterial(shared: SharedUniforms): ShaderMaterial {
  const m = new ShaderMaterial({
    vertexShader: CAVITY_VERT,
    fragmentShader: CAVITY_FRAG,
    uniforms: {
      uSunLocal: shared.uSunLocal,
      uSunColor: shared.uSunColor,
      uSkyColor: shared.uSkyColor,
      uNoise: shared.uNoise,
      uR: { value: 0 },
      uDepth: { value: 0 },
      uPhase: { value: 0 },
    },
  })
  premultiplied(m)
  // The open cavity replaces the ocean surface inside it, so it ignores the ocean depth.
  m.depthTest = false
  m.depthWrite = true
  return m
}

const SHELL_VERT = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
uniform vec3 uCenter;
uniform float uRadius;
uniform vec3 uSunLocal;
${SURFACE_VARYINGS}
void main() {
  vec4 c = modelViewMatrix * vec4(position, 1.0);
  vLocal = uCenter + position * uRadius;
  vNormalV = normalize((modelViewMatrix * vec4(position, 0.0)).xyz);
  vViewV = -normalize(c.xyz);
  vSunV = normalize((modelViewMatrix * vec4(uSunLocal, 0.0)).xyz);
  vUV = uv;
  gl_Position = projectionMatrix * c;
  #include <logdepthbuf_vertex>
}
`

const SHELL_FRAG = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
${GLSL_CONSTS}
uniform vec3 uSunColor;
uniform vec3 uSkyColor;
uniform float uAlpha;
uniform float uRadius;
${SURFACE_VARYINGS}
void main() {
  #include <logdepthbuf_fragment>
  float zg = vLocal.z - groundZ(vLocal.xy);
  if (zg < 0.0) discard;
  vec3 n = normalize(vNormalV);
  float fres = pow(1.0 - abs(dot(n, normalize(vViewV))), 4.0);
  float a = uAlpha * fres * smoothstep(0.0, 0.04 * uRadius, zg);
  if (a < 0.002) discard;
  float lam = abs(dot(n, vSunV)) * 0.5 + 0.5;
  vec3 col = vec3(0.9, 0.92, 0.95) * (uSkyColor + uSunColor * lam);
  gl_FragColor = vec4(col * a, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`

export function shellMaterial(shared: SharedUniforms): ShaderMaterial {
  const m = new ShaderMaterial({
    vertexShader: SHELL_VERT,
    fragmentShader: SHELL_FRAG,
    side: DoubleSide,
    uniforms: {
      uSunLocal: shared.uSunLocal,
      uSunColor: shared.uSunColor,
      uSkyColor: shared.uSkyColor,
      uCenter: { value: new Vector3() },
      uRadius: { value: 1 },
      uAlpha: { value: 0 },
    },
  })
  return premultiplied(m)
}

const VOLUME_VERT = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
uniform vec3 uBoxCenter;
uniform vec3 uBoxHalf;
varying vec3 vLocal;
void main() {
  vLocal = uBoxCenter + position * uBoxHalf;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  #include <logdepthbuf_vertex>
}
`

const VOLUME_FRAG = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
${GLSL_CONSTS}
uniform sampler3D uNoise;
uniform vec3 uSunLocal;
uniform vec3 uSunColor;
uniform vec3 uSkyColor;
uniform vec3 uCamLocal;
uniform vec3 uBoxCenter;
uniform vec3 uBoxHalf;
uniform vec4 uBall;
uniform vec3 uStem;
uniform vec3 uHotCore;
uniform vec3 uHotEdge;
uniform float uHotness;
uniform float uGlowScale;
#ifdef FX_DEPTH_AERIAL
// Only a glowing rim needs its own depth at low opacity. A cold cloud scatters light much like the ground seen
// through it; at the cloud's depth that ground loses the haze of the low air and the rim reads dark.
#define FX_DEPTH_CUT mix(FX_DEPTH_AERIAL, FX_DEPTH_ALPHA, clamp(uHotness * uGlowScale, 0.0, 1.0))
#else
#define FX_DEPTH_CUT FX_DEPTH_ALPHA
#endif
uniform vec3 uAlbedo;
uniform float uPhase;
uniform float uTorus;
varying vec3 vLocal;

// Orthonormal turn between octaves, so the lattice axes of the octaves do not line up.
const mat3 OCT_ROT = mat3(0.00, 0.80, 0.60, -0.80, 0.36, -0.48, -0.60, -0.48, 0.64);

float fbm(vec3 p) {
  float s = 0.0;
  float a = 0.5;
  float norm = 0.0;
  for (int i = 0; i < OCTAVES; i++) {
    s += a * texture(uNoise, p).r;
    norm += a;
    p = OCT_ROT * p * 2.03 + vec3(0.31, 0.17, 0.43);
    a *= 0.5;
  }
  return s / norm;
}

// Ellipsoid that turns into a vortex ring (toroidal cap) as uTorus goes to 1. Heights count from the curved
// ground, so a wide cap or haze layer bends with the Earth instead of standing off it as a flat plane.
float shapeBall(vec3 p) {
  float z = p.z - groundZ(p.xy) - uBall.x;
  vec3 q = vec3(p.xy, z) / vec3(uBall.y, uBall.y, uBall.z);
  float e = 1.0 - length(q);
  if (uTorus <= 0.0) return e;
  // Vortex roll: a tube of round cross-section in metres (not in the flattened q space), so the rolled-under rim
  // shows a rounded lobe from the side. Dome on top, hollow underneath (inflow of the afterwinds).
  float a = min(0.38 * uBall.y, 0.95 * uBall.z);
  float t = 1.0 - length(vec2(length(p.xy) - (uBall.y - a), z)) / a;
  float dome = mix(e - 0.85, e, smoothstep(-0.15, 0.35, q.z));
  return mix(e, max(t, dome), uTorus);
}

float shapeStem(vec3 p) {
  if (uStem.z <= 0.0) return -1.0;
  float d = 1.0 - length(p.xy) / uStem.x;
  return min(d, (uStem.y - p.z) / uStem.x);
}

// Extinction per metre at p; core = 0..1 depth inside the ball for the emission colour.
float density(vec3 p, out float core) {
  core = 0.0;
  if (p.z < groundZ(p.xy)) return 0.0;
  float b = shapeBall(p);
  float s = shapeStem(p);
  if (b < -0.35 && s < -0.35) return 0.0;
  // Noise in metres per cloud thickness: a wide flat cloud gets many lobes along its rim, not a few stretched ones.
  vec3 q = vec3(p.xy, p.z - groundZ(p.xy) - uBall.x) / min(uBall.y, 2.0 * uBall.z);
  // The noise texture repeats every 1.8 thicknesses; on a plume many thicknesses wide that reads as a grid from
  // above. A slow sideways warp with an incommensurate period shifts each repeat by a different amount.
  vec2 warp = vec2(texture(uNoise, vec3(q.xy * 0.071, 0.21)).r, texture(uNoise, vec3(q.yx * 0.071, 0.63)).r) - 0.5;
  float n = fbm(q * 0.55 + vec3(warp * 1.6, -uPhase));
  // Noise lobes taper to zero inside the march boxes (ball 1.3 radii, stem 1.4), so no box face cuts them.
  float db = smoothstep(0.0, 0.45, b + (n - 0.5) * 0.7) * smoothstep(-0.3, -0.1, b);
  float ds = smoothstep(0.0, 0.5, s + (n - 0.5) * 0.9) * smoothstep(-0.4, -0.2, s);
  float sb = db * uBall.w;
  float sigma = sb + ds * uStem.z;
  // Only the fireball emits; the dust stem scatters. core carries both the depth and the ball share.
  core = clamp(b * 1.6, 0.0, 1.0) * (sigma > 0.0 ? sb / sigma : 0.0);
  return sigma;
}

float hg(float g, float mu) { return (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * mu, 1.5); }

float shapeDensity(vec3 p) {
  if (p.z < groundZ(p.xy)) return 0.0;
  return smoothstep(-0.1, 0.3, shapeBall(p)) * uBall.w + smoothstep(-0.1, 0.3, shapeStem(p)) * uStem.z;
}

vec2 boxHit(vec3 ro, vec3 rd, vec3 c, vec3 h) {
  vec3 inv = 1.0 / rd;
  vec3 t0 = (c - h - ro) * inv;
  vec3 t1 = (c + h - ro) * inv;
  vec3 tmin = min(t0, t1);
  vec3 tmax = max(t0, t1);
  return vec2(max(max(tmin.x, tmin.y), tmin.z), min(min(tmax.x, tmax.y), tmax.z));
}

// Ray distance to the curved ground z = groundZ(xy), the nearer root of a quadratic in t (-1: none ahead).
float groundHit(vec3 ro, vec3 rd) {
  float a = dot(rd.xy, rd.xy) / (2.0 * EARTH_R);
  float b = rd.z + dot(ro.xy, rd.xy) / EARTH_R;
  float c = ro.z - groundZ(ro.xy);
  float disc = b * b - 4.0 * a * c;
  if (c <= 0.0 || disc < 0.0) return -1.0;
  float q = -b + sqrt(disc);
  return q > 0.0 ? 2.0 * c / q : -1.0;
}

float ph0;
float ph1;
float ph2;
// Ray distances at which the transmittance first drops below one half and below the depth cut (-1: never).
float tHalf = -1.0;
float tCut = -1.0;

// Front-to-back march over [t0, t1]; dt is per interval, so a thin stem gets as many samples as the ball.
void march(vec3 ro, vec3 rd, float t0, float t1, inout vec3 col, inout float T) {
  if (t1 <= t0 || T < 0.01) return;
  float dt = (t1 - t0) / float(STEPS);
  float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  float t = t0 + dt * jitter;
  float lightStep = 0.35 * uBall.z;
  for (int i = 0; i < STEPS; i++) {
    vec3 p = ro + rd * t;
    float core;
    float sig = density(p, core);
    if (sig > 0.0) {
      float a = 1.0 - exp(-sig * dt);
      #ifndef FX_DEPTH
      float od = 0.0;
      #if LIGHT_STEPS > 0
      for (int j = 1; j <= LIGHT_STEPS; j++) od += shapeDensity(p + uSunLocal * (lightStep * float(j)));
      od *= lightStep;
      #endif
      // Multiple scattering as octaves of weaker extinction, weight and anisotropy (Wrenninge et al. 2013).
      float lt = exp(-od) * ph0 + 0.5 * exp(-0.5 * od) * ph1 + 0.25 * exp(-0.25 * od) * ph2;
      vec3 emit = mix(uHotEdge, uHotCore, core * core) * (uHotness * uGlowScale) * step(1e-3, core);
      vec3 scat = uAlbedo * (uSkyColor + uSunColor * lt) * (1.0 - 0.8 * uHotness * uGlowScale);
      col += T * a * (emit + scat);
      #endif
      T *= 1.0 - a;
      #ifdef FX_DEPTH
      if (tHalf < 0.0 && T < 0.5) tHalf = t;
      if (tCut < 0.0 && T < 1.0 - FX_DEPTH_ALPHA) tCut = t;
      #endif
      if (T < 0.01) return;
    }
    t += dt;
  }
}

void main() {
  #include <logdepthbuf_fragment>
  vec3 ro = uCamLocal;
  vec3 rd = normalize(vLocal - uCamLocal);
  rd = sign(rd) * max(abs(rd), vec3(1e-6));
  vec2 h = boxHit(ro, rd, uBoxCenter, uBoxHalf);
  float tMin = max(h.x, 0.0);
  float tMax = h.y;
  float tGround = groundHit(ro, rd);
  if (tGround > 0.0) tMax = min(tMax, tGround);
  if (tMax <= tMin) discard;
  // The box holds both the ball and the stem; marching all of it undersamples a narrow stem (hatched bands).
  float sag = groundZ(1.3 * uBall.yy);
  vec2 ib = boxHit(ro, rd, vec3(0.0, 0.0, uBall.x + 0.5 * sag), vec3(1.3 * uBall.yy, 1.3 * uBall.z - 0.5 * sag));
  ib = vec2(max(ib.x, tMin), min(ib.y, tMax));
  vec2 is = vec2(1.0, 0.0);
  if (uStem.z > 0.0) {
    float sr = 1.5 * uStem.x;
    float sTop = uStem.y + sr;
    is = boxHit(ro, rd, vec3(0.0, 0.0, 0.5 * sTop - 0.5 * sr), vec3(sr, sr, 0.5 * sTop + 0.5 * sr));
    is = vec2(max(is.x, tMin), min(is.y, tMax));
  }
  bool hb = ib.y > ib.x;
  bool hs = is.y > is.x;
  if (!hb && !hs) discard;
  float mu = dot(rd, uSunLocal);
  float g = 0.35;
  ph0 = hg(g, mu);
  ph1 = hg(0.5 * g, mu);
  ph2 = hg(0.25 * g, mu);
  vec3 col = vec3(0.0);
  float T = 1.0;
  if (hb && hs && is.x <= ib.y && ib.x <= is.y) {
    march(ro, rd, min(ib.x, is.x), max(ib.y, is.y), col, T);
  } else if (hb && hs) {
    vec2 first = ib.x < is.x ? ib : is;
    vec2 second = ib.x < is.x ? is : ib;
    march(ro, rd, first.x, first.y, col, T);
    march(ro, rd, second.x, second.y, col, T);
  } else {
    vec2 one = hb ? ib : is;
    march(ro, rd, one.x, one.y, col, T);
  }
  float alpha = 1.0 - T;
  #ifdef FX_DEPTH
  if (alpha < FX_DEPTH_CUT || tCut < 0.0) discard;
  // Depth of the cloud, not of the box face (a wide layer's box can reach almost to the camera). It slides to the
  // ground behind as alpha falls to the cut, so the aerial perspective does not step at the mask edge; the slide
  // runs in 1 / t, so a faint rim keeps about the cloud's depth instead of the far ground's haze.
  // View w grows linearly along the camera ray: scale the face's w by t / tFace.
  #if defined(USE_LOGARITHMIC_DEPTH_BUFFER)
  float tBack = tGround > 0.0 ? tGround : h.y;
  float tFront = max(tHalf > 0.0 ? tHalf : tCut, 1.0);
  float tDepth = 1.0 / mix(1.0 / tBack, 1.0 / tFront, smoothstep(FX_DEPTH_CUT, max(0.5, FX_DEPTH_CUT + 0.1), alpha));
  if (vIsPerspective != 0.0) gl_FragDepth = log2(1.0 + (vFragDepth - 1.0) * tDepth / length(vLocal - ro)) * logDepthBufFC * 0.5;
  #endif
  gl_FragColor = vec4(0.0);
  #else
  if (alpha < 0.002) discard;
  gl_FragColor = vec4(min(col, vec3(MAX_RADIANCE)), alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #endif
}
`

export function volumeMaterial(shared: SharedUniforms, steps: number, lightSteps: number, octaves: number): ShaderMaterial {
  const m = new ShaderMaterial({
    vertexShader: VOLUME_VERT,
    fragmentShader: VOLUME_FRAG,
    defines: { STEPS: steps, LIGHT_STEPS: lightSteps, OCTAVES: octaves },
    uniforms: {
      uNoise: shared.uNoise,
      uSunLocal: shared.uSunLocal,
      uSunColor: shared.uSunColor,
      uSkyColor: shared.uSkyColor,
      uCamLocal: { value: new Vector3() },
      uBoxCenter: { value: new Vector3() },
      uBoxHalf: { value: new Vector3(1, 1, 1) },
      uBall: { value: new Vector4() },
      uStem: { value: new Vector3() },
      uHotCore: { value: new Vector3() },
      uHotEdge: { value: new Vector3() },
      uHotness: { value: 0 },
      uGlowScale: { value: 1 },
      uAlbedo: { value: new Vector3(0.5, 0.5, 0.5) },
      uPhase: { value: 0 },
      uTorus: { value: 0 },
    },
  })
  return premultiplied(m)
}
