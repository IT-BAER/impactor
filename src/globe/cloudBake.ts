import {
  BackSide,
  type Camera,
  CubeCamera,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  RGBAFormat,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  Uniform,
  UnsignedByteType,
  WebGLCubeRenderTarget,
  type CubeTexture,
  type Vector3,
  type WebGLRenderer,
} from 'three'
import { cloudNoiseGlsl } from './cloudNoise'

/** Edge length of one face of the baked coverage cube map (about 6.5 km per texel at face centres). */
export const CLOUD_MAP_FACE = 1536
/** Seasonal drift of the solar declination that triggers a new bake. */
export const REBAKE_DECLINATION_DEG = 3
/** Decoding scales of the map channels: tau = -scale * ln(1 - value). */
export const LOW_TAU_SCALE = 12
export const CIRRUS_TAU_SCALE = 1.5

export function sunDeclinationDeg(sun: Vector3): number {
  return Math.asin(Math.max(-1, Math.min(1, sun.z / sun.length()))) * (180 / Math.PI)
}

export function needsRebake(bakedDeclinationDeg: number | null, declinationDeg: number): boolean {
  if (!Number.isFinite(declinationDeg)) return false
  if (bakedDeclinationDeg === null) return true
  return Math.abs(declinationDeg - bakedDeclinationDeg) > REBAKE_DECLINATION_DEG
}

const vertexShader = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`

// Coverage climatology plus synoptic weather, evaluated per cube-map texel. Output channels:
// r = low/mid cloud optical depth, g = cirrus optical depth (both 1 - exp(-tau / scale)),
// b = cloud-top height factor, a = lumpiness of the runtime detail (0 smooth deck, 1 convective).
// Loop bounds add uZero (always 0): with constant bounds the D3D11 compiler behind ANGLE unrolled every
// loop at every call site and took 17.7 s to compile this shader (2.2 s with uZero, same pixels).
const fragmentShader = /* glsl */ `
uniform float uDecl;
uniform int uZero;
varying vec3 vDir;
${cloudNoiseGlsl}

float fbmG(vec3 p, int octaves, float gain) {
  float sum = 0.0;
  float amp = 0.5;
  float norm = 0.0;
  for (int i = 0; i < octaves + uZero; ++i) {
    sum += amp * gnoise(p);
    norm += amp;
    p = p * 2.03 + vec3(1.7, 9.2, 3.1);
    amp *= gain;
  }
  return sum / norm;
}

float fbm(vec3 p, int octaves) {
  return fbmG(p, octaves, 0.5);
}

vec3 rand3(float i) {
  return cloudGrad(vec3(i, 17.0, 3.0)) * 0.5 + 0.5;
}

float dLon(float a, float b) {
  return mod(a - b + 540.0, 360.0) - 180.0;
}

// r = (centre lat, centre lon, lat radius, lon radius) in degrees.
float region(float lat, float lon, vec4 r) {
  vec2 q = vec2((lat - r.x) / r.z, dLon(lon, r.y) / r.w);
  return 1.0 - smoothstep(0.55, 1.15, length(q));
}

vec3 sph(float latDeg, float lonDeg) {
  float la = radians(latDeg);
  float lo = radians(lonDeg);
  return vec3(cos(la) * cos(lo), cos(la) * sin(lo), sin(la));
}

vec3 rotateAxis(vec3 p, vec3 k, float a) {
  float c = cos(a);
  float s = sin(a);
  return p * c + cross(k, p) * s + k * dot(k, p) * (1.0 - c);
}

float segmentBand(vec2 q, vec2 dir, float len, float width, float fade) {
  float t = clamp(dot(q, dir), 0.0, len);
  float d = length(q - dir * t);
  float w = width * (1.0 + 0.5 * t / len);
  return exp(-(d * d) / (w * w)) * (1.0 - smoothstep(len * fade, len, t));
}

vec2 worley(vec3 p) {
  vec3 i = floor(p);
  vec3 f = p - i;
  float d1 = 8.0;
  float d2 = 8.0;
  for (int z = -1; z <= 1 + uZero; ++z)
  for (int y = -1; y <= 1; ++y)
  for (int x = -1; x <= 1; ++x) {
    vec3 o = vec3(x, y, z);
    vec3 r = o + cloudGrad(i + o) * 0.5 + 0.5 - f;
    float d = dot(r, r);
    if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) { d2 = d; }
  }
  return sqrt(vec2(d1, d2));
}

void main() {
  vec3 d = normalize(vDir);
  float season = clamp(uDecl / 23.44, -1.0, 1.0);
  float lat0 = degrees(asin(clamp(d.z, -1.0, 1.0)));
  float lon0 = degrees(atan(d.y, d.x));

  // Region borders follow the large-scale noise so no ellipse outline survives.
  float lat = lat0 + 4.0 * fbm(d * 3.0 + 4.1, 3);
  float lon = lon0 + 6.0 * fbm(d * 3.0 + 8.7, 3);
  float alat = abs(lat);

  // Zonal climatology: ITCZ, dry subtropics, storm tracks, polar stratus.
  float itczLat = 3.0 + 0.35 * uDecl + 3.0 * sin(radians(2.0 * lon + 40.0));
  float itcz = exp(-pow((lat - itczLat) / 5.5, 2.0));
  float subLat = 25.0 + 4.0 * season * sign(lat);
  float sub = exp(-pow((alat - subLat) / 8.0, 2.0));
  float stormLat = lat > 0.0 ? 52.0 + 4.0 * season : 50.0 + 4.0 * season;
  float storm = exp(-pow((alat - stormLat) / 11.0, 2.0));
  float polar = smoothstep(62.0, 78.0, alat);
  float southOcean = exp(-pow((lat + 55.0) / 10.0, 2.0));
  float f = 0.48 + 0.12 * itcz - 0.26 * sub + 0.32 * storm + 0.12 * polar + 0.1 * southOcean;
  f -= lat < 0.0 ? 0.12 * polar : 0.0;

  float summerN = smoothstep(0.0, 0.7, season);
  float summerS = smoothstep(0.0, 0.7, -season);
  float desert = 0.0;
  desert = max(desert, 0.95 * region(lat, lon, vec4(22.0, 10.0, 9.5, 25.0)));
  desert = max(desert, 0.92 * region(lat, lon, vec4(23.0, 46.0, 8.0, 11.0)));
  desert = max(desert, 0.75 * region(lat, lon, vec4(29.0, 63.0, 6.0, 13.0)));
  desert = max(desert, 0.85 * region(lat, lon, vec4(-25.0, 133.0, 8.0, 14.0)));
  desert = max(desert, 0.75 * region(lat, lon, vec4(-24.0, 21.0, 6.0, 9.0)));
  desert = max(desert, 0.7 * region(lat, lon, vec4(31.0, -111.0, 6.0, 9.0)));
  desert = max(desert, 0.8 * region(lat, lon, vec4(-24.0, -69.0, 7.0, 3.5)));
  desert = max(desert, 0.5 * region(lat, lon, vec4(42.0, 96.0, 5.0, 17.0)));
  desert = max(desert, 0.55 * summerN * region(lat, lon, vec4(37.0, 18.0, 5.0, 20.0)));
  f *= 1.0 - desert;

  float moist = 0.0;
  moist = max(moist, 0.25 * region(lat, lon, vec4(-4.0 - 4.0 * season, -62.0, 10.0, 16.0)));
  moist = max(moist, 0.25 * region(lat, lon, vec4(0.0, 22.0, 7.0, 11.0)));
  moist = max(moist, 0.3 * region(lat, lon, vec4(2.0, 118.0, 10.0, 28.0)));
  moist = max(moist, 0.4 * summerN * region(lat, lon, vec4(20.0, 84.0, 9.0, 16.0)));
  moist = max(moist, 0.3 * summerN * region(lat, lon, vec4(10.0, 0.0, 4.0, 16.0)));
  moist = max(moist, 0.2 * region(lat, lon, vec4(12.0, -85.0, 6.0, 10.0)));
  moist = max(moist, 0.25 * summerS * region(lat, lon, vec4(-15.0, 30.0, 8.0, 14.0)));
  f += moist * (1.0 - f);

  // Marine stratocumulus over the cold eastern-boundary currents.
  float deck = 0.0;
  deck = max(deck, region(lat, lon, vec4(27.0, -128.0, 8.0, 13.0)));
  deck = max(deck, region(lat, lon, vec4(-17.0, -84.0, 10.0, 11.0)));
  deck = max(deck, region(lat, lon, vec4(-16.0, 4.0, 9.0, 11.0)));
  deck = max(deck, 0.8 * region(lat, lon, vec4(-28.0, 104.0, 6.0, 9.0)));
  deck = max(deck, 0.7 * region(lat, lon, vec4(26.0, -24.0, 5.0, 9.0)));
  f = mix(f, 0.88, deck * 0.85);

  // Synoptic systems: comma-shaped extratropical cyclones and two tropical cyclones. Each one
  // swirls the noise domain around its centre, which winds the texture into spiral bands.
  vec3 pn = d;
  float shield = 0.0;
  float tcCore = 0.0;
  for (int i = 0; i < 16 + uZero; ++i) {
    bool south = i >= 7;
    float j = south ? float(i - 7) : float(i);
    float count = south ? 9.0 : 7.0;
    vec3 h = rand3(float(i) + 0.5);
    float hemi = south ? -1.0 : 1.0;
    float cLat = hemi * (south ? 42.0 + 18.0 * h.x : 44.0 + 4.0 * season + 18.0 * h.x);
    float cLon = -180.0 + (j + 0.2 + 0.6 * h.y) * 360.0 / count;
    float radius = radians(8.0 + 6.0 * h.z);
    float strength = (south ? 1.0 : 0.85 - 0.25 * season) * (0.75 + 0.25 * h.y);
    vec3 c = sph(cLat, cLon);
    float cosd = dot(d, c);
    if (cosd < 0.6) continue;
    vec3 e = normalize(vec3(-sin(radians(cLon)), cos(radians(cLon)), 0.0));
    vec3 n = cross(c, e);
    vec2 l = vec2(dot(d, e), dot(d, n)) / (cosd * radius);
    float r2 = dot(l, l);
    float alpha = hemi * (1.2 + 0.8 * h.x) * exp(-r2 * 0.3);
    float ca = cos(alpha);
    float sa = sin(alpha);
    vec2 q = vec2(ca * l.x + sa * l.y, -sa * l.x + ca * l.y);
    float head = exp(-dot(q, q) / 0.3);
    float front = segmentBand(q, normalize(vec2(-0.3, -hemi)), 3.2, 0.17, 0.55);
    float warm = segmentBand(q, normalize(vec2(1.0, 0.45 * hemi)), 1.8, 0.42, 0.45);
    float pattern = max(head, max(front, 0.85 * warm));
    float env = exp(-r2 / 4.5) * strength;
    f = mix(f, mix(f * 0.55, 0.95, pattern), env);
    shield = max(shield, warm * env);
    pn = rotateAxis(pn, c, -alpha * 0.45);
  }
  for (int i = 0; i < 2; ++i) {
    vec3 c = i == 0 ? sph(16.0 + 4.0 * season, 132.0) : sph(13.0 + 3.0 * season, -108.0);
    float radius = radians(i == 0 ? 5.0 : 3.8);
    float strength = smoothstep(-0.3, 0.6, season) * (i == 0 ? 1.0 : 0.8);
    float cosd = dot(d, c);
    if (cosd < 0.85 || strength <= 0.0) continue;
    vec3 e = normalize(cross(vec3(0.0, 0.0, 1.0), c));
    vec3 n = cross(c, e);
    vec2 l = vec2(dot(d, e), dot(d, n)) / (cosd * radius);
    float r2 = dot(l, l);
    float r = sqrt(r2);
    float alpha = 5.0 * exp(-r2 * 0.6);
    float ca = cos(alpha);
    float sa = sin(alpha);
    vec2 q = vec2(ca * l.x + sa * l.y, -sa * l.x + ca * l.y);
    float cdo = 1.0 - smoothstep(0.3, 0.6, r);
    float bands = pow(0.5 + 0.5 * cos(3.0 * atan(q.y, q.x)), 3.0) * exp(-r2 / 3.0);
    float eye = smoothstep(0.04, 0.08, r);
    float env = exp(-r2 / 5.0) * strength;
    f = mix(f, max(cdo, 0.85 * bands) * eye, env);
    tcCore = max(tcCore, cdo * eye * strength);
    pn = rotateAxis(pn, c, -alpha);
  }
  f = clamp(f, 0.0, 1.0);

  // Two-level domain warp (Quilez) before the coverage noise.
  vec3 w1 = vec3(fbm(pn * 2.2, 4), fbm(pn * 2.2 + vec3(5.2, 1.3, 2.8), 4), fbm(pn * 2.2 + vec3(9.1, 4.7, 7.3), 4));
  vec3 p1 = pn + 0.1 * w1;
  vec3 w2 = vec3(fbm(p1 * 9.0, 3), fbm(p1 * 9.0 + vec3(3.3, 8.1, 1.7), 3), fbm(p1 * 9.0 + vec3(6.6, 2.2, 4.4), 3));
  vec3 p2 = p1 + 0.025 * w2;
  float n = fbmG(p2 * 5.0, 7, 0.58);

  float convMask = clamp(0.9 * itcz + 2.0 * moist, 0.0, 1.0) * (1.0 - desert) * (1.0 - deck);
  float clusters = fbm(p1 * 16.0 + 11.0, 4);
  float conv = max(convMask * smoothstep(-0.05, 0.5, clusters), tcCore);
  float v = (f - 0.5) * 0.95 + n * 0.75 + conv * 0.45;

  float shape = clamp(v / 0.18, 0.0, 1.0) * 0.3 + clamp((v - 0.04) / 0.45, 0.0, 1.0) * 0.7;
  float tauMax = mix(14.0, 12.0, deck) + 28.0 * conv;
  float tau = tauMax * pow(shape, 1.6) * exp(1.1 * fbmG(p2 * 40.0, 5, 0.6));

  if (deck > 0.01) {
    vec2 w = worley(p2 * 320.0);
    float cell = smoothstep(0.0, 0.45, w.y - w.x);
    tau *= mix(1.0, 0.3 + 0.7 * cell, deck);
  }

  float trade = sub * (1.0 - desert) * (1.0 - deck) * (1.0 - 0.8 * storm);
  float pop = smoothstep(0.15, 0.6, fbm(p2 * 260.0, 3)) * trade * smoothstep(-0.1, 0.3, fbm(p1 * 30.0, 3));
  tau = max(tau, pop * 3.0);

  // Cirrus: streaks stretched along the zonal jets, anvils over deep convection, frontal shields.
  vec3 east = vec3(-pn.y, pn.x, 0.0) / max(length(pn.xy), 1e-4);
  vec3 pc = pn - east * dot(pn, east) * 0.8 + 0.06 * w1.yzx;
  float jet = 0.55 * exp(-pow((alat - 33.0) / 8.0, 2.0)) + 0.3 * storm;
  float anvil = convMask * smoothstep(0.0, 0.35, clusters) + tcCore;
  float cirrusMask = clamp(jet + 1.2 * anvil + 0.8 * shield, 0.0, 1.0) * (1.0 - smoothstep(0.93, 0.99, abs(pn.z)));
  float nc = fbm(pc * 22.0, 6);
  float fib = 1.0 - abs(gnoise(pc * 150.0 + 3.0));
  fib = fib * fib * fib;
  float tauC = cirrusMask * smoothstep(0.0, 0.35, nc + (cirrusMask - 0.5) * 0.3) * smoothstep(-0.2, 0.3, fbm(p1 * 12.0 + 5.0, 3)) * (0.35 + 0.65 * fib) * 2.5;

  float height = clamp(0.3 + 0.7 * conv - 0.25 * deck - 0.15 * trade, 0.0, 1.0);
  float lump = clamp(0.4 + 0.6 * conv + 0.3 * trade - 0.3 * deck, 0.0, 1.0);
  gl_FragColor = vec4(
    min(1.0 - exp(-tau / ${LOW_TAU_SCALE.toFixed(1)}), 0.996),
    min(1.0 - exp(-tauC / ${CIRRUS_TAU_SCALE.toFixed(1)}), 0.996),
    height,
    lump);
}
`

/** Strips per cube face; the bake renders one strip per frame to spread its cost. */
export const BAKE_STRIPS = 16
const BAKE_STEPS = 6 * BAKE_STRIPS

/** Progressive GPU bake of the global cloud map into a mipmapped cube texture. */
export class CloudMapBaker {
  readonly target = new WebGLCubeRenderTarget(CLOUD_MAP_FACE, {
    type: UnsignedByteType,
    format: RGBAFormat,
    generateMipmaps: true,
    minFilter: LinearMipmapLinearFilter,
    magFilter: LinearFilter,
    depthBuffer: false,
  })
  private readonly scene = new Scene()
  private readonly camera = new CubeCamera(0.1, 10, this.target)
  private readonly material = new ShaderMaterial({
    name: 'GlobeCloudBake',
    vertexShader,
    fragmentShader,
    uniforms: { uDecl: new Uniform(0), uZero: new Uniform(0) },
    side: BackSide,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  })
  private readonly sphere = new Mesh(new SphereGeometry(1, 32, 16), this.material)
  private step = -1
  private compile: 'none' | 'pending' | 'done' = 'none'

  constructor() {
    this.sphere.frustumCulled = false
    this.scene.add(this.sphere, this.camera)
  }

  get texture(): CubeTexture {
    return this.target.texture
  }

  get baking(): boolean {
    return this.step >= 0
  }

  start(declinationDeg: number): void {
    this.material.uniforms.uDecl!.value = declinationDeg
    this.step = 0
  }

  /** Renders the next strip; returns true when the step completed the whole map. Waits for an async compile first. */
  advance(renderer: WebGLRenderer): boolean {
    if (this.step < 0) return false
    const cam = this.camera
    if (cam.coordinateSystem !== renderer.coordinateSystem) {
      cam.coordinateSystem = renderer.coordinateSystem
      cam.updateCoordinateSystem()
    }
    if (this.compile !== 'done') {
      if (this.compile === 'none') {
        this.compile = 'pending'
        // On failure the first render compiles synchronously, as before.
        const done = () => void (this.compile = 'done')
        renderer.compileAsync(this.scene, cam.children[0] as Camera).then(done, done)
      }
      return false
    }
    const face = Math.floor(this.step / BAKE_STRIPS)
    const strip = this.step % BAKE_STRIPS
    const last = this.step === BAKE_STEPS - 1
    const stripHeight = CLOUD_MAP_FACE / BAKE_STRIPS
    // Mipmaps are generated by the render that completes the last strip.
    this.target.texture.mipmapsAutoUpdate = last
    this.target.scissor.set(0, strip * stripHeight, CLOUD_MAP_FACE, stripHeight)
    this.target.scissorTest = true

    const prevTarget = renderer.getRenderTarget()
    const prevFace = renderer.getActiveCubeFace()
    const prevMip = renderer.getActiveMipmapLevel()
    const autoClear = renderer.autoClear
    const xr = renderer.xr.enabled
    renderer.autoClear = false
    renderer.xr.enabled = false
    renderer.setRenderTarget(this.target, face)
    renderer.render(this.scene, cam.children[face] as Camera)
    renderer.setRenderTarget(prevTarget, prevFace, prevMip)
    renderer.autoClear = autoClear
    renderer.xr.enabled = xr

    this.step = last ? -1 : this.step + 1
    return last
  }

  dispose(): void {
    this.target.dispose()
    this.material.dispose()
    this.sphere.geometry.dispose()
  }
}
