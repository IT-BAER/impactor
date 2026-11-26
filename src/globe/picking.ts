import { Vector3, type PerspectiveCamera } from 'three'
import { ecefToGeodetic, rayEllipsoid, type Geodetic } from './ellipsoid'

/** World-space ray through a canvas position (client coordinates). */
export function screenRay(
  camera: PerspectiveCamera,
  canvas: HTMLCanvasElement,
  clientX: number,
  clientY: number,
  origin = new Vector3(),
  dir = new Vector3(),
): { origin: Vector3; dir: Vector3 } {
  const rect = canvas.getBoundingClientRect()
  const nx = ((clientX - rect.left) / rect.width) * 2 - 1
  const ny = -(((clientY - rect.top) / rect.height) * 2 - 1)
  camera.updateMatrixWorld()
  origin.setFromMatrixPosition(camera.matrixWorld)
  dir.set(nx, ny, 0.5).unproject(camera).sub(origin).normalize()
  return { origin, dir }
}

/**
 * Ray against the ellipsoid, then refined against terrain heights: each step intersects the
 * ellipsoid inflated by the height found at the previous hit.
 */
export function pickSurface(
  origin: Vector3,
  dir: Vector3,
  heightAt: (lat: number, lon: number) => number,
  iterations = 5,
): { point: Vector3; geo: Geodetic } | null {
  let t = rayEllipsoid(origin, dir, 0)
  if (t < 0) return null
  const point = origin.clone().addScaledVector(dir, t)
  const geo = ecefToGeodetic(point.x, point.y, point.z)
  for (let i = 0; i < iterations; i++) {
    const h = heightAt(geo.lat, geo.lon)
    const tn = rayEllipsoid(origin, dir, h)
    if (tn < 0) break
    const moved = Math.abs(tn - t)
    t = tn
    point.copy(origin).addScaledVector(dir, t)
    ecefToGeodetic(point.x, point.y, point.z, geo)
    if (moved < 0.05) break
  }
  geo.height = heightAt(geo.lat, geo.lon)
  return { point, geo }
}
