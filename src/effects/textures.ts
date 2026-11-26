import { NoColorSpace, RepeatWrapping, type Texture, TextureLoader } from 'three'

/** Shared uniforms of an optional effect texture: `on` turns 1 once it has loaded; shaders fall back to noise until then. */
export interface FxTextureUniforms {
  tex: { value: Texture | null }
  on: { value: number }
}

const cache = new Map<string, FxTextureUniforms>()

/**
 * Loads public/fx/<file> once per page (linear data, alpha = density) and shares it between all visuals.
 * Outside a browser, or when the file is missing, it stays unloaded and the procedural fallback is used.
 */
export function fxTexture(file: string, repeatS: boolean): FxTextureUniforms {
  const hit = cache.get(file)
  if (hit) return hit
  const u: FxTextureUniforms = { tex: { value: null }, on: { value: 0 } }
  cache.set(file, u)
  if (typeof document === 'undefined') return u
  new TextureLoader().load(
    `${import.meta.env.BASE_URL}fx/${file}`,
    (t) => {
      t.colorSpace = NoColorSpace
      if (repeatS) t.wrapS = RepeatWrapping
      t.anisotropy = 4
      t.needsUpdate = true
      u.tex.value = t
      u.on.value = 1
    },
    undefined,
    () => console.warn(`effects: ${file} not loaded, using procedural noise`),
  )
  return u
}
