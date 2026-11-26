import type { QualityPreset } from '../contracts'

const ORDER: QualityPreset[] = ['low', 'medium', 'high', 'ultra']
const STORAGE_KEY = 'impactor.quality.v1'

/** Starting preset from the GPU name: discrete desktop-class GPUs start on High, all others on Medium. */
export function initialQuality(gpuName: string | null, stored: string | null): QualityPreset {
  if (stored && (ORDER as string[]).includes(stored)) return stored as QualityPreset
  if (!gpuName) return 'medium'
  const n = gpuName.toLowerCase()
  if (/swiftshader|llvmpipe|software|basic render/.test(n)) return 'low'
  if (/rtx|radeon rx|radeon pro|quadro|geforce gtx 1[06-9]|geforce gtx [2-9]0|arc\(tm\) a[57]|arc a[57]/.test(n)) return 'high'
  return 'medium'
}

/**
 * Steps the preset down once when the frame rate stays low after start-up.
 * Watches the first `windowS` seconds after a warm-up; a stored user choice disables it.
 */
export class QualityGovernor {
  private elapsed = 0
  private frames = 0
  private sampled = 0
  private done = false

  constructor(
    private readonly warmupS = 4,
    private readonly windowS = 6,
    private readonly minFps = 45,
  ) {}

  /** Returns the lower preset when it should step down, else null. */
  tick(dtS: number, current: QualityPreset): QualityPreset | null {
    if (this.done) return null
    this.elapsed += dtS
    if (this.elapsed < this.warmupS) return null
    this.frames++
    this.sampled += dtS
    if (this.sampled < this.windowS) return null
    this.done = true
    const fps = this.frames / this.sampled
    const i = ORDER.indexOf(current)
    return fps < this.minFps && i > 0 ? ORDER[i - 1]! : null
  }

  stop(): void {
    this.done = true
  }
}

export function readStoredQuality(storage: Pick<Storage, 'getItem'>): string | null {
  try {
    return storage.getItem(STORAGE_KEY)
  } catch {
    return null
  }
}

export function storeQuality(storage: Pick<Storage, 'setItem'>, q: QualityPreset): void {
  try {
    storage.setItem(STORAGE_KEY, q)
  } catch {
    // Storage disabled: the choice lasts for this page only.
  }
}

export function gpuName(): string | null {
  const gl = document.createElement('canvas').getContext('webgl2')
  if (!gl) return null
  const ext = gl.getExtension('WEBGL_debug_renderer_info')
  const name = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)
  gl.getExtension('WEBGL_lose_context')?.loseContext()
  return typeof name === 'string' ? name : null
}
