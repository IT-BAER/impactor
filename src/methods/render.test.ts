import { describe, expect, it } from 'vitest'
import { modelEntries } from '../app/objectModel'
import { sources } from '../physics'
import { buildSections, sectionsHtml } from './render'
import { groupSources } from './sourcesView'

describe('methods page rendering', () => {
  const html = sectionsHtml(buildSections())

  it('groups every registry entry exactly once', () => {
    const ids = groupSources(sources).flatMap((g) => g.entries.map(([id]) => id))
    expect(ids.sort()).toEqual(Object.keys(sources).sort())
  })

  it('renders every registry entry as a source anchor', () => {
    for (const id of Object.keys(sources)) expect(html, id).toContain(`id="src-${id}"`)
  })

  it('every in-page source link points at a registry entry', () => {
    const linked = [...html.matchAll(/href="#src-([A-Za-z0-9]+)"/g)].map((m) => m[1] ?? '')
    expect(linked.length).toBeGreaterThan(20)
    expect(linked.filter((id) => !(id in sources))).toEqual([])
  })

  it('has unique element ids', () => {
    const ids = [...html.matchAll(/ id="([^"]+)"/g)].map((m) => m[1])
    expect(ids.length).toBe(new Set(ids).size)
  })

  it('credits every 3D model with link, licence and modification note', () => {
    for (const m of modelEntries) {
      expect(html, m.objectId).toContain(`id="model-${m.objectId}"`)
      expect(html, m.objectId).toContain(m.sourceUrl.replace(/&/g, '&amp;'))
      expect(html, m.objectId).toContain(m.licence)
    }
    expect(html).toContain('modified: rotated from Z-up to Y-up and simplified')
    expect(modelEntries.filter((m) => m.licence.startsWith('CC BY-SA')).every((m) => m.modified)).toBe(true)
  })
})
