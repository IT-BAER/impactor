import { describe, expect, it } from 'vitest'
import type { ImpactResult, Scenario } from '../contracts'
import { physics, sources } from './index'
import { caseById, legacyCases, scenarioOf } from './testing/cases'
import { firstNumeral, tolFor } from './testing/printed'
import { collapseWaveAmplitude, tsunamiArrivalS } from './water'

function sc(diameterM: number, densityKgM3: number, velocityMS: number, angleDeg = 45, waterDepthM = 0, rock: 'sedimentary' | 'crystalline' = 'sedimentary'): Scenario {
  return {
    impactor: { diameterM, densityKgM3 },
    entry: { velocityMS, angleDeg, azimuthDeg: 90 },
    target: { point: { latDeg: 10, lonDeg: 20 }, rock, waterDepthM },
  }
}
const run = (s: Scenario) => physics.computeImpact(s)
const rel = (a: number, b: number) => Math.abs(a / b - 1)

function collectSources(x: unknown, out: string[] = []): string[] {
  if (x && typeof x === 'object') {
    const o = x as Record<string, unknown>
    if (o.source && typeof o.source === 'object' && typeof (o.source as { id?: unknown }).id === 'string') out.push((o.source as { id: string }).id)
    for (const v of Object.values(o)) collectSources(v, out)
  }
  return out
}

describe('regimes', () => {
  it('a tiny body burns up', () => {
    const r = run(sc(0.1, 1000, 17_000))
    expect(r.regime).toBe('burnup')
    expect(r.crater).toBeNull()
  })
  it('a Chelyabinsk-like body bursts in the air at 25-40 km', () => {
    const r = run(sc(20, 3300, 19_000, 18))
    expect(r.regime).toBe('airburst')
    const z = r.entry.airburstAltitudeM?.value ?? 0
    expect(z).toBeGreaterThan(25_000)
    expect(z).toBeLessThan(40_000)
  })
  it('a Barringer-like iron reaches the ground and forms a simple crater', () => {
    const r = run(sc(50, 7800, 12_800))
    expect(r.regime).toBe('ground')
    expect(r.crater?.morphology).toBe('simple')
  })
  it('a Moon-sized body is planet scale with energy comparisons only', () => {
    const r = run(sc(3_474_000, 3340, 11_000))
    expect(r.regime).toBe('planetScale')
    expect(r.validity.inModelRange).toBe(false)
    expect(r.crater).toBeNull()
    expect(r.planetScale?.length).toBeGreaterThanOrEqual(3)
    expect(r.global.energyClass).toBe('planet remelt')
  })
  // Eq. 32 has no stated limit; a 500 km rock at 20 km/s still forms a crater (D_tc 1411 km) but its fireball
  // radius (about 6800 km) exceeds the Earth's radius.
  it('warns when the fireball radius exceeds the Earth radius, and not below', () => {
    const big = run(sc(500_000, 3000, 20_000, 45, 0, 'crystalline'))
    expect(big.regime).toBe('ground')
    expect(big.fireball!.radiusM.value).toBeGreaterThan(6_371_000)
    expect(big.validity.warnings.filter((w) => w.includes('Earth radius'))).toHaveLength(1)
    const mid = run(sc(100_000, 3000, 20_000, 45, 0, 'crystalline'))
    expect(mid.fireball!.radiusM.value).toBeLessThan(6_371_000)
    expect(mid.validity.warnings.some((w) => w.includes('Earth radius'))).toBe(false)
  })
  it('rejects invalid input', () => {
    expect(() => run(sc(-1, 3000, 17_000))).toThrow(RangeError)
    expect(() => run(sc(10, 3000, 17_000, 0))).toThrow(RangeError)
    expect(() => run(sc(10, 3000, 17_000, 45, -5))).toThrow(RangeError)
  })
})

describe('monotonicity', () => {
  it('more energy never gives a smaller crater or zone', () => {
    let prev: ImpactResult | null = null
    for (const d of [100, 200, 400, 800, 1600, 3200, 6400]) {
      const r = run(sc(d, 3000, 20_000))
      if (prev) {
        expect(r.crater!.finalDiameterM.value).toBeGreaterThan(prev.crater!.finalDiameterM.value)
        const before = new Map(physics.zones(prev).map((z) => [z.id, z.radiusM]))
        for (const z of physics.zones(r)) {
          const b = before.get(z.id)
          if (b !== undefined && z.kind !== 'airblast') expect(z.radiusM).toBeGreaterThanOrEqual(b * (1 - 1e-9))
        }
      }
      prev = r
    }
  })
})

describe('water', () => {
  it('water depth reduces the seafloor crater and removes it for deep water', () => {
    const d = [0, 100, 300].map((h) => run(sc(100, 3000, 20_000, 45, h)).crater!.finalDiameterM.value)
    expect(d[1]).toBeLessThan(d[0] as number)
    expect(d[2]).toBeLessThan(d[1] as number)
    const deep = run(sc(100, 3000, 20_000, 45, 4000))
    expect(deep.crater).toBeNull()
    expect(deep.water?.seafloorVelocityMS).toBeNull()
    expect(deep.tsunami?.confidence).toBe('low')
  })
  it('archived legacy cases: water cavity and arrival match; collapse wave where H > 2L', () => {
    const report: string[] = []
    for (const c of legacyCases()) {
      const r = run(scenarioOf(c.input))
      const D = r.water!.cavityDiameterM.value
      const dw = c.output.water_transient_crater_diameter!
      expect(rel(D, dw.value as number)).toBeLessThanOrEqual(tolFor(firstNumeral(dw.raw as string)))
      const arr = c.output.tsunami_arrival
      if (arr) {
        const t = tsunamiArrivalS(D, c.input.water_depth_m, c.input.distance_m)
        const numeral = firstNumeral((arr.raw as string).replace(/^.*?approximately /, ''))
        expect(rel(t, arr.value as number), c.id).toBeLessThanOrEqual(tolFor(numeral))
      }
      const lower = c.output.tsunami_amplitude_lower
      const cw = collapseWaveAmplitude(D, c.input.water_depth_m, c.input.diameter_m, c.input.distance_m)
      if (lower && cw !== null && cw > 1) {
        // Legacy prints truncate (tsunami-sources.md §2): the true value lies in [printed, printed + 0.1 m).
        expect(cw, c.id).toBeGreaterThanOrEqual(lower.value as number)
        expect(cw, c.id).toBeLessThan((lower.value as number) + 0.1)
        report.push(c.id)
      }
    }
    expect(report.length).toBe(2)
  })
})

describe('fronts, zones, timeline, profile', () => {
  const r = run(scenarioOf(caseById('stony1km_sed_r100km').input))
  it('frontRadiusM inverts the arrival times', () => {
    for (const d of [20e3, 100e3, 800e3]) {
      const at = physics.effectsAt(r, d)
      expect(rel(physics.frontRadiusM(r, 'airblast', at.airblast!.arrivalS)!, d)).toBeLessThan(1e-9)
      expect(rel(physics.frontRadiusM(r, 'seismic', at.seismic!.arrivalS)!, d)).toBeLessThan(1e-9)
      expect(rel(physics.frontRadiusM(r, 'ejecta', at.ejecta!.arrivalS)!, d)).toBeLessThan(1e-6)
    }
    expect(physics.frontRadiusM(r, 'thermal', 1)).toBeGreaterThan(0)
    expect(physics.frontRadiusM(r, 'airblast', -1)).toBeNull()
  })
  it('zones are sorted and consistent with effectsAt at their radius', () => {
    const zs = physics.zones(r)
    expect(zs.length).toBeGreaterThan(8)
    for (let i = 1; i < zs.length; i++) expect(zs[i]!.radiusM).toBeGreaterThanOrEqual(zs[i - 1]!.radiusM)
    for (const z of zs) {
      const at = physics.effectsAt(r, z.radiusM * 0.999)
      const beyond = physics.effectsAt(r, z.radiusM * 1.01)
      if (z.kind === 'airblast') {
        expect(at.airblast!.overpressurePa.value).toBeGreaterThanOrEqual(z.threshold.value)
        expect(beyond.airblast!.overpressurePa.value).toBeLessThan(z.threshold.value)
      }
      if (z.kind === 'thermal') expect(at.thermal!.exposureJM2.value).toBeGreaterThanOrEqual(z.threshold.value)
      if (z.kind === 'seismic') expect(at.seismic!.effectiveMagnitude.value).toBeGreaterThanOrEqual(z.threshold.value)
      if (z.kind === 'ejecta') expect(at.ejecta!.thicknessM.value).toBeGreaterThanOrEqual(z.threshold.value)
    }
  })
  it('timeline is sorted and has the impact at 0', () => {
    const ev = physics.timeline(r)
    for (let i = 1; i < ev.length; i++) expect(ev[i]!.tS).toBeGreaterThanOrEqual(ev[i - 1]!.tS)
    expect(ev.find((e) => e.id === 'impact')?.tS).toBe(0)
    expect(ev[0]!.tS).toBeLessThan(0)
  })
  it('entry profile: >= 200 samples from 100 km, tS rising to 0, end speed equals the closed form', () => {
    for (const s of [sc(1000, 3000, 17_000), sc(20, 3300, 19_000, 18), sc(50, 7800, 12_800), sc(1, 7800, 15_000)]) {
      const x = run(s)
      const p = x.entry.profile
      expect(p.length).toBeGreaterThanOrEqual(200)
      expect(p[0]!.altitudeM).toBe(100_000)
      for (let i = 1; i < p.length; i++) expect(p[i]!.tS).toBeGreaterThan(p[i - 1]!.tS)
      expect(p.at(-1)!.tS).toBe(0)
      const v = x.entry.surfaceVelocityMS?.value ?? x.entry.profile.at(-1)!.velocityMS
      expect(rel(p.at(-1)!.velocityMS, v)).toBeLessThan(0.005)
    }
  })
  it('every Quantity has a registered source id', () => {
    for (const s of [sc(1000, 3000, 17_000), sc(20, 3300, 19_000, 18), sc(1000, 3000, 20_000, 45, 4000), sc(3_474_000, 3340, 11_000)]) {
      const x = run(s)
      const ids = collectSources([x, physics.effectsAt(x, 50e3), physics.zones(x)])
      expect(ids.length).toBeGreaterThan(3)
      for (const id of ids) expect(sources[id], id).toBeDefined()
    }
  })
})

describe('heat on the ground: ignition radius, radiated energy, melt sheet', () => {
  const r = run(scenarioOf(caseById('stony1km_sed_r100km').input))
  it('trees ignite inside the ignition radius and not beyond it', () => {
    const R = r.fireball!.ignitionRadiusM!.value
    const line = 'Deciduous trees ignite'
    expect(physics.effectsAt(r, R * 0.999).thermal!.effects).toContain(line)
    expect(physics.effectsAt(r, R * 1.001).thermal!.effects).not.toContain(line)
    // Same Table 1 exposure as second degree burns, so the radius equals that zone.
    const burn2 = physics.zones(r).find((z) => z.id === 'thermal-burn2')!
    expect(rel(R, burn2.radiusM)).toBeLessThan(1e-6)
  })
  it('the radiated energy is the luminous share of the impact energy and gives the Eq. 35 duration', () => {
    const fb = r.fireball!
    expect(rel(fb.radiatedEnergyJ.value, 3e-3 * r.entry.releasedEnergyJ.value)).toBeLessThan(1e-12)
    const peakW = 2 * Math.PI * fb.radiusM.value ** 2 * 5.67e-8 * 3000 ** 4
    expect(rel(fb.radiatedEnergyJ.value / peakW, fb.irradiationDurationS.value)).toBeLessThan(1e-12)
  })
  it('melt sheet thickness is the melt volume over the transient crater floor, for complex craters with melt only', () => {
    const c = r.crater!
    expect(c.morphology).toBe('complex')
    expect(rel(c.meltSheetThicknessM!.value, (4 * c.meltVolumeM3.value) / (Math.PI * c.transientDiameterM.value ** 2))).toBeLessThan(1e-12)
    const simple = run(sc(60, 8000, 20_000))
    expect(simple.crater!.morphology).toBe('simple')
    expect(simple.crater!.meltSheetThicknessM).toBeNull()
    const slow = run(sc(1000, 3000, 11_500))
    expect(slow.crater!.morphology).toBe('complex')
    expect(slow.crater!.meltVolumeM3.value).toBe(0)
    expect(slow.crater!.meltSheetThicknessM).toBeNull()
  })
})

describe('Collins et al. 2005 Table 6 worked example (1.75 km stony, 20 km/s, 45 deg, crystalline, 200 km)', () => {
  const r = run(sc(1750, 2700, 20_000, 45, 0, 'crystalline'))
  const at = physics.effectsAt(r, 200e3)
  it('matches the values the later errata and updates leave unchanged', () => {
    expect(rel(r.energyJ.value, 1.5e21)).toBeLessThanOrEqual(tolFor('1.5'))
    expect(rel(r.crater!.finalDiameterM.value, 23.7e3)).toBeLessThanOrEqual(0.02)
    expect(rel(r.fireball!.radiusM.value, 23e3)).toBeLessThanOrEqual(tolFor('23'))
    expect(rel(r.fireball!.maxRadiationTimeS.value, 1.2)).toBeLessThanOrEqual(tolFor('1.2'))
    expect(rel(at.thermal!.exposureJM2.value, 14.8e6)).toBeLessThanOrEqual(0.02)
    expect(rel(at.seismic!.arrivalS, 40)).toBeLessThanOrEqual(0.01)
    expect(rel(r.seismicMagnitude!.value, 8.3)).toBeLessThanOrEqual(tolFor('8.3'))
    expect(rel(at.ejecta!.arrivalS, 206)).toBeLessThanOrEqual(0.01)
  })
})
