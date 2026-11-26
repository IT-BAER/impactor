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

type V3 = readonly [number, number, number]

export interface BillboardBasis {
  ax: [number, number, number]
  side: [number, number, number]
  /** Half length along ax and half width along side, in view-space metres. */
  l: number
  w: number
}

/**
 * CPU mirror of billboard() in materials.ts: quad basis in view space for a sprite at view-space
 * centre c with view-space half axis a. QUAD_IDX winds CCW in (ax, side), so ax x side must face the camera.
 */
export function billboardBasis(c: V3, a: V3, halfW: number, minHalf: number): BillboardBasis {
  const dist = Math.hypot(c[0], c[1], c[2])
  const n: V3 = [c[0] / Math.max(dist, 1e-6), c[1] / Math.max(dist, 1e-6), c[2] / Math.max(dist, 1e-6)]
  const halfL = Math.hypot(a[0], a[1], a[2])
  const w = Math.max(halfW, minHalf)
  let l = Math.max(halfL, halfW, minHalf)
  let ax: [number, number, number] = [1, 0, 0]
  let side: [number, number, number] = [0, 1, 0]
  if (halfL > 0) {
    const d = a[0] * n[0] + a[1] * n[1] + a[2] * n[2]
    const ap: V3 = [a[0] - d * n[0], a[1] - d * n[1], a[2] - d * n[2]]
    const lp = Math.hypot(ap[0], ap[1], ap[2])
    if (lp > 1e-3 * halfL) {
      ax = [ap[0] / lp, ap[1] / lp, ap[2] / lp]
      const s: V3 = [ax[1] * n[2] - ax[2] * n[1], ax[2] * n[0] - ax[0] * n[2], ax[0] * n[1] - ax[1] * n[0]]
      const ls = Math.hypot(s[0], s[1], s[2])
      side = [s[0] / ls, s[1] / ls, s[2] / ls]
      l = w + (Math.max(halfL - halfW, 0) * lp) / halfL
    } else {
      l = w
    }
  }
  return { ax, side, l, w }
}

/** CPU mirror of the radial falloff in EMISSIVE_FRAG (materials.ts), r2 in units of the half width. */
export function emissiveFalloff(r2: number): number {
  return r2 >= 1 ? 0 : (Math.exp(-r2 * 6) + 0.08 * Math.exp(-r2 * 1.5)) * (1 - r2)
}

/** Integral of emissiveFalloff over the unit disc, and across a unit-half-width line (per unit length). */
export const EMISSIVE_DISC_FLUX = 0.51732
export const EMISSIVE_LINE_FLUX = 0.74602
/** Distance (in half widths) past the core end where the emissive or the mean smoke profile falls to 1/2. */
export const EMISSIVE_TAIL = 0.34
export const SMOKE_TAIL = 0.71
/** CPU mirror of the SMOKE_FRAG noise-path density at mean noise (n = 0.5), r2 in units of the half width. */
export function smokeMeanDensity(r2: number): number {
  if (r2 >= 1) return 0
  const t = Math.min(1, Math.max(0, ((1 - r2) * 0.95 - 0.12) / 0.7))
  return t * t * (3 - 2 * t)
}

/** Along-axis integral of the mean smoke density over both round ends, in half widths. */
export const SMOKE_END_LENGTH = 1.4

/** Emitted flux of a capsule sprite (half width w, half length l >= w) at unit colour. */
export function capsuleFlux(w: number, l: number): number {
  return w * w * EMISSIVE_DISC_FLUX + 2 * Math.max(l - w, 0) * w * EMISSIVE_LINE_FLUX
}

/**
 * Half length of a capsule for one node of a chain with node spacing s: the cores stop `tail` half widths
 * short of the midpoint, so the two overlapping round ends add up to about the core value there.
 */
export function chainHalfLength(spacing: number, w: number, tail: number): number {
  return Math.max(0, 0.5 * spacing - tail * w) + w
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
