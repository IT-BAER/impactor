import {
  Box3, BoxGeometry, BufferGeometry, CylinderGeometry, Group, IcosahedronGeometry, Mesh, MeshStandardMaterial, Sphere, Vector3,
  type Object3D,
} from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import modelList from './data/models.json'

export interface ModelEntry {
  objectId: string
  file: string
  credit: string
  sourceUrl: string
  licence: string
  /** What was changed from the source, shown with the credit (CC licences require it). */
  modified?: string
  /** Recompute smooth float normals at load (the stored ones are quantised and band under specular light). */
  smoothNormals?: boolean
  triangles: number
  bytes: number
}

export const modelEntries: ModelEntry[] = modelList

/** Model entry for a library object id, or undefined when it only has the procedural fallback. */
export function modelEntry(objectId: string): ModelEntry | undefined {
  return modelEntries.find((m) => m.objectId === objectId)
}

/** Uniform scale and translation that move a bounding sphere to the origin with radius 1. */
export function normalisation(centre: Vector3, radius: number): { scale: number; offset: Vector3 } {
  const scale = radius > 0 ? 1 / radius : 1
  return { scale, offset: centre.clone().multiplyScalar(-scale) }
}

/** Wraps the object so its bounding sphere is centred with radius 1. */
export function normaliseModel(object: Object3D): Object3D {
  object.updateMatrixWorld(true)
  const sphere = new Box3().setFromObject(object).getBoundingSphere(new Sphere())
  const { scale, offset } = normalisation(sphere.center, sphere.radius)
  const wrapper = new Group()
  wrapper.add(object)
  object.scale.multiplyScalar(scale)
  object.position.multiplyScalar(scale).add(offset)
  return wrapper
}

/** Gives every mesh float vertex normals: computed when missing, or when `force` replaces quantised ones. */
export function ensureNormals(object: Object3D, force = false): void {
  object.traverse((o) => {
    const geometry = (o as Mesh).geometry as BufferGeometry | undefined
    if (!(o as Mesh).isMesh || !geometry) return
    if (geometry.getAttribute('normal') && !force) return
    geometry.deleteAttribute('normal')
    geometry.computeVertexNormals()
  })
}

const cache = new Map<string, Promise<Object3D | null>>()
let loader: GLTFLoader | undefined

/** Normalised model for the object (a fresh clone per call), or null when none exists or loading fails. */
export async function loadObjectModel(objectId: string): Promise<Object3D | null> {
  const entry = modelEntry(objectId)
  if (!entry) return null
  let pending = cache.get(objectId)
  if (!pending) {
    loader ??= new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
    pending = loader
      .loadAsync(`${import.meta.env.BASE_URL}models/${entry.file}`)
      .then((gltf) => {
        ensureNormals(gltf.scene, entry.smoothNormals)
        return normaliseModel(gltf.scene)
      })
      .catch(() => null)
    cache.set(objectId, pending)
  }
  return (await pending)?.clone(true) ?? null
}

/** Deterministic 32-bit hash of a string (FNV-1a). */
export function hashSeed(text: string): number {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619)
  return h >>> 0
}

function lattice(seed: number, x: number, y: number, z: number): number {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647) ^ seed
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295
}

/** Trilinear value noise in [0, 1]. */
function valueNoise(seed: number, p: Vector3): number {
  const x0 = Math.floor(p.x)
  const y0 = Math.floor(p.y)
  const z0 = Math.floor(p.z)
  const smooth = (t: number) => t * t * (3 - 2 * t)
  const fx = smooth(p.x - x0)
  const fy = smooth(p.y - y0)
  const fz = smooth(p.z - z0)
  const l = (dx: number, dy: number, dz: number) => lattice(seed, x0 + dx, y0 + dy, z0 + dz)
  const mix = (a: number, b: number, t: number) => a + (b - a) * t
  return mix(
    mix(mix(l(0, 0, 0), l(1, 0, 0), fx), mix(l(0, 1, 0), l(1, 1, 0), fx), fy),
    mix(mix(l(0, 0, 1), l(1, 0, 1), fx), mix(l(0, 1, 1), l(1, 1, 1), fx), fy),
    fz,
  )
}

/** Fractal noise in [-1, 1] with the given octave count. */
export function fbm(seed: number, p: Vector3, octaves = 4): number {
  let sum = 0
  let amp = 1
  let norm = 0
  const q = p.clone()
  for (let o = 0; o < octaves; o++) {
    sum += amp * (valueNoise(seed + o, q) * 2 - 1)
    norm += amp
    amp *= 0.5
    q.multiplyScalar(2)
  }
  return sum / norm
}

/** Dimensions scaled so the longest axis is 1. */
function relativeDims(dimensionsM: number[]): [number, number, number] {
  const [a = 1, b = a, c = b] = dimensionsM
  const max = Math.max(a, b, c) || 1
  return [a / max, b / max, c / max]
}

function noisyRock(seed: number, dimensionsM: number[]): BufferGeometry {
  const geometry = new IcosahedronGeometry(1, 5)
  const pos = geometry.getAttribute('position')
  const p = new Vector3()
  const [sx, sy, sz] = relativeDims(dimensionsM).map((d) => Math.max(d, 0.55)) as [number, number, number]
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i).normalize()
    const r = 1 + 0.22 * fbm(seed, p.clone().multiplyScalar(1.6), 4)
    pos.setXYZ(i, p.x * r * sx, p.y * r * sy, p.z * r * sz)
  }
  geometry.computeVertexNormals()
  return geometry
}

/** Procedural stand-in: metal cylinder for rods, boxes for other human-made objects, noisy icosphere for the rest. */
export function proceduralObjectModel(object: { id: string; category: string; material: string; dimensionsM: number[] }): Object3D {
  const text = object.material.toLowerCase()
  const metal = /tungsten|iron/.test(text)
  const colour = metal ? 0x8a929c : /ice/.test(text) ? 0x9aa3ad : 0x6f6a64
  const material = new MeshStandardMaterial({ color: colour, roughness: metal ? 0.45 : 0.92, metalness: metal ? 0.8 : 0.02, flatShading: !metal })
  let geometry: BufferGeometry
  if (/tungsten/.test(text)) {
    const [len, w] = relativeDims(object.dimensionsM)
    geometry = new CylinderGeometry(w / 2, w / 2, len, 24)
    geometry.rotateZ(Math.PI / 2)
  } else if (object.category === 'artificial') {
    const [x, y, z] = relativeDims(object.dimensionsM)
    geometry = new BoxGeometry(x, y, z)
  } else {
    geometry = noisyRock(hashSeed(object.id), object.dimensionsM)
  }
  return normaliseModel(new Mesh(geometry, material))
}
