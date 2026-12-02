import { PerspectiveCamera, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { GlobeControls, setLookAt } from './controls'
import { DEG, ecefToGeodetic, enuBasis, geodeticToEcef } from './ellipsoid'
import { pickSurface, screenRay } from './picking'

const W = 1000
const H = 800

function rig(latDeg: number, pitchDeg: number, rangeM: number, heightAt: (lat: number, lon: number) => number = () => 0) {
  const handlers: Record<string, (e: unknown) => void> = {}
  const canvas = {
    style: {} as Record<string, string>,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: W, height: H }),
    addEventListener: (t: string, f: (e: unknown) => void) => (handlers[t] = f),
    removeEventListener: () => {},
    setPointerCapture: () => {},
    hasPointerCapture: () => false,
  } as unknown as HTMLCanvasElement
  const camera = new PerspectiveCamera(45, W / H, 1, 1e9)
  const g = geodeticToEcef(latDeg * DEG, 0, 0)
  setLookAt(camera, { target: new Vector3(g.x, g.y, g.z), heading: 0, pitch: pitchDeg * DEG, range: rangeM })
  camera.updateProjectionMatrix()
  const controls = new GlobeControls(camera, canvas, heightAt)
  const pick = (x: number, y: number) => {
    const { origin, dir } = screenRay(camera, canvas, x, y)
    return pickSurface(origin, dir, heightAt)!.point.clone()
  }
  const toScreen = (p: Vector3) => {
    const n = p.clone().project(camera)
    return { x: ((n.x + 1) / 2) * W, y: ((1 - n.y) / 2) * H }
  }
  /** Screen direction of local north at surface point p, in degrees. */
  const northOnScreen = (p: Vector3) => {
    const geo = ecefToGeodetic(p.x, p.y, p.z)
    const n = enuBasis(geo.lat, geo.lon).north
    const s0 = toScreen(p)
    const s1 = toScreen(p.clone().add(new Vector3(n.x, n.y, n.z).multiplyScalar(1000)))
    return (Math.atan2(s1.y - s0.y, s1.x - s0.x) * 180) / Math.PI
  }
  /** Camera roll against the horizon, in degrees. */
  const roll = () => {
    const c = camera.position
    const geo = ecefToGeodetic(c.x, c.y, c.z)
    const up = enuBasis(geo.lat, geo.lon).up
    const right = new Vector3(1, 0, 0).applyQuaternion(camera.quaternion)
    return Math.asin(right.dot(new Vector3(up.x, up.y, up.z))) / DEG
  }
  const wheel = (x: number, y: number, deltaY: number) => {
    handlers.wheel!({ deltaY, deltaMode: 0, clientX: x, clientY: y, preventDefault: () => {} })
    for (let i = 0; i < 300; i++) controls.update(1 / 60)
  }
  const drag = (x: number, y: number, dx: number, dy: number) => {
    const e = (cx: number, cy: number) => ({ pointerId: 1, button: 0, clientX: cx, clientY: cy })
    handlers.pointerdown!(e(x, y))
    handlers.pointermove!(e(x + dx, y + dy))
    handlers.pointerup!(e(x + dx, y + dy))
  }
  /** True when surface point p faces the camera (on or in front of the horizon). */
  const visible = (p: Vector3) => p.clone().normalize().dot(camera.position.clone().sub(p).normalize()) > -1e-4
  return { pick, toScreen, northOnScreen, roll, wheel, drag, visible }
}

const turn = (a: number, b: number) => Math.abs(((b - a + 540) % 360) - 180)

describe('wheel zoom', () => {
  for (const [name, lat, pitch, range] of [
    ['from space, looking down', 30, -90, 8e6],
    ['low and tilted', 30, -40, 400e3],
  ] as const) {
    // North at the cursor point turns 1 to 2 deg as the camera moves along the globe (meridians converge); a spin is tens of deg.
    it(`keeps the point under the cursor fixed and does not turn the view (${name})`, () => {
      const r = rig(lat, pitch, range)
      const cursor = { x: 820, y: 220 }
      const a = r.pick(cursor.x, cursor.y)
      const north = r.northOnScreen(a)
      r.wheel(cursor.x, cursor.y, -400)
      const sa = r.toScreen(a)
      expect(Math.hypot(sa.x - cursor.x, sa.y - cursor.y)).toBeLessThan(2)
      expect(turn(north, r.northOnScreen(a))).toBeLessThan(3)
      expect(Math.abs(r.roll())).toBeLessThan(0.01)
      r.wheel(cursor.x, cursor.y, 400)
      const back = r.toScreen(a)
      expect(Math.hypot(back.x - cursor.x, back.y - cursor.y)).toBeLessThan(2)
      expect(turn(north, r.northOnScreen(a))).toBeLessThan(3)
    })
  }
})

describe('drag', () => {
  it('keeps the heading when the camera looks straight down', () => {
    const r = rig(30, -90, 8e6)
    const c = r.pick(W / 2, H / 2)
    const north = r.northOnScreen(c)
    r.drag(W / 2, H / 2, 6, 4)
    expect(turn(north, r.northOnScreen(c))).toBeLessThan(1)
    expect(Math.abs(r.roll())).toBeLessThan(0.01)
  })
  // A ray above the horizon points away from the globe; the grabbed point must ride the horizon, not jump to the nadir.
  it('keeps the grabbed point on the horizon when the cursor leaves the globe upwards', () => {
    const r = rig(30, -10, 300e3)
    const a = r.pick(700, 378)
    r.drag(700, 378, 0, -360)
    const s = r.toScreen(a)
    expect(r.visible(a)).toBe(true)
    expect(Math.abs(s.x - 700)).toBeLessThan(40)
    expect(s.y).toBeGreaterThan(0)
    expect(s.y).toBeLessThan(H)
  })
  // Camera closer to the centre than the grabbed point (a peak above the camera): the ray starts inside the
  // sphere through the point and hits it on the far root. A deep basin floor keeps the camera above ground.
  it('follows the cursor when the grabbed point is higher than the camera', () => {
    const r = rig(30, 10, 20e3, () => -10e3)
    const a = r.pick(500, 300)
    r.drag(500, 300, 60, 40)
    const s = r.toScreen(a)
    expect(Math.hypot(s.x - 560, s.y - 340)).toBeLessThan(2)
  })
})
