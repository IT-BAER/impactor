import { BackSide, BoxGeometry, FrontSide, Mesh, type ShaderMaterial, type Vector3 } from 'three'
import { blackbodyRadiance } from './blackbody'
import type { EffectBudget } from './budgets'
import { depthTwin, FX_DEPTH_ORDER, type SharedUniforms, volumeMaterial } from './materials'
import { EARTH_RADIUS_M, type PlumeState } from './schedule'

const rgb: [number, number, number] = [0, 0, 0]

/** Ray-marched cloud (ellipsoid ball plus optional stem) inside a box fitted every update. */
export class VolumeObject {
  readonly mesh: Mesh<BoxGeometry, ShaderMaterial>
  /** Depth-only child for the aerial-perspective pass (see depthTwin). */
  private readonly depth: Mesh<BoxGeometry, ShaderMaterial>

  constructor(shared: SharedUniforms, budget: EffectBudget, name: string, albedo: readonly [number, number, number]) {
    const m = volumeMaterial(shared, budget.volumeSteps, budget.lightSteps, budget.noiseOctaves)
    ;(m.uniforms.uAlbedo!.value as Vector3).set(albedo[0], albedo[1], albedo[2])
    this.mesh = new Mesh(new BoxGeometry(2, 2, 2), m)
    this.mesh.name = name
    this.mesh.frustumCulled = false
    this.depth = new Mesh(this.mesh.geometry, depthTwin(m))
    this.depth.name = `${name}-depth`
    this.depth.frustumCulled = false
    this.depth.renderOrder = FX_DEPTH_ORDER
    this.mesh.add(this.depth)
  }

  /** phase drives the noise drift; it must be a pure function of tS. */
  set(st: PlumeState, phase: number, camLocal: Vector3): void {
    const u = this.mesh.material.uniforms
    const hasStem = st.stemSigma > 0 && st.stemTop > 0
    const halfXY = Math.max(st.radiusH * 1.3, hasStem ? st.stemRadius * 1.4 : 0)
    const zTop = st.centerZ + st.radiusV * 1.3
    // The ball follows the curved ground (materials.ts shapeBall), which falls halfXY^2 / R at the box corners.
    const zBot = (hasStem ? 0 : Math.max(0, st.centerZ - st.radiusV * 1.3)) - (halfXY * halfXY) / EARTH_RADIUS_M
    const cz = 0.5 * (zTop + zBot)
    const hz = Math.max(1, 0.5 * (zTop - zBot))
    this.mesh.position.set(0, 0, cz)
    this.mesh.scale.set(halfXY, halfXY, hz)
    ;(u.uBoxCenter!.value as Vector3).set(0, 0, cz)
    ;(u.uBoxHalf!.value as Vector3).set(halfXY, halfXY, hz)
    ;(u.uBall!.value as { set(x: number, y: number, z: number, w: number): void }).set(st.centerZ, st.radiusH, st.radiusV, st.sigma)
    ;(u.uStem!.value as Vector3).set(st.stemRadius, st.stemTop, hasStem ? st.stemSigma : 0)
    // Effective temperature at the core and the cooler, partly transparent rim of the fireball.
    blackbodyRadiance(st.temperatureK * 1.15, 1, rgb)
    ;(u.uHotCore!.value as Vector3).set(rgb[0], rgb[1], rgb[2])
    blackbodyRadiance(st.temperatureK * 0.8, 1, rgb)
    ;(u.uHotEdge!.value as Vector3).set(rgb[0], rgb[1], rgb[2])
    u.uHotness!.value = st.hotness
    u.uGlowScale!.value = st.glowScale
    u.uTorus!.value = st.torus
    u.uPhase!.value = phase
    ;(u.uCamLocal!.value as Vector3).copy(camLocal)
    const margin = 1.02
    const inside =
      Math.abs(camLocal.x) < halfXY * margin && Math.abs(camLocal.y) < halfXY * margin && Math.abs(camLocal.z - cz) < hz * margin
    // Inside the box the front faces are behind the camera: draw back faces without depth test.
    this.mesh.material.side = inside ? BackSide : FrontSide
    this.mesh.material.depthTest = !inside
    this.depth.material.side = this.mesh.material.side
    this.depth.material.depthTest = !inside
  }

  dispose(): void {
    this.mesh.geometry.dispose()
    this.mesh.material.dispose()
    this.depth.material.dispose()
  }
}
