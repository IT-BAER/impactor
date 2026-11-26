// Test helpers: typed access to docs/science/eiep-reference-cases.json.
import type { Scenario } from '../../contracts'
import raw from '../../../docs/science/eiep-reference-cases.json'

export interface RefField {
  value: unknown
  raw?: unknown
}

export interface RefCase {
  id: string
  input: { diameter_m: number; density_kg_m3: number; velocity_m_s: number; angle_deg: number; target_type: string; water_depth_m: number; distance_m: number }
  http_status: number
  output: Record<string, RefField>
}

const all = raw as unknown as RefCase[]

/** Live runs of the current calculator that returned a page. */
export function liveCases(): RefCase[] {
  return all.filter((c) => !c.id.startsWith('legacy') && c.http_status === 200)
}

/** Archived legacy crater.cgi water cases (tsunami fields only). */
export function legacyCases(): RefCase[] {
  return all.filter((c) => c.id.startsWith('legacy'))
}

export function caseById(id: string): RefCase {
  const c = all.find((x) => x.id === id)
  if (!c) throw new Error(`no reference case ${id}`)
  return c
}

export function scenarioOf(inp: RefCase['input']): Scenario {
  const water = inp.target_type === 'water'
  return {
    impactor: { diameterM: inp.diameter_m, densityKgM3: inp.density_kg_m3 },
    entry: { velocityMS: inp.velocity_m_s, angleDeg: inp.angle_deg, azimuthDeg: 0 },
    target: {
      point: { latDeg: 0, lonDeg: 0 },
      rock: inp.target_type === 'crystalline' ? 'crystalline' : 'sedimentary',
      waterDepthM: water ? inp.water_depth_m : 0,
    },
  }
}
