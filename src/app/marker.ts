import { Vector3 } from 'three'
import type { GeoPoint, GlobeApi } from '../contracts'

/** DOM crosshair that follows a surface point; hidden behind the horizon. */
export interface TargetMarker {
  set(point: GeoPoint | null): void
  setVisible(on: boolean): void
  update(): void
  dispose(): void
}

export function createTargetMarker(globe: GlobeApi, layer: HTMLElement): TargetMarker {
  const el = document.createElement('div')
  el.className = 'app-marker'
  el.setAttribute('aria-hidden', 'true')
  layer.append(el)
  let point: GeoPoint | null = null
  let visible = true
  const world = new Vector3()
  const ndc = new Vector3()
  const toCam = new Vector3()

  return {
    set(p) {
      point = p
      if (p) globe.geoToWorld(p, 0, world)
    },
    setVisible(on) {
      visible = on
    },
    update() {
      const cam = globe.camera
      toCam.copy(cam.position).sub(world)
      const facing = point !== null && toCam.dot(world) > 0
      ndc.copy(world).project(cam)
      const onScreen = facing && ndc.z < 1 && Math.abs(ndc.x) <= 1.05 && Math.abs(ndc.y) <= 1.05
      if (!visible || !onScreen) {
        el.style.opacity = '0'
        return
      }
      const r = globe.canvas.getBoundingClientRect()
      el.style.opacity = '1'
      el.style.transform = `translate(${r.left + ((ndc.x + 1) / 2) * r.width}px, ${r.top + ((1 - ndc.y) / 2) * r.height}px)`
    },
    dispose() {
      el.remove()
    },
  }
}
