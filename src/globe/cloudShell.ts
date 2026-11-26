import { Mesh, NormalBlending, ShaderMaterial, SphereGeometry, Uniform } from 'three'
import { WGS84_A, WGS84_B } from './ellipsoid'
import { brunetonDefines, brunetonHeader, resolveBruneton, type SharedTileUniforms } from './tileMaterial'

/** Height of the cloud shell above the ellipsoid. */
export const CLOUD_SHELL_HEIGHT_M = 2500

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
uniform float uTime;
varying vec3 vWorld;

float hash13(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}

float noise3(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(hash13(i), hash13(i + vec3(1, 0, 0)), f.x), mix(hash13(i + vec3(0, 1, 0)), hash13(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(hash13(i + vec3(0, 0, 1)), hash13(i + vec3(1, 0, 1)), f.x), mix(hash13(i + vec3(0, 1, 1)), hash13(i + vec3(1, 1, 1)), f.x), f.y),
    f.z);
}

float fbm(vec3 p, int octaves) {
  float sum = 0.0;
  float amp = 0.5;
  float norm = 0.0;
  for (int i = 0; i < 6; ++i) {
    if (i >= octaves) break;
    sum += amp * noise3(p);
    norm += amp;
    p = p * 2.07 + vec3(17.1, 3.7, 9.3);
    amp *= 0.5;
  }
  return sum / norm;
}

// Zonal cloud climatology: ITCZ, dry subtropics, mid-latitude storm tracks.
float climatology(float sinLat) {
  float lat = degrees(asin(sinLat));
  float itcz = exp(-pow((lat - 6.0) / 7.0, 2.0));
  float subtropics = exp(-pow((abs(lat) - 24.0) / 8.0, 2.0));
  float storms = exp(-pow((abs(lat) - 55.0) / 12.0, 2.0));
  return clamp(0.42 + 0.28 * itcz - 0.26 * subtropics + 0.3 * storms, 0.0, 1.0);
}

float cloudCover(vec3 dir) {
  vec3 p = dir * 9.0 + vec3(uTime * 0.004, 0.0, uTime * 0.002);
  vec3 warp = vec3(fbm(p * 0.6, 2), fbm(p * 0.6 + 5.2, 2), fbm(p * 0.6 + 9.7, 2));
  float n = fbm(p + (warp - 0.5) * 2.4, 6);
  float threshold = mix(0.66, 0.40, climatology(dir.z));
  return smoothstep(threshold, threshold + 0.2, n);
}

void main() {
  #include <logdepthbuf_fragment>
  vec3 dir = normalize(vWorld);
  float cover = cloudCover(dir);
  float alpha = cover * uOpacity;
  if (alpha < 0.02) discard;

  vec3 posKm = (vWorld + altitudeCorrection) * METER_TO_LENGTH_UNIT;
  vec3 skyIrradiance;
  // Wrapped normal: thick cloud tops scatter light past the geometric terminator.
  vec3 N = normalize(dir + sunDirection * 0.25);
  vec3 sunIrradiance = GetSunAndSkyIrradiance(posKm, N, sunDirection, skyIrradiance);
  float thickness = smoothstep(0.0, 1.0, cover);
  vec3 albedo = vec3(mix(0.62, 0.9, thickness));
  vec3 radiance = albedo * RECIPROCAL_PI * (sunIrradiance + skyIrradiance);
  gl_FragColor = vec4(radiance, alpha);
}
`)

/** Cheap global cloud layer for orbital views: one transparent ellipsoid with procedural cover. */
export function createCloudShell(shared: SharedTileUniforms): Mesh<SphereGeometry, ShaderMaterial> {
  const material = new ShaderMaterial({
    name: 'GlobeCloudShell',
    vertexShader,
    fragmentShader,
    uniforms: { ...shared, uOpacity: new Uniform(0), uTime: new Uniform(0) },
    defines: brunetonDefines(),
    transparent: true,
    depthWrite: false,
    blending: NormalBlending,
    toneMapped: false,
  })
  const mesh = new Mesh(new SphereGeometry(1, 256, 128), material)
  // SphereGeometry has +Y as its pole; ECEF has +Z.
  mesh.rotation.x = Math.PI / 2
  mesh.scale.set(WGS84_A + CLOUD_SHELL_HEIGHT_M, WGS84_B + CLOUD_SHELL_HEIGHT_M, WGS84_A + CLOUD_SHELL_HEIGHT_M)
  mesh.renderOrder = 10
  mesh.frustumCulled = false
  mesh.name = 'cloudShell'
  return mesh
}
