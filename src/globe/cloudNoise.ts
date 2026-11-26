/** GLSL ES 3.0 gradient noise shared by the cloud bake and the shell's runtime detail. */
export const cloudNoiseGlsl = /* glsl */ `
uvec3 cloudPcg3d(uvec3 v) {
  v = v * 1664525u + 1013904223u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  v ^= v >> 16u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  return v;
}

// Lattice coordinates stay within +-65536 for every frequency used here.
vec3 cloudGrad(vec3 i) {
  uvec3 h = cloudPcg3d(uvec3(ivec3(i) + 65536));
  return vec3(h >> 8u) * (2.0 / 16777215.0) - 1.0;
}

/** Quintic gradient noise, roughly in [-1, 1]. */
float gnoise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = p - i;
  vec3 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float n000 = dot(cloudGrad(i), f);
  float n100 = dot(cloudGrad(i + vec3(1, 0, 0)), f - vec3(1, 0, 0));
  float n010 = dot(cloudGrad(i + vec3(0, 1, 0)), f - vec3(0, 1, 0));
  float n110 = dot(cloudGrad(i + vec3(1, 1, 0)), f - vec3(1, 1, 0));
  float n001 = dot(cloudGrad(i + vec3(0, 0, 1)), f - vec3(0, 0, 1));
  float n101 = dot(cloudGrad(i + vec3(1, 0, 1)), f - vec3(1, 0, 1));
  float n011 = dot(cloudGrad(i + vec3(0, 1, 1)), f - vec3(0, 1, 1));
  float n111 = dot(cloudGrad(i + vec3(1, 1, 1)), f - vec3(1, 1, 1));
  return 1.6 * mix(
    mix(mix(n000, n100, u.x), mix(n010, n110, u.x), u.y),
    mix(mix(n001, n101, u.x), mix(n011, n111, u.x), u.y),
    u.z);
}
`
