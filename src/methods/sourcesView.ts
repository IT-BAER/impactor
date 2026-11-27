import type { SourceEntry } from '../physics/sources'

/** Registry ids by topic. Any registry entry not listed lands in "Other", so no source is ever hidden. */
const TOPICS: readonly { title: string; ids: readonly string[] }[] = [
  { title: 'Impact effects: the Earth Impact Effects Program and its updates', ids: ['collins2005', 'collins2013', 'collins2017', 'eiepLive', 'glasstone1977'] },
  { title: 'Entry, crater and recurrence', ids: ['melosh1989', 'bland2006'] },
  { title: 'Water impact and tsunami', ids: ['wunnemann2010', 'ward2003'] },
  { title: 'Coastal flooding and run-up', ids: ['korycansky2007', 'komar1972', 'miche1944', 'allsop1985', 'flather1976'] },
  { title: 'Global effects and planet-scale comparisons', ids: ['toon1997', 'mcs1994', 'citron2022', 'carter2020', 'bindingEnergy', 'impactorDerived'] },
  { title: 'Units', ids: ['nist811'] },
]

export interface SourceGroup {
  title: string
  entries: [id: string, entry: SourceEntry][]
}

export function groupSources(registry: Record<string, SourceEntry>): SourceGroup[] {
  const placed = new Set<string>()
  const groups: SourceGroup[] = TOPICS.map((t) => ({
    title: t.title,
    entries: t.ids.flatMap((id): [string, SourceEntry][] => {
      const e = registry[id]
      if (!e) return []
      placed.add(id)
      return [[id, e]]
    }),
  })).filter((g) => g.entries.length > 0)
  const rest = Object.entries(registry).filter(([id]) => !placed.has(id))
  if (rest.length > 0) groups.push({ title: 'Other', entries: rest })
  return groups
}
