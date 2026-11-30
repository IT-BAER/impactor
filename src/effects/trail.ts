import {
  BufferAttribute,
  DynamicDrawUsage,
  InstancedBufferGeometry,
  InstancedInterleavedBuffer,
  InterleavedBufferAttribute,
  Mesh,
  type ShaderMaterial,
} from 'three'
import { addDepthTwins } from './materials'

type V3 = readonly [number, number, number]

/**
 * Floats per tube segment (one instance), node a = start, b = end:
 * 0 pos a, r a | 4 pos b, r b | 8 joint plane a, tau a | 12 joint plane b, tau b |
 * 16 anchor a, albedo mix a | 20 anchor b, albedo mix b | 24 fade a, fade b.
 */
export const TRAIL_SEG_STRIDE = 26
/** Segments whose largest fade x tau is below this are not drawn. */
const MIN_TAU = 1e-4

/** Nodes of a dust trail: drifted position, material anchor (undrifted), radius, model tau, fade, albedo mix. */
export class TrailNodes {
  readonly p: Float64Array
  readonly m: Float64Array
  readonly r: Float64Array
  readonly tau: Float64Array
  readonly fade: Float64Array
  readonly mix: Float64Array
  count = 0

  constructor(readonly capacity: number) {
    this.p = new Float64Array(3 * capacity)
    this.m = new Float64Array(3 * capacity)
    this.r = new Float64Array(capacity)
    this.tau = new Float64Array(capacity)
    this.fade = new Float64Array(capacity)
    this.mix = new Float64Array(capacity)
  }

  clear(): void {
    this.count = 0
  }

  /** tau is the trail optical-depth model (mean column across the diameter, seen side-on). */
  push(px: number, py: number, pz: number, mx: number, my: number, mz: number, r: number, tau: number, fade: number, mix: number): void {
    if (this.count >= this.capacity || !(r > 0)) return
    const i = this.count
    // Coincident nodes would give a segment without direction.
    if (i > 0 && Math.hypot(px - this.p[3 * i - 3]!, py - this.p[3 * i - 2]!, pz - this.p[3 * i - 1]!) < 1) return
    this.count++
    this.p[3 * i] = px
    this.p[3 * i + 1] = py
    this.p[3 * i + 2] = pz
    this.m[3 * i] = mx
    this.m[3 * i + 1] = my
    this.m[3 * i + 2] = mz
    this.r[i] = r
    this.tau[i] = tau
    this.fade[i] = fade
    this.mix[i] = mix
  }

  /** Soft round ends: a faded node of half the radius one radius beyond each end; the flat end planes then carry no dust. */
  capEnds(): void {
    const n = this.count
    if (n < 2 || n + 2 > this.capacity) return
    for (const a of [this.p, this.m]) a.copyWithin(3, 0, 3 * n)
    for (const a of [this.r, this.tau, this.fade, this.mix]) a.copyWithin(1, 0, n)
    this.count = n + 2
    this.cap(0, 1, 2)
    this.cap(n + 1, n, n - 1)
  }

  private cap(c: number, end: number, inner: number): void {
    const p = this.p
    const dx = p[3 * end]! - p[3 * inner]!
    const dy = p[3 * end + 1]! - p[3 * inner + 1]!
    const dz = p[3 * end + 2]! - p[3 * inner + 2]!
    const s = this.r[end]! / Math.max(1e-9, Math.hypot(dx, dy, dz))
    for (let j = 0; j < 3; j++) {
      const dj = j === 0 ? dx : j === 1 ? dy : dz
      p[3 * c + j] = p[3 * end + j]! + s * dj
      this.m[3 * c + j] = this.m[3 * end + j]! + s * dj
    }
    this.r[c] = 0.5 * this.r[end]!
    this.tau[c] = this.tau[end]!
    this.fade[c] = 0
    this.mix[c] = this.mix[end]!
  }
}

/** Lower Lipschitz envelope of node radii along the path (len = distance along the path): |dr/dlen| <= slope, no node grows. */
export function limitRadiusSlope(len: ArrayLike<number>, r: Float64Array, slope: number): void {
  for (let i = 1; i < r.length; i++) r[i] = Math.min(r[i]!, r[i - 1]! + slope * Math.abs(len[i]! - len[i - 1]!))
  for (let i = r.length - 2; i >= 0; i--) r[i] = Math.min(r[i]!, r[i + 1]! + slope * Math.abs(len[i]! - len[i + 1]!))
}

/**
 * Tube segments between consecutive nodes. Each segment is clipped by the planes at its two joints (the
 * bisector of the neighbouring directions), so the slabs of neighbouring segments meet without gap or overlap.
 * With a camera position the segments come out back to front (midpoint distance): the slabs blend premultiplied
 * "over", so a far slab drawn after a near one would show its cut face through it.
 */
export function trailSegments(nodes: TrailNodes, out: Float32Array, cam?: V3, scratch?: Float32Array): number {
  const n = nodes.count
  const p = nodes.p
  const dir = (k: number, o: [number, number, number]): void => {
    const dx = p[3 * k + 3]! - p[3 * k]!
    const dy = p[3 * k + 4]! - p[3 * k + 1]!
    const dz = p[3 * k + 5]! - p[3 * k + 2]!
    const l = Math.hypot(dx, dy, dz)
    o[0] = dx / l
    o[1] = dy / l
    o[2] = dz / l
  }
  const prev: [number, number, number] = [0, 0, 0]
  const cur: [number, number, number] = [0, 0, 0]
  const next: [number, number, number] = [0, 0, 0]
  const plane = (o: number, a: V3, b: V3): void => {
    const x = a[0] + b[0]
    const y = a[1] + b[1]
    const z = a[2] + b[2]
    const l = Math.hypot(x, y, z)
    // A path folding back on itself has no bisector; the outgoing direction keeps the plane defined.
    out[o] = l > 1e-6 ? x / l : b[0]
    out[o + 1] = l > 1e-6 ? y / l : b[1]
    out[o + 2] = l > 1e-6 ? z / l : b[2]
  }
  let count = 0
  if (n >= 2) dir(0, cur)
  for (let k = 0; k + 1 < n; k++) {
    const last = k + 2 >= n
    if (!last) dir(k + 1, next)
    if (Math.max(nodes.fade[k]! * nodes.tau[k]!, nodes.fade[k + 1]! * nodes.tau[k + 1]!) >= MIN_TAU && count * TRAIL_SEG_STRIDE < out.length) {
      const o = count++ * TRAIL_SEG_STRIDE
      for (const [off, i] of [
        [0, k],
        [4, k + 1],
      ] as const) {
        out[o + off] = p[3 * i]!
        out[o + off + 1] = p[3 * i + 1]!
        out[o + off + 2] = p[3 * i + 2]!
        out[o + off + 3] = nodes.r[i]!
        out[o + off + 11] = nodes.tau[i]!
        out[o + off + 16] = nodes.m[3 * i]!
        out[o + off + 17] = nodes.m[3 * i + 1]!
        out[o + off + 18] = nodes.m[3 * i + 2]!
        out[o + off + 19] = nodes.mix[i]!
      }
      plane(o + 8, k > 0 ? prev : cur, cur)
      plane(o + 12, cur, last ? cur : next)
      out[o + 24] = nodes.fade[k]!
      out[o + 25] = nodes.fade[k + 1]!
    }
    prev[0] = cur[0]
    prev[1] = cur[1]
    prev[2] = cur[2]
    cur[0] = next[0]
    cur[1] = next[1]
    cur[2] = next[2]
  }
  if (cam && count > 1) sortBackToFront(out, count, cam, scratch)
  return count
}

function sortBackToFront(seg: Float32Array, count: number, cam: V3, scratch?: Float32Array): void {
  const S = TRAIL_SEG_STRIDE
  const dist = new Float64Array(count)
  for (let k = 0; k < count; k++) {
    const o = k * S
    dist[k] = Math.hypot(0.5 * (seg[o]! + seg[o + 4]!) - cam[0], 0.5 * (seg[o + 1]! + seg[o + 5]!) - cam[1], 0.5 * (seg[o + 2]! + seg[o + 6]!) - cam[2])
  }
  const order = Array.from({ length: count }, (_, k) => k).sort((x, y) => dist[y]! - dist[x]!)
  const src = scratch && scratch.length >= count * S ? scratch : new Float32Array(count * S)
  src.set(seg.subarray(0, count * S))
  for (let k = 0; k < count; k++) seg.set(src.subarray(order[k]! * S, (order[k]! + 1) * S), k * S)
}

/** 1D clip of [u0, u1] to g0 + g1 u >= 0 (> 0 if open), so a ray lying in a joint plane counts once. */
function clip(g0: number, g1: number, u: [number, number], open: boolean): void {
  if (Math.abs(g1) < 1e-12) {
    if (open ? g0 <= 0 : g0 < 0) u[1] = -Infinity
    return
  }
  const c = -g0 / g1
  if (g1 > 0) u[0] = Math.max(u[0], c)
  else u[1] = Math.min(u[1], c)
}

const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]

/**
 * CPU mirror of TRAIL_FRAG (materials.ts) without noise: optical depth along the ray ro + t rd (rd unit) through
 * segment k. Density across the tube is sigma0 (1 - d^2 / r^2) with sigma0 = 4 tau / (pi r), so the column
 * integrated across the width is 2 r tau (the trail model) and the side-on column through the axis 16 tau / (3 pi).
 * The ray is parametrised by u from the point nearest the segment middle, so end-on rays stay well conditioned.
 */
export function trailColumn(seg: Float32Array, k: number, ro: V3, rd: V3): number {
  const o = k * TRAIL_SEG_STRIDE
  const a: V3 = [seg[o]! - ro[0], seg[o + 1]! - ro[1], seg[o + 2]! - ro[2]]
  const b: V3 = [seg[o + 4]! - ro[0], seg[o + 5]! - ro[1], seg[o + 6]! - ro[2]]
  const d: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
  const L = Math.hypot(d[0], d[1], d[2])
  const e: V3 = [d[0] / L, d[1] / L, d[2] / L]
  const tm = 0.5 * (dot(a, rd) + dot(b, rd))
  // Offset of the ray point at tm from the middle of the axis, and the ray direction, both across the axis.
  const w: V3 = [rd[0] * tm - 0.5 * (a[0] + b[0]), rd[1] * tm - 0.5 * (a[1] + b[1]), rd[2] * tm - 0.5 * (a[2] + b[2])]
  const we = dot(w, e)
  const be = dot(rd, e)
  const wp: V3 = [w[0] - we * e[0], w[1] - we * e[1], w[2] - we * e[2]]
  const rp: V3 = [rd[0] - be * e[0], rd[1] - be * e[1], rd[2] - be * e[2]]
  // Squared distance from the axis along the ray: A u^2 + B u + C.
  const A = dot(rp, rp)
  const B = 2 * dot(wp, rp)
  const C = dot(wp, wp)
  const na: V3 = [seg[o + 8]!, seg[o + 9]!, seg[o + 10]!]
  const nb: V3 = [seg[o + 12]!, seg[o + 13]!, seg[o + 14]!]
  // Ray interval inside radius r, then clipped to the joint planes: dot(p - a, na) >= 0, dot(p - b, nb) < 0.
  const chord = (r: number): [number, number] | null => {
    const u: [number, number] = [-tm, Infinity]
    if (A > 1e-8) {
      const disc = B * B - 4 * A * (C - r * r)
      if (disc <= 0) return null
      const q = Math.sqrt(disc)
      u[0] = Math.max(u[0], (-B - q) / (2 * A))
      u[1] = (-B + q) / (2 * A)
    } else if (C >= r * r) return null
    clip(tm * dot(rd, na) - dot(a, na), dot(rd, na), u, false)
    clip(dot(b, nb) - tm * dot(rd, nb), -dot(rd, nb), u, true)
    return u[1] > u[0] ? u : null
  }
  // Radius and tau at the middle of the chord through this slab (bounded by the larger end radius).
  const c0 = chord(Math.max(seg[o + 3]!, seg[o + 7]!))
  if (!c0) return 0
  const tc = tm + 0.5 * (c0[0] + c0[1])
  const f = Math.min(1, Math.max(0, (dot([rd[0] * tc - a[0], rd[1] * tc - a[1], rd[2] * tc - a[2]], d) / (L * L))))
  const r = seg[o + 3]! + (seg[o + 7]! - seg[o + 3]!) * f
  const rr = r * r
  const u = chord(r)
  if (!u) return 0
  const [u0, u1] = u
  const tau = seg[o + 11]! + (seg[o + 15]! - seg[o + 11]!) * f
  const sigma0 = (4 * tau) / (Math.PI * r)
  const du = u1 - u0
  return (sigma0 / rr) * (du * (rr - C) - 0.5 * B * du * (u1 + u0) - (A * du * (u1 * u1 + u1 * u0 + u0 * u0)) / 3)
}

const QUAD_POS = new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0])

/** Dust trail drawn as an analytic tube: one camera-facing bounding quad per segment, ray-integrated in TRAIL_FRAG. */
export class TrailTube {
  readonly mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>
  private readonly buf: InstancedInterleavedBuffer
  private readonly scratch: Float32Array

  constructor(capacity: number, material: ShaderMaterial, name: string) {
    this.scratch = new Float32Array(Math.max(1, capacity) * TRAIL_SEG_STRIDE)
    const g = new InstancedBufferGeometry()
    g.setAttribute('position', new BufferAttribute(QUAD_POS.slice(), 3))
    g.setIndex([0, 1, 2, 0, 2, 3])
    this.buf = new InstancedInterleavedBuffer(new Float32Array(Math.max(1, capacity) * TRAIL_SEG_STRIDE), TRAIL_SEG_STRIDE)
    this.buf.setUsage(DynamicDrawUsage)
    for (const [k, off, size] of [
      ['iA', 0, 4],
      ['iB', 4, 4],
      ['iNa', 8, 4],
      ['iNb', 12, 4],
      ['iMa', 16, 4],
      ['iMb', 20, 4],
      ['iF', 24, 2],
    ] as const) {
      g.setAttribute(k, new InterleavedBufferAttribute(this.buf, size, off))
    }
    g.instanceCount = 0
    this.mesh = new Mesh(g, material)
    this.mesh.name = name
    this.mesh.frustumCulled = false
    // Children, so they follow the tube's visibility; they share geometry and uniforms.
    addDepthTwins(this.mesh, material, name)
  }

  /** cam: camera position in the same frame as the nodes. */
  update(nodes: TrailNodes, cam: V3): void {
    const n = trailSegments(nodes, this.buf.array as Float32Array, cam, this.scratch)
    this.mesh.geometry.instanceCount = n
    this.buf.clearUpdateRanges()
    this.buf.addUpdateRange(0, n * TRAIL_SEG_STRIDE)
    this.buf.needsUpdate = true
    this.mesh.visible = n > 0
  }

  dispose(): void {
    this.mesh.geometry.dispose()
    this.mesh.material.dispose()
    for (const c of this.mesh.children) ((c as Mesh).material as ShaderMaterial).dispose()
  }
}
