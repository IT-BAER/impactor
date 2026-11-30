import {
  AmbientLight,
  Color,
  DirectionalLight,
  Group,
  HemisphereLight,
  IcosahedronGeometry,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  Quaternion,
  Vector3,
  type Material,
} from 'three'
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { EntrySample } from '../contracts'
import { SUN_IRRADIANCE_TOA } from './blackbody'
import type { Frame, Part, PartEnv } from './part'
import { mulberry32, seedFrom } from './rng'
import { EARTH_RADIUS_M, sampleProfile, type Schedule } from './schedule'

/** Bond albedo of the Earth for the earthshine on the body's lower side. */
const EARTH_ALBEDO = 0.3
/** Shortest spin period drawn; large asteroids spin no faster than about 2.2 h (the spin barrier). */
const MIN_SPIN_S = 60
const SPIN_BARRIER_S = 2.2 * 3600

export interface BodyState {
  visible: boolean
  /** Centre in the ENU frame of the effect group (metres). */
  x: number
  y: number
  z: number
}

/**
 * Where the intact body is at tS: on the straight path above the entry profile before it starts, on the profile
 * during entry; gone at the ground, or once the fragments of a breakup have spread to twice its diameter
 * (a large body barely spreads before it hits, so it stays whole to the end).
 */
export function bodyState(s: Schedule, profile: readonly EntrySample[], tS: number, smp: EntrySample, out: BodyState): BodyState {
  out.visible = false
  out.x = 0
  out.y = 0
  out.z = 0
  const first = profile[0]
  if (!first || tS >= 0) return out
  let L: number
  if (tS < first.tS) L = s.path.lengthAtAltitude(first.altitudeM) + first.velocityMS * (first.tS - tS)
  else if (sampleProfile(profile, tS, smp) && smp.diameterM < 2 * first.diameterM) L = s.path.lengthAtAltitude(smp.altitudeM)
  else return out
  const p = s.path.point(L, [0, 0, 0])
  out.x = p[0]
  out.y = p[1]
  out.z = p[2]
  out.visible = true
  return out
}

/** Sunlit share of a point in the ENU frame: 0 deep in the Earth's shadow, 1 in full sun (sun at sunLocal). */
export function sunlitShare(x: number, y: number, z: number, sunLocal: Vector3): number {
  const cz = z + EARTH_RADIUS_M
  const b = x * sunLocal.x + y * sunLocal.y + cz * sunLocal.z
  if (b >= 0) return 1
  const miss = Math.sqrt(Math.max(0, x * x + y * y + cz * cz - b * b)) - EARTH_RADIUS_M
  const t = Math.min(1, Math.max(0, (miss + 20_000) / 40_000))
  return t * t * (3 - 2 * t)
}

/** Smooth 3D value noise in [0, 1] on an integer lattice. */
function valueNoise(seed: number, x: number, y: number, z: number): number {
  const x0 = Math.floor(x)
  const y0 = Math.floor(y)
  const z0 = Math.floor(z)
  const h = (i: number, j: number, k: number) => {
    let n = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(k, 1274126177) ^ Math.imul(seed, 2246822519)
    n = Math.imul(n ^ (n >>> 13), 1274126177)
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296
  }
  const f = (t: number) => t * t * (3 - 2 * t)
  const fx = f(x - x0)
  const fy = f(y - y0)
  const fz = f(z - z0)
  const lerp = (a: number, b: number, t: number) => a + (b - a) * t
  return lerp(
    lerp(lerp(h(x0, y0, z0), h(x0 + 1, y0, z0), fx), lerp(h(x0, y0 + 1, z0), h(x0 + 1, y0 + 1, z0), fx), fy),
    lerp(lerp(h(x0, y0, z0 + 1), h(x0 + 1, y0, z0 + 1), fx), lerp(h(x0, y0 + 1, z0 + 1), h(x0 + 1, y0 + 1, z0 + 1), fx), fy),
    fz,
  )
}

/**
 * Rubble-pile rock of bounding radius 1, seeded per scenario so the same impactor always looks the same:
 * lobes, fractal relief and impact craters with raised rims.
 */
function proceduralRock(seed: number, densityKgM3: number): Mesh {
  // Shared vertices, so the relief gets smooth normals instead of one per facet; detail 47 gives about 23,000.
  const ico = new IcosahedronGeometry(1, 47)
  ico.deleteAttribute('normal')
  ico.deleteAttribute('uv')
  const geo = mergeVertices(ico)
  ico.dispose()
  const pos = geo.getAttribute('position')
  const rng = mulberry32(seed)
  const lobes = Array.from({ length: 6 }, () => ({
    d: new Vector3(rng() * 2 - 1, rng() * 2 - 1, rng() * 2 - 1).normalize(),
    r: 0.5 + 0.5 * rng(),
    h: (rng() - 0.5) * 0.35,
  }))
  // Crater sizes follow a steep power law: few large, many small.
  const craters = Array.from({ length: 70 }, () => ({
    d: new Vector3(rng() * 2 - 1, rng() * 2 - 1, rng() * 2 - 1).normalize(),
    r: 0.04 + 0.32 * Math.pow(rng(), 3),
    cosOut: 0,
  }))
  for (const k of craters) k.cosOut = Math.cos(Math.min(Math.PI, 1.5 * k.r))
  const v = new Vector3()
  const axis = new Vector3(rng() - 0.5, rng() - 0.5, rng() - 0.5).normalize()
  // Most small bodies are elongated (axis ratio about 0.6-0.9).
  const elong = 0.6 + 0.3 * rng()
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).normalize()
    let r = 1
    for (const b of lobes) {
      const c = 1 - v.dot(b.d)
      const w = Math.max(0, 1 - c / (b.r * b.r))
      r += b.h * w * w
    }
    let amp = 0.09
    let freq = 2.2
    for (let o = 0; o < 5; o++) {
      r += amp * (valueNoise(seed + o, v.x * freq + 11.3, v.y * freq + 7.1, v.z * freq + 3.7) * 2 - 1)
      amp *= 0.5
      freq *= 2.1
    }
    for (const k of craters) {
      const c = v.dot(k.d)
      if (c < k.cosOut) continue
      // Angular distance over crater radius; bowl inside, raised rim just outside.
      const x = Math.acos(Math.min(1, c)) / k.r
      if (x < 1) r -= 0.22 * k.r * (1 - x * x)
      else if (x < 1.5) r += 0.06 * k.r * (1 - (x - 1) / 0.5) ** 2
    }
    const a = v.dot(axis)
    v.multiplyScalar(r).addScaledVector(axis, a * r * (1 / elong - 1))
    pos.setXYZ(i, v.x, v.y, v.z)
  }
  geo.computeVertexNormals()
  geo.computeBoundingSphere()
  const s = 1 / (geo.boundingSphere?.radius ?? 1)
  geo.scale(s, s, s)
  // Iron is grey and slightly metallic; stony (S-type) bodies are grey-brown, albedo about 0.15-0.25;
  // low-density carbonaceous and cometary bodies are among the darkest surfaces known (albedo 0.03-0.07).
  const iron = densityKgM3 >= 5000
  const dark = densityKgM3 < 2000
  const mat = new MeshStandardMaterial({
    color: iron ? new Color(0.2, 0.19, 0.18) : dark ? new Color(0.05, 0.048, 0.045) : new Color(0.16, 0.14, 0.12),
    roughness: iron ? 0.55 : 0.95,
    metalness: iron ? 0.6 : 0,
  })
  mat.toneMapped = false
  return new Mesh(geo, mat)
}

export interface BodyPart extends Part {
  /** Replaces the shape with a model normalised to bounding radius 1, drawn at the given bounding radius. */
  setShape(model: Object3D | null, boundingRadiusM: number): void
  readonly state: BodyState
  /** Bounding radius the shape is drawn at (m). */
  readonly radiusM: number
}

/** The intact impactor on its way in, lit by the sun and the Earth. */
export function createBody(env: PartEnv): BodyPart {
  const { schedule: s, result, shared } = env
  const profile = result.entry.profile
  const imp = result.scenario.impactor
  const group = new Group()
  group.name = 'impactor-body'
  const holder = new Group()
  const rng = mulberry32(seedFrom(`body:${imp.objectId ?? 'rock'}:${imp.diameterM}:${imp.densityKgM3}`))
  holder.quaternion.setFromAxisAngle(new Vector3(rng() - 0.5, rng() - 0.5, rng() - 0.5).normalize(), rng() * Math.PI * 2)
  const spinAxis = new Vector3(rng() - 0.5, rng() - 0.5, rng() - 0.5).normalize()
  const spinS = imp.diameterM > 150 ? SPIN_BARRIER_S : Math.max(MIN_SPIN_S, imp.diameterM)
  const start = holder.quaternion.clone()
  const spin = new Quaternion()

  let shape: Object3D = proceduralRock(seedFrom(`rock:${imp.diameterM}:${imp.densityKgM3}`), imp.densityKgM3)
  let radius = imp.diameterM / 2
  holder.add(shape)
  group.add(holder)

  const sun = new DirectionalLight(0xffffff, 1)
  const earth = new HemisphereLight(0x000000, 0xffffff, 1)
  const shock = new AmbientLight(0x000000, 1)
  group.add(sun, sun.target, earth, shock)

  const smp: EntrySample = { tS: 0, altitudeM: 0, velocityMS: 0, diameterM: 0, energyLossJPerM: 0 }
  const state: BodyState = { visible: false, x: 0, y: 0, z: 0 }
  const sunLocal = shared.uSunLocal.value
  const E = SUN_IRRADIANCE_TOA

  // A library model shares its geometry with the loader's cache, so only the procedural rock's geometry is ours;
  // materials are always ours (the model's are cloned in setShape).
  let ownsGeometry = true
  const disposeShape = (o: Object3D) =>
    o.traverse((c) => {
      const m = c as Mesh
      if (!m.isMesh) return
      if (ownsGeometry) m.geometry.dispose()
      for (const mat of Array.isArray(m.material) ? m.material : [m.material]) (mat as Material).dispose()
    })

  return {
    object: group,
    state,
    get radiusM() {
      return radius
    },
    update(f: Frame): void {
      bodyState(s, profile, f.tS, smp, state)
      // Transforms are set even while hidden, so the state depends on tS alone, not on the scrub history.
      group.visible = state.visible
      holder.position.set(state.x, state.y, state.z)
      holder.scale.setScalar(radius)
      spin.setFromAxisAngle(spinAxis, ((2 * Math.PI) / spinS) * (f.tS - s.entryStartS))
      holder.quaternion.copy(start).premultiply(spin)
      const lit = sunlitShare(state.x, state.y, state.z, sunLocal)
      sun.position.set(state.x + sunLocal.x, state.y + sunLocal.y, state.z + sunLocal.z)
      sun.target.position.set(state.x, state.y, state.z)
      sun.color.setRGB(E[0], E[1], E[2])
      sun.intensity = lit
      // Earthshine: the dayside below, a Lambertian disc of albedo 0.3 filling the lower hemisphere.
      const day = Math.max(0, sunLocal.z)
      earth.groundColor.setRGB(E[0], E[1], E[2]).multiplyScalar(EARTH_ALBEDO * day)
      earth.position.set(0, 0, 1)
      // The luminous shock layer and wake envelop the body: irradiance of the head light at the surface, from all sides.
      const lp = shared.uImpactLightPos.value
      const li = shared.uImpactLight.value
      const dx = lp.x - state.x
      const dy = lp.y - state.y
      const dz = lp.z - state.z
      const k = 1 / (dx * dx + dy * dy + dz * dz + radius * radius + li.w)
      shock.color.setRGB(li.x * k, li.y * k, li.z * k)
    },
    setShape(model: Object3D | null, boundingRadiusM: number): void {
      holder.remove(shape)
      disposeShape(shape)
      shape = model ?? proceduralRock(seedFrom(`rock:${imp.diameterM}:${imp.densityKgM3}`), imp.densityKgM3)
      radius = model ? boundingRadiusM : imp.diameterM / 2
      ownsGeometry = !model
      shape.traverse((c) => {
        const m = c as Mesh
        if (!m.isMesh) return
        const own = (mat: Material) => {
          const copy = model ? mat.clone() : mat
          copy.toneMapped = false
          return copy
        }
        m.material = Array.isArray(m.material) ? m.material.map(own) : own(m.material)
      })
      holder.add(shape)
    },
    dispose(): void {
      disposeShape(shape)
      sun.dispose()
      earth.dispose()
      shock.dispose()
    },
  }
}
