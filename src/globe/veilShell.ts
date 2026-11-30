import { DoubleSide, Mesh, NormalBlending, ShaderMaterial, SphereGeometry, Uniform, type Data3DTexture } from 'three'
import { DETAIL_PERIOD } from './cloudDetail'
import { WGS84_A, WGS84_B } from './ellipsoid'
import { brunetonDefines, brunetonHeader, resolveBruneton, veilGlsl, type SharedTileUniforms } from './tileMaterial'

/** Height of the impact veil: smoke of mass fires and the dust of large impacts reach the lower stratosphere. */
export const VEIL_HEIGHT_M = 15_000

const vertexShader = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
varying vec3 vWorld;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
  #include <logdepthbuf_vertex>
}
`

const fragmentShader = resolveBruneton(/* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
${brunetonHeader}
uniform vec3 sunDirection;
uniform vec3 altitudeCorrection;
uniform float uGlowOn;
uniform vec3 uGlowPos;
uniform vec4 uGlowFire;
uniform vec3 uGlowFlame;
uniform float uGlowTime;
uniform highp sampler3D uDetail;
uniform float uVapor;
uniform float uVaporTemp;
uniform float uVaporOpacity;
uniform vec3 uVaporGlow;
${veilGlsl}
varying vec3 vWorld;

// Opaque rock-vapour layer: coverage behind its front, and convective mottling of its top. A few percent of
// temperature contrast at 2300 K changes the visible radiance by tens of percent (d ln B / d ln T is about 10).
float vaporCover(float arc) {
  if (uVapor <= 0.0) return 0.0;
  if (uVapor > 0.999 * PI * 6371000.0) return 1.0;
  return 1.0 - smoothstep(uVapor - min(400000.0, 0.3 * uVapor), uVapor, arc);
}
// Grey atmosphere: light leaving at view cosine mu comes from optical depth about mu (Eddington-Barbier), where
// T^4 = 3/4 Teff^4 (tau + 2/3); Wien's law at each channel's wavelength scales the blackbody at Teff to it.
vec3 vaporLimb(float mu) {
  float t = pow(0.75 * (mu + 2.0 / 3.0), 0.25);
  // Floor at 1000 K: without a layer uVaporTemp is 0, and Inf times zero coverage would be NaN (black).
  vec3 x = 0.014388 / (vec3(610e-9, 550e-9, 465e-9) * max(uVaporTemp, 1000.0));
  return exp(x * (1.0 - 1.0 / t));
}
float vaporCells(vec3 up, float footKm) {
  float n = 0.0;
  float amp = 0.5;
  float freq = 18.0;
  vec3 drift = vec3(0.0, 0.0, 3e-6 * uGlowTime);
  for (int i = 0; i < 6; ++i) {
    float w = 1.0 - smoothstep(0.15, 0.4, footKm * freq / 6371.0);
    if (w <= 0.0) break;
    n += w * amp * (texture(uDetail, up * (freq / ${DETAIL_PERIOD.toFixed(1)}) + drift + float(i) * 0.53).r * 2.0 - 1.0);
    freq *= 2.2;
    amp *= 0.55;
  }
  return exp(0.9 * n);
}

float hgPhase(float cosTheta, float g) {
  float g2 = g * g;
  return (1.0 - g2) / pow(1.0 + g2 - 2.0 * g * cosTheta, 1.5);
}

void main() {
  #include <logdepthbuf_fragment>
  vec3 up = normalize(vWorld);
  float arc = veilArc(up);
  float tD = veilDust(arc);
  float tS = veilSmoke(arc);
  // Geometric coverage scales the emitted light (uVaporGlow already holds the emissivity); alpha also takes the opacity.
  float cover = vaporCover(arc);
  float vapA = cover * uVaporOpacity;
  if (tD + tS < 0.003 && vapA <= 0.0) discard;

  // Billows and streaks below the shell resolution; each octave fades out before it would alias.
  float footKm = length(fwidth(vWorld)) * 1e-3;
  float muV = abs(dot(up, normalize(vWorld - cameraPosition)));
  vec4 vapor = vec4(uVaporGlow * vaporLimb(muV) * vaporCells(up, footKm) * cover, vapA);
  if (tD + tS < 0.003) {
    gl_FragColor = vapor;
    return;
  }
  float dn = 0.0;
  float amp = 0.5;
  float freq = 160.0;
  vec3 drift = vec3(0.0, 0.0, 2e-5 * uGlowTime);
  for (int i = 0; i < 5; ++i) {
    float w = 1.0 - smoothstep(0.15, 0.4, footKm * freq / 6371.0);
    if (w <= 0.0) break;
    float n = texture(uDetail, up * (freq / ${DETAIL_PERIOD.toFixed(1)}) + drift + float(i) * 0.37).r * 2.0 - 1.0;
    dn += w * amp * (i < 2 ? 0.35 - abs(n) : 0.5 * n);
    freq *= 2.1;
    amp *= 0.5;
  }
  tS *= exp(2.5 * dn);
  tD *= exp(1.2 * dn);
  float tau = tD + tS;

  vec3 view = normalize(vWorld - cameraPosition);
  float cosV = dot(up, view);
  float mu = max(abs(cosV), 0.05);
  float alpha = 1.0 - exp(-tau / mu);
  if (alpha < 0.002 && vapA <= 0.0) discard;

  vec3 posKm = (vWorld + altitudeCorrection) * METER_TO_LENGTH_UNIT;
  vec3 skyL;
  vec3 sunL = GetSunAndSkyIrradiance(posKm, up, sunDirection, skyL);
  vec3 w = veilAlbedo(tD, tS);
  float g = veilAsym(tD, tS);
  vec3 R;
  vec3 T;
  veilTwoStream(tau, w, g, R, T);
  // Plane-parallel layer: exact single scattering of the sun, higher orders and skylight from the two-stream terms.
  float mu0 = max(dot(up, sunDirection), 0.02);
  float path;
  vec3 diffuse;
  if (cosV < 0.0) {
    path = (1.0 - exp(-tau * (1.0 / mu0 + 1.0 / mu))) / (mu0 + mu);
    diffuse = R;
  } else {
    float dm = mu0 - mu;
    path = abs(dm) > 1e-3 ? (exp(-tau / mu0) - exp(-tau / mu)) / dm : tau / (mu * mu) * exp(-tau / mu);
    diffuse = max(T - exp(-tau / mu), 0.0);
  }
  vec3 color = w * sunL * (hgPhase(dot(sunDirection, view), g) * path / (4.0 * PI));
  color += (sunL * w + skyL) * diffuse * RECIPROCAL_PI;
  // Hot dust glows: uVeilGlow is the mean over the veil disc; the dust cools outward, so the glow falls off
  // faster than the column (4 (1 - x^2)^3 keeps the disc mean).
  float xv = arc / max(uVeil.x, 1.0);
  float q = max(1.0 - xv * xv, 0.0);
  vec3 emitted = uVeilGlow * 4.0 * q * q * q * (tD / tau);
  // Smoke over the fires is lit from below by the flames.
  emitted += uGlowFlame * uGlowFire.z * 0.02 * (tS / tau) * exp(-0.3 * tS);
  // The vapour layer lies above the dust and hides it.
  gl_FragColor = vec4(color + emitted * alpha, alpha) * (1.0 - vapA) + vapor;
}
`)

/** Dust veil of large impacts and smoke of the ground fires, on a shell that follows the curved Earth. */
export function createVeilShell(shared: SharedTileUniforms, detail: Data3DTexture): Mesh<SphereGeometry, ShaderMaterial> {
  const material = new ShaderMaterial({
    name: 'GlobeVeilShell',
    vertexShader,
    fragmentShader,
    uniforms: { ...shared, uDetail: new Uniform(detail) },
    defines: brunetonDefines(),
    transparent: true,
    premultipliedAlpha: true,
    depthWrite: false,
    side: DoubleSide,
    blending: NormalBlending,
    toneMapped: false,
  })
  const mesh = new Mesh(new SphereGeometry(1, 256, 128), material)
  // SphereGeometry has +Y as its pole; ECEF has +Z.
  mesh.rotation.x = Math.PI / 2
  mesh.scale.set(WGS84_A + VEIL_HEIGHT_M, WGS84_B + VEIL_HEIGHT_M, WGS84_A + VEIL_HEIGHT_M)
  mesh.renderOrder = 11
  mesh.frustumCulled = false
  mesh.visible = false
  mesh.name = 'veilShell'
  return mesh
}
