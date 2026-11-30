// TEST FIXTURES: hand-written sample data for the UI harness. Not physics output.
import type { DistanceEffects, EffectZone, ImpactResult, Quantity, Scenario, Source, TimelineEvent, Unit } from '../contracts'
import type { Preset } from './panels/parameters'

const collins: Source = { id: 'collins2005', eq: '(21)' }
const q = (value: number, unit: Unit, source = collins): Quantity => ({ value, unit, source })

export const fixtureScenario: Scenario = {
  impactor: { diameterM: 150, densityKgM3: 3000 },
  entry: { velocityMS: 19000, angleDeg: 45, azimuthDeg: 270 },
  target: { point: { latDeg: 48.2082, lonDeg: 16.3738 }, rock: 'sedimentary', waterDepthM: 0 },
}

export const fixtureResult: ImpactResult = {
  scenario: fixtureScenario,
  regime: 'ground',
  massKg: q(5.3e9, 'kg'),
  energyJ: q(9.6e17, 'J'),
  energyMt: q(229, 'Mt'),
  recurrenceYears: q(1.5e4, 'yr', { id: 'bland2005', note: 'fixture' }),
  entry: {
    strengthPa: q(1e6, 'Pa'),
    breakupAltitudeM: q(21000, 'm'),
    airburstAltitudeM: null,
    surfaceVelocityMS: q(12500, 'm/s'),
    releasedEnergyJ: q(4.1e17, 'J'),
    profile: [],
  },
  water: null,
  crater: {
    transientDiameterM: q(1900, 'm'),
    transientDepthM: q(670, 'm'),
    finalDiameterM: q(2400, 'm'),
    finalDepthM: q(300, 'm'),
    rimHeightM: q(95, 'm'),
    brecciaThicknessM: null,
    meltVolumeM3: q(2.1e7, 'm^3'),
    meltSheetThicknessM: null,
    formationTimeS: q(13, 's'),
    morphology: 'simple',
    onSeafloor: false,
  },
  fireball: {
    radiusM: q(1800, 'm'),
    maxRadiationTimeS: q(2.6, 's'),
    irradiationDurationS: q(9.5, 's'),
    radiatedEnergyJ: q(8.9e14, 'J'),
    ignitionRadiusM: q(21_000, 'm'),
  },
  seismicMagnitude: q(5.9, ''),
  tsunami: {
    center: { latDeg: 48.2082, lonDeg: 16.3738 },
    waterDepthM: 0,
    cavityRadiusM: 0,
    cavityDepthM: 0,
    rimAmplitudeM: q(12, 'm', { id: 'ward2000', note: 'fixture' }),
    source: { id: 'ward2000' },
    confidence: 'low',
  },
  global: {
    energyClass: 'regional',
    description: 'Damage to a region; no lasting global climate effect expected at this energy.',
    source: { id: 'toon1997', note: 'fixture' },
  },
  comparisons: {
    hiroshima: q(1400, '', { id: 'malik1985', note: 'fixture' }),
    tsarBomba: q(0.42, '', { id: 'adamsky1994', note: 'fixture' }),
    nearestEvent: { name: 'Tunguska', when: '1908', energyJ: q(1.67e16, 'J', { id: 'boslough2008' }), ratio: q(5.2, '', { id: 'boslough2008' }) },
  },
  planetScale: null,
  vapor: null,
  validity: { inModelRange: true, warnings: ['Fixture data: values are illustrative only.'] },
}

export const fixtureEffects: DistanceEffects = {
  distanceM: 10000,
  thermal: {
    exposureJM2: q(1.8e6, 'J/m^2'),
    visibleFraction: 0.9,
    arrivalS: 0,
    durationS: 9.5,
    effects: ['Third-degree burns on exposed skin', 'Ignition of dry vegetation'],
  },
  seismic: {
    effectiveMagnitude: q(5.1, ''),
    mercalli: 'VI-VII',
    arrivalS: 3.3,
    effects: ['Felt by everyone; light damage to poorly built structures'],
  },
  ejecta: { thicknessM: q(0.4, 'm'), meanFragmentDiameterM: q(0.02, 'm'), arrivalS: 95 },
  airblast: {
    overpressurePa: q(38000, 'Pa'),
    windMS: q(95, 'm/s'),
    arrivalS: 29,
    effects: ['Most residential buildings collapse', 'Glass shattered'],
  },
}

export const fixtureZones: EffectZone[] = [
  { id: 'crater', kind: 'crater', radiusM: 1200, label: 'Crater', threshold: q(1200, 'm'), severity: 5 },
  { id: 'fireball', kind: 'fireball', radiusM: 1800, label: 'Fireball', threshold: q(1800, 'm'), severity: 5 },
  { id: 'blast-20', kind: 'airblast', radiusM: 8000, label: 'Heavy blast', threshold: q(20000, 'Pa'), severity: 4 },
  { id: 'thermal-3', kind: 'thermal', radiusM: 30000, label: 'Third-degree burns', threshold: q(5e5, 'J/m^2'), severity: 3 },
  { id: 'blast-3', kind: 'airblast', radiusM: 52000, label: 'Window damage', threshold: q(3000, 'Pa'), severity: 1 },
]

export const fixturePopulation = new Map<string, number | null>([
  ['crater', 0],
  ['fireball', 2400],
  ['blast-20', 310000],
  ['thermal-3', null],
])

export const fixtureEvents: TimelineEvent[] = [
  { tS: -12, id: 'breakup', label: 'Breakup' },
  { tS: 0, id: 'impact', label: 'Impact' },
  { tS: 29, id: 'blast', label: 'Blast reaches 10 km' },
  { tS: 600, id: 'ejecta', label: 'Ejecta fallout' },
  { tS: 10800, id: 'seismic-global', label: 'Seismic waves cross the globe' },
]

export const fixturePresets: Preset[] = [
  {
    id: 'chelyabinsk', name: 'Chelyabinsk 2013', category: 'Historic',
    scenarioPatch: { impactor: { diameterM: 19, densityKgM3: 3300 }, entry: { velocityMS: 19200, angleDeg: 18, azimuthDeg: 280 } },
  },
  {
    id: 'chicxulub', name: 'Chicxulub', category: 'Historic',
    scenarioPatch: { impactor: { diameterM: 14000, densityKgM3: 2700 }, entry: { velocityMS: 20000, angleDeg: 60, azimuthDeg: 0 }, target: { rock: 'sedimentary' } },
  },
  {
    id: 'iron-100', name: 'Iron, 100 m', category: 'Generic',
    scenarioPatch: { impactor: { diameterM: 100, densityKgM3: 7800 }, entry: { velocityMS: 17000, angleDeg: 45 }, target: { rock: 'crystalline' } },
  },
]
