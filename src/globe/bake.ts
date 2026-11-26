import {
  GLSL3,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  OrthographicCamera,
  PlaneGeometry,
  RawShaderMaterial,
  Scene,
  Texture,
  Uniform,
  Vector4,
  WebGLRenderTarget,
  type WebGLRenderer,
} from 'three'
import type { GeoBounds, MercatorCover } from './tiling'

const SIZE = 256

const vertexShader = /* glsl */ `
precision highp float;
in vec3 position;
out vec2 vUv;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`

// Reprojects up to four rows of one Web Mercator column into a geographic tile. Pixel values
// are copied raw (sRGB bytes); render target row 0 is the south edge.
const fragmentShader = /* glsl */ `
precision highp float;
uniform sampler2D src0;
uniform sampler2D src1;
uniform sampler2D src2;
uniform sampler2D src3;
uniform vec4 bounds; // west, south, east, north
uniform vec4 cover; // m, col, rowStart, rowCount
in vec2 vUv;
out vec4 outColor;
const float PI = 3.141592653589793;
const float LIMIT = 1.4844222297453324;
void main() {
  float lat = mix(bounds.y, bounds.w, vUv.y);
  float lon = mix(bounds.x, bounds.z, vUv.x);
  float n = exp2(cover.x);
  float l = clamp(lat, -LIMIT, LIMIT);
  float my = (1.0 - log(tan(PI * 0.25 + l * 0.5)) / PI) * 0.5 * n - cover.z;
  float mx = (lon + PI) / (2.0 * PI) * n - cover.y;
  float halfTexel = 0.5 / 256.0;
  my = clamp(my, halfTexel, cover.w - halfTexel);
  float row = min(floor(my), cover.w - 1.0);
  vec2 st = vec2(clamp(mx, halfTexel, 1.0 - halfTexel), my - row);
  vec4 c;
  if (row < 0.5) c = texture(src0, st);
  else if (row < 1.5) c = texture(src1, st);
  else if (row < 2.5) c = texture(src2, st);
  else c = texture(src3, st);
  outColor = vec4(c.rgb, 1.0);
}`

export class MercatorBaker {
  private readonly scene = new Scene()
  private readonly camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1)
  private readonly material = new RawShaderMaterial({
    glslVersion: GLSL3,
    vertexShader,
    fragmentShader,
    uniforms: {
      src0: new Uniform<Texture | null>(null),
      src1: new Uniform<Texture | null>(null),
      src2: new Uniform<Texture | null>(null),
      src3: new Uniform<Texture | null>(null),
      bounds: new Uniform(new Vector4()),
      cover: new Uniform(new Vector4()),
    },
    depthTest: false,
    depthWrite: false,
  })
  private readonly mesh = new Mesh(new PlaneGeometry(2, 2), this.material)

  constructor(private readonly renderer: WebGLRenderer) {
    this.mesh.frustumCulled = false
    this.scene.add(this.mesh)
  }

  /** Renders the reprojected tile into a new mipmapped render target. */
  bake(bounds: GeoBounds, cover: MercatorCover, rows: Texture[]): WebGLRenderTarget {
    const target = new WebGLRenderTarget(SIZE, SIZE, {
      depthBuffer: false,
      generateMipmaps: true,
      minFilter: LinearMipmapLinearFilter,
      magFilter: LinearFilter,
    })
    target.texture.anisotropy = this.renderer.capabilities.getMaxAnisotropy()
    const u = this.material.uniforms
    for (let i = 0; i < 4; i++) u[`src${i}`]!.value = rows[Math.min(i, rows.length - 1)]!
    ;(u.bounds!.value as Vector4).set(bounds.west, bounds.south, bounds.east, bounds.north)
    ;(u.cover!.value as Vector4).set(cover.m, cover.col, cover.rowStart, cover.rowCount)
    const prev = this.renderer.getRenderTarget()
    this.renderer.setRenderTarget(target)
    this.renderer.render(this.scene, this.camera)
    this.renderer.setRenderTarget(prev)
    return target
  }

  dispose(): void {
    this.material.dispose()
    this.mesh.geometry.dispose()
  }
}
