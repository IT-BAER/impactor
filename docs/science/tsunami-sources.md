# Impact tsunami: calculator equations and a solver initial condition

Reference for implementers working offline. Plain-text math: `^` power, `sqrt()`, `exp`, `ln`, `tanh`, `J0/J1/J2` Bessel functions of the first kind. All SI unless stated.

Contents:
1. What the current calculator (Flask port, impact.ese.ic.ac.uk) computes.
2. What the legacy calculator (crater.cgi, archived) printed, and the formulas that reproduce it.
3. The documented method: Collins & Melosh 2013 errata, Eqs. 10-22 (full transcription).
4. Wünnemann, Collins & Weiss (2010) amplitude bounds (Eqs. 1-10) and the older Hills / Toon scalings.
5. Shallow-water / linear-wave initial condition from an impact cavity (Ward & Asphaug 2000, 2003).
6. Validity limits and open points.

Sources:

| Source | How reached | Status |
|---|---|---|
| Collins & Melosh (2013) "Errata and Improvements in Earth Impact Effects Program", section 2.3 Tsunami hazard; appended to https://impact.ese.ic.ac.uk/static/effects.pdf (PDF pp. 27-29) | download | full text read |
| Flask port source, https://github.com/ImperialCollegeLondon/impact (Apache-2.0, HEAD d65be5d, 2026-10-30), `impact.py` `find_tsunami` | git clone | full code read |
| Legacy outputs, `https://impact.ese.ic.ac.uk/ImpactEarth/cgi-bin/crater.cgi?...` via Wayback Machine (8 captures 2020-2025, listed in section 2) | web.archive.org | measured |
| Wünnemann K., Collins G. S., Weiss R. (2010) Rev. Geophys. 48, RG4006, doi:10.1029/2009RG000308 | agupubs pdfdirect (open) | full text read |
| Ward S. N., Asphaug E. (2000) Icarus 145:64-78, doi:10.1006/icar.1999.6336 | sciencedirect | PAYWALLED: full text not obtained; abstract read (University of Arizona research portal record) |
| Ward S. N., Asphaug E. (2003) "Asteroid impact tsunami of 2880 March 16", Geophys. J. Int. 153:F6-F10, doi:10.1046/j.1365-246X.2003.01944.x | academic.oup.com PDF (free) | full text read; restates the WA2000 cavity initial condition |
| Kharif C., Pelinovsky E. (2005) "Asteroid impact tsunamis", C. R. Physique 6:361-366, doi:10.1016/j.crhy.2004.12.016 | comptes-rendus.academie-sciences.fr PDF | full text read; restates WA2000 Eqs. |

---

## 1. Current calculator (Flask port, live site)

In distance mode the live site prints NO tsunami values; only the map mode draws tsunami rings. Code, `impact.py`:

```python
def tsunami_radius(Rmax, Amax, Rexp, A, CraterRadiusFinal):
    radius = (Rmax / EARTH_RADIUS_KM) * (Amax / A) ** Rexp
    if radius > 0.5 * math.pi:
        radius = CraterRadiusFinal
    return radius

def find_tsunami(depth, wdiameter, CraterRadiusFinal):
    RimWaveExponent = 1.0
    MaxWaveRadius = 0.001 * wdiameter
    MaxWaveAmplitude = min(0.07 * wdiameter, depth)
    # radii computed for A = 1, 10, 100, 1000 m, each only if MaxWaveAmplitude > A
    # collapse-wave branch present but commented out:
    # shallowness = pdiameter / depth
    # if shallowness < 0.5:
    #     CollapseWaveExponent = 3.0 * math.exp(-0.8 * shallowness)
    #     CollapseWaveRadius = 0.0025 * wdiameter
    #     MaxCollapseWaveAmplitude = 0.06 * min_val(wdiameter / 2.828, depth)
    #     CollapseWaveAmplitude = MaxCollapseWaveAmplitude * (CollapseWaveRadius / distance) ** CollapseWaveExponent
```

`wdiameter` = transient crater diameter in the water D_tc,w (m), from Collins 2005 Eq. 21 with constant 1.365, rho_t = 1000, surface velocity. `depth` = water depth H (m). EARTH_RADIUS_KM = 6371; result in Earth radii (radians); the JS map multiplies by 6.37e6 m.

Equivalent closed form (rim wave only):

- A_max = min(0.07 D_tc,w, H)
- A(r) = A_max * D_tc,w / r   [r in m]
- Radius for amplitude A: r_A = D_tc,w * A_max / A

Artifact: if r_A exceeds pi/2 Earth radii (10,000 km), the code substitutes the final crater radius. This shows up in reference cases `ocean_1km_d1000_*`, `ocean_1km_d4000_*` and `ocean_5km_*` as 1 m (and 10 m) radii equal to the crater radius.

Check against the live reference cases (`eiep-reference-cases.json`, field `map_tsunamiRadii`, measured): ocean_100m_d100 gives 100 m * D_tc,w = 198075 m and ocean_100m_d1000 gives 0.07 D_tc,w^2 = 274678 m. Both imply D_tc,w = 1981 m (printed "2.0 km"), so the formula reproduces the live output.

No arrival time is computed by the Flask port.

---

## 2. Legacy calculator (crater.cgi, before the Flask port)

The legacy CGI printed a tsunami section for water targets: arrival time and an amplitude range. Eight archived outputs were fetched (all inputs below; full records in `eiep-reference-cases.json`, ids `legacy_<timestamp>`).

| Capture | L (m) | rho_i | v (km/s) | theta | H (m) | r (km) | printed D_tc,w | printed arrival | printed amplitude |
|---|---|---|---|---|---|---|---|---|---|
| 20250830224536 | 1610 (1 mile) | 1000 | 51 | 45 | 4000 | 322 | 27.3 km | 28.0 min | 8.2 to 163.0 m |
| 20250828163723 | 1000 | 1500 | 20 | 60 | 2000 | 100 | 15.3 km | 12.2 min | 82.1 to 164.0 m |
| 20201025020822 | 300 | 3000 | 25 | 45 | 3000 | 100 | 7.64 km | 11.8 min | 1.6 to 40.8 m |
| 20221104222313 | 1000 | 1500 | 20 | 45 | 5000 | 1000 | 14.3 km | 1.5 h | less than 14.3 m |
| 20220502111038 | 130 | 3000 | 20 | 45 | 100 | 10 | 3.03 km | 5.3 min | 15.1 to 30.3 m |
| 20220809170649 | 10000 | 3000 | 17 | 45 | 50 | 10 | 102 km | none | none (observer inside transient crater) |
| 20220502181129 | 110 | 3000 | 20 | 90 | 1000 | 100 | 3.22 km | 19.2 min | less than 7.3 m |
| 20220119074316 | 3000 | 1000 | 50 | 45 | 1000 | 1000 | 44.2 km | 2.8 h | 22.1 to 44.2 m |

Formulas that reproduce these numbers (Inferred: fitted by me to the printed values; the legacy source code was not available). D = printed D_tc,w:

**Upper amplitude (rim wave).** A_upper = min(0.07 D, H) * D / r. This is the same law as the Flask port. Computed values for the eight rows: 162.0, 163.9, 40.86, 14.31, 30.30, (none), 7.26, 44.20 m. Printed: 163.0, 164.0, 40.8, 14.3, 30.3, 7.3, 44.2 m. The residual differences fit the printed D being truncated to 3 digits (e.g. D = 27390 m gives 163.0 m).

Note: this differs from errata Eqs. 10-12 (A_max = D_tc/14.1 at R_rw = 3 D_tc/4, which gives 0.053 D^2/r). 0.07 is the rim-wave amplitude-to-wavelength ratio the errata quotes, and 1/14.1 = 0.0709.

**Lower amplitude, collapse wave (only when H > 2L, i.e. L/H < 0.5).** Errata Eqs. 13-15:
- A_cw = 0.06 min(D/2.828, H) * (2.5 D / r)^q
- q = 3 exp(-0.8 L/H)

Computed values: row 1, 8.23 m (printed 8.2); row 3, 1.655 m (printed 1.6).

When A_cw is tiny (rows 4 and 7: computed 0.060 m and 0.059 m), the page prints "less than A_upper" instead of a range. UNCLEAR: the exact cut-off is NOT FOUND; it lies between 0.06 m and 1.6 m.

**Lower amplitude, no collapse wave (H <= 2L).** The printed lower value is about A_upper / 2: rows 2, 5, 8 give 82.1/164.0, 15.1/30.3, 22.1/44.2. UNCLEAR: row 2 is 0.1 m above an exact half, so the true rule is not confirmed.

**Arrival time.** T = r / c with c = sqrt( (g lambda / (2 pi)) tanh(2 pi H / lambda) ), lambda = 2 D, g = 9.8. This is errata Eq. 16 with lambda = 2 D_tc,w. Computed: 28.03 min, 12.23 min, 11.75 min, 1.470 h, 5.33 min, (none), 19.19 min, 2.808 h. Printed: 28.0, 12.2, 11.8 min, 1.5 h, 5.3, 19.2 min, 2.8 h. All 7 match to display precision.

The errata's own upper bound, Eq. 22 (lambda = D_tc), gives 30.5 min for row 1, which does not match. Inferred: the legacy code used lambda = 2 D_tc.

---

## 3. Collins & Melosh (2013) errata, section 2.3 "Tsunami hazard" (full equation transcription)

Assumptions stated in the errata (paraphrased):
- Constant water depth along the path (the depth input).
- A rim wave is always generated.
- A collapse wave is generated only when H > 2L (water deeper than twice the impactor diameter).
- Rim waves are soliton-like with wavelength ~ D_tc.
- The collapse wave is treated as one soliton-like wave with wavelength ~ D_tc.

Symbols:
- D_tc: transient crater diameter in the water (Collins 2005 Eq. 21 with 1.365).
- d_tc: its depth = D_tc / 2.828.
- H: water depth.
- L: impactor diameter.
- r: distance.
- A: amplitude.
- lambda: wavelength.

### 3.1 Rim wave

(10) A_rw^max = h_tr = D_tc / 14.1   [transient crater rim height in the water]

The maximum is placed at R_rw = 3 D_tc / 4, half way between the transient crater rim and the edge of the zone where most ejecta lands.

(11) A_rw^max = min( D_tc / 14.1, H )

The rim wave decays as 1/r. The errata footnote notes some dependence on L/H, but 1/r is judged adequate.

(12) A_rw = A_rw^max ( R_rw / r )   for r > R_rw

For r < R_rw the program reports that the location is inside the wave-generation zone.

### 3.2 Collapse wave (reported only if H > 2L)

The zone of collapse-wave breaking extends to about 5 transient crater radii.

(13) A_cw^max = 0.06 min( d_tc, H ),  d_tc = D_tc / 2.828

The maximum is placed at R_cw = 5 D_tc / 2.

(14) A_cw = A_cw^max ( R_cw / r )^q   for r > R_cw

For r < R_cw the program reports that the location is inside the collapse-wave generation zone.

(15) q = 3 exp( -0.8 L / H )   for L/H < 0.5

### 3.3 Arrival time (surface gravity wave theory)

Small-amplitude phase speed (A << H, lambda):

(16) c = sqrt( (g lambda / (2 pi)) tanh(2 pi H / lambda) )

(17) c ≈ sqrt(g H)   [long-wave limit, lambda >> H]

(18) c ≈ sqrt( g lambda / (2 pi) )   [short-wave limit, lambda << H]

Finite amplitude:

(19) c ≈ sqrt(g H) ( 1 + A / (2H) )   [lambda >> H]

(20) c ≈ sqrt( (g lambda / (2 pi)) ( 1 + 2 pi^2 A^2 / lambda^2 ) )   [lambda << H]

Rim waves have a maximum amplitude-to-wavelength ratio of 0.07; collapse waves have a smaller one. Eqs. 19-20 bound the arrival time from below and Eq. 16 from above, using lambda ≈ D_tc:

(21) T_w^min = r / min( sqrt( 1.56 D_tc ( 1 + 39.5 (A / D_tc)^2 ) ),  sqrt(9.8 H) ( 1 + A / (2H) ) )

(22) T_w^max = r / sqrt( 1.56 D_tc tanh( 6.28 H / D_tc ) )

Here A is the maximum amplitude of the collapse or rim wave, 1.56 = g / (2 pi) and 39.5 = 4 pi^2. UNCLEAR: Eq. 21 is transcribed as printed (min of the two speeds in the denominator), although a lower bound on time would normally use the larger speed; the legacy outputs (section 2) follow Eq. 16 with lambda = 2 D_tc, not Eq. 21 or 22.

---

## 4. Wünnemann, Collins & Weiss (2010), Rev. Geophys. 48 RG4006

### 4.1 Projectile penetration and water crater

(1) (4/3) pi a^3 delta dU/dt = -C_D pi a^2 rho U^2,  C_D = 0.877

a = projectile radius, delta = projectile density, rho = water density, U = velocity.

(2) E/E0 = U^2/U0^2 = exp( -3 C_D (rho/delta)(d/L) )

d = water depth traversed, L = projectile diameter.

(3) rho V / m = 1.6 ( 3.22 g a / U^2 )^-0.65,  i.e. pi_V = C_V pi_2^-0.65   [water crater volume scaling]

(4) V = 0.75 (delta/rho)^(1/3) a^2.35 g^-0.65 U^1.3

### 4.2 Earlier empirical scalings quoted (E in kt TNT, distances and depth in m, amplitude trough-to-crest)

Hills et al.:
- (5a) deep water (h / E^(1/4) > 122 m): A_tc = 9000 E^0.5 / r
- (5b) shallow water (h / E^(1/4) < 26 m): A_tc = 45 E^0.25 h / r

Toon et al.:
- (6a) deep water (h / E^(1/4) > 270 m): A_tc = 9700 E^0.5 / r
- (6b) shallow water: A_tc = 36 E^0.25 h / r

Water crater radius from Gault & Sonett: R_w = 121 E^0.25 (m, E in kt).

### 4.3 Regimes

- Deep-water impact (DWI): h/L > 8.
- Shallow-water impact (SWI): h/L < 1.
- Neither the shallow-water equations nor Boussinesq models are valid within r < 5.3 R_c (near field).
- Long-wave (SWE) behaviour needs a wavelength of about 20 times the depth.
- Under SWE, geometric spreading alone gives amplitude decay ∝ r^-1/2.

### 4.4 Amplitude bounds (R_w = water transient crater radius, h = water depth)

(7) upper bound: A(r) = min( 0.28 R_w, h ) ( R_w / r )

(8) A = min{ A_r, A_c }

(9a) A_r = min( 0.14 R_w, h ) ( R_w / r )^q_r   [rim wave]

(9b) A_c = 0.06 min( R_w / 3, h ) ( 5 R_w / r )^q_c   [collapse wave]

(10a) q_r = min( 1.2, 0.5 + 2 exp(-1.75 L / h) )

(10b) q_c = 3 exp( -0.8 L / h )

UNCLEAR: the printed validity condition for Eq. 9b reads h/L < 2. That contradicts the errata (collapse wave only when H > 2L) and is likely a typo for h/L > 2.

The paper states these bounds were added to the Earth Impact Effects Program. Measured against the legacy output (section 2): row 1's printed upper value 163.0 m is within 1% of Eq. 7 (164.6 m with computed D_tc; 162.0 m with printed D). Other rows do not fit Eq. 7 (row 2: Eq. 7 gives 153 m, printed 164.0 m), while A = min(0.07 D, H) D / r fits all rows.

---

## 5. Solver initial condition from an impact cavity (Ward & Asphaug)

WA2000 (Icarus) is paywalled. Its abstract (University of Arizona research portal) states, paraphrased:
- Cavity depth and diameter are tied to impactor density, radius and velocity by energy arguments and crater scaling.
- Linear tsunami theory then propagates the parabolic cavity.
- The peak-amplitude wavelengths are close to the cavity diameter.
- For impactors below a few hundred metres radius, dispersion raises the long-wave decay from 1/sqrt(r) to nearly 1/r.
- Linear shoaling is applied near land.

The equations below are from WA2003 (open access), which restates the WA2000 initial condition, cross-checked against Kharif & Pelinovsky 2005.

### 5.1 Initial condition (WA2003 Eq. 3; KP2005 Eq. 7)

Initial sea-surface displacement at the moment of maximum cavity opening, with zero initial vertical surface velocity (u_dot = 0):

u_z^top(r0) = D_C ( 1 - |r0 - r_i|^2 / R_C^2 )   for |r0 - r_i| <= sqrt(2) R_C;   0 outside

- D_C = cavity depth, R_C = cavity radius, r_i = impact point.
- The cut-off sqrt(2) R_C makes the volume excavated from the cavity equal the volume deposited in the rim lip: the integral over the disc is 0.
- Sign convention: Ward's z axis points down (z = 0 surface, z = h seafloor; the depth factor sinh(k(h - z))/sinh(kh) is 1 at the surface). Inferred: u_z positive = downward. For an upward-positive solver variable, eta0(r) = -D_C (1 - r^2/R_C^2) for r <= sqrt(2) R_C: trough -D_C at the centre, lip +D_C at r = sqrt(2) R_C.
- Amplitude cap: WA2003 states, citing WA2000, that tsunami amplitude cannot exceed the water depth at the impact site, so D_C is limited to h (their 1950 DA case uses D_C = 4998 m = water depth instead of 6.5 km).

For a shallow-water solver: set eta = eta0(r) and depth-averaged velocity u = 0 at t = 0. Caveat: WA use full linear dispersive theory, and the cavity width is comparable to the ocean depth, so non-dispersive SWE will overpredict far-field amplitudes (see section 6).

### 5.2 Linear dispersive propagation on uniform depth h (WA2003)

(1a) u(x, y, z, t) = Re Integral_k dk [ e^{i(k.r - omega(k) t)} / (4 pi^2) ] * [ z_hat sinh(k(h - z))/sinh(kh) - i k_hat cosh(k(h - z))/sinh(kh) ] * [ F(k) + i omega^-1(k) G(k) ]

(1b) F(k) = Integral dr0 e^{-i k.r0} u_z^top(r0);   G(k) = Integral dr0 e^{-i k.r0} u_dot_z^top(r0)

Dispersion relation: omega(k) = sqrt( g k tanh(k h) ), g = 9.8 m/s^2.

For the axisymmetric cavity, the vertical surface motion (z = 0) is:

(4) u_z^surf(r, t) = (1/(2 pi)) Integral_0^inf dk J0( k |r - r_i| ) F0(k) cos( omega(k) t )

(5) F0(k) = 8 pi D_C [ J2( k sqrt(2) R_C ) - k R_C J1( k sqrt(2) R_C ) / (2 sqrt(2)) ] / k

KP2005 writes the same as:
- (12) eta(r, t) = (1/(2 pi)) Integral_0^inf k f(k) J0(k r) cos(omega t) dk
- f(k) = (4 pi D_C / k^2)(R_D/R_C)^2 [ J2(k R_D) - k (R_D^2 - R_C^2) J1(k R_D) / (2 R_D) ],  R_D = sqrt(2) R_C, so k f(k) = F0(k)
- (13) the dominant wavenumber is k_m = 2 pi / (2.11 R_C), i.e. a peak wavelength of about 1.05 cavity diameters (WA2003: 19.8 km for a 19 km cavity, 118 s period)

### 5.3 Cavity size from impactor parameters

KP2005 Eq. 8 (from WA2000 energy argument; epsilon = fraction of impactor kinetic energy that goes into the cavity, R_i = impactor radius, V_i = impact velocity):

D_C = sqrt( 2 epsilon rho_i R_i^3 V_i^2 / ( rho_w g R_C^2 ) )

Depth-radius relation: D_C = q R_C^alpha, alpha = 1.27 (KP2005, after WA2000). Combining gives the cavity diameter d_C = 2 R_C (KP2005 Eq. 9):

d_C = 2 R_i ( 2 epsilon V_i^2 / (g R_i) )^delta ( rho_i / rho_w )^delta ( 1 / (q R_i^(alpha - 1)) )^(2 delta),  delta = 1 / (2 (1 + alpha))

- KP2005 example: q = 0.1 for V_i = 20 km/s and rho_i = 3 g/cm^3; diameter-to-depth ratio of the cavity 2.5-3.
- The value of epsilon used by WA2000: NOT FOUND (paywalled). WA2003 reports that 9.4% of the 1950 DA kinetic energy ended up as wave energy; that is the outcome of the 1950 DA run, not the epsilon input.

WA2003 Eqs. 6-7, specific to V_I = 17.8 km/s and rho_I = 2.2 g/cm^3 (cavity scaling after Schmidt & Holsapple 1982):

(6) d_C(R_I) = 166.045 m^(1/4) R_I^(3/4)   [d_C and R_I in m; "m^(1/4)" is the unit metre^(1/4)]

(7) D_C(R_I) = d_C(R_I) / 2.916

Check: R_I = 550 m gives d_C = 18.9 km and D_C = 6.5 km, as stated in the paper.

### 5.4 Far-field amplitude, shoaling, run-up (WA2003)

- Amplitude decays roughly as 1/r from geometric spreading plus dispersion; KP2005 gives the leading wave as r^-5/6.
- Variable depth (8): integration over frequency with ray travel time T(omega, r, r_i), geometric spreading G and shoaling factor S_L.
- (9) S_L(omega, r, r_i) = sqrt( u_i(omega) / u(omega, r) ), the ratio of group velocities at the source and the receiver. It reduces to Green's law (h_i/h)^(1/4).
- (10) Run-up: R = psi^(1/5) A(r)^(4/5) h(r)^(1/5). WA apply it wherever the predicted wave height exceeds the local depth; psi = 1 fits the laboratory data within a factor of 2 (Synolakis 1987).
- (11) Envelope: E_z = sqrt( u_z^2 + H_z^2 ), where H_z is the Hilbert transform (cos omega t replaced by sin omega t).
- (12) Tsunami energy: E_T(t) = (1/2) rho_w g Integral dA E_z^2.

---

## 6. Validity limits and open points

- EIEP / errata method: constant water depth, no bathymetry, no shoaling or run-up; the 1/r decay is an approximation. Errata Eq. 15 is fitted only for L/H < 0.5.
- Wünnemann 2010: SWE and Boussinesq models are not valid within 5.3 crater radii. SWE needs a wavelength of about 20 depths, but impact cavity wavelengths (about D_tc) are often comparable to the depth, so dispersion matters and SWE geometric decay (r^-1/2) underestimates attenuation compared with the observed ~1/r.
- Ward & Asphaug: linear theory; the initial condition is a strawman (their wording) and sets wave heights substantially; amplitude is capped at the water depth.
- Live Flask calculator: tsunami map radii only, no printed values, no arrival time; the collapse wave is disabled in code.
- UNCLEAR items: legacy "less than" threshold; legacy lower bound for H <= 2L; Eq. 21 min/max; Wünnemann Eq. 9b validity sign.
- NOT FOUND: WA2000 epsilon and q values and its own equation numbering (paywalled); legacy crater.cgi source code.
