// Constants of Collins et al. (2005) and the live EIEP code (docs/science/collins2005-equations.md §0, §13).

export const G_E = 9.8
export const SCALE_HEIGHT_M = 8000
export const RHO_SURFACE_AIR = 1
export const CD_AIR = 2
export const PANCAKE_FACTOR = 7
export const TOP_OF_ATMOSPHERE_M = 100_000

/** Earth radius used by the live code for ejecta and map radii. */
export const R_EARTH_M = 6371e3
/** Earth radius used by the paper and by the live thermal and seismic functions. */
export const R_EARTH_PAPER_M = 6370e3

export const RHO_WATER = 1000
export const CD_WATER = 0.877
export const RHO_SEDIMENTARY = 2500
/** Live code value; the paper prints 2750 kg/m^3. */
export const RHO_CRYSTALLINE = 2700
export const RHO_SEAFLOOR = 2700

/** Simple-to-complex transition final diameter (Eq. 27). */
export const D_COMPLEX_M = 3200
export const EARTH_VOLUME_M3 = 1.1e21

export const J_PER_MT = 4.184e15
export const J_PER_KT = 4.184e12

export const LUMINOUS_EFFICIENCY = 3e-3
export const STEFAN_BOLTZMANN = 5.67e-8
export const FIREBALL_T_K = 3000
export const FIREBALL_MIN_SPEED_MS = 15_000
export const MELT_MIN_SPEED_MS = 12_000

export const SEISMIC_WAVE_SPEED_MS = 5000

export const P_AMBIENT_PA = 1e5
export const SOUND_SPEED_MS = 330
export const SPEED_OF_LIGHT_MS = 299_792_458

/** Ballistic ejecta arrival (Eq. 49) stated valid below this range. */
export const EJECTA_MAX_RANGE_M = 10_000e3
/** Below this impact energy most ejecta beyond the fireball is blocked by the atmosphere. */
export const EJECTA_BLOCKED_BELOW_MT = 200
