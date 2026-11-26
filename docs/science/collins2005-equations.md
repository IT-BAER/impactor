# Collins, Melosh & Marcus (2005): Earth Impact Effects Program, equation reference

Transcription for implementers working offline. Equations are copied with their original numbers; `*` after a number means the paper marks it as implemented in the program. Plain-text math: `^` power, `sqrt()`, `ln` natural log, `log10`, `exp`, `e` Euler's number, angles in radians in code unless stated.

Sources (all reached 2026-11-26):

- Paper + errata, one PDF: https://impact.ese.ic.ac.uk/static/effects.pdf (30 pages: paper pp. 817-840, then "Errata and Improvements in Earth Impact Effects Program", G. Collins & J. Melosh, 13 May 2013, PDF pp. 25-30). Citation: Collins G. S., Melosh H. J., Marcus R. A. (2005) Meteoritics & Planetary Science 40(6):817-840, doi:10.1111/j.1945-5100.2005.tb00157.x.
- Live calculator source (Flask port, deployed at https://impact.ese.ic.ac.uk): https://github.com/ImperialCollegeLondon/impact, Apache-2.0, HEAD d65be5d (2026-10-30), file `impact.py`. Deviations between that code and the paper are listed in section 14.
- Air-blast update: Collins G. S., Lynch E., McAdam R., Davison T. M. (2017) "A numerical assessment of simple airblast models of impact airbursts", MAPS 52(8):1542-1560, doi:10.1111/maps.12873 (open access).
- Failed: the URL `https://impact.ese.ic.ac.uk/ImpactEarth/ImpactEffects/effects.pdf` returns 404; the NASA ADS full-text link returned HTTP 500; the old `cgi-bin/impact.cgi` returns 404 (legacy `crater.cgi` outputs survive only in the Wayback Machine).

Equations 60 and 61 do not exist in the paper (numbering jumps from 59 to 62).

---

## 0. Inputs, symbols, global constants

| Symbol | Meaning | Unit |
|---|---|---|
| L0 (also L) | impactor diameter before entry | m |
| rho_i | impactor density | kg/m^3 |
| v0 | impactor velocity at top of atmosphere | m/s |
| theta | impact angle measured from the horizontal (90 = vertical) | deg |
| rho_t | target density | kg/m^3 |
| r | distance from impact point (great-circle) | m (km where noted) |
| dw | water depth (water targets) | m |
| m_i | impactor mass = (pi/6) rho_i L0^3 | kg |
| g_E, g | surface gravity = 9.8 | m/s^2 |
| R_E | Earth radius = 6370 km in the paper's equations (6371 or 6370 in the live code) | km |
| Delta | epicentral angle = r / R_E | rad (degrees where noted) |
| E | impact energy | J |
| E_Mt | energy in megatons TNT, 1 Mt = 4.18e15 J (paper Eq. 3); Table 6 caption uses 4.2e15 J; live code uses 4.186e15 J (energy) and 4.184e15 J (templates) | Mt |
| E_kt | energy in kilotons TNT (1 kt = 4.18e12 J; live code 4.186e12 J) | kt |

Target options in the paper: sedimentary rock rho_t = 2500 kg/m^3; crystalline rock rho_t = 2750 kg/m^3; water of depth dw (rho_w = 1000 kg/m^3) over crystalline rock (seafloor treated as rho_t = 2700 kg/m^3).

Impactor density presets offered by the program (paper text): ice 1000, porous rock 1500, dense rock 3000, iron 8000 kg/m^3.

---

## 1. Energy

(1*) E = (1/2) m_i v0^2 = (pi/12) rho_i L0^3 v0^2

The live code uses the relativistic form when v exceeds 75000 km/s (gamma = 1/sqrt(1 - v^2/c^2)); irrelevant for real impacts.

## 2. Recurrence interval

(2) N(>L) ≈ 1148 L_km^-2.354   [cumulative number of NEOs larger than L, L in km]

(3*) T_RE ≈ 109 E_Mt^0.78   [years; average interval between impacts of energy >= E anywhere on Earth; 1 Mt = 4.18e15 J]

Probability that a given NEO collides with Earth ≈ 1.6e-9 per year (paper text).

(4*) as printed in the paper: T_RL = (T_RE / 2)(1 - cos Delta)
(4) corrected in the 2013 errata: T_RL = T_RE / ( 2 (1 - cos Delta) )
T_RL = recurrence interval of an impact of energy E within distance r (Delta = r/R_E) of a given location.

Live code (section 14) replaced Eq. 3 with a Bland & Artemieva (2006) mass-based fit.

---

## 3. Atmospheric entry

Atmosphere: exponential, scale height H = 8 km, surface density rho_0 = 1 kg/m^3.

(5) rho(z) = rho_0 exp(-z/H)

Drag coefficient C_D = 2. Altitude z measured upward from the surface.

(6) dv/dt = -(3 rho(z) C_D) / (4 rho_i L0) v^2

(7) d(ln v)/dz = 3 rho(z) C_D / (4 rho_i L0 sin theta)

(8*) v(z) = v0 exp{ -3 rho(z) C_D H / (4 rho_i L0 sin theta) }   [intact impactor, no ablation, no deformation]

### 3.1 Strength and breakup altitude

(9*) log10(Y_i) = 2.107 + 0.0624 sqrt(rho_i)   [Y_i in Pa, rho_i in kg/m^3; fit to Chyba et al. 1993 strengths; valid ~1000-8000 kg/m^3, gives ~130 Pa at zero density]

(10) Y_i = rho(z*) v^2(z*)   [breakup when ram pressure equals strength]

(11*) z* ≈ -H [ ln( Y_i / (rho_0 v0^2) ) + 1.308 - 0.314 I_f - 1.303 sqrt(1 - I_f) ]

(12*) I_f = 4.07 C_D H Y_i / (rho_i L0 v0^2 sin theta)

- If I_f >= 1 the impactor reaches the surface intact; its surface velocity comes from Eq. 8 with z = 0 (live code: max of Eq. 8 result and terminal velocity).
- If I_f < 1 it breaks up at altitude z* given by Eq. 11.

### 3.2 Pancake (post-breakup spreading)

(13) d^2L/dt^2 = C_D P_s / (rho_i L) = C_D rho(z) v^2(z) / (rho_i L)

(14) L d^2L/dz^2 = C_D rho(z) / (rho_i sin^2 theta)

(15*) L(z) = L0 sqrt( 1 + (2H/l)^2 ( exp{(z* - z)/(2H)} - 1 )^2 )

(16*) l = L0 sin theta sqrt( rho_i / (C_D rho(z*)) )   [dispersion length scale]

(17*) v(z) = v(z*) exp{ -(3/4) ( C_D rho(z*) / (rho_i L0^3 sin theta) ) * Integral_z^{z*} exp((z* - z)/H) L^2(z) dz }

Pancake factor f_p = L(z_b)/L0 = 7 (the paper notes literature values 2-4 and 5-10; 7 chosen).

### 3.3 Airburst altitude

(18*) z_b = z* - 2H ln[ 1 + (l / (2H)) sqrt(f_p^2 - 1) ]

If z_b > 0 the event is an airburst. Velocity at z_b uses Eq. 17 with:

(19*) Integral_{z_b}^{z*} exp((z* - z)/H) L^2(z) dz = (l L0^2 / 24) alpha [ 8 (3 + alpha^2) + 3 alpha (l/H)(2 + alpha^2) ],  alpha = sqrt(f_p^2 - 1)

For an airburst the program reports a residual surface velocity: the larger of the terminal velocity of a fragment of diameter L0/2 and the velocity of the swarm from Eq. 17 (paper text).

If z_b <= 0 (swarm reaches the ground before spreading to f_p L0), the velocity at the surface uses Eq. 17 with the integral from 0 to z*:

(20) as printed: Integral_0^{z*} exp((z* - z)/H) L^2(z) dz = (H^3 L0^2 / (3 l^2)) ( 34 + (l/H)^2 e^{z*/H} + 6 e^{2z*/H} - 16 e^{3z*/(2H)} - 3 (l/H)^2 - 2 )

(20) corrected in the 2013 errata:
Integral_0^{z*} exp((z* - z)/H) L^2(z) dz = (H^3 L0^2 / (3 l^2)) { 3 [ 4 + (l/H)^2 ] e^{z*/H} + 6 e^{2z*/H} - 16 e^{3z*/(2H)} - 3 (l/H)^2 - 2 }

Crater field instead of a single crater: if the dispersed swarm diameter at the surface (L(0)/sin theta, called "dispersion" in the code) is >= the transient crater diameter, the program reports a crater field (live code halves Dtc in that case, section 14).

The entry calculation is applied only to impactors smaller than ~1 km; larger ones are assumed to be unaffected by the atmosphere (paper text).

Energy deposited in the atmosphere (live code): E_atm = (1/2) m_i (v0^2 - v_surface^2).

---

## 4. Crater

### 4.1 Transient crater (pi-group scaling)

(21*) D_tc = 1.161 (rho_i / rho_t)^(1/3) L^0.78 v_i^0.44 g_E^-0.22 sin^(1/3) theta   [all SI: m, kg/m^3, m/s]

- v_i = velocity at the surface (after entry).
- Constant 1.161 for rock targets; 1.365 for the crater in a water layer (section 4.6). Literature constants range ~0.8-1.5.

(25*) d_tc = D_tc / (2 sqrt(2))   [transient crater depth; = D_tc/2.828]

### 4.2 Simple craters (D_tc <= 2.56 km)

(22*) D_fr ≈ 1.25 D_tc

(23*) V_br ≈ 0.032 D_fr^3   [breccia lens volume]

(48*) h_fr = 0.07 D_tc^4 / D_fr^3   [final rim height; the paper text calls this "Equation 31" in one place, a typo for the ejecta-derived relation]

(24*) t_br = 2.8 V_br ( (d_tc + h_fr) / (d_tc D_fr^2) )   [breccia lens thickness]

(26*) d_fr = d_tc + h_fr - t_br   [final crater depth, rim to floor]

### 4.3 Complex craters (D_tc > 2.56 km, i.e. D_fr > D_c)

(27*) D_fr = 1.17 D_tc^1.13 / D_c^0.13,  D_c = 3.2 km   [both D in km]

(28*) as printed: d_fr = 0.4 D_fr^0.3   [km]

(28) replaced in the 2013 errata ("Crater depth"): the lunar fit d_fr = 1.04 D_fr^0.301 (km) is scaled by dividing the constant by 0.7 g_earth/g_moon (≈ 3.5):
d_fr = 0.294 D_fr^0.301   [km; ≈ 74% of the old value]
Live code: depth_m = 37 D_fr_m^0.301 (equivalent: 294 / 1000^0.301 = 36.8).

Simple/complex threshold in live code: complex if 1.25 D_tc >= 3200 m.

### 4.4 Melt

(29) V_m = 0.25 (v_i^2 / epsilon_m) V_i   [epsilon_m = 5.2 MJ/kg specific internal energy of melting for granite; target density 2700 kg/m^3 assumed]

(30*) V_m = 8.9e-12 E sin theta   [m^3, E in J]

- Applied only for v_i > 12 km/s (no melt below).
- For ice impactors melt volume is ~10x larger (paper text, not applied).
- Overestimates melt by ~2x at theta <= 15 deg.
- If D_tc > 1500 km, melt volume exceeds transient crater volume: the program reports a "melt province" instead of a melt sheet.

(31*) t_m = 4 V_m / (pi D_tc^2)   [average melt sheet thickness, assuming half of melt stays in crater]

Live code: melt km^3 = 8.9e-21 E sin theta (E in J), capped at Earth's volume 1.1e12 km^3; melt_thickness = V_melt / (pi (D_tc/2)^2).

### 4.5 Transient crater volume, rim, ejecta-thickness relations (used for Eq. 47/48)

(45) D_tr = D_tc sqrt( (d_tc + h_tr) / d_tc )   [diameter at the rim crest]

(46) V_tc = pi D_tc^3 / (16 sqrt(2))   [transient crater volume (paraboloid)]; this gives h_tr = D_tc / 14.1 (transient rim height)

### 4.6 Water-covered targets

(65*) v_i|seafloor = v_i|surface exp{ -3 rho_w C_D d_w / (2 rho_i L sin theta) },  C_D = 0.877 (drag of a sphere in water), rho_w = 1000 kg/m^3

- Crater in the water: Eq. 21 with constant 1.365, v_i = v_i|surface, rho_t = rho_w = 1000.
- Crater in the seafloor: Eq. 21 with constant 1.161, v_i = v_i|seafloor, rho_t = 2700.
- Thermal radiation and air blast use E = E_surface (energy at the water surface).
- Seismic and ejecta use E = E_seafloor (kinetic energy on reaching the seafloor).
- Tsunami: see `tsunami-sources.md` (errata 2013 section 2.3, not in the 2005 paper).

---

## 5. Thermal radiation

Fireball forms only for v_i >= 15 km/s (no fireball below).

(32*) R_f* = 0.002 E^(1/3)   [m, E in J; fireball radius at time of maximum radiation; derived from R_f* ≈ 13 L0 for rho_i = 2700, v = 20 km/s]

(33*) T_t = R_f* / v_i   [time of maximum thermal radiation, s]

(34*) Phi = eta E / (2 pi r^2)   [thermal exposure, J/m^2; eta = luminous efficiency = 3e-3 (range 1e-4 to 1e-2)]

(35*) tau_t = eta E / (2 pi R_f*^2 sigma T*^4)   [duration of irradiation, s; sigma = 5.67e-8 W m^-2 K^-4, T* = 3000 K]

Horizon correction (fraction of fireball visible):

(36*) f = (2/pi) ( delta - (h / R_f*) sin delta )

(37*) h = (1 - cos Delta) R_E,   delta = arccos(h / R_f*)

- If h >= R_f* the fireball is entirely below the horizon (f = 0).
- Exposure at distance = f * Phi.

(38) Phi_ignition ≈ T_ignition rho c_p sqrt(kappa tau_t)

(39*) Phi_ignition(E) = Phi_ignition(1 Mt) E_Mt^(1/6)

### Table 1. Thermal exposure required to ignite materials / burn skin, for a 1 Mt explosion (MJ/m^2)

| Material / effect | Phi_ignition (1 Mt), MJ/m^2 |
|---|---|
| Clothing | 1.0 |
| Plywood | 0.67 |
| Grass | 0.38 |
| Newspaper | 0.33 |
| Deciduous trees | 0.25 |
| Third degree burns | 0.42 |
| Second degree burns | 0.25 |
| First degree burns | 0.13 |

(Paper Table 1 source: Glasstone & Dolan 1977.) Scale by E_Mt^(1/6) per Eq. 39.

Live code extra outputs: fireball apparent size relative to the sun and radiant flux relative to the sun; brightness = (R_f - h)/(4.4e-3 r) and flux = Phi / (tau * 1000), where 4.4e-3 is the angular radius of the sun (rad) and 1000 W/m^2 the solar flux (constants from code, not printed in the paper).

The model ignores weather and altitude-dependent atmospheric absorption; the paper (citing Glasstone & Dolan) treats it as an upper estimate that is fairly reliable within half the visibility range.

---

## 6. Seismic effects

Seismic efficiency 1e-4 (range 1e-5 to 1e-3).

(40*) M = 0.67 log10 E - 5.87   [E = kinetic energy in J; Gutenberg-Richter magnitude]

Effective magnitude at distance r (r_km in km, Delta in degrees for 41c per the code):

(41a*) M_eff = M - 0.0238 r_km              for r_km < 60
(41b*) M_eff = M - 0.0048 r_km - 1.1644     for 60 <= r_km < 700
(41c*) M_eff = M - 1.66 log10 Delta - 6.399 for r_km >= 700

UNCLEAR: the three branches are not continuous. At 60 km, 41a gives M - 1.428 and 41b gives M - 1.452. At 700 km (Delta = 6.30 deg), 41b gives M - 4.524 and 41c gives M - 7.725. Inferred from the printed constants; the paper does not discuss it.

(42*) T_s = r_km / 5   [arrival time of major seismic shaking, s; 5 km/s surface wave speed]

### Table 2. Seismic magnitude / Modified Mercalli Intensity (based on Richter 1958)

| Richter magnitude (effective) | MMI |
|---|---|
| 0-1 | - (none) |
| 1-2 | I |
| 2-3 | I-II |
| 3-4 | III-IV |
| 4-5 | IV-V |
| 5-6 | VI-VII |
| 6-7 | VII-VIII |
| 7-8 | IX-X |
| 8-9 | X-XI |
| 9+ | XII |

### Table 3. Abbreviated Modified Mercalli scale (paraphrased, not verbatim)

| MMI | Paraphrase |
|---|---|
| I | Felt by almost nobody, only under ideal conditions. |
| II | Felt by a few people at rest, mostly on upper floors. |
| III | Clearly felt indoors; parked cars sway a little; like a passing truck. |
| IV | Felt indoors by many; dishes, windows, doors rattle; parked cars rock. |
| V | Felt by nearly all; some dishes and windows break; unstable objects fall. |
| VI | Felt by all; heavy furniture moves; some plaster falls; slight damage. |
| VII | Negligible damage to well-designed buildings, considerable damage to poorly built ones; chimneys break. |
| VIII | Considerable damage and partial collapse of ordinary buildings; chimneys, stacks, monuments fall. |
| IX | Damage considerable even to designed structures; buildings shift off foundations; ground cracks; pipes break. |
| X | Most masonry and frame structures destroyed; landslides; rails bent slightly. |
| XI | As X, rails bent greatly, underground pipelines out of service. |
| XII | Near-total damage; objects thrown into the air. |

Live code MMI mapping (from M_eff): >=9 "X-XII", >=8 "X-XI", >=7 "IX-X", >=6 "VII-VIII", >=5 "VI-VII", >=4 "IV-V", >=3 "III-IV", >=2 "I-II", else "I". Differs from Table 2 at 9+ (code X-XII, paper XII) and below 2 (code I).

---

## 7. Ejecta

(43) t_e = (h_tr / 8) (D_tr / r)^3   [ejecta thickness at distance r from crater centre; the exponent varies -2.5 to -3.5 in the literature; "d_tr" in the printed equation is the rim diameter D_tr]

(44) V_e = (h_tr D_tr^3 / 8) Integral_{D_tr/2}^{inf} 2 pi r dr / r^3 + Integral_{D_tc/2}^{D_tr/2} 2 pi r ( 4 d_tc r^2 / D_tc^2 - d_tc ) dr
       = (pi/2) ( h_tr D_tr^2 + d_tc [ (D_tr^4 - D_tc^4) / (4 D_tc^2) - (D_tr^2 - D_tc^2) / 2 ] )

(Eq. 45 and Eq. 46 in section 4.5 close the system; setting V_e = V_tc gives h_tr = D_tc / 14.1.)

(47*) t_e = D_tc^4 / (112 r^3)   [ejecta thickness, m; r from crater centre]

(48*) h_fr = 0.07 D_tc^4 / D_fr^3   [final rim height]

Ejecta arrival time (ballistic, ejection angle 45 deg, Ahrens & O'Keefe 1978):

(49*) T_e = ( 2 a^1.5 / sqrt(g_E R_E^2) ) [ 2 arctan( sqrt((1 - e)/(1 + e)) tan(Delta/4) ) - e sqrt(1 - e^2) sin(Delta/2) / (1 + e cos(Delta/2)) ]

(50*) e^2 = (1/2) [ ( v_e^2 / (g_E R_E) - 1 )^2 + 1 ]   [e is taken negative when v_e^2/(g_E R_E) <= 1]

(51*) a = v_e^2 / ( 2 g_E (1 - e^2) )   [semi-major axis]

(52*) v_e^2 = 2 g_E R_E tan(Delta/2) / (1 + tan(Delta/2))   [ejection velocity to reach angular distance Delta]

- Valid below ~10,000 km.
- If T_e > 1 h, the program reports that the material arriving is condensed vapour (fine dust) rather than ballistic ejecta.
- Eq. 49 as implemented in code (phi = r/(2R)): T = 2 a^1.5 / sqrt(g R^2) * [ 2 atan( sqrt((1-e)/(1+e)) tan(phi/2) ) - e sqrt(1-e^2) sin(phi) / (1 + e cos(phi)) ], identical to Eq. 49 since phi = Delta/2.

Mean fragment size:

(53*) d = d_c ( D_fr / (2 r_km) )^alpha,  alpha = 2.65,  d_c = 2400 (D_fr / 2)^-1.62   [D_fr and r in km; d and d_c in m]

Not computed within 2 crater radii (paper text). Ejecta deposit is reported as "blocked by the atmosphere" when E < 200 Mt and the observer is beyond the fireball radius R_f*.

Live code ejecta description order: blocked (E < 200 Mt and r > R_f); inside transient crater; inside final crater; arrival >= 3600 s gives condensed-vapour text; thickness < 1 micrometre gives "almost no ejecta"; continuous deposit if r <= 1.5 D_fr, otherwise fine dusting.

---

## 8. Air blast

All relations are scaled from a 1 kt nuclear explosion (Glasstone & Dolan 1977). Scaled distances:

(57*) r_1 = r / E_kt^(1/3),   z_b1 = z_b / E_kt^(1/3)   [r_1 in m per kt^(1/3)]

### 8.1 Surface burst (and Mach region)

(54*) p = (p_x r_x / (4 r_1)) ( 1 + 3 (r_x / r_1)^1.3 )   [p in Pa; p_x = 75000 Pa, r_x = 290 m for a 1 kt surface burst]

For an airburst inside the Mach-reflection region: r_x = 289 + 0.65 z_b1 (paper); live code uses 290 + 0.65 z_b1.

### 8.2 Airburst, regular reflection region

(55*) p = p_0 exp(-beta r_1)

(56a*) p_0 = 3.14e11 z_b1^-2.6   [Pa]
(56b*) beta = 34.87 z_b1^-1.73

(58*) r_m1 = 550 z_b1 / (1.2 (550 - z_b1))   [scaled distance where the Mach region begins]

- For a surface burst r_m1 = 0 (Mach region everywhere).
- For z_b1 >= 550 m there is no Mach region (only regular reflection).
- Observer at r_1 < r_m1: Eq. 55-56 (regular reflection). Observer at r_1 >= r_m1: Eq. 54 with the r_x above.

### 8.3 Wind velocity

(59*) u = (5 p / (7 P_0)) c_0 / (1 + 6 p / (7 P_0))^0.5   [P_0 = 1e5 Pa ambient pressure, c_0 ≈ 330 m/s sound speed]

Trees: ~30% blown down above 40 m/s, up to 90% above 62 m/s (paper text).

### 8.4 Arrival time

(62) T_b = Integral_0^r dr / U(r)

(63) U(r) = c_0 ( 1 + 6 p(r) / (7 P_0) )^0.5   [shock front velocity]

(64*) T_b = r / c_0   [approximation used by the program]

Live code uses the slant range sqrt(r^2 + z_b^2) / 330 for airbursts.

### Table 4. Air blast damage (data from Glasstone & Dolan 1977), 1 kt explosion

| d1 (m from 1 kt) | p (Pa) | Damage |
|---|---|---|
| 126 | 426000 | Cars and trucks largely displaced and grossly distorted, need rebuilding before use. |
| 133 | 379000 | Highway girder bridges collapse. |
| 149 | 297000 | Cars and trucks overturned and displaced, need major repairs. |
| 155 | 273000 | Multistory steel-framed office buildings: extreme frame distortion, incipient collapse. |
| 229 | 121000 | Highway truss bridges collapse. |
| 251 | 100000 | Highway truss bridges: substantial distortion of bracing. |
| 389 | 42600 | Multistory wall-bearing buildings collapse. |
| 411 | 38500 | Multistory wall-bearing buildings: severe cracking, interior partitions blown down. |
| 502 | 26800 | Wood frame buildings almost completely collapse. |
| 549 | 22900 | Wood frame buildings: interior partitions blown down, roof severely damaged. |
| 1160 | 6900 | Glass windows shatter. |

Live code damage thresholds (Pa) actually printed: glass "will shatter" >= 6900, "may shatter" >= 690; vehicles 426000 / 297000; trees "up to 90%" down if wind u >= 62 m/s, otherwise "about 30%" down if p >= 297000 Pa (the template uses an overpressure test, not the paper's 40 m/s wind threshold); wall-bearing 42600 / 38500; wood frame 26800 / 22900; steel frame 273000; truss bridges 121000 / 100000; girder bridges 379000. Sound level printed as 20 log10(p) dB.

Air blast overpressure is overestimated by a factor of 2-5 for energies above ~10000 Mt (paper text; finite atmosphere).

### 8.5 Collins et al. (2017) airburst update (used by the live code)

Eq. 7 of Collins et al. 2017 (1 kt, p in Pa, distances in m, scaled per Eq. 57):

p(r) = 3.14e11 (r^2 + z_b^2)^(-1.3) + 1.8e7 (r^2 + z_b^2)^(-0.565)

(printed as exponents -2.6/2 and -1.13/2). Live code: regular-reflection region uses this formula with scaled r_1, z_b1; Mach region uses Eq. 54 with r_cross = 290 + 0.65 z_b1, p_cross = 75000 Pa; between them a linear blend over a band d_smooth = 0.00328 z_b1^2.

Other 2017 changes:
- Airburst blast energy = max(impact energy remaining, energy deposited in atmosphere) per the paper; live code uses E_atm for an airburst and max(E_atm, E_surface) otherwise.
- Within 3 z_b of ground zero the printed overpressure is a range p .. 2p.
- Example from the paper: Chelyabinsk ground-zero overpressure goes from about 0.1 kPa (2005 model) to about 1 kPa.

Burst altitude percentiles (Collins 2017 Eqs. 6a-c, km, E in Mt, log = log10):
- z_b,1% = 13 - 6.04 log E_Mt - 0.88 (log E_Mt)^2
- z_b,50% = 25.7 - 7.83 log E_Mt - 0.31 (log E_Mt)^2
- z_b,99% = 47.9 - 8.43 log E_Mt - 0.03 (log E_Mt)^2

---

## 9. Global effects

- Linear momentum ratio M_i / M_E, with M_i = m_i v_i and M_E = m_E v_E. Paper values: m_E = 5.83e24 kg (as printed; live code 5.97e24), v_E = 29.78 km/s.
- Angular momentum ratio Gamma_i / Gamma_E, with Gamma_i = m_i v_i R_E cos theta and Gamma_E = 5.86e33 (printed unit "kg m3 s-1"; UNCLEAR: should be kg m^2 s^-1).
- Volume ratio V_tc / V_E:
  - > 0.5: Earth completely disrupted.
  - 0.1-0.5: strongly disturbed, loses little mass.
  - Otherwise: not strongly disturbed, loses negligible mass.

### Table 5. Global implications of an impact event

| Ratio | Qualitative global change |
|---|---|
| M_i/M_E < 0.001 | No noticeable change in orbit. |
| 0.001 < M_i/M_E < 0.01 | Noticeable change in orbit. |
| 0.01 < M_i/M_E < 0.1 | Substantial change in orbit. |
| M_i/M_E > 0.1 | Totally changes orbit. |
| Gamma_i/Gamma_E < 0.01 | No noticeable change in rotation period and tilt of axis. |
| 0.01 < Gamma_i/Gamma_E < 0.1 | Noticeable change in rotation period and tilt of axis. |
| 0.1 < Gamma_i/Gamma_E < 1.0 | Substantial change in rotation period and tilt of axis. |
| Gamma_i/Gamma_E > 1.0 | Totally changes rotation period and tilt of axis. |

### Length of day (2013 errata, section 2.1)

- (E3) Delta_L = r x m_i v_i   [r = position vector of the impact site]
- (E4) 2 pi I_E ( 1/(T_E + Delta_T_E) - 1/T_E ) = m_i v_i R_E cos theta,   I_E = (2/5) M_E R_E^2
- (E5) ( 1/(T_E + Delta_T_E) - 1/T_E ) = (5 / (4 pi R_E)) (m_i / M_E) v_i cos theta
- (E6) Delta_T_E = (5 / (4 pi R_E)) (m_i / M_E) cos(theta) v_i T_E^2   [R_E m, M_E kg, T_E s; for Delta_T_E << T_E]

The errata notes the formula gives its maximum for a grazing impact (theta = 0), which is unphysical; the realistic maximum is near 15 deg.

Live code: trot_change = (1.25/pi)(m/M_E) cos theta / R_E * v * 86400^2, with v in km/s and R_E in km. 5/(4 pi) = 1.25/pi. Unit consistency is as in the code; port with SI units per E6.

---

## 10. Table 6. Example results 200 km from Los Angeles (theta = 45 deg)

Scenarios (paper text):
1. 40 m iron (8000 kg/m^3) at 20 km/s into sedimentary rock (2500), Barringer-like.
2. 1.75 km stony (2700) at 20 km/s into crystalline rock (2750), Ries-like.
3. 18 km stony (2700) at 20 km/s into crystalline rock, Chicxulub-like.

| Quantity (equations) | 0.04 km iron | 1.75 km | 18 km |
|---|---|---|---|
| % reduction in velocity during entry (9, 11, 12, 15, 16, 17, 20) | 50 | - | - |
| Impact energy, J (1) | 1.3e16 | 1.5e21 | 1.65e24 |
| Impact energy, Mt (1 Mt = 4.2e15 J) | 3.2 | 3.6e5 | 3.9e8 |
| Recurrence interval, years, whole Earth (3) | 1000 (a) | 2.1e6 | 4.6e8 |
| Final crater diameter, km (21 and 22 or 27) | 1.2 (simple) | 23.7 (complex) | 186 (complex) |
| Fireball radius, km (32) | - | 23 | 236 |
| Time at which radiation begins, s (33) | - | 1.2 | - |
| Thermal exposure, MJ/m^2 (34, 36, 37) | - | 14.8 | - |
| Duration of irradiation, s (35) | - | 300 | - |
| Thermal damage (39, Table 1) | no fireball, low velocity | third degree burns, many combustibles ignite | inside fireball radius, everything incinerated |
| Seismic arrival, s (42) | 40 | 40 | 40 |
| Richter magnitude (40) | 4.9 | 8.3 | 10.4 |
| MMI (41, Tables 2-3) | I-II (III) (b) | VII-VIII (VIII) (b) | X-XI (XI) (b) |
| Ejecta arrival, s (49-52) | ejecta blocked by atmosphere | 206 | 206 |
| Average ejecta thickness, m (47) | - | .09 | 137 |
| Mean fragment diameter, cm (53) | - | 2.4 | - |
| Air blast arrival, s (64) | 606 | 606 | 606 |
| Peak overpressure, bars (54, 57) | 0.004 | 0.80 | 77 |
| Max wind velocity, m/s (59) | 0.96 | 145 | 2220 |
| Air blast damage (Table 4) | insufficient to cause damage | wooden and tall unstable buildings collapse; glass shatters; 90% trees down | almost all buildings and bridges collapse; vehicles damaged and overturned; 90% trees down |

Footnotes: (a) recurrence based on energy alone; iron asteroids are ~5% of NEOs, so the real interval for this case is ~20x longer. (b) values in parentheses are seismic intensity estimates after Toon et al. (1997).

Second worked example in the text (paraphrased): a ~75 m stony asteroid (2000 kg/m^3) over Los Angeles (recurrence ~900 years) begins to break up at ~66 km, bursts at ~5 km, and its blast blows down 90% of trees out to ~15 km, comparable to Tunguska.

---

## 11. Validity ranges and stated limitations (paper text, paraphrased)

- Single spherical impactor; no ablation; flat-Earth exponential atmosphere with H = 8 km.
- Strength formula valid for 1000-8000 kg/m^3.
- Entry model applied only for L0 < ~1 km.
- Crater scaling constants uncertain within ~0.8-1.5 (Eq. 21).
- Melt only for v > 12 km/s; ~2x overestimate at theta <= 15 deg; ~10x underestimate for ice impactors.
- Fireball only for v >= 15 km/s; luminous efficiency uncertain over two orders of magnitude (1e-4 to 1e-2).
- Seismic efficiency uncertain 1e-5 to 1e-3; impact seismic waves differ in structure from earthquakes.
- Ejecta thickness exponent -2.5 to -3.5; ballistic arrival valid below ~10,000 km; fragment size not computed within 2 crater radii.
- Air blast from nuclear-test data; overestimated 2-5x above ~10000 Mt.
- No global environmental (climate, dust, fire, chemistry) estimates.
- Thermal model ignores weather; treated as an upper estimate.

---

## 12. Errata summary (2013 document on the EIEP site)

1. Eq. 4 corrected: T_RL = T_RE / (2 (1 - cos Delta)).
2. Eq. 20 corrected (section 3.3 above).
3. New length-of-day calculation (section 9).
4. Complex crater depth changed from 0.4 D^0.3 to 0.294 D^0.301 (km).
5. New tsunami estimate (rim wave, collapse wave, arrival time): fully transcribed in `tsunami-sources.md`.

Air-blast changes came later (Collins et al. 2017, section 8.5), not in the errata PDF.

---

## 13. Constants used by the live code (impact.py, HEAD d65be5d)

| Name | Value |
|---|---|
| EARTH_RADIUS_KM | 6371 (6370 inside thermal and seismic functions) |
| EARTH_MASS | 5.97e24 kg |
| EARTH_VOLUME | 1.1e12 km^3 |
| EARTH_LINEAR_MOMENTUM | 1.794e32 kg m/s |
| EARTH_ANGULAR_MOMENTUM | 5.86e33 |
| RHO_SURFACE | 1 kg/m^3 |
| SCALE_HEIGHT | 8000 m |
| PANCAKE_FACTOR | 7 |
| G | 9.8 m/s^2 |
| CD | 2 |
| MELT_COEFFICIENT | 8.9e-21 km^3/J |
| PO | 1e5 Pa |
| r_cross0 / op_cross / c | 290 m / 75000 Pa / 330 m/s |
| Fireball | R_f = 2e-6 E^(1/3) km, eta = 3e-3, T* = 3000 K |
| Target density | water 1000, sedimentary 2500, crystalline 2700 (paper: 2750) |

## 14. Live code deviations from the 2005 paper (the reference cases come from this code)

1. Recurrence (Bland & Artemieva 2006 fit by mass m in kg, years):
   - m < 3: 10^-4.568 m^0.480
   - m < 1.7e10: 10^-4.739 m^0.926
   - m < 3.3e12: 10^0.922 m^0.373
   - m < 8.4e14: 10^-0.086 m^0.454
   - otherwise: 10^-3.352 m^0.672
   - then the result is replaced by max(that, 110 E_Mt^0.77).
2. Drag exponent factor: code uses av = 3 rho0 C_D H / (2 rho_i L0 sin theta), i.e. denominator 2 where Eq. 8 has 4. UNCLEAR: whether intentional; the reference cases include it.
3. I_f in code = 5.437 * av * Y/(rho0 v0^2) ≈ 8.155 C_D H Y / (rho_i L0 v0^2 sin theta), versus 4.07 in Eq. 12 (consequence of item 2: 5.437 * 3/2 = 8.155 = 2 * 4.0775). UNCLEAR: same origin as item 2.
4. Intact case: v_surface = max(v_terminal, v0 exp(-av)), with v_terminal = sqrt(2 rho_i L0 g / (3 rho0 C_D)) (terminal velocity of the whole body, not of L0/2).
5. Breakup case, code form:
   - zBU = -H ln(Y/(rho0 v0^2)) - H(1.308 - 0.314 I_f - 1.303 sqrt(1 - I_f))
   - vBU = v0 exp(-av exp(-zBU/H))
   - vFac = 0.75 sqrt(C_D rho0/rho_i) exp(-zBU/(2H))
   - Airburst (z_b > 0): v = vBU exp( -vFac (alpha/24)(24 + 8 alpha^2 + 6 alpha l/H + 3 alpha^3 l/H) )
   - Ground (z_b <= 0), with s = H/l: v = vBU exp( -vFac (s^3/3)( 3(4 + 1/s^2) e^{zBU/H} + 6 e^{2zBU/H} - 16 e^{3zBU/(2H)} - 3/s^2 - 2 ) ) (errata form of Eq. 20)
   - Dispersion = L0 sqrt(1 + 4 s^2 (e^{zBU/(2H)} - 1)^2).
6. Crater field: if dispersion >= D_tc, the code halves D_tc (D_tc /= 2) instead of only reporting a strewn field.
7. Complex threshold 1.25 D_tc >= 3200 m; complex depth 37 D^0.301 m (errata Eq. 9).
8. Seismic Eq. 41a in code: M_eff = M - 0.00238 r_km + 0.0658, i.e. log10(A) + 1.4 with A = 10^(M - (0.00238 r + 1.3342)); the paper prints 0.0238. UNCLEAR which is intended; the reference cases use the code value.
9. Seismic Eq. 41c in code: A = 20 * 10^(M - 1.66 log10 Delta_deg - 3.3) / 1000, M_eff = log10(A) + 1.4 = M - 1.66 log10 Delta_deg - 3.599 (paper: -6.399).
10. Thermal and seismic outputs are only shown for z_b <= 0 (no airburst).
11. Air blast regular region uses Collins 2017 Eq. 7 instead of Eq. 55-56 (section 8.5).
12. Template bugs:
    - The intact-impactor text prints a hard-coded "12.3 km/s" and "2.50 x 10^15 J".
    - The psi upper bound of the overpressure range repeats the lower value.
    - A water target with depth 0 prints "Ice".
    - Mt in templates uses 4.184e15 J.
13. Mass < 1 kg calls `print_noimpact()`, which is not defined in the repo: the server returns HTTP 500 (reference case `tiny_0p1m_ice_r10km`).
14. Map radii arrays are emitted in Earth radii (radians); `static/impact.js` multiplies by 1.274e7 * 0.5 = 6.37e6 m.
15. Tsunami: the Flask port computes only map radii (rim wave, 1/r), and prints no tsunami values in distance mode; see `tsunami-sources.md`.
