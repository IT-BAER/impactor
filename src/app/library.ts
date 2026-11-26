import { DirectionalLight, Group, HemisphereLight, PerspectiveCamera, Scene, WebGLRenderer } from 'three'
import type { Preset } from '../ui/panels/parameters'
import { h } from '../ui/dom'
import { sig3 } from '../ui/format'
import data from './data/objects.json'
import { loadObjectModel, modelEntry, proceduralObjectModel } from './objectModel'
import './library.css'

export interface LibraryObject {
  id: string
  name: string
  category: string
  description: string
  massKg: number
  densityKgM3: number
  diameterM: number
  dimensionsM: number[]
  material: string
  strengthPa: number
  verified: boolean
  sources: { citation: string; url?: string; supports: string }[]
}

export const libraryObjects: LibraryObject[] = (data as { objects: LibraryObject[] }).objects

const CATEGORY_LABEL: Record<string, string> = {
  asteroid: 'Asteroids and meteoroids',
  comet: 'Comets',
  natural: 'Natural',
  planetary: 'Planetary bodies',
  artificial: 'Human-made',
}

/** Library objects as parameter presets: only the body changes, the entry stays as the player set it. */
export const libraryPresets: Preset[] = libraryObjects.map((o) => ({
  id: o.id,
  name: o.name,
  category: CATEGORY_LABEL[o.category] ?? o.category,
  scenarioPatch: { impactor: { diameterM: o.diameterM, densityKgM3: o.densityKgM3, strengthPa: o.strengthPa, objectId: o.id } },
}))

/** True when the values still describe the library object (sliders untouched since it was picked). */
export function matchesObject(o: LibraryObject, diameterM: number, densityKgM3: number): boolean {
  return Math.abs(diameterM / o.diameterM - 1) < 1e-6 && Math.abs(densityKgM3 / o.densityKgM3 - 1) < 1e-6
}

function formatMass(kg: number): string {
  if (kg < 1e3) return `${sig3(kg)} kg`
  if (kg < 1e9) return `${sig3(kg / 1e3)} t`
  return `${kg.toExponential(2).replace('e+', ' × 10^')} kg`
}

function formatSize(dims: number[]): string {
  return dims.map((d) => (d >= 1000 ? `${sig3(d / 1000)} km` : `${sig3(d)} m`)).join(' × ')
}

const PREVIEW_W = 288
const PREVIEW_H = 160

/** Slowly rotating 3D preview; its WebGL context lives only between show() and hide(), and it renders only while visible. */
function createObjectPreview(): { element: HTMLElement; show(o: LibraryObject): void; hide(): void } {
  const element = h('div', { class: 'app-object-preview' })
  let stop: (() => void) | null = null
  const hide = () => {
    stop?.()
    stop = null
    element.replaceChildren()
  }
  return {
    element,
    hide,
    show(o) {
      hide()
      let live = true
      const canvas = h('canvas', { width: PREVIEW_W, height: PREVIEW_H, 'aria-label': `3D preview of ${o.name}`, role: 'img' })
      element.replaceChildren(canvas)
      let renderer: WebGLRenderer
      try {
        renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true })
      } catch {
        element.replaceChildren()
        return
      }
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
      renderer.setSize(PREVIEW_W, PREVIEW_H, false)
      renderer.setClearColor(0x000000, 0)
      const scene = new Scene()
      const camera = new PerspectiveCamera(35, PREVIEW_W / PREVIEW_H, 0.1, 20)
      camera.position.set(0, 0, 3.6)
      const key = new DirectionalLight(0xffffff, 2.6)
      key.position.set(2, 2.5, 3)
      scene.add(key, new HemisphereLight(0xaec4e0, 0x1a1e26, 0.9))
      const spin = new Group()
      spin.rotation.x = 0.25
      scene.add(spin)
      let ready = false
      void loadObjectModel(o.id).then((m) => {
        if (!live) return
        spin.add(m ?? proceduralObjectModel(o))
        ready = true
        schedule()
      })
      let raf = 0
      let onScreen = true
      let last = 0
      const frame = (t: number) => {
        raf = 0
        if (!live || !onScreen || document.hidden) return
        if (last) spin.rotation.y += (t - last) * 0.0004
        last = t
        renderer.render(scene, camera)
        schedule()
      }
      function schedule() {
        if (!raf && live && ready && onScreen && !document.hidden) raf = requestAnimationFrame(frame)
      }
      const observer = new IntersectionObserver((e) => {
        onScreen = e.some((x) => x.isIntersecting)
        last = 0
        schedule()
      })
      observer.observe(canvas)
      const onVisibility = () => {
        last = 0
        schedule()
      }
      document.addEventListener('visibilitychange', onVisibility)
      stop = () => {
        live = false
        cancelAnimationFrame(raf)
        observer.disconnect()
        document.removeEventListener('visibilitychange', onVisibility)
        renderer.dispose()
        renderer.forceContextLoss()
      }
    },
  }
}

/** Card with mass, size, density, material and sources of the picked object. */
export function createObjectCard(container: HTMLElement): { show(o: LibraryObject | null): void } {
  const root = h('section', { class: 'ui-panel ui-fade app-object', 'aria-label': 'Selected object', hidden: true })
  container.append(root)
  const preview = createObjectPreview()
  return {
    show(o) {
      root.hidden = !o
      if (!o) {
        preview.hide()
        return root.replaceChildren()
      }
      const credit = modelEntry(o.id)
      const rows: [string, string][] = [
        ['Mass', formatMass(o.massKg)],
        ['Size', formatSize(o.dimensionsM)],
        ['Density', `${sig3(o.densityKgM3)} kg/m³`],
        ['Material', o.material],
        ['Strength', `${sig3(o.strengthPa / 1e6)} MPa`],
      ]
      root.replaceChildren(
        h('h2', { text: o.name }),
        preview.element,
        credit ? h('p', { class: 'ui-muted app-object-credit' }, 'Model: ', h('a', { href: credit.sourceUrl, target: '_blank', rel: 'noopener', text: credit.credit }), `, ${credit.licence}`) : '',
        h('p', { class: 'ui-muted app-object-desc', text: o.description }),
        h('dl', { class: 'app-object-facts' }, ...rows.flatMap(([k, v]) => [h('dt', { text: k }), h('dd', { text: v })])),
        o.verified ? '' : h('p', { class: 'app-object-note', text: 'Some values are engineering estimates; see the sources.' }),
        h('details', {},
          h('summary', { text: 'Sources' }),
          h('ul', { class: 'app-challenge-sources' }, ...o.sources.map((s) => h('li', {}, s.url ? h('a', { href: s.url, target: '_blank', rel: 'noopener', text: s.citation }) : s.citation))),
        ),
      )
      preview.show(o)
    },
  }
}
