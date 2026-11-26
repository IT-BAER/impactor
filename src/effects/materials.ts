// Shaders of the impact visuals. All positions are ENU metres of the effect group, so the
// GPU only sees small coordinates; modelViewMatrix carries the ECEF placement.
import {
  AddEquation,
  CustomBlending,
  type Data3DTexture,
  DoubleSide,
  OneFactor,
  OneMinusSrcAlphaFactor,
  ShaderMaterial,
  Vector3,
  Vector4,
} from 'three'

export interface SharedUniforms {
  uSunLocal: { value: Vector3 }
  uSunColor: { value: Vector3 }
  uSkyColor: { value: Vector3 }
  /** Radians per screen pixel (vertical), for the minimum sprite size. */
  uPxAngle: { value: number }
  uNoise: { value: Data3DTexture }
}

export function createSharedUniforms(noise: Data3DTexture): SharedUniforms {
  return {
    uSunLocal: { value: new Vector3(0, 0, 1) },
    uSunColor: { value: new Vector3(3, 3, 3) },
    uSkyColor: { value: new Vector3(0.2, 0.25, 0.35) },
    uPxAngle: { value: 1e-3 },
    uNoise: { value: noise },
  }
}

/** Sun radiance reddened by the air mass and a sky ambient term, from the local sun direction. */
export function updateLighting(u: SharedUniforms, sunLocal: Vector3): void {
  u.uSunLocal.value.copy(sunLocal)
  const el = sunLocal.z
  const day = Math.min(1, Math.max(0, (el + 0.08) / 0.2))
  const s = day * day * (3 - 2 * day)
  const air = 1 / Math.max(0.06, el + 0.06)
  u.uSunColor.value.set(Math.exp(-0.035 * air), Math.exp(-0.085 * air), Math.exp(-0.2 * air)).multiplyScalar(3 * s)
  u.uSkyColor.value.set(0.3, 0.42, 0.62).multiplyScalar(0.55 * s).addScalar(0.012)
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
uniform float uPxAngle;
uniform float uMinPx;
uniform vec3 uSunLocal;
varying vec2 vUv;
varying float vLocalZ;
varying float vHalfW;
varying float vEnergy;
varying vec3 vAxV;
varying vec3 vSideV;
varying vec3 vToCamV;
varying vec3 vSunV;
varying vec4 vColor;
varying float vSeed;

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
      side = normalize(cross(n, ax));
      l = max(length(ap), w);
    } else {
      l = w;
    }
  }
  vEnergy = (halfW * max(halfL, halfW)) / max(w * l, 1e-30);
  vec3 pos = c.xyz + ax * position.x * l + side * position.y * w;
  vec3 upV = normalize((modelViewMatrix * vec4(0.0, 0.0, 1.0, 0.0)).xyz);
  vUv = position.xy;
  vLocalZ = center.z + dot(pos - c.xyz, upV);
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
uniform sampler3D uNoise;
uniform vec3 uSunColor;
uniform vec3 uSkyColor;
varying vec2 vUv;
varying float vLocalZ;
varying float vHalfW;
varying float vEnergy;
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
  float r2 = dot(vUv, vUv);
  if (r2 >= 1.0) discard;
  float fall = (exp(-r2 * 6.0) + 0.08 * exp(-r2 * 1.5)) * (1.0 - r2);
  float ground = smoothstep(-0.3 * vHalfW, 0.3 * vHalfW, vLocalZ);
  gl_FragColor = vec4(vColor.rgb * vColor.a * fall * vEnergy * ground, 0.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`

const SMOKE_FRAG = /* glsl */ `
${FRAG_HEAD}
void main() {
  #include <logdepthbuf_fragment>
  float r2 = dot(vUv, vUv);
  if (r2 >= 1.0) discard;
  vec3 np = vec3(vUv * 0.42, 0.0) + vec3(vSeed, vSeed * 1.31, vSeed * 0.77);
  float n = texture(uNoise, np).r * 0.65 + texture(uNoise, np * 2.07 + 0.37).r * 0.35;
  float d = 1.0 - r2;
  float dens = smoothstep(0.0, 0.7, d * (0.35 + 1.2 * n) - 0.12);
  float a = clamp(vColor.a * dens, 0.0, 1.0) * smoothstep(0.0, 0.35 * vHalfW, vLocalZ);
  if (a < 0.002) discard;
  vec3 nrm = normalize(vAxV * vUv.x + vSideV * vUv.y + vToCamV * sqrt(d));
  float lam = clamp(dot(nrm, vSunV) * 0.6 + 0.4, 0.0, 1.0);
  float fwd = pow(max(0.0, dot(-vToCamV, vSunV)), 8.0) * 0.6;
  vec3 col = vColor.rgb * (uSkyColor + uSunColor * (lam + fwd));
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
  float size = iLaunch.w;
  float a = uAlpha;
  if (tau < T) {
    float f = tau / T;
    p.xy = mix(iLaunch.xy, iLand.xy, f);
    p.z = 0.5 * uG * T * tau - 0.5 * uG * tau * tau;
    size *= 0.6 + 0.6 * f;
    a *= smoothstep(0.0, 0.05 * T + 0.05, tau);
  } else {
    float age = tau - T;
    p.xy = iLand.xy;
    size = size * 1.4 + uGrowth * sqrt(age);
    p.z = 0.5 * size + uRise * age;
    a *= exp(-age / uFade);
  }
  if (a < 0.003) { ${CULL} }
  vColor = vec4(uAlbedo * (0.75 + 0.5 * fract(iLand.w * 7.31)), a);
  vSeed = iLand.w;
  gl_Position = billboard(p, vec3(0.0), size);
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
      uMinPx: { value: minPx },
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
      uG: { value: 9.81 },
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
uniform vec3 uSunColor;
uniform vec3 uSkyColor;
uniform vec3 uAlbedo;
uniform float uAlpha;
uniform float uJag;
uniform float uStreak;
uniform float uPhase;
${SURFACE_VARYINGS}
void main() {
  #include <logdepthbuf_fragment>
  float streak = texture(uNoise, vec3(vUV.x * uStreak, vUV.y * 0.5 + uPhase, 0.5)).r;
  float fine = texture(uNoise, vec3(vUV.x * uStreak * 3.0, vUV.y * 2.0 + uPhase, 0.21)).r;
  float top = smoothstep(0.0, 0.25, (1.0 - vUV.y) - uJag * (fine - 0.3));
  float a = uAlpha * top * (0.3 + 0.9 * streak) * smoothstep(0.0, 0.04, vUV.y);
  vec3 n = normalize(vNormalV);
  float facing = abs(dot(n, normalize(vViewV)));
  a = 1.0 - pow(1.0 - clamp(a, 0.0, 0.97), 1.0 / max(facing, 0.2));
  if (a < 0.002) discard;
  float lam = abs(dot(n, vSunV)) * 0.65 + 0.35;
  vec3 col = uAlbedo * (0.75 + 0.5 * fine) * (uSkyColor + uSunColor * lam);
  gl_FragColor = vec4(col * a, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`

export function sheetMaterial(shared: SharedUniforms, albedo: Vector3, jag: number, streak: number): ShaderMaterial {
  const m = new ShaderMaterial({
    vertexShader: SHEET_VERT,
    fragmentShader: SHEET_FRAG,
    side: DoubleSide,
    uniforms: {
      uSunLocal: shared.uSunLocal,
      uSunColor: shared.uSunColor,
      uSkyColor: shared.uSkyColor,
      uNoise: shared.uNoise,
      uR0: { value: 0 },
      uFlare: { value: 0 },
      uH: { value: 0 },
      uAlpha: { value: 0 },
      uAlbedo: { value: albedo },
      uJag: { value: jag },
      uStreak: { value: streak },
      uPhase: { value: 0 },
    },
  })
  return premultiplied(m)
}

const CAVITY_VERT = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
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
uniform vec3 uSunColor;
uniform vec3 uSkyColor;
uniform float uAlpha;
uniform float uRadius;
${SURFACE_VARYINGS}
void main() {
  #include <logdepthbuf_fragment>
  if (vLocal.z < 0.0) discard;
  vec3 n = normalize(vNormalV);
  float fres = pow(1.0 - abs(dot(n, normalize(vViewV))), 3.0);
  float a = uAlpha * fres * smoothstep(0.0, 0.04 * uRadius, vLocal.z);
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
uniform vec3 uAlbedo;
uniform float uPhase;
varying vec3 vLocal;

float fbm(vec3 p) {
  float s = 0.0;
  float a = 0.5;
  float norm = 0.0;
  for (int i = 0; i < OCTAVES; i++) {
    s += a * texture(uNoise, p).r;
    norm += a;
    p = p * 2.03 + vec3(0.31, 0.17, 0.43);
    a *= 0.5;
  }
  return s / norm;
}

float shapeBall(vec3 p) {
  vec3 q = vec3(p.xy, p.z - uBall.x) / vec3(uBall.y, uBall.y, uBall.z);
  return 1.0 - length(q);
}

float shapeStem(vec3 p) {
  if (uStem.z <= 0.0) return -1.0;
  float d = 1.0 - length(p.xy) / uStem.x;
  return min(d, (uStem.y - p.z) / uStem.x);
}

// Extinction per metre at p; core = 0..1 depth inside the ball for the emission colour.
float density(vec3 p, out float core) {
  core = 0.0;
  if (p.z < 0.0) return 0.0;
  float b = shapeBall(p);
  float s = shapeStem(p);
  if (b < -0.35 && s < -0.35) return 0.0;
  vec3 q = vec3(p.xy / uBall.y, (p.z - uBall.x) / uBall.z);
  float n = fbm(q * 0.55 + vec3(0.0, 0.0, -uPhase));
  float db = smoothstep(0.0, 0.45, b + (n - 0.5) * 0.7);
  float ds = smoothstep(0.0, 0.5, s + (n - 0.5) * 0.9);
  core = clamp(b * 1.6, 0.0, 1.0);
  return db * uBall.w + ds * uStem.z;
}

float shapeDensity(vec3 p) {
  if (p.z < 0.0) return 0.0;
  return smoothstep(-0.1, 0.3, shapeBall(p)) * uBall.w + smoothstep(-0.1, 0.3, shapeStem(p)) * uStem.z;
}

vec2 boxHit(vec3 ro, vec3 rd) {
  vec3 inv = 1.0 / rd;
  vec3 t0 = (uBoxCenter - uBoxHalf - ro) * inv;
  vec3 t1 = (uBoxCenter + uBoxHalf - ro) * inv;
  vec3 tmin = min(t0, t1);
  vec3 tmax = max(t0, t1);
  return vec2(max(max(tmin.x, tmin.y), tmin.z), min(min(tmax.x, tmax.y), tmax.z));
}

void main() {
  #include <logdepthbuf_fragment>
  vec3 ro = uCamLocal;
  vec3 rd = normalize(vLocal - uCamLocal);
  rd = sign(rd) * max(abs(rd), vec3(1e-6));
  vec2 h = boxHit(ro, rd);
  float t0 = max(h.x, 0.0);
  float t1 = h.y;
  if (rd.z < 0.0) t1 = min(t1, -ro.z / rd.z);
  if (t1 <= t0) discard;
  float dt = (t1 - t0) / float(STEPS);
  float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  float t = t0 + dt * jitter;
  float mu = dot(rd, uSunLocal);
  float g = 0.35;
  float phase = (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * mu, 1.5);
  float lightStep = 0.35 * uBall.z;
  vec3 col = vec3(0.0);
  float T = 1.0;
  for (int i = 0; i < STEPS; i++) {
    vec3 p = ro + rd * t;
    float core;
    float sig = density(p, core);
    if (sig > 0.0) {
      float a = 1.0 - exp(-sig * dt);
      float lt = 1.0;
      #if LIGHT_STEPS > 0
      float od = 0.0;
      for (int j = 1; j <= LIGHT_STEPS; j++) od += shapeDensity(p + uSunLocal * (lightStep * float(j)));
      lt = exp(-od * lightStep);
      #endif
      vec3 emit = mix(uHotEdge, uHotCore, core) * uHotness;
      vec3 scat = uAlbedo * (uSkyColor + uSunColor * lt * phase) * (1.0 - 0.8 * uHotness);
      col += T * a * (emit + scat);
      T *= 1.0 - a;
      if (T < 0.01) break;
    }
    t += dt;
  }
  float alpha = 1.0 - T;
  if (alpha < 0.002) discard;
  gl_FragColor = vec4(col, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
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
      uAlbedo: { value: new Vector3(0.5, 0.5, 0.5) },
      uPhase: { value: 0 },
    },
  })
  return premultiplied(m)
}
