// Gravitational parameters (m^3/s^2): IERS 2010 for Earth and Sun, DE430 for the Moon.
// astronomy-engine itself uses Earth GM / 81.30056 = 4.90280e12 for the Moon.
export const GM_EARTH = 3.986004418e14
export const GM_MOON = 4.9028e12
export const GM_SUN = 1.32712440018e20

export const WGS84_A_M = 6_378_137
export const WGS84_F = 1 / 298.257223563
export const WGS84_E2 = WGS84_F * (2 - WGS84_F)

export const MOON_RADIUS_M = 1_737_400
/** Earth rotation rate about the true pole (IERS conventional value). */
export const OMEGA_EARTH_RAD_S = 7.292115e-5

/** Top of the atmosphere: Earth entry is the first downward crossing of this ellipsoidal height. */
export const ENTRY_HEIGHT_M = 100_000
export const MS_PER_S = 1000
