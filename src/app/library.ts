import type { Preset } from '../ui/panels/parameters'
import { h } from '../ui/dom'
import { sig3 } from '../ui/format'
import data from './data/objects.json'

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

/** Card with mass, size, density, material and sources of the picked object. */
export function createObjectCard(container: HTMLElement): { show(o: LibraryObject | null): void } {
  const root = h('section', { class: 'ui-panel ui-fade app-object', 'aria-label': 'Selected object', hidden: true })
  container.append(root)
  return {
    show(o) {
      root.hidden = !o
      if (!o) return root.replaceChildren()
      const rows: [string, string][] = [
        ['Mass', formatMass(o.massKg)],
        ['Size', formatSize(o.dimensionsM)],
        ['Density', `${sig3(o.densityKgM3)} kg/m³`],
        ['Material', o.material],
        ['Strength', `${sig3(o.strengthPa / 1e6)} MPa`],
      ]
      root.replaceChildren(
        h('h2', { text: o.name }),
        h('p', { class: 'ui-muted app-object-desc', text: o.description }),
        h('dl', { class: 'app-object-facts' }, ...rows.flatMap(([k, v]) => [h('dt', { text: k }), h('dd', { text: v })])),
        o.verified ? '' : h('p', { class: 'app-object-note', text: 'Some values are engineering estimates; see the sources.' }),
        h('details', {},
          h('summary', { text: 'Sources' }),
          h('ul', { class: 'app-challenge-sources' }, ...o.sources.map((s) => h('li', {}, s.url ? h('a', { href: s.url, target: '_blank', rel: 'noopener', text: s.citation }) : s.citation))),
        ),
      )
    },
  }
}
