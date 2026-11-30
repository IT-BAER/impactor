// TEST FIXTURES ONLY: hand-made ImpactResult objects for the effects harness and unit tests.
// Values are plausible orders of magnitude, not physics output; never use them in the game.
import type { EntrySample, Front, ImpactResult, Quantity, Scenario, Unit } from '../contracts'
import { G_E } from '../physics/constants'

const FIXTURE_SOURCE = { id: 'fixture', note: 'visual test data, not physics output' }
const MT_J = 4.184e15

function q(value: number, unit: Unit): Quantity {
  return { value, unit, source: FIXTURE_SOURCE }
}

interface ProfileSpec {
  velocityMS: number
  angleDeg: number
  diameterM: number
  massKg: number
  endAltitudeM: number
  breakupAltitudeM: number | null
  /** Final diameter / initial diameter after pancake spreading. */
  spreadFactor: number
  /** Final velocity / entry velocity. */
  endVelocityFactor: number
}

/** Fixture stand-in for the entry model: straight path, smooth deceleration, pancake growth. */
function fixtureProfile(s: ProfileSpec, samples = 160): EntrySample[] {
  const top = 100_000
  const sinA = Math.sin((s.angleDeg * Math.PI) / 180)
  const raw: { alt: number; v: number; d: number }[] = []
  for (let i = 0; i <= samples; i++) {
    const f = i / samples
    const alt = top + (s.endAltitudeM - top) * f
    const v = s.velocityMS * (1 - (1 - s.endVelocityFactor) * Math.pow(f, 6))
    let d = s.diameterM
    if (s.breakupAltitudeM !== null && alt < s.breakupAltitudeM) {
      const g = (s.breakupAltitudeM - alt) / Math.max(1, s.breakupAltitudeM - s.endAltitudeM)
      d = s.diameterM * (1 + (s.spreadFactor - 1) * g * g)
    }
    raw.push({ alt, v, d })
  }
  const out: EntrySample[] = []
  let t = 0
  for (let i = 0; i < raw.length; i++) {
    const cur = raw[i]!
    const prev = raw[i - 1]
    let loss = 0
    if (prev) {
      const path = (prev.alt - cur.alt) / sinA
      t += path / (0.5 * (prev.v + cur.v))
      // Ablation-like floor so the high trail glows a little before deceleration dominates.
      const air = Math.exp(-cur.alt / 7200)
      loss = (0.5 * s.massKg * (prev.v * prev.v - cur.v * cur.v)) / path + 0.002 * s.massKg * air * cur.v
    }
    out.push({ tS: t, altitudeM: cur.alt, velocityMS: cur.v, diameterM: cur.d, energyLossJPerM: loss })
  }
  const end = t
  for (const p of out) p.tS -= end
  if (out[0] && out[1]) out[0].energyLossJPerM = out[1].energyLossJPerM
  return out
}

function scenario(
  diameterM: number,
  densityKgM3: number,
  velocityMS: number,
  angleDeg: number,
  azimuthDeg: number,
  latDeg: number,
  lonDeg: number,
  waterDepthM: number,
): Scenario {
  return {
    impactor: { diameterM, densityKgM3 },
    entry: { velocityMS, angleDeg, azimuthDeg },
    target: { point: { latDeg, lonDeg }, rock: 'sedimentary', waterDepthM },
  }
}

/** Fireball with the radiated energy of a 3000 K hemisphere over the irradiation time (Collins et al. 2005, Eq. 35). */
function fireball(radiusM: number, maxS: number, durationS: number, ignitionM: number | null): NonNullable<ImpactResult['fireball']> {
  return {
    radiusM: q(radiusM, 'm'),
    maxRadiationTimeS: q(maxS, 's'),
    irradiationDurationS: q(durationS, 's'),
    radiatedEnergyJ: q(2 * Math.PI * radiusM * radiusM * 5.67e-8 * 3000 ** 4 * durationS, 'J'),
    ignitionRadiusM: ignitionM === null ? null : q(ignitionM, 'm'),
  }
}

function sphereMass(d: number, rho: number): number {
  return (rho * Math.PI * d * d * d) / 6
}

function base(
  sc: Scenario,
  regime: ImpactResult['regime'],
  energyClass: string,
): Pick<ImpactResult, 'scenario' | 'regime' | 'massKg' | 'energyJ' | 'energyMt' | 'recurrenceYears' | 'global' | 'comparisons' | 'planetScale' | 'vapor' | 'validity'> {
  const m = sphereMass(sc.impactor.diameterM, sc.impactor.densityKgM3)
  const e = 0.5 * m * sc.entry.velocityMS * sc.entry.velocityMS
  return {
    scenario: sc,
    regime,
    massKg: q(m, 'kg'),
    energyJ: q(e, 'J'),
    energyMt: q(e / MT_J, 'Mt'),
    recurrenceYears: q(Math.max(1, 20 * Math.pow(e / MT_J, 0.8)), 'yr'),
    global: { energyClass, description: 'Fixture event.', source: FIXTURE_SOURCE },
    comparisons: {
      hiroshima: q(e / (0.015 * MT_J), ''),
      tsarBomba: q(e / (50 * MT_J), ''),
      nearestEvent: { name: 'Tunguska', when: '1908', energyJ: q(4 * MT_J, 'J'), ratio: q(e / (4 * MT_J), '') },
    },
    planetScale: null,
    vapor: null,
    validity: { inModelRange: true, warnings: [] },
  }
}

function chelyabinsk(): ImpactResult {
  const sc = scenario(20, 3300, 19_000, 18, 284, 54.8, 61.1, 0)
  const b = base(sc, 'airburst', 'local')
  const profile = fixtureProfile({
    velocityMS: 19_000,
    angleDeg: 18,
    diameterM: 20,
    massKg: b.massKg.value,
    endAltitudeM: 27_000,
    breakupAltitudeM: 45_000,
    spreadFactor: 7,
    endVelocityFactor: 0.3,
  })
  return {
    ...b,
    entry: {
      strengthPa: q(1e6, 'Pa'),
      breakupAltitudeM: q(45_000, 'm'),
      airburstAltitudeM: q(27_000, 'm'),
      surfaceVelocityMS: null,
      releasedEnergyJ: q(b.energyJ.value * 0.9, 'J'),
      profile,
    },
    water: null,
    crater: null,
    fireball: fireball(270, 0.08, 2.5, null),
    seismicMagnitude: null,
    tsunami: null,
  }
}

function iron50m(): ImpactResult {
  const sc = scenario(50, 7800, 12_800, 45, 0, 35.03, -111.02, 0)
  const b = base(sc, 'ground', 'local')
  const profile = fixtureProfile({
    velocityMS: 12_800,
    angleDeg: 45,
    diameterM: 50,
    massKg: b.massKg.value,
    endAltitudeM: 0,
    breakupAltitudeM: null,
    spreadFactor: 1,
    endVelocityFactor: 0.85,
  })
  return {
    ...b,
    entry: {
      strengthPa: q(5e7, 'Pa'),
      breakupAltitudeM: null,
      airburstAltitudeM: null,
      surfaceVelocityMS: q(10_900, 'm/s'),
      releasedEnergyJ: q(b.energyJ.value * 0.72, 'J'),
      profile,
    },
    water: null,
    crater: {
      transientDiameterM: q(950, 'm'),
      transientDepthM: q(335, 'm'),
      finalDiameterM: q(1190, 'm'),
      finalDepthM: q(250, 'm'),
      rimHeightM: q(42, 'm'),
      brecciaThicknessM: q(95, 'm'),
      meltVolumeM3: q(2e5, 'm^3'),
      meltSheetThicknessM: null,
      formationTimeS: q(8, 's'),
      morphology: 'simple',
      onSeafloor: false,
    },
    fireball: fireball(690, 0.2, 12, 9000),
    seismicMagnitude: q(5.4, ''),
    tsunami: null,
  }
}

function stony1km(waterDepthM: number): ImpactResult {
  const ocean = waterDepthM > 0
  const sc = scenario(1000, 3000, 20_000, 45, 90, ocean ? 30 : 40.0, ocean ? -40 : -100, waterDepthM)
  const b = base(sc, 'ground', 'continental')
  const profile = fixtureProfile({
    velocityMS: 20_000,
    angleDeg: 45,
    diameterM: 1000,
    massKg: b.massKg.value,
    endAltitudeM: 0,
    breakupAltitudeM: 9000,
    spreadFactor: 1.25,
    endVelocityFactor: 0.99,
  })
  return {
    ...b,
    entry: {
      strengthPa: q(1e7, 'Pa'),
      breakupAltitudeM: q(9000, 'm'),
      airburstAltitudeM: null,
      surfaceVelocityMS: q(19_800, 'm/s'),
      releasedEnergyJ: q(b.energyJ.value * 0.98, 'J'),
      profile,
    },
    water: ocean
      ? {
          depthM: waterDepthM,
          seafloorVelocityMS: q(14_000, 'm/s'),
          cavityDiameterM: q(21_000, 'm'),
          cavityDepthM: q(7000, 'm'),
      cavityFormationTimeS: q(37, 's'),
        }
      : null,
    crater: {
      transientDiameterM: q(ocean ? 8700 : 11_600, 'm'),
      transientDepthM: q(ocean ? 3100 : 4100, 'm'),
      finalDiameterM: q(ocean ? 10_500 : 15_200, 'm'),
      finalDepthM: q(ocean ? 640 : 750, 'm'),
      rimHeightM: q(ocean ? 250 : 340, 'm'),
      brecciaThicknessM: null,
      meltVolumeM3: q(ocean ? 8e9 : 1.5e10, 'm^3'),
      meltSheetThicknessM: q(ocean ? 135 : 142, 'm'),
      formationTimeS: q(ocean ? 24 : 28, 's'),
      morphology: 'complex',
      onSeafloor: ocean,
    },
    fireball: fireball(13_600, 2.5, 420, 260_000),
    seismicMagnitude: q(ocean ? 7.4 : 7.9, ''),
    tsunami: ocean
      ? {
          center: sc.target.point,
          waterDepthM,
          cavityRadiusM: 10_500,
          cavityDepthM: 7000,
          rimAmplitudeM: q(1000, 'm'),
          source: FIXTURE_SOURCE,
          confidence: 'low',
        }
      : null,
  }
}

function chicxulub(): ImpactResult {
  const sc = scenario(10_000, 2700, 20_000, 60, 330, 21.4, -89.5, 0)
  const b = base(sc, 'ground', 'mass extinction')
  const profile = fixtureProfile({
    velocityMS: 20_000,
    angleDeg: 60,
    diameterM: 10_000,
    massKg: b.massKg.value,
    endAltitudeM: 0,
    breakupAltitudeM: null,
    spreadFactor: 1,
    endVelocityFactor: 0.999,
  })
  return {
    ...b,
    entry: {
      strengthPa: q(1e7, 'Pa'),
      breakupAltitudeM: null,
      airburstAltitudeM: null,
      surfaceVelocityMS: q(19_980, 'm/s'),
      releasedEnergyJ: q(b.energyJ.value, 'J'),
      profile,
    },
    water: null,
    crater: {
      transientDiameterM: q(90_000, 'm'),
      transientDepthM: q(32_000, 'm'),
      finalDiameterM: q(180_000, 'm'),
      finalDepthM: q(1500, 'm'),
      rimHeightM: q(900, 'm'),
      brecciaThicknessM: null,
      meltVolumeM3: q(2e13, 'm^3'),
      meltSheetThicknessM: q(3100, 'm'),
      formationTimeS: q(77, 's'),
      morphology: 'complex',
      onSeafloor: false,
    },
    fireball: fireball(130_000, 25, 3600, 1_200_000),
    seismicMagnitude: q(10.1, ''),
    tsunami: null,
  }
}

export interface EffectsFixture {
  id: string
  label: string
  result: ImpactResult
}

/** TEST FIXTURES: sample results spanning the scale range of the effects. */
export function effectsFixtures(): EffectsFixture[] {
  return [
    { id: 'airburst20m', label: 'Airburst, 20 m stony (Chelyabinsk-like)', result: chelyabinsk() },
    { id: 'iron50m', label: 'Ground, 50 m iron (Barringer-like)', result: iron50m() },
    { id: 'stony1kmLand', label: 'Ground, 1 km stony on land', result: stony1km(0) },
    { id: 'stony1kmOcean', label: 'Ocean, 1 km stony into 4 km water', result: stony1km(4000) },
    { id: 'chicxulub10km', label: 'Ground, 10 km body (Chicxulub-like)', result: chicxulub() },
  ]
}

/** TEST FIXTURE stand-in for PhysicsApi.frontRadiusM: blast near 350 m/s, simple ballistic ejecta. */
export function fixtureFrontRadiusM(result: ImpactResult): (front: Front, tS: number) => number | null {
  const burstAlt = result.entry.airburstAltitudeM?.value ?? 0
  const rf = result.fireball?.radiusM.value ?? 0
  const tMax = result.fireball?.maxRadiationTimeS.value ?? 0.1
  return (front, tS) => {
    if (tS <= 0) return null
    switch (front) {
      case 'thermal':
        return 3e8 * tS
      case 'seismic':
        return result.regime === 'ground' ? 5000 * tS : null
      case 'airblast': {
        if (result.regime !== 'airburst' && result.regime !== 'ground') return null
        const shell = rf * (1 - Math.exp(-tS / tMax)) + 350 * tS
        if (shell <= burstAlt) return null
        return Math.sqrt(shell * shell - burstAlt * burstAlt)
      }
      case 'ejecta': {
        if (!result.crater) return null
        return result.crater.transientDiameterM.value / 2 + 0.5 * G_E * tS * tS
      }
    }
  }
}
