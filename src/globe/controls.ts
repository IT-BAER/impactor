import { MathUtils, Matrix4, Quaternion, Vector3, type PerspectiveCamera } from 'three'
import { DEG, ecefToGeodetic, enuBasis, geodeticToEcef } from './ellipsoid'
import { pickSurface, screenRay } from './picking'

export const MIN_ALTITUDE_ABOVE_TERRAIN = 1500
export const MAX_ALTITUDE = 25_000_000

/** Optional end view of a flight; defaults: north-up, pitch from range, target on the terrain. */
export interface FlyView {
  headingDeg?: number
  pitchDeg?: number
  targetHeightM?: number
}

const v1 = new Vector3()
const v2 = new Vector3()
const v3 = new Vector3()
const q1 = new Quaternion()
const m1 = new Matrix4()

interface LookAt {
  target: Vector3
  heading: number
  pitch: number
  range: number
}

interface Flight {
  start: LookAt
  end: LookAt
  peak: number
  duration: number
  t: number
  resolve: () => void
}

function vec(x: { x: number; y: number; z: number }): Vector3 {
  return new Vector3(x.x, x.y, x.z)
}

/** Places the camera `range` metres from target looking along heading/pitch (pitch < 0 looks down). */
export function setLookAt(camera: PerspectiveCamera, la: LookAt): void {
  const g = ecefToGeodetic(la.target.x, la.target.y, la.target.z)
  const { east, north, up } = enuBasis(g.lat, g.lon)
  const e = vec(east)
  const n = vec(north)
  const u = vec(up)
  const ch = Math.cos(la.heading)
  const sh = Math.sin(la.heading)
  const cp = Math.cos(la.pitch)
  const sp = Math.sin(la.pitch)
  const f = new Vector3().addScaledVector(e, sh * cp).addScaledVector(n, ch * cp).addScaledVector(u, sp)
  camera.position.copy(la.target).addScaledVector(f, -la.range)
  const x = new Vector3().addScaledVector(e, ch).addScaledVector(n, -sh)
  const z = f.clone().negate()
  const y = new Vector3().crossVectors(z, x)
  camera.quaternion.setFromRotationMatrix(m1.makeBasis(x, y, z))
  camera.updateMatrixWorld()
}

/** Google-Earth-like controls: grab-rotate, zoom to cursor, tilt/heading, inertia, flights. */
export class GlobeControls {
  enabled = true
  private dragging: 'rotate' | 'tilt' | null = null
  private pointers = new Map<number, { x: number; y: number }>()
  private grabRadius = 0
  private grabDir = new Vector3()
  private hasGrab = false
  private last = { x: 0, y: 0, t: 0 }
  private spinAxis = new Vector3()
  private spinRate = 0
  private zoomPending = 0
  private zoomTarget: Vector3 | null = null
  private zoomCursor = { x: 0, y: 0 }
  private pinchDist = 0
  private flight: Flight | null = null

  constructor(
    private readonly camera: PerspectiveCamera,
    private readonly canvas: HTMLCanvasElement,
    private readonly heightAt: (lat: number, lon: number) => number,
  ) {
    canvas.style.touchAction = 'none'
    canvas.addEventListener('pointerdown', this.onPointerDown)
    canvas.addEventListener('pointermove', this.onPointerMove)
    canvas.addEventListener('pointerup', this.onPointerUp)
    canvas.addEventListener('pointercancel', this.onPointerUp)
    canvas.addEventListener('wheel', this.onWheel, { passive: false })
    canvas.addEventListener('contextmenu', this.onContextMenu)
  }

  dispose(): void {
    const c = this.canvas
    c.removeEventListener('pointerdown', this.onPointerDown)
    c.removeEventListener('pointermove', this.onPointerMove)
    c.removeEventListener('pointerup', this.onPointerUp)
    c.removeEventListener('pointercancel', this.onPointerUp)
    c.removeEventListener('wheel', this.onWheel)
    c.removeEventListener('contextmenu', this.onContextMenu)
    this.flight?.resolve()
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled
    if (!enabled) {
      this.dragging = null
      this.pointers.clear()
      this.spinRate = 0
      this.zoomPending = 0
    }
  }

  private pick(clientX: number, clientY: number): Vector3 | null {
    const { origin, dir } = screenRay(this.camera, this.canvas, clientX, clientY, v1, v2)
    return pickSurface(origin, dir, this.heightAt)?.point ?? null
  }

  private centerPick(): Vector3 | null {
    const r = this.canvas.getBoundingClientRect()
    return this.pick(r.left + r.width / 2, r.top + r.height / 2)
  }

  private interrupt(): void {
    if (this.flight) {
      this.flight.resolve()
      this.flight = null
    }
  }

  private onContextMenu = (e: Event): void => {
    e.preventDefault()
  }

  private onPointerDown = (e: PointerEvent): void => {
    if (!this.enabled) return
    this.interrupt()
    this.canvas.setPointerCapture(e.pointerId)
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
    this.spinRate = 0
    if (this.pointers.size === 2) {
      const [a, b] = [...this.pointers.values()]
      this.pinchDist = Math.hypot(a!.x - b!.x, a!.y - b!.y)
      this.dragging = null
      return
    }
    this.last = { x: e.clientX, y: e.clientY, t: performance.now() }
    if (e.button === 2 || e.ctrlKey || e.shiftKey) {
      this.dragging = 'tilt'
      return
    }
    this.dragging = 'rotate'
    const p = this.pick(e.clientX, e.clientY)
    this.hasGrab = p != null
    if (p) {
      this.grabRadius = p.length()
      this.grabDir.copy(p).normalize()
    }
  }

  private onPointerUp = (e: PointerEvent): void => {
    this.pointers.delete(e.pointerId)
    if (this.canvas.hasPointerCapture(e.pointerId)) this.canvas.releasePointerCapture(e.pointerId)
    if (this.pointers.size === 0) {
      if (performance.now() - this.last.t > 80) this.spinRate = 0
      this.dragging = null
    }
  }

  private onPointerMove = (e: PointerEvent): void => {
    if (!this.enabled || !this.pointers.has(e.pointerId)) return
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (this.pointers.size === 2) {
      const [a, b] = [...this.pointers.values()]
      const d = Math.hypot(a!.x - b!.x, a!.y - b!.y)
      if (this.pinchDist > 0 && d > 0) {
        this.queueZoom(Math.log(this.pinchDist / d), (a!.x + b!.x) / 2, (a!.y + b!.y) / 2)
      }
      this.pinchDist = d
      return
    }
    const now = performance.now()
    const dx = e.clientX - this.last.x
    const dy = e.clientY - this.last.y
    const dt = Math.max(1, now - this.last.t) / 1000
    this.last = { x: e.clientX, y: e.clientY, t: now }
    if (this.dragging === 'rotate') this.dragRotate(e.clientX, e.clientY, dx, dy, dt)
    else if (this.dragging === 'tilt') this.dragTilt(dx, dy)
  }

  private dragRotate(cx: number, cy: number, dx: number, dy: number, dt: number): void {
    const cam = this.camera
    let q: Quaternion | null = null
    if (this.hasGrab) {
      q = this.grabRotation(cx, cy, this.grabRadius, this.grabDir)
    } else {
      // Off-globe drag: rotate by screen motion scaled to altitude.
      const alt = Math.max(1, ecefToGeodetic(cam.position.x, cam.position.y, cam.position.z).height)
      const k = Math.min(0.004, (alt / 6.4e6) * 0.0025)
      const right = v1.set(1, 0, 0).applyQuaternion(cam.quaternion)
      const upv = v2.set(0, 1, 0).applyQuaternion(cam.quaternion)
      const axis = v3.copy(upv).multiplyScalar(-dx).addScaledVector(right, -dy)
      const len = axis.length()
      if (len === 0) return
      q = q1.setFromAxisAngle(axis.divideScalar(len), len * k)
    }
    this.applyRotation(q)
    const angle = 2 * Math.acos(Math.min(1, Math.abs(q.w)))
    if (angle > 1e-9) {
      this.spinAxis.set(q.x, q.y, q.z).normalize().multiplyScalar(Math.sign(q.w) || 1)
      this.spinRate = MathUtils.lerp(this.spinRate, angle / dt, 0.6)
    }
  }

  /** Globe rotation that brings the point at `grabDir` (radius `radius`) under the screen position. */
  private grabRotation(cx: number, cy: number, radius: number, grabDir: Vector3): Quaternion {
    const { origin, dir } = screenRay(this.camera, this.canvas, cx, cy, v1, v2)
    // Intersect the ray with the sphere through the grab point. On a miss take the horizon point in the plane
    // of the ray and the centre: it equals the hit at grazing, so the grab point rides the horizon.
    const b = origin.dot(dir)
    const c = origin.lengthSq() - radius * radius
    const disc = b * b - c
    // From inside the sphere (the point is higher than the camera) the ray always leaves it on the far root.
    const t = c < 0 ? -b + Math.sqrt(disc) : -b - Math.sqrt(disc)
    if (disc >= 0 && t > 0) return q1.setFromUnitVectors(v3.copy(origin).addScaledVector(dir, t).normalize(), grabDir)
    const d = origin.length()
    const down = v3.copy(origin).divideScalar(-d)
    const side = dir.addScaledVector(down, -dir.dot(down))
    if (side.lengthSq() < 1e-12 || d <= radius) return q1.identity()
    side.normalize()
    const sinB = radius / d
    const tangent = down.multiplyScalar(Math.sqrt(1 - sinB * sinB)).addScaledVector(side, sinB)
    const p = origin.addScaledVector(tangent, Math.sqrt(c)).normalize()
    return q1.setFromUnitVectors(p, grabDir)
  }

  private applyRotation(q: Quaternion): void {
    const cam = this.camera
    cam.position.applyQuaternion(q)
    cam.quaternion.premultiply(q)
    this.levelHorizon()
    this.clampAltitude()
  }

  private dragTilt(dx: number, dy: number): void {
    const cam = this.camera
    const pivot = this.centerPick() ?? new Vector3()
    const up = pivot.lengthSq() > 0 ? pivot.clone().normalize() : cam.position.clone().normalize()
    // Heading: rotate around the pivot's up axis.
    q1.setFromAxisAngle(up, -dx * 0.005)
    this.rotateAround(pivot, q1)
    // Tilt: rotate around the camera's right axis through the pivot, keeping 5..90 deg elevation.
    const right = new Vector3(1, 0, 0).applyQuaternion(cam.quaternion)
    const q = new Quaternion().setFromAxisAngle(right, -dy * 0.005)
    const toCam = cam.position.clone().sub(pivot).applyQuaternion(q).normalize()
    const elevation = Math.asin(MathUtils.clamp(toCam.dot(up), -1, 1))
    if (elevation > 5 * DEG && elevation <= 90 * DEG) this.rotateAround(pivot, q)
    this.levelHorizon()
    this.clampAltitude()
  }

  private rotateAround(pivot: Vector3, q: Quaternion): void {
    const cam = this.camera
    cam.position.sub(pivot).applyQuaternion(q).add(pivot)
    cam.quaternion.premultiply(q)
  }

  private onWheel = (e: WheelEvent): void => {
    if (!this.enabled) return
    e.preventDefault()
    this.interrupt()
    const scale = e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? 800 : 1
    this.queueZoom(MathUtils.clamp(e.deltaY * scale, -600, 600) * 0.0012, e.clientX, e.clientY)
  }

  private queueZoom(logFactor: number, cx: number, cy: number): void {
    this.zoomTarget = this.pick(cx, cy)
    this.zoomCursor = { x: cx, y: cy }
    this.zoomPending += logFactor
  }

  /** Removes camera roll with the smallest turn: the right vector loses its vertical part, forward follows. */
  private levelHorizon(): void {
    const cam = this.camera
    // Up is the ellipsoid normal, as in setLookAt. Right is not built as forward x up: that has no
    // stable direction when the camera looks straight down, and spun the view there.
    const g = ecefToGeodetic(cam.position.x, cam.position.y, cam.position.z)
    const up = v1.copy(enuBasis(g.lat, g.lon).up)
    const right = v3.set(1, 0, 0).applyQuaternion(cam.quaternion)
    right.addScaledVector(up, -right.dot(up)).normalize()
    const f = v2.set(0, 0, -1).applyQuaternion(cam.quaternion)
    f.addScaledVector(right, -f.dot(right)).normalize()
    const camUp = new Vector3().crossVectors(right, f)
    const z = f.clone().negate()
    cam.quaternion.setFromRotationMatrix(m1.makeBasis(right, camUp, z))
  }

  private clampAltitude(): void {
    const cam = this.camera
    const g = ecefToGeodetic(cam.position.x, cam.position.y, cam.position.z)
    const minH = this.heightAt(g.lat, g.lon) + MIN_ALTITUDE_ABOVE_TERRAIN
    const h = MathUtils.clamp(g.height, minH, MAX_ALTITUDE)
    if (h !== g.height) {
      const p = geodeticToEcef(g.lat, g.lon, h)
      cam.position.set(p.x, p.y, p.z)
    }
    cam.updateMatrixWorld()
  }

  update(dt: number): void {
    if (this.flight) {
      this.updateFlight(dt)
      return
    }
    if (!this.enabled) return
    if (this.dragging == null && this.spinRate > 1e-5) {
      this.applyRotation(q1.setFromAxisAngle(this.spinAxis, this.spinRate * dt))
      this.spinRate *= Math.exp(-dt * 3.5)
    }
    if (Math.abs(this.zoomPending) > 1e-4) {
      const step = this.zoomPending * (1 - Math.exp(-dt * 14))
      this.zoomPending -= step
      this.applyZoom(step)
    }
    this.clampAltitude()
  }

  private applyZoom(logFactor: number): void {
    const cam = this.camera
    const factor = Math.exp(logFactor)
    const g = ecefToGeodetic(cam.position.x, cam.position.y, cam.position.z)
    const ground = this.heightAt(g.lat, g.lon)
    const minH = ground + MIN_ALTITUDE_ABOVE_TERRAIN
    if ((factor < 1 && g.height <= minH + 1) || (factor > 1 && g.height >= MAX_ALTITUDE - 1)) {
      this.zoomPending = 0
      return
    }
    // Move along the vertical, then turn the globe so the point under the cursor stays there. A sideways
    // move tilts the local vertical, and levelling that near a straight-down view spins the image.
    const h = MathUtils.clamp(ground + (g.height - ground) * factor, minH, MAX_ALTITUDE)
    const p = geodeticToEcef(g.lat, g.lon, h)
    cam.position.set(p.x, p.y, p.z)
    cam.updateMatrixWorld()
    const target = this.zoomTarget
    if (target) {
      const q = this.grabRotation(this.zoomCursor.x, this.zoomCursor.y, target.length(), target.clone().normalize())
      this.applyRotation(q)
    }
  }

  private currentLookAt(): LookAt {
    const cam = this.camera
    const pivot = this.centerPick()
    let target: Vector3
    if (pivot) target = pivot
    else {
      const g = ecefToGeodetic(cam.position.x, cam.position.y, cam.position.z)
      target = vec(geodeticToEcef(g.lat, g.lon, 0))
    }
    const g = ecefToGeodetic(target.x, target.y, target.z)
    const { east, north, up } = enuBasis(g.lat, g.lon)
    const f = target.clone().sub(cam.position)
    const range = f.length()
    f.divideScalar(range)
    const fe = f.dot(vec(east))
    const fn = f.dot(vec(north))
    const fu = f.dot(vec(up))
    const pitch = Math.asin(MathUtils.clamp(fu, -1, 1))
    const heading = Math.abs(fu) > 0.9999 ? this.headingFromUp(east, north) : Math.atan2(fe, fn)
    return { target, heading, pitch, range }
  }

  private headingFromUp(east: { x: number; y: number; z: number }, north: { x: number; y: number; z: number }): number {
    const right = new Vector3(1, 0, 0).applyQuaternion(this.camera.quaternion)
    return Math.atan2(-right.dot(vec(north)), right.dot(vec(east)))
  }

  flyTo(latDeg: number, lonDeg: number, rangeM: number, durationS: number, view: FlyView = {}): Promise<void> {
    this.interrupt()
    this.spinRate = 0
    this.zoomPending = 0
    const lat = latDeg * DEG
    const lon = lonDeg * DEG
    const target = vec(geodeticToEcef(lat, lon, this.heightAt(lat, lon) + (view.targetHeightM ?? 0)))
    const range = MathUtils.clamp(rangeM, MIN_ALTITUDE_ABOVE_TERRAIN * 1.2, MAX_ALTITUDE)
    const pitch = view.pitchDeg !== undefined ? view.pitchDeg * DEG : -(50 + 40 * MathUtils.smoothstep(range, 2e4, 4e5)) * DEG
    const start = this.currentLookAt()
    const end: LookAt = { target, heading: (view.headingDeg ?? 0) * DEG, pitch, range }
    if (durationS <= 0) {
      setLookAt(this.camera, end)
      this.clampAltitude()
      return Promise.resolve()
    }
    const arc = start.target.clone().normalize().angleTo(target.clone().normalize()) * 6.371e6
    const peak = Math.max(start.range, range, Math.min(arc * 0.9, 1.6e7))
    return new Promise((resolve) => {
      this.flight = { start, end, peak, duration: durationS, t: 0, resolve }
    })
  }

  private updateFlight(dt: number): void {
    const f = this.flight!
    f.t = Math.min(1, f.t + dt / f.duration)
    const t = f.t
    const e = t * t * t * (t * (t * 6 - 15) + 10)
    const a = f.start.target
    const b = f.end.target
    const ra = a.length()
    const rb = b.length()
    const dir = a.clone().normalize()
    const qa = new Quaternion().setFromUnitVectors(dir, b.clone().normalize())
    const qt = new Quaternion().slerp(qa, e)
    const target = dir.applyQuaternion(qt).multiplyScalar(MathUtils.lerp(ra, rb, e))
    // Range: quadratic Bezier in log space through a peak proportional to the arc length.
    const l0 = Math.log(f.start.range)
    const l1 = Math.log(f.end.range)
    const lp = Math.log(f.peak)
    const logR = (1 - e) * (1 - e) * l0 + 2 * e * (1 - e) * lp + e * e * l1
    let dh = f.end.heading - f.start.heading
    dh = Math.atan2(Math.sin(dh), Math.cos(dh))
    setLookAt(this.camera, {
      target,
      heading: f.start.heading + dh * e,
      pitch: MathUtils.lerp(f.start.pitch, f.end.pitch, e),
      range: Math.exp(logR),
    })
    this.clampAltitude()
    if (t >= 1) {
      this.flight = null
      f.resolve()
    }
  }
}
