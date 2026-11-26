import { describe, expect, it } from 'vitest'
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
})
