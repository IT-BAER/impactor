import { describe, expect, it } from 'vitest'
import type { ImpactResult, Scenario } from '../contracts'
import { physics, sources } from '../physics'

function sc(diameterM: number, densityKgM3: number, velocityMS: number, angleDeg: number, waterDepthM: number, rock: 'sedimentary' | 'crystalline'): Scenario {
  return {
    impactor: { diameterM, densityKgM3 },
    entry: { velocityMS, angleDeg, azimuthDeg: 90 },
    target: { point: { latDeg: 10, lonDeg: 20 }, rock, waterDepthM },
  }
}

/** Every Source.id reachable below x, plus the path of the owning Quantity for failure messages. */
function collectSourceIds(x: unknown, out = new Set<string>()): Set<string> {
  if (Array.isArray(x)) x.forEach((v) => collectSourceIds(v, out))
  else if (x && typeof x === 'object') {
    const o = x as Record<string, unknown>
    const s = o.source
    if (s && typeof s === 'object' && typeof (s as { id?: unknown }).id === 'string') out.add((s as { id: string }).id)
    for (const v of Object.values(o)) collectSourceIds(v, out)
  }
  return out
}

const named: [string, Scenario][] = [
  ['airburst (Chelyabinsk)', sc(20, 3300, 19_000, 18, 0, 'sedimentary')],
  ['airburst (Tunguska)', sc(60, 3000, 15_000, 45, 0, 'sedimentary')],
  ['land crater, simple (Barringer)', sc(50, 7800, 12_800, 45, 0, 'sedimentary')],
  ['land crater, complex, crystalline', sc(1000, 3000, 17_000, 45, 0, 'crystalline')],
  ['land crater, fast comet with fireball', sc(1000, 1000, 51_000, 45, 0, 'sedimentary')],
  ['ocean, shallow', sc(1000, 3000, 20_000, 45, 100, 'sedimentary')],
  ['ocean, deep', sc(5000, 3000, 20_000, 45, 4000, 'sedimentary')],
  ['burnup', sc(0.1, 1000, 17_000, 45, 0, 'sedimentary')],
  ['planet scale (Moon)', sc(3_474_000, 3340, 11_000, 45, 0, 'sedimentary')],
]

const DISTANCES_M = [1e3, 1e4, 1e5, 1e6, 5e6, 2e7]

function idsOfRun(r: ImpactResult): Set<string> {
  const ids = collectSourceIds(r)
  collectSourceIds(physics.zones(r), ids)
  for (const d of DISTANCES_M) collectSourceIds(physics.effectsAt(r, d), ids)
  return ids
}

describe('methods page source registry', () => {
  it('has a citation for every entry', () => {
    for (const [id, s] of Object.entries(sources)) expect(s.citation.length, id).toBeGreaterThan(20)
  })

  it.each(named)('every Source.id emitted for %s is in the registry', (_label, scenario) => {
    const ids = idsOfRun(physics.computeImpact(scenario))
    expect(ids.size).toBeGreaterThan(0)
    expect([...ids].filter((id) => !(id in sources))).toEqual([])
  })

  it('covers the whole parameter sweep, including every global energy class', () => {
    const seen = new Set<string>()
    const classes = new Set<string>()
    const regimes = new Set<string>()
    for (const d of [0.1, 1, 10, 50, 100, 1000, 14_000, 100_000, 1_000_000, 3_474_000, 12_000_000]) {
      for (const rho of [1000, 3000, 7800]) {
        for (const v of [11_000, 20_000, 51_000]) {
          for (const w of [0, 100, 4000]) {
            const r = physics.computeImpact(sc(d, rho, v, 45, w, 'crystalline'))
            idsOfRun(r).forEach((id) => seen.add(id))
            classes.add(r.global.energyClass)
            regimes.add(r.regime)
          }
        }
      }
    }
    expect([...seen].filter((id) => !(id in sources))).toEqual([])
    expect([...regimes].sort()).toEqual(['airburst', 'burnup', 'ground', 'planetScale'])
    expect(classes.size).toBeGreaterThanOrEqual(8)
  })
})
