import {
  BufferAttribute,
  BufferGeometry,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  type ShaderMaterial,
} from 'three'

const QUAD_POS = new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0])
const QUAD_IDX = [0, 1, 2, 0, 2, 3]

function quadGeometry(): InstancedBufferGeometry {
  const g = new InstancedBufferGeometry()
  g.setAttribute('position', new BufferAttribute(QUAD_POS.slice(), 3))
  g.setIndex(QUAD_IDX)
  return g
}

/** Camera-facing sprites whose instance data is rewritten from tS on the CPU every update. */
export class SpriteBatch {
  readonly mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>
  readonly capacity: number
  private readonly pos: InstancedBufferAttribute
  private readonly axis: InstancedBufferAttribute
  private readonly color: InstancedBufferAttribute
  private readonly seed: InstancedBufferAttribute
  private n = 0

  constructor(capacity: number, material: ShaderMaterial, name: string) {
    this.capacity = capacity
    const g = quadGeometry()
    const mk = (size: number): InstancedBufferAttribute => {
      const a = new InstancedBufferAttribute(new Float32Array(capacity * size), size)
      a.setUsage(DynamicDrawUsage)
      return a
    }
    this.pos = mk(3)
    this.axis = mk(4)
    this.color = mk(4)
    this.seed = mk(1)
    g.setAttribute('iPos', this.pos)
    g.setAttribute('iAxis', this.axis)
    g.setAttribute('iColor', this.color)
    g.setAttribute('iSeed', this.seed)
    g.instanceCount = 0
    this.mesh = new Mesh(g, material)
    this.mesh.name = name
    this.mesh.frustumCulled = false
  }

  begin(): void {
    this.n = 0
  }

  /** Adds a sprite: centre, half axis along its length (zero = round), half width, linear colour, alpha. */
  push(
    x: number,
    y: number,
    z: number,
    ax: number,
    ay: number,
    az: number,
    halfW: number,
    r: number,
    g: number,
    b: number,
    a: number,
    seed: number,
  ): void {
    if (this.n >= this.capacity || !(halfW > 0) || !(a > 0)) return
    const i = this.n++
    const p = this.pos.array as Float32Array
    p[i * 3] = x
    p[i * 3 + 1] = y
    p[i * 3 + 2] = z
    const q = this.axis.array as Float32Array
    q[i * 4] = ax
    q[i * 4 + 1] = ay
    q[i * 4 + 2] = az
    q[i * 4 + 3] = halfW
    const c = this.color.array as Float32Array
    c[i * 4] = r
    c[i * 4 + 1] = g
    c[i * 4 + 2] = b
    c[i * 4 + 3] = a
    ;(this.seed.array as Float32Array)[i] = seed
  }

  end(): void {
    const n = this.n
    this.mesh.geometry.instanceCount = n
    for (const [attr, size] of [
      [this.pos, 3],
      [this.axis, 4],
      [this.color, 4],
      [this.seed, 1],
    ] as const) {
      attr.clearUpdateRanges()
      attr.addUpdateRange(0, n * size)
      attr.needsUpdate = true
    }
    this.mesh.visible = n > 0
  }

  dispose(): void {
    this.mesh.geometry.dispose()
    this.mesh.material.dispose()
  }
}

/** Sprites animated entirely on the GPU from static per-instance attributes and uniforms. */
export function gpuSprites(attrs: Record<string, { data: Float32Array; size: number }>, count: number, material: ShaderMaterial, name: string): Mesh<InstancedBufferGeometry, ShaderMaterial> {
  const g = quadGeometry()
  for (const [k, v] of Object.entries(attrs)) g.setAttribute(k, new InstancedBufferAttribute(v.data, v.size))
  g.instanceCount = count
  const m = new Mesh(g, material)
  m.name = name
  m.frustumCulled = false
  return m
}

/** Grid of (u, v) in [0,1]^2 as positions, for shader-shaped sheets (curtain, crown). */
export function sheetGeometry(segU: number, segV: number): BufferGeometry {
  const pos: number[] = []
  const idx: number[] = []
  for (let j = 0; j <= segV; j++) for (let i = 0; i <= segU; i++) pos.push(i / segU, j / segV, 0)
  for (let j = 0; j < segV; j++) {
    for (let i = 0; i < segU; i++) {
      const a = j * (segU + 1) + i
      const b = a + 1
      const c = a + segU + 1
      const d = c + 1
      idx.push(a, b, d, a, d, c)
    }
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3))
  g.setIndex(idx)
  return g
}

/** Polar grid: position.x = radius fraction 0..maxRho, position.y = angle fraction 0..1. */
export function polarGeometry(segAngle: number, segRadius: number, maxRho: number): BufferGeometry {
  const pos: number[] = []
  const idx: number[] = []
  for (let j = 0; j <= segRadius; j++) {
    const f = j / segRadius
    const rho = maxRho * f
    for (let i = 0; i <= segAngle; i++) pos.push(rho, i / segAngle, 0)
  }
  for (let j = 0; j < segRadius; j++) {
    for (let i = 0; i < segAngle; i++) {
      const a = j * (segAngle + 1) + i
      const b = a + 1
      const c = a + segAngle + 1
      const d = c + 1
      idx.push(a, d, b, a, c, d)
    }
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3))
  g.setIndex(idx)
  return g
}
