import { BufferGeometry, Float32BufferAttribute, Line, LineBasicMaterial, type Group } from 'three'
import type { PathSample } from '../contracts'

/** Preview line of a throw, drawn in Earth-fixed coordinates. */
export interface PathLine {
  set(samples: PathSample[] | null): void
  dispose(): void
}

export function createPathLine(root: Group): PathLine {
  const material = new LineBasicMaterial({ color: '#9fb6d3', transparent: true, opacity: 0.85 })
  let line: Line | null = null
  const clear = () => {
    if (!line) return
    line.geometry.dispose()
    line.removeFromParent()
    line = null
  }
  return {
    set(samples) {
      clear()
      if (!samples || samples.length < 2) return
      const pos = new Float32Array(samples.length * 3)
      samples.forEach((s, i) => pos.set(s.positionEcefM, i * 3))
      const geo = new BufferGeometry()
      geo.setAttribute('position', new Float32BufferAttribute(pos, 3))
      line = new Line(geo, material)
      line.frustumCulled = false
      root.add(line)
    },
    dispose() {
      clear()
      material.dispose()
    },
  }
}
