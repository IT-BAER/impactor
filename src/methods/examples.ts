// Three scenarios run through src/physics and compared with the printed output of the live EIEP
// (docs/science/eiep-reference-cases.json). The printed numbers are copied from that file.

import type { AirblastAtDistance, DistanceEffects, ImpactResult, Scenario } from '../contracts'
import { physics } from '../physics'

const MI = 1609.344 // speeds are compared against the mi/s figure, which has 3 digits (km/s has 2)

export interface Row {
  label: string
  /** The value as printed by the live calculator. */
  printed: string
  ref: number
  /** Half a unit of the last printed digit, in the same unit as ref. */
  half: number
  /** Arrival times are printed as truncated whole seconds: compare with [ref, ref + 1). */
  truncated?: boolean
  /** The simulator deliberately departs from the live value here; shown with this reason, not tested against it. */
  differs?: string
  get: (r: ImpactResult, fx: DistanceEffects) => number | null | undefined
}

const SURFACE_BURST = 'differs by design: surface burst (paper) instead of the live negative burst altitude'

export interface Example {
  id: string
  title: string
  summary: string
  scenario: Scenario
  distanceM: number
  rows: Row[]
}

function scenario(diameterM: number, densityKgM3: number, velocityMS: number, angleDeg: number, waterDepthM: number): Scenario {
  return {
    impactor: { diameterM, densityKgM3 },
    entry: { velocityMS, angleDeg, azimuthDeg: 90 },
    target: { point: { latDeg: 10, lonDeg: 20 }, rock: 'sedimentary', waterDepthM },
  }
}

const airblast = (fx: DistanceEffects): AirblastAtDistance | null => fx.airblast

export const examples: Example[] = [
  {
    id: 'chelyabinsk_r1km',
    title: 'Airburst: 20 m stony body, 19 km/s, 18 degrees, 1 km from ground zero',
    summary: 'Chelyabinsk-like. The body breaks up and bursts in the air; no crater, no thermal or seismic output (as in the live calculator).',
    scenario: scenario(20, 3300, 19_000, 18, 0),
    distanceM: 1_000,
    rows: [
      { label: 'Energy before entry (J)', printed: '2.5e15', ref: 2.5e15, half: 0.05e15, get: (r) => r.energyJ.value },
      { label: 'Breakup altitude (m)', printed: '52728', ref: 52728, half: 0.5, get: (r) => r.entry.breakupAltitudeM?.value },
      { label: 'Airburst altitude (m)', printed: '30813.207', ref: 30813.207, half: 0.0005, get: (r) => r.entry.airburstAltitudeM?.value },
      { label: 'Speed after burst (m/s)', printed: '9.1 mi/s', ref: 9.1 * MI, half: 0.05 * MI, get: (r) => r.entry.profile.at(-1)?.velocityMS },
      { label: 'Air blast arrival (s)', printed: '93', ref: 93, half: 0, truncated: true, get: (_r, fx) => airblast(fx)?.arrivalS },
      { label: 'Peak overpressure (Pa)', printed: '1503.429', ref: 1503.429, half: 0.0005, get: (_r, fx) => airblast(fx)?.overpressurePa.value },
      { label: 'Maximum wind (m/s)', printed: '3.521', ref: 3.521, half: 0.0005, get: (_r, fx) => airblast(fx)?.windMS.value },
    ],
  },
  {
    id: 'barringer_r10km',
    title: 'Land crater: 50 m iron body, 12.8 km/s, 45 degrees, 10 km from the crater',
    summary: 'Barringer-like. Survives entry and forms a simple crater; below 12 km/s there is no melt and below 15 km/s no fireball.',
    scenario: scenario(50, 7800, 12_800, 45, 0),
    distanceM: 10_000,
    rows: [
      { label: 'Energy before entry (J)', printed: '4.2e16', ref: 4.2e16, half: 0.05e16, get: (r) => r.energyJ.value },
      { label: 'Breakup altitude (m)', printed: '10602', ref: 10602, half: 0.5, get: (r) => r.entry.breakupAltitudeM?.value },
      { label: 'Speed at the surface (m/s)', printed: '6.46 mi/s', ref: 6.46 * MI, half: 0.005 * MI, get: (r) => r.entry.surfaceVelocityMS?.value },
      { label: 'Energy at the surface (J)', printed: '2.8e16', ref: 2.8e16, half: 0.05e16, get: (r) => r.entry.releasedEnergyJ.value },
      { label: 'Transient crater diameter (m)', printed: '1.1 km', ref: 1100, half: 50, get: (r) => r.crater?.transientDiameterM.value },
      { label: 'Transient crater depth (m)', printed: '400', ref: 400, half: 5, get: (r) => r.crater?.transientDepthM.value },
      { label: 'Final crater diameter (m)', printed: '1.4 km', ref: 1400, half: 50, get: (r) => r.crater?.finalDiameterM.value },
      { label: 'Final crater depth (m)', printed: '300', ref: 300, half: 5, get: (r) => r.crater?.finalDepthM.value },
      { label: 'Seismic magnitude', printed: '5.1', ref: 5.1, half: 0.05, get: (r) => r.seismicMagnitude?.value },
      { label: 'Air blast arrival (s)', printed: '35', ref: 35, half: 0, truncated: true, differs: SURFACE_BURST, get: (_r, fx) => airblast(fx)?.arrivalS },
      { label: 'Peak overpressure (Pa)', printed: '3299.336', ref: 3299.336, half: 0.0005, differs: SURFACE_BURST, get: (_r, fx) => airblast(fx)?.overpressurePa.value },
      { label: 'Maximum wind (m/s)', printed: '7.669', ref: 7.669, half: 0.0005, differs: SURFACE_BURST, get: (_r, fx) => airblast(fx)?.windMS.value },
    ],
  },
  {
    id: 'ocean_5km_d4000_r100km',
    title: 'Ocean: 5 km stony body, 20 km/s, 45 degrees, 4000 m of water, 100 km away',
    summary: 'Crosses the water column, excavates a complex crater in the seafloor and a large cavity in the water; fireball, seismic, ejecta and blast all reach the observer.',
    scenario: scenario(5000, 3000, 20_000, 45, 4000),
    distanceM: 100_000,
    rows: [
      { label: 'Energy before entry (J)', printed: '3.9e22', ref: 3.9e22, half: 0.05e22, get: (r) => r.energyJ.value },
      { label: 'Breakup altitude (m)', printed: '56645', ref: 56645, half: 0.5, get: (r) => r.entry.breakupAltitudeM?.value },
      { label: 'Speed at the water surface (m/s)', printed: '12.4 mi/s', ref: 12.4 * MI, half: 0.05 * MI, get: (r) => r.entry.surfaceVelocityMS?.value },
      { label: 'Water cavity diameter (m)', printed: '64.0 km', ref: 64_000, half: 500, get: (r) => r.water?.cavityDiameterM.value },
      { label: 'Transient crater diameter (m)', printed: '31.0 km', ref: 31_000, half: 500, get: (r) => r.crater?.transientDiameterM.value },
      { label: 'Final crater diameter (m)', printed: '49.0 km', ref: 49_000, half: 500, get: (r) => r.crater?.finalDiameterM.value },
      { label: 'Final crater depth (m)', printed: '960', ref: 960, half: 5, get: (r) => r.crater?.finalDepthM.value },
      { label: 'Seismic magnitude', printed: '9.0', ref: 9.0, half: 0.05, get: (r) => r.seismicMagnitude?.value },
      { label: 'Thermal exposure (J/m^2)', printed: '1.84e9', ref: 1.84e9, half: 0.005e9, get: (_r, fx) => fx.thermal?.exposureJM2.value },
      { label: 'Ejecta thickness (m)', printed: '8.5', ref: 8.5, half: 0.05, get: (_r, fx) => fx.ejecta?.thicknessM.value },
      { label: 'Air blast arrival (s)', printed: '361', ref: 361, half: 0, truncated: true, differs: SURFACE_BURST, get: (_r, fx) => airblast(fx)?.arrivalS },
      { label: 'Peak overpressure (Pa)', printed: '3171055.154', ref: 3_171_055.154, half: 0.0005, differs: SURFACE_BURST, get: (_r, fx) => airblast(fx)?.overpressurePa.value },
    ],
  },
]

export interface ComparedRow {
  label: string
  printed: string
  ours: number | null
  deviation: number | null
  ok: boolean
  differs?: string
}

export interface ComparedExample extends Example {
  regime: string
  compared: ComparedRow[]
}

/** Tolerance rule: max(1 %, half a unit of the last printed digit); truncated times use [ref, ref + 1). */
export function within(row: Pick<Row, 'ref' | 'half' | 'truncated'>, ours: number): boolean {
  if (row.truncated) return ours >= row.ref && ours < row.ref + 1
  return Math.abs(ours - row.ref) <= Math.max(0.01 * Math.abs(row.ref), row.half)
}

export function runExamples(): ComparedExample[] {
  return examples.map((ex) => {
    const r = physics.computeImpact(ex.scenario)
    const fx = physics.effectsAt(r, ex.distanceM)
    const compared = ex.rows.map((row): ComparedRow => {
      const v = row.get(r, fx)
      const ours = typeof v === 'number' && Number.isFinite(v) ? v : null
      return {
        label: row.label,
        printed: row.printed,
        ours,
        deviation: ours === null ? null : (ours - row.ref) / row.ref,
        ok: ours !== null && within(row, ours),
        ...(row.differs ? { differs: row.differs } : {}),
      }
    })
    return { ...ex, regime: r.regime, compared }
  })
}
