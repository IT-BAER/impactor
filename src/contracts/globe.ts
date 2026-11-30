import type { Group, Matrix4, PerspectiveCamera, Texture, Vector3, WebGLRenderer } from 'three'
import type { GeoPoint, QualityPreset } from './common'

/** Permanent mark of an impact on the terrain. */
export interface ImpactScar {
  point: GeoPoint
  craterDiameterM: number
  craterDepthM: number
  rimHeightM: number
  /** Radius of visibly burned or flattened ground; 0 for none. */
  scorchRadiusM: number
  /** Radius of the continuous ejecta blanket; 0 for none. */
  ejectaRadiusM: number
}

/**
 * Light and heat of the running impact on the terrain. Radiance units are the globe's: sunlight of
 * 1361 W/m^2 on a surface is 1.75. The globe draws the values and computes none of them.
 */
export interface ImpactGlow {
  /** Ground zero, world. */
  center: Vector3
  /** One point light: position (world), source radius, and irradiance times distance squared in linear RGB. */
  light: { position: Vector3; radiusM: number; intensity: [number, number, number] }
  /**
   * Ground fires on land between the two radii: flame strength and burned share 0..1, radiance of burning ground,
   * and the vertical optical depth of their smoke.
   */
  fire: { innerRadiusM: number; radiusM: number; strength: number; charred: number; radiance: [number, number, number]; smokeTau: number }
  /** Dust veil on the curved Earth out to radiusM from ground zero (great circle): vertical optical depth, radiance while hot. */
  veil: { radiusM: number; tau: number; radiance: [number, number, number] }
  /**
   * Rock-vapour layer of a giant impact out to frontM from ground zero (great circle; 0 = none): its effective
   * temperature (K), its opacity 0..1 (equal to its emissivity) and the radiance it emits.
   */
  vapor: { frontM: number; temperatureK: number; opacity: number; radiance: [number, number, number] }
  /** Melt lake on the crater floor (radiusM 0 = none): emitted radiance of the crust plates and of the cracks. */
  melt: { radiusM: number; plate: [number, number, number]; crack: [number, number, number] }
  /** Intact impactor as a sphere for its shadow: centre (world) and radius (0 = none). */
  body: { position: Vector3; radiusM: number }
}

export interface GlobeApi {
  readonly renderer: WebGLRenderer
  readonly camera: PerspectiveCamera
  /**
   * Effects add their objects here (world = ECEF metres). Objects in this group are drawn
   * with correct depth against the terrain and pass through the atmosphere compositing.
   */
  readonly effectsRoot: Group
  readonly canvas: HTMLCanvasElement

  setDate(epochMs: number): void
  setQuality(preset: QualityPreset): void
  /** Geodetic point under a screen position, or null when it misses the Earth. */
  pickGeo(clientX: number, clientY: number): GeoPoint | null
  geoToWorld(point: GeoPoint, heightM: number, target?: Vector3): Vector3
  /** ENU frame at the surface point: columns east, north, up; translation = surface point. */
  enuFrame(point: GeoPoint, target?: Matrix4): Matrix4
  /** Sun direction in world space, unit vector. */
  sunDirection(target?: Vector3): Vector3
  /**
   * Camera move; resolves when the move ends or another move starts. The view sets the end heading
   * (degrees clockwise from north), pitch (degrees, negative looks down) and a look-at point above the terrain.
   */
  flyTo(point: GeoPoint, rangeM: number, durationS: number, view?: { headingDeg?: number; pitchDeg?: number; targetHeightM?: number }): Promise<void>
  /** Free camera on or off; off = a director (the caller) controls the camera. */
  setUserControl(enabled: boolean): void
  /** Called once per frame before rendering with the real elapsed seconds. */
  onFrame(callback: (dtS: number) => void): () => void
  addScar(scar: ImpactScar): string
  clearScars(): void
  /** Impact light, ground fires and melt lake on the terrain; the values are copied, null removes them. */
  setImpactGlow(glow: ImpactGlow | null): void
  /** Renders one frame and returns it as a PNG; the caller hides its own DOM overlays. */
  captureFrame(): Promise<Blob>
  /** Tsunami drawn on the ocean surface from the wave solver textures; null removes it. */
  setOceanOverlay(overlay: OceanOverlay | null): void
  /** Max flood depth on land, one entry per coast box (at most MAX_FLOOD_OVERLAYS); an empty list removes it. */
  setFloodOverlays(overlays: readonly FloodOverlay[]): void
  dispose(): void
}

/** Flooded land of one coast box; packed into an atlas once per call, so per-frame cost is a few bound checks. */
export interface FloodOverlay {
  /** Max water depth (m) per cell, 0 = dry; at most 256 x 256 cells, must not cross the antimeridian. */
  depth: { width: number; height: number; westDeg: number; southDeg: number; eastDeg: number; northDeg: number; data: Float32Array }
}

/** Called every frame with the solver's current texture; must be cheap. */
export interface OceanOverlay {
  /** Float texture, eta in metres in the r channel; solver grid layout (row 0 = north), NearestFilter. */
  etaTexture: Texture
  /** Float texture, running maximum of eta in metres in the g channel; may be the same texture. */
  maxEtaTexture: Texture
  bounds: { westDeg: number; southDeg: number; eastDeg: number; northDeg: number }
  /** 'eta' shows the moving wave, 'max' the maximum height reached so far. */
  mode: 'eta' | 'max'
}
