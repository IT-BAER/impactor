// Global effects by energy class and planet-scale comparisons (docs/science/global-effects.md §1.4, §2).
import type { EnergyComparisons, GlobalEffects, Quantity, VaporAtmosphere } from '../contracts'
import { J_PER_KT, J_PER_MT, R_EARTH_M, STEFAN_BOLTZMANN } from './constants'
import { firstArrival } from './ejecta'
import { q, src } from './quantity'

interface Band {
  lowerJ: number
  energyClass: string
  description: string
  sourceId: string
  eq: string
}

/** §1.4 classification; lower bound inclusive. */
const BANDS: readonly Band[] = [
  { lowerJ: 0, energyClass: 'atmospheric', description: 'Most bodies burst in the upper atmosphere and the ground hazard is negligible.', sourceId: 'toon1997', eq: 'Abstract, Sec. 15' },
  { lowerJ: 10 * J_PER_MT, energyClass: 'local', description: 'Destroys a city to large-urban-area footprint; risk no larger than other natural disasters.', sourceId: 'mcs1994', eq: 'Table 2' },
  { lowerJ: 1e3 * J_PER_MT, energyClass: 'regional', description: 'State-sized land devastation and ocean-basin tsunami; from 10^4 Mt stratospheric water and ozone effects start to become global.', sourceId: 'toon1997', eq: 'Sec. 12, Sec. 15' },
  { lowerJ: 1e5 * J_PER_MT, energyClass: 'continental', description: 'Transitional: global optical depth near 10, crop-freezing dust, possible global ozone destruction, hemispheric tsunami.', sourceId: 'toon1997', eq: 'Abstract, Sec. 15' },
  { lowerJ: 1e6 * J_PER_MT, energyClass: 'global', description: 'Global catastrophe: ejecta reach the whole planet, photosynthesis stops, fires over more than 10^7 km^2.', sourceId: 'toon1997', eq: 'Sec. 15, Fig. 12' },
  { lowerJ: 1e7 * J_PER_MT, energyClass: 'mass extinction', description: 'Global firestorm and impact-winter darkness too deep for vision; probable to certain mass extinction (Chicxulub is 10^8-10^9 Mt).', sourceId: 'toon1997', eq: 'Sec. 15' },
  { lowerJ: 1e9 * J_PER_MT, energyClass: 'biosphere at risk', description: 'Survival of most life forms is at risk; ocean surface waters may be acidified.', sourceId: 'mcs1994', eq: 'Table 2' },
  { lowerJ: 5e27, energyClass: 'sterilization', description: 'The oceans boil away and the steam rains out over thousands of years; only deep or subsurface life can survive.', sourceId: 'citron2022', eq: 'Sec. 4.1.1' },
  { lowerJ: 1e29, energyClass: 'planet remelt', description: 'The whole surface is melted; near 3e31 J this is the scale of the Moon-forming collision.', sourceId: 'impactorDerived', eq: 'global-effects.md §2.3' },
  { lowerJ: 2.24e32, energyClass: 'planet disrupted', description: "The impact energy exceeds Earth's gravitational binding energy; the planet can be dispersed.", sourceId: 'bindingEnergy', eq: 'U = 3GM^2/(5R)' },
]

/** Energy class from the kinetic energy at the top of the atmosphere. */
export function globalEffects(energyJ: number): GlobalEffects {
  let band = BANDS[0] as Band
  for (const b of BANDS) if (energyJ >= b.lowerJ) band = b
  return { energyClass: band.energyClass, description: band.description, source: src(band.sourceId, band.eq, 'band boundaries uncertain by about an order of magnitude') }
}

const COMPARISONS: readonly { label: string; energyJ: number; sourceId: string; eq: string; note?: string }[] = [
  { label: 'times the energy to vaporise the oceans', energyJ: 5e27, sourceId: 'citron2022', eq: 'Sec. 4.1.1' },
  { label: "times the energy to melt the Earth's crust", energyJ: 6.6e28, sourceId: 'impactorDerived', eq: 'global-effects.md §2.3', note: 'order-of-magnitude estimate' },
  { label: 'times the energy of the Moon-forming impact', energyJ: 2.87e31, sourceId: 'carter2020', eq: 'Table 1, canonical', note: 'kinetic energy derived from the canonical scenario' },
  { label: "times the Earth's gravitational binding energy", energyJ: 2.24e32, sourceId: 'bindingEnergy', eq: 'U = 3GM^2/(5R)', note: 'PREM density profile gives 2.49e32 J' },
]

export function planetScaleComparisons(energyJ: number): { label: string; ratio: Quantity }[] {
  return COMPARISONS.map((c) => ({ label: c.label, ratio: q(energyJ / c.energyJ, '', src(c.sourceId, c.eq, c.note)) }))
}

/** Energy to evaporate one present ocean mass, 1.4e21 kg (Citron and Stewart 2022, Sec. 4.1.1). */
const OCEAN_VAPORISATION_J = 5e27
/** Effective radiating temperature of the rock-vapour atmosphere (Citron and Stewart 2022, Sec. 4.1.1). */
const VAPOR_TEMPERATURE_K = 2300
/** Largest share of the impact energy left in the post-impact atmosphere in the paper's runs (Sec. 4.1.1). */
const VAPOR_MAX_SHARE = 0.21
/** Kinetic energies of the paper's 0.0012 and 0.006 Earth-mass impactors at 1.5 escape speed (11.186 km/s). */
const MELT_LOCAL_J = 0.5 * 0.0012 * 5.972e24 * (1.5 * 11_186) ** 2
const MELT_GLOBAL_J = 0.5 * 0.006 * 5.972e24 * (1.5 * 11_186) ** 2

/**
 * Rock-vapour atmosphere: internal energy from the 45 degree fit of Citron and Stewart (2022), radiating at 2300 K
 * from the whole Earth until that energy is gone. Null when it would be gone before the hot ejecta reach the far
 * side of the Earth; the fit is extrapolated below the paper's 1500 km runs, as the paper does for its 710 km estimate.
 */
export function vaporAtmosphere(energyJ: number): VaporAtmosphere | null {
  const eVap = Math.min(8.29e-9 * Math.max(energyJ, 0) ** 1.23, VAPOR_MAX_SHARE * energyJ)
  const glowS = eVap / (STEFAN_BOLTZMANN * VAPOR_TEMPERATURE_K ** 4 * 4 * Math.PI * R_EARTH_M ** 2)
  const spreadS = firstArrival(Math.PI * R_EARTH_M)
  if (!(glowS > spreadS)) return null
  const melt = Math.log(Math.max(energyJ, MELT_LOCAL_J) / MELT_LOCAL_J) / Math.log(MELT_GLOBAL_J / MELT_LOCAL_J)
  return {
    energyJ: q(eVap, 'J', src('citron2022', 'Sec. 4.1.1', 'fit for 45 degree impacts; 1 to 21 % of the impact energy in the runs')),
    temperatureK: q(VAPOR_TEMPERATURE_K, 'K', src('citron2022', 'Sec. 4.1.1', 'at least 1500 K (Sec. 2.2)')),
    glowS: q(glowS, 's', src('citron2022', 'Sec. 4.1.1', 'simple radiative cooling; the paper gives 1 to 100 yr for its runs')),
    oceanShare: q(Math.min(1, eVap / OCEAN_VAPORISATION_J), '', src('citron2022', 'Sec. 4.1.1', '5e27 J per ocean mass of 1.4e21 kg')),
    meltShare: q(Math.min(1, melt), '', src('citron2022', 'Sec. 4.1.2', 'linear in log energy from the 1500 km run (melt local) to the 2700 km run (melt global)')),
  }
}

/** Yield of the Hiroshima bomb, 15 kt (+-20 %). */
const HIROSHIMA_J = 15 * J_PER_KT
/** Yield of the Tsar Bomba test of 30 October 1961, 50 Mt. */
const TSAR_BOMBA_J = 50 * J_PER_MT

export interface HistoricalImpact {
  name: string
  when: string
  energyJ: number
  sourceId: string
  eq?: string
  note?: string
}

/** Recorded impacts with published energy estimates, smallest first. */
export const HISTORICAL_IMPACTS: readonly HistoricalImpact[] = [
  { name: 'Chelyabinsk', when: '2013', energyJ: 0.5 * J_PER_MT, sourceId: 'brown2013', note: '500 +- 100 kt airburst' },
  { name: 'Tunguska', when: '1908', energyJ: 4 * J_PER_MT, sourceId: 'boslough2008', note: '3-5 Mt airburst; older estimates 10-15 Mt' },
  { name: 'Meteor Crater', when: 'about 50,000 years ago', energyJ: 9 * J_PER_MT, sourceId: 'melosh2005', note: 'about 6.5 Mt released in the air plus at least 2.5 Mt at the surface' },
  { name: 'Chicxulub', when: '66 million years ago', energyJ: 1e23, sourceId: 'morgan2022', note: 'order of magnitude; published estimates span 1e23 to 1e24 J' },
]

/** Impact energy in bomb yields and against the recorded impact nearest in log energy. */
export function energyComparisons(energyJ: number): EnergyComparisons {
  let best = HISTORICAL_IMPACTS[0] as HistoricalImpact
  const logE = Math.log10(Math.max(energyJ, 1))
  for (const e of HISTORICAL_IMPACTS) if (Math.abs(Math.log10(e.energyJ) - logE) < Math.abs(Math.log10(best.energyJ) - logE)) best = e
  const evSrc = src(best.sourceId, best.eq, best.note)
  return {
    hiroshima: q(energyJ / HIROSHIMA_J, '', src('malik1985', undefined, '15 kt, uncertain by 20 %')),
    tsarBomba: q(energyJ / TSAR_BOMBA_J, '', src('adamsky1994', undefined, '50 Mt')),
    nearestEvent: { name: best.name, when: best.when, energyJ: q(best.energyJ, 'J', evSrc), ratio: q(energyJ / best.energyJ, '', evSrc) },
  }
}
