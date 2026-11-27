import { BufferGeometry, Color, Float32BufferAttribute, Group, LineLoop, ShaderMaterial, Vector3 } from 'three'
import type { EffectZone, GeoPoint, GlobeApi } from '../contracts'
import { geodesicRing } from './geodesy'

// Severity 1 (mild) to 5 (total destruction): muted blue towards near-white.
const SEVERITY_COLOR = ['#5d7290', '#6f87a8', '#8aa2c0', '#b3c4d9', '#e4ebf3']
const SEVERITY_ALPHA = [0.45, 0.55, 0.65, 0.75, 0.9]
const RING_LIFT_M = 30

const vertexShader = /* glsl */ `
  varying vec3 vWorld;
  void main() {
    vec4 w = modelMatrix * vec4(position, 1.0);
    vWorld = w.xyz;
    gl_Position = projectionMatrix * viewMatrix * w;
  }
`
// Sphere horizon test: drawn without depth so terrain cannot hide the ring, but the far side is cut.
const fragmentShader = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  varying vec3 vWorld;
  void main() {
    if (dot(normalize(vWorld), cameraPosition - vWorld) < 0.0) discard;
    gl_FragColor = vec4(uColor, uOpacity);
  }
`

export interface ZoneRings {
  set(center: GeoPoint | null, zones: EffectZone[]): void
  setOpacity(factor: number): void
  dispose(): void
}

export function createZoneRings(globe: GlobeApi): ZoneRings {
  const group = new Group()
  group.name = 'zone-rings'
  // Ground marking: drawn before every other blended object, so effects and clouds cover it.
  group.renderOrder = -2
  globe.effectsRoot.add(group)
  let materials: { m: ShaderMaterial; base: number }[] = []
  let factor = 1
  const tmp = new Vector3()

  const clear = () => {
    for (const child of [...group.children]) {
      const line = child as LineLoop
      line.geometry.dispose()
      ;(line.material as ShaderMaterial).dispose()
      group.remove(line)
    }
    materials = []
  }

  return {
    set(center, zones) {
      clear()
      if (!center) return
      for (const z of zones) {
        if (!(z.radiusM > 0)) continue
        const segments = z.radiusM > 2e5 ? 384 : 192
        const pts = geodesicRing(center, z.radiusM, segments)
        const pos = new Float32Array(pts.length * 3)
        pts.forEach((p, i) => {
          globe.geoToWorld(p, RING_LIFT_M, tmp)
          pos.set([tmp.x, tmp.y, tmp.z], i * 3)
        })
        const geo = new BufferGeometry()
        geo.setAttribute('position', new Float32BufferAttribute(pos, 3))
        const base = SEVERITY_ALPHA[z.severity - 1] ?? 0.6
        const m = new ShaderMaterial({
          vertexShader,
          fragmentShader,
          uniforms: { uColor: { value: new Color(SEVERITY_COLOR[z.severity - 1] ?? '#8aa2c0') }, uOpacity: { value: base * factor } },
          transparent: true,
          depthTest: false,
          depthWrite: false,
        })
        const line = new LineLoop(geo, m)
        line.frustumCulled = false
        group.add(line)
        materials.push({ m, base })
      }
      group.visible = factor > 0
    },
    setOpacity(f) {
      factor = Math.max(0, Math.min(1, f))
      for (const { m, base } of materials) m.uniforms.uOpacity!.value = base * factor
      group.visible = factor > 0
    },
    dispose() {
      clear()
      group.removeFromParent()
    },
  }
}
