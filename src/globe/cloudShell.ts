import { Mesh, NormalBlending, ShaderMaterial, SphereGeometry, Uniform, Vector3, Vector4, type WebGLRenderer } from 'three'
import type { ImpactScar } from '../contracts'
import { CloudMapBaker, needsRebake, sunDeclinationDeg } from './cloudBake'
import { createDetailNoiseTexture, DETAIL_PERIOD } from './cloudDetail'
import { DEG, geodeticToEcef, WGS84_A, WGS84_B } from './ellipsoid'
import { MAX_SCARS, RIM_FALLOFF_LIMIT } from './scar'
import { bodyShadowGlsl, brunetonDefines, brunetonHeader, cloudDiffuseGlsl, glowLightGlsl, resolveBruneton, scarGlsl, shellOpticsGlsl, veilGlsl, type SharedTileUniforms } from './tileMaterial'

/** Height of the cloud shell above the ellipsoid. */
export const CLOUD_SHELL_HEIGHT_M = 2500

/**
 * Scar uplift (m) over which the shell clouds fade out. The shell is depth-tested against the terrain: ground that
 * a crater rim lifts through it hides it along a hard height contour, so the clouds must be gone below that contour.
 */
export const SCAR_CLOUD_FADE_M = [600, 1600] as const

/**
 * Terrain up to this height stays under the shell once the camera is high (camera altitudes in m below). Peaks above
 * the shell height cut holes along their height contour; seen from low altitude they rise above the deck.
 */
export const SHELL_CLEARS_TERRAIN_M = 9000
export const SHELL_DEPTH_BIAS_ALT_M = [40_000, 150_000] as const

/** Share of the shell clouds kept over ground lifted by h metres (CPU copy of the GLSL scarCloudCover). */
export function scarCloudCover(h: number): number {
  const t = Math.min(1, Math.max(0, (h - SCAR_CLOUD_FADE_M[0]) / (SCAR_CLOUD_FADE_M[1] - SCAR_CLOUD_FADE_M[0])))
  return 1 - t * t * (3 - 2 * t)
}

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
uniform float uOpacity;
uniform samplerCube uCloudMap;
uniform highp sampler3D uDetail;
${shellOpticsGlsl}
${glowLightGlsl}
uniform vec3 uGlowPos;
uniform vec4 uGlowFire;
${veilGlsl}
${bodyShadowGlsl}
${scarGlsl}
${cloudDiffuseGlsl}
varying vec3 vWorld;

float scarCloudCover(float h) {
  return 1.0 - smoothstep(${SCAR_CLOUD_FADE_M[0].toFixed(1)}, ${SCAR_CLOUD_FADE_M[1].toFixed(1)}, h);
}

float hgPhase(float cosTheta, float g) {
  float g2 = g * g;
  return (1.0 - g2) / pow(1.0 + g2 - 2.0 * g * cosTheta, 1.5);
}

void main() {
  vec3 up = normalize(vWorld);
  #ifdef USE_LOGARITHMIC_DEPTH_BUFFER
  // Depth moved towards the camera by the slant path from the shell up to SHELL_CLEARS_TERRAIN_M, from a high camera.
  vec3 toCam = cameraPosition - vWorld;
  float camDist = length(toCam);
  float lift = ${(SHELL_CLEARS_TERRAIN_M - CLOUD_SHELL_HEIGHT_M).toFixed(1)} * smoothstep(${SHELL_DEPTH_BIAS_ALT_M[0].toFixed(1)}, ${SHELL_DEPTH_BIAS_ALT_M[1].toFixed(1)}, length(cameraPosition) - 6.371e6);
  float slant = lift / max(abs(dot(up, toCam)) / camDist, 0.15);
  gl_FragDepth = vIsPerspective == 0.0 ? gl_FragCoord.z : log2(1.0 + (vFragDepth - 1.0) * max(1.0 - slant / camDist, 0.05)) * logDepthBufFC * 0.5;
  #endif
  vec4 map = texture(uCloudMap, up);
  vec2 tau = shellTau(map);
  float tauL = tau.x;
  float tauC = tau.y;
  if (tauL + tauC < 0.02) discard;
  // Uplift of crater rims, measured like the terrain does it (along the scar's up axis).
  float scarCover = 1.0;
  for (int i = 0; i < MAX_SCARS; ++i) {
    if (i >= uScarCount) break;
    vec3 d = vWorld - uScarPos[i];
    vec3 hd = d - uScarUp[i] * dot(d, uScarUp[i]);
    scarCover *= scarCloudCover(scarProfile(length(hd), uScarShape[i]).x);
  }
  if (scarCover <= 0.0) discard;

  // Runtime detail below the map resolution; each octave fades out before it would alias.
  float footKm = length(fwidth(vWorld)) * 1e-3;
  float dn = 0.0;
  float amp = 0.5;
  float freq = 640.0;
  for (int i = 0; i < 4; ++i) {
    float w = 1.0 - smoothstep(0.15, 0.4, footKm * freq / 6371.0);
    if (w <= 0.0) break;
    float n = texture(uDetail, up * (freq / ${DETAIL_PERIOD.toFixed(1)}) + float(i) * 0.37).r * 2.0 - 1.0;
    // Billow noise on the coarse octaves: rounded cells separated by creases.
    dn += w * amp * (i < 2 ? 0.35 - abs(n) : 0.5 * n);
    freq *= 2.1;
    amp *= 0.5;
  }
  float lump = mix(0.8, 1.6, map.a);
  tauL = max(0.0, tauL * exp(3.0 * lump * dn) + 3.0 * lump * min(dn, 0.0));

  vec3 view = normalize(vWorld - cameraPosition);
  float muV = max(abs(dot(up, view)), 0.08);
  float cosSun = dot(sunDirection, view);
  float hg = hgPhase(cosSun, 0.6);

  // Cloud tops as a height field (km): screen-space surface gradient gives the bump normal.
  float topH = 1.5 + 11.0 * map.b;
  // Detail also lifts the tops, so saturated thick cloud still shows relief in the shading.
  float topKm = topH * (1.0 - exp(-tauL / 12.0) + 0.25 * dn);
  vec3 dpdx = dFdx(vWorld) * 1e-3;
  vec3 dpdy = dFdy(vWorld) * 1e-3;
  vec3 r1 = cross(dpdy, up);
  vec3 r2 = cross(up, dpdx);
  float det = dot(dpdx, r1);
  // 15 % of the true slope, softly limited near 19 deg: at full slope the sky-lit back faces read as dark
  // blue pits, and the derivatives of the bilinear map and trilinear detail show their texel grid as streaks.
  vec3 grad = abs(det) > 1e-12 ? (dFdx(topKm) * r1 + dFdy(topKm) * r2) / det * 0.15 : vec3(0.0);
  grad *= 0.35 / max(0.35, length(grad));
  vec3 N = normalize(up - grad);

  vec3 posKm = (vWorld + altitudeCorrection) * METER_TO_LENGTH_UNIT;
  vec3 skyL;
  // Lit at the cloud top, with a wrapped normal so thick tops catch light past the terminator.
  vec3 sunL = GetSunAndSkyIrradiance(posKm + up * (topKm - 2.5), normalize(N + sunDirection * 0.15), sunDirection, skyL);
  sunL *= bodySunShare(vWorld);
  if (uGlowOn > 0.5 && uVeil.y + uVeil.z > 0.0) {
    // The impact veil above the clouds takes the direct beam; what it scatters forward arrives as diffuse light.
    float veilArcM = veilArc(up);
    float vDirect;
    vec3 vSunDiffuse;
    vec3 vSky;
    veilBelow(veilDust(veilArcM), veilSmoke(veilArcM), dot(up, sunDirection), vDirect, vSunDiffuse, vSky);
    skyL = skyL * vSky + sunL * vSunDiffuse;
    sunL *= vDirect;
  }
  vec4 optics = shellOptics(tauL, tauC, muV);
  float reflL = optics.x;
  float alphaL = optics.y;
  float thinL = exp(-0.3 * tauL);
  vec3 colL = (sunL * (1.0 + 0.15 * thinL * max(hg - 1.0, 0.0)) + skyL) * RECIPROCAL_PI * (0.9 * reflL + (alphaL - reflL) * 0.1);

  if (uGlowOn > 0.5) {
    // Impact light: the layer scatters it from above or from below. Beyond the tangent distance of the layer
    // (178 km) a light under its horizon is behind the Earth.
    vec3 lv = uGlowLightPos - vWorld;
    float d2 = max(dot(lv, lv), 1.0);
    vec3 L = lv * inversesqrt(d2);
    float seen = max(smoothstep(-0.04, -0.02, dot(up, L)), 1.0 - smoothstep(2.5e10, 3.5e10, d2));
    if (seen > 0.0) colL += glowIrradiance(lv, vWorld) * RECIPROCAL_PI * seen * 0.5 * alphaL * (0.25 + 0.5 * abs(dot(N, L)));
  }

  vec3 skyC;
  vec3 sunC = GetSunAndSkyIrradiance(posKm + up * 7.5, normalize(up + sunDirection * 0.1), sunDirection, skyC);
  float reflC = optics.z;
  float alphaC = optics.w;
  vec3 colC = (sunC * (1.0 + 0.4 * max(hg - 1.0, 0.0)) + skyC) * RECIPROCAL_PI * reflC;

  vec3 color = colC + (1.0 - alphaC) * colL;
  float alpha = alphaC + (1.0 - alphaC) * alphaL;
  if (alpha * uOpacity * scarCover < 0.002) discard;
  // Premultiplied: the alpha written is what hides the ground. At night the cloud passes part of the ground light
  // on diffusely; the tiles blur that share of their city lights (tileMaterial).
  gl_FragColor = vec4(color, alpha - cloudDiffuseFromBelow(alpha, dot(up, sunDirection))) * (uOpacity * scarCover);
}
`)

/** Global cloud layer for orbital views: one transparent ellipsoid over a baked procedural cloud map. */
export function createCloudShell(
  shared: SharedTileUniforms,
): Mesh<SphereGeometry, ShaderMaterial> & { bakeStep(renderer: WebGLRenderer): void } {
  const baker = new CloudMapBaker()
  const material = new ShaderMaterial({
    name: 'GlobeCloudShell',
    vertexShader,
    fragmentShader,
    uniforms: {
      ...shared,
      uOpacity: new Uniform(0),
      uTime: new Uniform(0),
      uDetail: new Uniform(createDetailNoiseTexture()),
      uScarCount: new Uniform(0),
      uScarPos: new Uniform(Array.from({ length: MAX_SCARS }, () => new Vector3())),
      uScarUp: new Uniform(Array.from({ length: MAX_SCARS }, () => new Vector3(0, 0, 1))),
      uScarShape: new Uniform(Array.from({ length: MAX_SCARS }, () => new Vector4())),
      uScarTint: new Uniform(Array.from({ length: MAX_SCARS }, () => new Vector4())),
    },
    defines: { ...brunetonDefines(), MAX_SCARS, RIM_LIMIT: RIM_FALLOFF_LIMIT.toFixed(1) },
    transparent: true,
    premultipliedAlpha: true,
    depthWrite: false,
    blending: NormalBlending,
    toneMapped: false,
  })
  material.addEventListener('dispose', () => {
    baker.dispose()
    material.uniforms.uDetail!.value.dispose()
  })
  const mesh = new Mesh(new SphereGeometry(1, 256, 128), material)
  // SphereGeometry has +Y as its pole; ECEF has +Z.
  mesh.rotation.x = Math.PI / 2
  mesh.scale.set(WGS84_A + CLOUD_SHELL_HEIGHT_M, WGS84_B + CLOUD_SHELL_HEIGHT_M, WGS84_A + CLOUD_SHELL_HEIGHT_M)
  mesh.renderOrder = 10
  mesh.frustumCulled = false
  mesh.name = 'cloudShell'
  let bakedDeclination: number | null = null
  // Baked lazily while the shell is visible, or through bakeStep while the volumetric clouds use the map.
  const bakeStep = (renderer: WebGLRenderer) => {
    const declination = sunDeclinationDeg(shared.sunDirection.value)
    if (!baker.baking && needsRebake(bakedDeclination, declination)) {
      baker.start(declination)
      bakedDeclination = declination
    }
    // The first map appears once complete; a seasonal rebake updates the live map strip by strip.
    if (baker.baking && baker.advance(renderer)) material.uniforms.uCloudMap!.value = baker.texture
  }
  mesh.onBeforeRender = bakeStep
  return Object.assign(mesh, { bakeStep })
}

/** Gives the shell the newest scars (ground zero on the ellipsoid, ECEF) so it clears over their raised rims. */
export function setCloudShellScars(mesh: Mesh<SphereGeometry, ShaderMaterial>, scars: readonly ImpactScar[]): void {
  const u = mesh.material.uniforms
  const list = scars.slice(-MAX_SCARS)
  list.forEach((s, i) => {
    const lat = s.point.latDeg * DEG
    const lon = s.point.lonDeg * DEG
    const p = geodeticToEcef(lat, lon, 0)
    u.uScarPos!.value[i].set(p.x, p.y, p.z)
    u.uScarUp!.value[i].set(Math.cos(lat) * Math.cos(lon), Math.cos(lat) * Math.sin(lon), Math.sin(lat))
    u.uScarShape!.value[i].set(s.craterDiameterM / 2, s.craterDepthM, s.rimHeightM, 0)
  })
  u.uScarCount!.value = list.length
}
