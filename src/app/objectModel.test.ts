import { existsSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import { BoxGeometry, Box3, BufferAttribute, Int8BufferAttribute, Mesh, MeshBasicMaterial, Sphere, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import objects from './data/objects.json'
import { ensureNormals, fbm, hashSeed, modelEntries, modelEntry, normalisation, normaliseModel, proceduralObjectModel } from './objectModel'

const objectIds = new Set((objects as { objects: { id: string }[] }).objects.map((o) => o.id))
const modelsDir = resolve(import.meta.dirname, '../../public/models')

describe('models.json', () => {
  it('maps only to known object ids, once each', () => {
    const ids = modelEntries.map((m) => m.objectId)
    expect(new Set(ids).size).toBe(ids.length)
    for (const id of ids) expect(objectIds.has(id)).toBe(true)
    expect(modelEntry('bennu')?.file).toBe('bennu.glb')
    expect(modelEntry('tungsten-rod')).toBeUndefined()
  })

  it('has the required fields with the right types', () => {
    for (const m of modelEntries) {
      expect(m.file).toMatch(/^[a-z0-9-]+\.glb$/)
      expect(m.credit.length).toBeGreaterThan(0)
      expect(m.sourceUrl).toMatch(/^https:\/\//)
      expect(['Public domain (NASA)', 'CC BY 4.0', 'CC BY 3.0', 'CC BY-SA IGO 3.0', 'CC BY-SA 3.0 FR']).toContain(m.licence)
      expect(Number.isInteger(m.triangles) && m.triangles > 0).toBe(true)
      expect(Number.isInteger(m.bytes) && m.bytes > 0).toBe(true)
    }
  })

  it('lists files that exist with the recorded size, within the 8 MB budget', () => {
    let total = 0
    for (const m of modelEntries) {
      const file = resolve(modelsDir, m.file)
      expect(existsSync(file)).toBe(true)
      expect(statSync(file).size).toBe(m.bytes)
      total += m.bytes
    }
    expect(total).toBeLessThanOrEqual(8 * 1024 * 1024)
  })
})

describe('normalisation', () => {
  it('moves the sphere centre to the origin and the radius to 1', () => {
    const { scale, offset } = normalisation(new Vector3(10, -4, 2), 5)
    expect(scale).toBeCloseTo(0.2)
    expect(offset.toArray()).toEqual([-2, 0.8, -0.4])
  })

  it('normalises a displaced box mesh to a centred unit bounding sphere', () => {
    const mesh = new Mesh(new BoxGeometry(40, 10, 10), new MeshBasicMaterial())
    mesh.position.set(100, 20, -30)
    const wrapper = normaliseModel(mesh)
    wrapper.updateMatrixWorld(true)
    const sphere = new Box3().setFromObject(wrapper).getBoundingSphere(new Sphere())
    expect(sphere.radius).toBeCloseTo(1, 6)
    expect(sphere.center.length()).toBeLessThan(1e-6)
  })
})

describe('ensureNormals', () => {
  const bare = () => {
    const g = new BoxGeometry(1, 1, 1).toNonIndexed()
    g.deleteAttribute('normal')
    return new Mesh(g, new MeshBasicMaterial())
  }

  it('adds float normals to a mesh without any', () => {
    const mesh = bare()
    ensureNormals(mesh)
    const n = mesh.geometry.getAttribute('normal')
    expect(n).toBeInstanceOf(BufferAttribute)
    expect(n?.array).toBeInstanceOf(Float32Array)
  })

  it('keeps existing normals unless forced, then replaces them with float ones', () => {
    const mesh = bare()
    mesh.geometry.setAttribute('normal', new Int8BufferAttribute(new Int8Array(mesh.geometry.getAttribute('position').count * 3), 3, true))
    ensureNormals(mesh)
    expect(mesh.geometry.getAttribute('normal').array).toBeInstanceOf(Int8Array)
    ensureNormals(mesh, true)
    expect(mesh.geometry.getAttribute('normal').array).toBeInstanceOf(Float32Array)
  })
})

describe('procedural fallback', () => {
  const base = { id: 'x', category: 'asteroid', material: 'Silicate rock', dimensionsM: [100, 80, 60] }

  it('is deterministic per id and bounded', () => {
    const p = new Vector3(0.3, 0.2, 0.9)
    expect(hashSeed('a')).toBe(hashSeed('a'))
    expect(hashSeed('a')).not.toBe(hashSeed('b'))
    const n = fbm(hashSeed('a'), p)
    expect(n).toBe(fbm(hashSeed('a'), p))
    expect(Math.abs(n)).toBeLessThanOrEqual(1)
  })

  it('returns a unit-radius model for rock, artificial and tungsten objects', () => {
    for (const o of [base, { ...base, category: 'artificial', material: 'Steel' }, { ...base, category: 'artificial', material: 'Tungsten', dimensionsM: [6.1, 0.3, 0.3] }]) {
      const model = proceduralObjectModel(o)
      const sphere = new Box3().setFromObject(model).getBoundingSphere(new Sphere())
      expect(sphere.radius).toBeCloseTo(1, 5)
    }
  })
})
