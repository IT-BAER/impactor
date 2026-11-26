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
