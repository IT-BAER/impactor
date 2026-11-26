# Global effects of impacts: reference values

Collected 2026-11-26 for the impact simulator. Every number below is transcribed from the named source unless the row says **DERIVED** (my arithmetic from cited inputs; formula shown). Descriptions are paraphrased. Where a source could not be reached the item says **NOT FOUND**.

Unit conventions used by the sources (do not mix silently):

| Source | 1 Mt TNT = |
|---|---|
| Toon et al. 1997 (Section 3) | 4.2 x 10^15 J (= 4.2 x 10^22 erg) |
| Collins et al. 2005 (eq. 1 text) | 4.18 x 10^15 J |
| Collins et al. 2005 (Table 6 header) | 4.2 x 10^15 J (as printed, inconsistent with the text) |
| Recommended for the code | 4.184 x 10^15 J (standard definition); Mt-to-J conversions in this file use 4.184e15 unless a source gives its own J value |

---

## 1. Global effect classes by impact energy

### 1.1 Toon, Zahnle, Morrison, Turco & Covey (1997)

Citation: Toon O. B., Zahnle K., Morrison D., Turco R. P., Covey C. (1997), Environmental perturbations caused by the impacts of asteroids and comets, Reviews of Geophysics 35(1), 41-78, doi:10.1029/96RG03038. Full text read from the Wiley PDF (agupubs.onlinelibrary.wiley.com/doi/pdfdirect/10.1029/96RG03038). Page numbers could not be mapped reliably from the text extraction, so locations are given by section, figure and table, which are unambiguous in the paper. The authoritative summary is the Abstract (p. 41) and Section 15 "Discussion".

Toon's own energy-to-size mapping (Figure 1 data; asteroid 15 km/s, 2.5 g/cm^3; comet 50 km/s, 1 g/cm^3):

| Impact energy (Mt) | Crater diameter (km) | Asteroid diameter (km) | Comet diameter (km) |
|---|---|---|---|
| 0.01 | 0.17 | 0.007 | 0.005 |
| 1 | 0.7 | 0.035 | 0.022 |
| 100 | 2.8 | 0.16 | 0.11 |
| 10^4 | 10.5 | 0.85 | 0.55 |
| 10^6 | 37 | 3.7 | 2.2 |
| 10^8 | 130 | 14 | 8.5 |
| 10^9 | 430 | 50 | 30 |

Effect classes (energy ranges exactly as stated; description paraphrased):

| # | Energy range (Mt) | Energy (J, 4.184e15/Mt) | Recurrence / size as stated by Toon | Effect (plain English) | Location in paper |
|---|---|---|---|---|---|
| T1 | < ~10 | < 4.2e16 | - | Negligible hazard; most bodies burst high in the atmosphere. | Abstract; Sec. 15 |
| T2 | 10 to ~10^4 | 4.2e16 to 4.2e19 | interval < 1 per 6 x 10^4 yr; comet < ~400 m, asteroid < ~650 m | Blast, earthquakes and fires damage areas of about 10^4 to 10^5 km^2, like large historical natural disasters. Ocean impacts can send tsunami across a whole basin; at 10^4 Mt a 1 m wave can cover the Pacific, flooding ~1 km inland (~10^6 km^2 of coast). | Abstract; Sec. 15; Fig. 7 |
| T3 | 10^4 to 10^5 | 4.2e19 to 4.2e20 | intervals up to 3 x 10^5 yr; comet up to 850 m, asteroid up to 1.4 km | Water vapour injected into the stratosphere and ozone loss become global. Dust cooling only if far more fine dust reaches the stratosphere than the authors expect. 10^5 Mt is the conservative lower limit for damage beyond human historical experience. | Abstract; Sec. 15; Sec. 12 |
| T4 | 10^5 to 10^6 | 4.2e20 to 4.2e21 | intervals up to 2 x 10^6 yr; comet up to 1.8 km, asteroid up to 3 km | Transitional between regional and global. Dust, sulfate (from asteroids) and soot (from fires) give global optical depths of order 10, beyond any historical eruption. Shock-heated air in the ejecta plume may make enough NO to destroy the ozone shield. | Abstract; Sec. 15 |
| T5 | 10^6 to 10^7 | 4.2e21 to 4.2e22 | intervals up to 1.5 x 10^7 yr; comet up to 4 km, asteroid up to 6.5 km | Sunlight falls below the level plants need for photosynthesis. Re-entering ejecta ("shooting stars") ignite fires over more than 10^7 km^2; their smoke darkens the sky further. | Abstract; Sec. 15 |
| T6 | > 10^7 | > 4.2e22 | - | Blast and quake damage reach 10^6 km^2. Tsunami up to 100 m high flood 20 km inland around an ocean basin. Fires ignite globally. Too dark to see. | Abstract; Sec. 15 |
| T7 | approaching 10^9 | ~4.2e24 | > 10^8 yr | Sulfur from the impactor may acidify ocean surface waters globally. K-T (Chicxulub) scale is 10^8 to 10^9 Mt. | Abstract; Sec. 15; Sec. 8.5 |

Mechanism-specific thresholds (the per-effect numbers behind the classes):

| Effect | Threshold as stated | Location |
|---|---|---|
| Climate disturbance no larger than volcanic eruptions (dust optical depth below El Chichon / Pinatubo) | < 10^4 Mt | Sec. 8.5 (Fig. 8b) |
| Dust optical depth of order unity (Tambora-like, slightly above year-to-year variability) | 10^5 Mt | Sec. 8.5 |
| Dust "gray area" between small and clearly global optical depths; optical depth ~3 at about 6 x 10^5 Mt (Covey et al. 1990 GCM: global land temperature fell 8 K for ~2 weeks) | 10^5 to 10^6 Mt | Sec. 8.5 |
| Light below photosynthesis limit | above about 5 x 10^6 Mt | Sec. 8.5 |
| Light below limit of human vision | larger than 10^7 Mt | Sec. 8.5 |
| Severe, longer-lasting cooling (impact winter) | K-T scale, 10^8 to 10^9 Mt | Sec. 8.5 |
| "Nightfall" (combined smoke, dust, sulfate) | between 10^6 and 10^7 Mt; such events every ~5-10 Myr | Fig. 20a caption |
| Overall climate disaster threshold: darkness, cold, death | larger than 10^7 Mt; could be as low as 10^6 Mt; significant cooling likely even at 10^5 Mt | Sec. 14 |
| Global ballistic dispersal of ejecta | roughly 10^6 Mt (depends strongly on impact velocity) | Fig. 12 caption; Sec. 9 |
| Re-entering ejecta thermal flux comparable to sunlight over much of Earth for tens of minutes | 10^7 Mt | Sec. 9 (Fig. 15) |
| Fires over nearly the entire planet | 10^8 Mt | Fig. 15 caption |
| Most continental area ignited by shooting stars | greater than about 10^7 Mt | Sec. 14 (Fig. 19) |
| Ozone: global ozone loss > 50 % | of the order of 10^5 Mt | Fig. 17 caption |
| Ozone: significant depletion | greater than 10^5 Mt | Sec. 11 |
| Stratospheric water vapour: deep-water impact injects more water than is now above the tropopause | Y > 10^5 Mt (Fig. 18 caption); Sec. 12 conclusion says above about 10^4 Mt for ocean impacts | Fig. 18; Sec. 12 |
| Steam cloud rises above 100 km | above about 10^3 Mt | Sec. 12 |
| Sulfate: sulfur-rich asteroid exceeds Pinatubo SO2 | greater than about 10^4 Mt | Fig. 18 caption |
| Sulfate: dense stratospheric sulfuric acid clouds | above about 10^4 Mt | Sec. 13 |
| Acid rain from NO (nitric acid) | not significant unless above 10^9 Mt; 3 x 10^14 mol NO from a 10^8 Mt impact acidifies at most ~1 % of surface waters | Sec. 10; Sec. 14 |
| Acid rain from impactor sulfur (carbonaceous asteroid) | more energetic than about 10^8 Mt | Sec. 14 |
| Thermal radiation duration prolonged by ejecta evaporation | Y > 10^9 Mt (citing Sleep et al. 1989) | Sec. 9 |
| Earthquake becomes primary damage mode over blast | > 10^4 Mt; low-efficiency quake damage rivals blast for > 10^5 Mt | Sec. 14 |

Global-catastrophe threshold revision (Toon et al. 1997, Sec. 15, last full paragraph): the earlier risk studies (Chapman & Morrison 1994; Morrison et al. 1994) used a nominal global-catastrophe threshold of **3 x 10^5 Mt**; Toon et al., using the same criteria, set it at about **10^6 Mt**. They also state that impacts of **10^7 Mt or more** should have significantly influenced the history of terrestrial life (dust and global fire thresholds converge there).

### 1.2 Chapman & Morrison (1994) and Morrison, Chapman & Slovic (1994)

- **Chapman C. R., Morrison D. (1994)**, Impacts on the Earth by asteroids and comets: assessing the hazard, Nature 367, 33-40, doi:10.1038/367033a0. Full text **NOT FOUND** (paywalled; only the abstract was reachable). Abstract: a "large (~2-km diameter)" impactor has a 1-in-10,000 chance per century and would kill a large fraction of the world population.
  - Nominal threshold as reported by Toon et al. 1997 (Sec. 15): **3 x 10^5 Mt** (carried, not read in the original).
  - Asteroid threshold diameter as reported by Morrison, Chapman & Slovic: **1.5 km** (they cite it as "Chapman and Morrison (1993)", i.e. the Nature paper then in press). Lower limit possibly as low as **2 x 10^4 Mt** in that paper's error analysis (same source, carried).
- **Morrison D., Chapman C. R., Slovic P. (1994)**, The impact hazard, in Hazards Due to Comets and Asteroids (T. Gehrels, ed.), Univ. Arizona Press. Read: draft chapter revised 16 August 1993, University of Oregon ScholarsBank (scholarsbank.uoregon.edu/server/api/core/bitstreams/84fe7d1e-288b-4c0b-92fa-31711b2e90d9/content). Page numbers of the published chapter not available.
  - Global catastrophe defined as an impact killing **> 25 %** of the human population.
  - Threshold **between 5 x 10^4 and 5 x 10^6 Mt, nominal 5 x 10^5 Mt**, average interval about 500,000 years; uncertain by at least an order of magnitude in energy, i.e. stony asteroid diameter from just under 1 km to just under 4 km.

Morrison, Chapman & Slovic, Table 2 "Summary of Impact Effects as a Function of Energy" (source is an OCR'd scan; band labels in the scan are garbled and were reconstructed from the column order, the logT values and the crater sizes; consequences paraphrased):

| Yield Y (Mt) | Interval log10 T (yr) | NEO diameter | Crater D (km) | Consequences |
|---|---|---|---|---|
| < 10 | - | - | - | Stones and comets detonate in the upper atmosphere; only irons (< 3 %) reach the surface. |
| 10 - 10^2 | 3.0 | 75 m | 1.5 | Irons make craters (Meteor Crater), stones airburst (Tunguska). Land impact destroys a city-sized area. |
| 10^2 - 10^3 | 3.6 | 160 m | 3 | Irons and stones reach the ground, comets airburst. Destroys a large urban area. |
| 10^3 - 10^4 | 4.2 | 350 m | 6 | Land craters; tsunami become significant. Destroys an area the size of a small state. |
| 10^4 - 10^5 | 4.8 | 0.7 km | 12 | Ocean-scale tsunami, exceeding land-impact damage. Destroys a moderate state. |
| 10^5 - 10^6 | 5.4 | 1.6 km | 30 | Enough dust to affect climate and freeze crops; hemispheric tsunami; global ozone destruction. Destroys a large state. |
| 10^6 - 10^7 | 6.0 | 3 km | 60 | Dust affects climate for land and ocean impacts; global ejecta trigger widespread fires. Destroys a large nation. |
| 10^7 - 10^8 | 6.6 | 7 km | 125 | Prolonged climate effects, global conflagration, probable mass extinction; direct destruction approaches continental scale. |
| 10^8 - 10^9 | 7.2 | 16 km | 250 | Large mass extinction (K/T). |
| > 10^9 | - | - | - | Survival of most life forms at risk. |

### 1.3 Later refinements checked

| Source | Energy threshold given? | Values usable by the simulator |
|---|---|---|
| Toon O. B., Bardeen C., Garcia R. (2016), Designing global climate and atmospheric chemistry simulations for 1 and 10 km diameter asteroid impacts using the properties of ejecta from the K-Pg impact, Atmos. Chem. Phys. 16, 13185-13212, doi:10.5194/acp-16-13185-2016 (full PDF read) | No threshold. Scenario energies only. | Table 1: K-Pg scenario, impactor mass ~1.4 x 10^18 g, impact energy ~2.8 x 10^23 J = 6.8 x 10^7 Mt at 20 km/s. Table 3: 1 km land scenario, mass 1.4 x 10^15 g, energy ~2.8 x 10^20 J = 6.8 x 10^4 Mt. |
| Bardeen C. G., Garcia R. R., Toon O. B., Conley A. J. (2017), On transient climate change at the Cretaceous-Paleogene boundary due to atmospheric soot injections, PNAS, doi:10.1073/pnas.1708980114 (PMC5594694 read up to ~100k of 128k characters) | No energy or size threshold; scenarios are in soot mass. | Soot runs: 750, 1,500, 5,000, 15,000, 35,000 Tg fine soot. 15,000 Tg: light below 1 % of normal for most of the first 2 yr; land cooling up to ~28 C, ocean > 11 C, global mean up to ~16 C; column ozone down to ~20 % of normal between years 1 and 6-7; recovery by year 7-8. Even 5,000 Tg keeps light below 1 % for at least 1 yr; 750 Tg for less than 1 month. |

No later source found that moves a Toon (1997) energy boundary other than the global-catastrophe threshold discussed in 1.1 and 1.2.

### 1.4 Proposed classification table for the simulator

Ordered energy bands. Lower bound inclusive. J values use 4.184e15 J/Mt. Bands above 10^9 Mt use the planet-scale values from Section 2.

| Band | Lower bound | Upper bound | Class name | One-sentence description | Boundary source |
|---|---|---|---|---|---|
| 0 | 0 | 10 Mt (4.18e16 J) | `atmospheric` | Most bodies burst in the upper atmosphere and the ground hazard is negligible. | Upper: Toon 1997 Abstract + Sec. 15 (10 Mt); MCS 1994 Table 2 (< 10 Mt row) |
| 1 | 10 Mt | 10^3 Mt (4.18e18 J) | `local` | Destroys a city to large-urban-area footprint; risk no larger than other natural disasters. | Upper: MCS Table 2 rows 10-10^3; Toon Sec. 15 (10 to 10^3 Mt risk statement) |
| 2 | 10^3 Mt | 10^5 Mt (4.18e20 J) | `regional` | State-sized land devastation and ocean-basin tsunami; from 10^4 Mt stratospheric water and ozone effects start to become global. | Lower: MCS Table 2; Toon Sec. 12 (steam cloud > 100 km above 10^3 Mt). Upper: Toon Abstract (10^5 Mt = conservative limit beyond human experience) |
| 3 | 10^5 Mt | 10^6 Mt (4.18e21 J) | `continental` | Transitional: global optical depth ~10, crop-freezing dust, possible global ozone destruction, hemispheric tsunami. | Toon Abstract + Sec. 15 (transitional 10^5-10^6); MCS Table 2 |
| 4 | 10^6 Mt | 10^7 Mt (4.18e22 J) | `global` | Global catastrophe: ejecta reach the whole planet, photosynthesis stops, fires over > 10^7 km^2. | Lower: Toon Sec. 15 (revised global-catastrophe threshold ~10^6 Mt), Fig. 12 (global ballistic dispersal ~10^6 Mt). Upper: Toon Sec. 14/15 (10^7 Mt) |
| 5 | 10^7 Mt | 10^9 Mt (4.18e24 J) | `mass_extinction` | Global firestorm and impact winter darkness too deep for vision; probable to certain mass extinction (Chicxulub is 10^8-10^9 Mt). | Lower: Toon Sec. 15 (10^7 Mt), MCS Table 2 (10^7-10^8 probable mass extinction). Upper: MCS Table 2 (> 10^9 Mt row) |
| 6 | 10^9 Mt (4.18e24 J) | 5e27 J | `biosphere_at_risk` | Survival of most life forms is at risk; ocean surface waters may be acidified. | Lower: MCS Table 2 (> 10^9 Mt); Toon Abstract (approaching 10^9 Mt). Upper: Citron & Stewart 2022 Sec. 4.1.1 (energy to vaporize one ocean) |
| 7 | 5e27 J | 1e29 J (order-of-magnitude, DERIVED crust melt 6.6e28 J) | `sterilization` | Oceans boil away (steam rains out over thousands of years); only deep or subsurface life can survive. | Lower: Citron & Stewart 2022 (5 x 10^27 J); Sleep & Zahnle 1998 (> 10^28 J). Upper: DERIVED crust-melt estimate (Sec. 2.3) |
| 8 | 1e29 J | 2.24e32 J | `planet_remelt` | Whole surface melted; at ~3e31 J this is the scale of the Moon-forming collision. | Lower: DERIVED crust melt (Sec. 2.3). Moon-forming anchor: Carter et al. 2020 Table 1 (Sec. 2.4). Upper: binding energy (Sec. 2.1) |
| 9 | 2.24e32 J (uniform) / 2.49e32 J (PREM) | - | `planet_disrupted` | Impact energy exceeds Earth's gravitational binding energy; the planet can be dispersed. | Sec. 2.1. Note: energy above binding energy is necessary, not sufficient (INFERRED; the Collins program instead uses the geometric test V_tc/V_E > 0.5, see Sec. 3) |

Implementation notes (assumptions, not sourced): use the 10^5 and 10^6 Mt boundaries as fixed values even though both sources call them uncertain by about an order of magnitude; the MCS uncertainty band 5e4 - 5e6 Mt can be shown as a "global catastrophe threshold uncertainty" overlay. Bands 7-9 are planet-scale and should not be fed from Collins (2005) scaling outputs (Sec. 3).

---

## 2. Planet-scale energy comparisons

### 2.1 Gravitational binding energy of the Earth

| Quantity | Value | Source |
|---|---|---|
| Formula, uniform sphere | U = 3 G M^2 / (5 R) | Wikipedia, "Gravitational binding energy" (read 2026-11-26) |
| Uniform sphere, M = 5.97e24 kg, r = 6.37e6 m | **2.24 x 10^32 J** | same |
| Real density profile (PREM, Dziewonski & Anderson 1981, Phys. Earth Planet. Inter. 25(4), 297-356), numerical | **2.49 x 10^32 J** | same (the number is the article's own integration of PREM, not printed in the PREM paper) |
| Independent check: |E_grav| = (2/3) G M^2 / R | ~2.5 x 10^32 J | Zeng L., Jacobsen S. B. (2016), Variational Principle for Planetary Interiors, ApJ 829(1), 18, arXiv:1606.03523v2 p. 16 (PDF read) |
| Same paper: energy of core-mantle differentiation, (1/15) G M^2 / R | ~2.5 x 10^31 J (~1/10 of E_grav) | Zeng & Jacobsen 2016, p. 16 |
| DERIVED uniform value with G = 6.67430e-11, M = 5.9722e24 kg, R = 6.3710e6 m | 2.2419e32 J (= 5.36e16 Mt) | my arithmetic |
| DERIVED (2/3) G M^2 / R with same inputs | 2.4910e32 J (= 5.95e16 Mt) | my arithmetic; matches the PREM value |

### 2.2 Energy to vaporise the oceans

| Quantity | Value | Source |
|---|---|---|
| Ocean mass | 1.4 x 10^21 kg ("one present day surface ocean mass") | Citron R. I., Stewart S. T. (2022), Large Impacts onto the Early Earth: Planetary Sterilization and Iron Delivery, Planet. Sci. J., arXiv:2201.09349 (ar5iv HTML read) |
| Ocean mass (cross-check) | 1.4 x 10^24 g | Zahnle K. J. et al. (2020), Creation and Evolution of Impact-generated Reduced Atmospheres of Early Earth (PDF faculty.washington.edu/dcatling/Zahnle2020_Impact-induced-Miller-Urey-atmospheres.pdf read; Table note: 50 % of impact energy assumed available to evaporate one ocean and heat the steam to 1500 K) |
| Latent heat of vaporisation of water at 100 C | 40.66 kJ/mol = 2257 J/g | Wikipedia, "Enthalpy of vaporization", table of common substances (uncited there) |
| Energy to vaporise one ocean mass (published) | **5 x 10^27 J** | Citron & Stewart 2022, Sec. 4.1.1 (no reference attached to the value) |
| Ocean-vaporising impact threshold (published) | **> 10^28 J** | Sleep N. H., Zahnle K. (1998), Refugia from asteroid impacts on early Mars and the early Earth, J. Geophys. Res. 103, doi:10.1029/98JE01809 (abstract via EarthRef ERR 61068) |
| Impactor size to vaporise one ocean | ~710 km (8.7 x 10^20 kg, 45 deg, 1.5 v_esc, all energy into the atmosphere); ~860 km if half is radiated to space; ~210 km (2.18 x 10^19 kg) on an outer-layer-energy argument; abstract says extrapolated > 700 km | Citron & Stewart 2022, Sec. 4.1.1, abstract |
| Earlier size estimates | 350-440 km (Sleep et al. 1989; Zahnle et al. 2020, as reported by Citron & Stewart); 500 km (Svetsov 2005, as reported) | Citron & Stewart 2022 (carried) |
| DERIVED latent heat only, 1.4e21 kg x 2.257e6 J/kg | 3.16e27 J | my arithmetic; lower bound (ignores heating to 100 C and steam superheat) |

### 2.3 Energy to melt the crust

No published single "energy to melt the crust" value was found. Published impactor-size results and a derived estimate:

| Quantity | Value | Source |
|---|---|---|
| Impactor needed to completely melt Earth's surface | **2000-2700 km diameter**; earlier estimates 1300-2000 km (Marchi et al. 2014; Svetsov 2007, as reported) | Citron & Stewart 2022, abstract |
| Sterilisation only fully ensured by | impacts >> 2000 km diameter | Citron & Stewart 2022 |
| Crust share of Earth's mass | 0.5 % | Australian Museum, "Looking inside the Earth" (australian.museum/looking-inside-the-earth) |
| Oceanic crust share of crustal mass | ~30 % (covers ~61 % of the surface) | same |
| Continental crust volume / density (cross-check) | ~7 x 10^9 km^3 (uncited in article); mean density ~2.83 g/cm^3 (Christensen & Mooney 1995) | Wikipedia, "Continental crust" |
| Heat to completely fuse gabbro (basalt equivalent) | ~500 kJ/kg (granite: ~300 kJ/kg) | Lesher C. E., Spera F. J. (2015), Thermodynamic and transport properties of silicate melts and magma, in The Encyclopedia of Volcanoes, 2nd ed. (PDF magma.geol.ucsb.edu/papers/EoV_complete.pdf) |
| Typical basaltic magma at 1200 C, low pressure | density 2600 kg/m^3, specific heat 1450 J/(kg K), viscosity 100 Pa s, conductivity 0.63 W/(m K) | Lesher & Spera 2015 |
| DERIVED crust mass, 0.005 x 5.9722e24 kg | 2.99e22 kg | my arithmetic (cross-check: 7e9 km^3 x 2830 kg/m^3 = 1.98e22 kg continental, consistent with ~70 % share) |
| DERIVED fusion heat only, 2.99e22 kg x 5e5 J/kg | 1.5e28 J | my arithmetic (lower bound) |
| DERIVED heat from 15 C to 1200 C plus fusion, 2.99e22 x (1450 x 1185 + 5e5) | **6.6e28 J** | my arithmetic. Assumptions: magma heat capacity applied to the solid, uniform 1200 C melting point, no pressure dependence. Order-of-magnitude only. |
| Related: on Mars (no ocean buffer), relatively small impacts heat the whole surface to the melting point | 10^26 J | Sleep & Zahnle 1998 abstract |

### 2.4 Moon-forming impact

Source: Carter P. J., Lock S. J., Stewart S. T. (2020), The energy budgets of giant impacts, J. Geophys. Res. Planets (arXiv:1912.04936, ar5iv HTML read; volume/DOI not shown in the copy read). Table 1, Section 2. Energies printed in units of 10^32 J.

| Scenario | M_tot (M_E) | Target + impactor (M_E) | b | v_i (km/s) | v_i/v_esc | Q_S (J/kg) | E_pot,0 (1e32 J) | E_pot,min (1e32 J) | Delta E_int at 24 h (1e32 J) |
|---|---|---|---|---|---|---|---|---|---|
| Canonical | 1.03 | 0.90 + 0.13 | 0.74 | 9.2 | 0.99 | 4.61e5 | -2.391 | -2.559 | 0.226 |
| Similar-mass (Canup 2012 type) | 1.04 | 0.57 + 0.47 | 0.55 | 9.7 | 1.09 | 5.66e6 | -2.087 | -2.589 | 0.534 |
| Spinning proto-Earth (Cuk & Stewart 2012 type) | 1.10 | 1.05 + 0.05 | -0.3 (as printed) | 20 | 2.18 | 6.42e6 | -2.686 | -2.802 | 0.394 |
| Partial accretion | 1.05 | 0.75 + 0.30 | 0.3 | 11.3 | 1.25 | 1.20e7 | -2.337 | -2.751 | 0.633 |

- Q_S is the modified specific impact energy, Q_S = Q'_R (1 + m/M)(1 - b), with Q_R = 0.5 mu v_i^2 / M_tot (centre-of-mass frame).
- The paper calls the canonical Moon-forming impact a relatively low-energy event. Internal-energy gain at 24 h: **2.26 x 10^31 J** (canonical) to 6.33 x 10^31 J.
- DERIVED canonical impact kinetic energy: centre-of-mass frame 0.5 mu v^2 with mu = (0.13 x 0.90 / 1.03) M_E = **2.87e31 J**; target-at-rest frame 0.5 x 0.13 M_E x (9.2 km/s)^2 = 3.29e31 J (M_E = 5.9722e24 kg). About 13 % of the binding energy.

### 2.5 Energy to sterilise the surface

| Criterion | Value | Source |
|---|---|---|
| Ocean-vaporising impacts (only thermophiles in deep water or subsurface survive; steam rains out over thousands of years) | > 10^28 J | Sleep & Zahnle 1998, abstract |
| Energy to vaporise one ocean mass | 5 x 10^27 J | Citron & Stewart 2022 |
| Conservative criterion: vaporise the photic zone | upper 200 m of the ocean | Sleep et al. 1989 as reported by Citron & Stewart 2022 (energy value for it NOT FOUND) |
| Upper crust heated above hyperthermophile limit | 80-110 C (Abramov & Mojzsis 2009 criterion, max impactor they modelled 300 km) | Citron & Stewart 2022 (carried) |
| Sleep N. H., Zahnle K. J., Kasting J. F., Morowitz H. J. (1989), Annihilation of ecosystems by large asteroid impacts on the early Earth, Nature 342, 139-142 | energy values **NOT FOUND** (paywalled; NASA NTRS abstract 19900027793 contains no energies) | - |

---

## 3. Validity limits of the Collins, Melosh & Marcus (2005) scaling laws

Source: Collins G. S., Melosh H. J., Marcus R. A. (2005), Earth Impact Effects Program: A Web-based computer program for calculating the regional environmental consequences of a meteoroid impact on Earth, Meteoritics & Planetary Science 40(6), 817-840, doi:10.1111/j.1945-5100.2005.tb00157.x. Full text read from the Wiley PDF. Locations given by section heading (page mapping not reliable in the extraction).

**No explicit cap on impactor diameter or energy is stated in the paper.** A full-text search for limit/valid/curvature/disrupt/global found only the statements below.

| # | Stated limit (paraphrased, numbers exact) | Section |
|---|---|---|
| C1 | Scope: regional consequences only, from the impact point to a few thousand km away. | Introduction |
| C2 | The atmospheric-entry procedure is applied only to impactors smaller than 1 km diameter (larger bodies are assumed unaffected by the atmosphere). | Atmospheric Entry |
| C3 | Entry model ignores gravity, trajectory bending and Earth curvature; exponential atmosphere. | Atmospheric Entry |
| C4 | Velocity: 72 km/s is the maximum for a Sun-bound impactor, but the program only caps velocity at the speed of light (relativistic energy used). | Impactor energy (eq. 1) |
| C5 | Crater: when the transient crater exceeds D_tc > 1500 km the predicted melt volume exceeds the crater volume; no final crater is given, a melt province is reported instead, plus the fraction of the planet melted. | Crater / melt section |
| C6 | Ejecta: deposit limited to the fireball range for impact energies below 200 Mt. Ballistic arrival-time equation (eq. 49) valid only for v_e^2 / (g_E R_E) <= 1, i.e. distances below about 10,000 km; beyond that Earth rotation and re-entry matter and are not modelled. | Ejecta deposit |
| C7 | Air blast: extrapolated from small explosions with uniform air and flat Earth; both assumptions fail for large impacts, so reliability falls as impact energy rises. | Air blast |
| C8 | Thermal radiation: Earth curvature confines it to a maximum range of 1500 km even for ~20 km scale impactors. | Discussion |
| C9 | Global environmental consequences (dust, fires, gases, climate, ozone) are explicitly not estimated; readers are referred to Toon et al. 1997. | Global Effects |
| C10 | Planet-scale tests (Table 5 and text): compares impactor momentum M_i = m_i v_i with Earth's orbital momentum (m_E = 5.83 x 10^24 kg as printed, v_E = 29.78 km/s), impactor angular momentum Gamma_i = m_i v_i R_E cos(theta) with Earth's Gamma_E = 5.86 x 10^33 (units printed as kg m^3 s^-1, presumably kg m^2 s^-1), and transient-crater volume V_tc with Earth volume V_E. | Global Effects |

Collins Table 5 thresholds:

| Ratio | Program output |
|---|---|
| M_i/M_E < 0.001 | No noticeable change in orbit |
| 0.001 < M_i/M_E < 0.01 | Noticeable change in orbit |
| 0.01 < M_i/M_E < 0.1 | Substantial change in orbit |
| M_i/M_E > 0.1 | Totally changes orbit |
| Gamma_i/Gamma_E < 0.01 | No noticeable change in rotation period and axial tilt |
| 0.01 < Gamma_i/Gamma_E < 0.1 | Noticeable change |
| 0.1 < Gamma_i/Gamma_E < 1.0 | Substantial change |
| Gamma_i/Gamma_E > 1.0 | Totally changes rotation period and tilt |
| V_tc/V_E > 0.5 | Earth completely disrupted, debris forms a new asteroid belt between Venus and Mars |
| 0.1 <= V_tc/V_E <= 0.5 | Earth strongly disturbed but loses little mass |
| V_tc/V_E < 0.1 | Earth not strongly disturbed, negligible mass loss |

Imperial College / Purdue web calculator:
- impact.ese.ic.ac.uk pages (ImpactEarth, ImpactEffects, effects.pdf, ImpactEffectsMap, cgi-bin) returned **HTTP 404** on 2026-11-26; purdue.edu/impactearth is a JS app with no readable text. Any diameter or energy cap enforced by the live calculator: **NOT FOUND**.
- Secondary report only (unverified): a Vice/Motherboard article quotes the calculator printing, for an Earth-sized impactor, that the Earth is completely disrupted and its debris forms a new asteroid belt between Venus and Mars, and "100 percent of the Earth is melted". This matches C10 / Table 5 above.

Engineering consequence (INFERRED): the paper's only planet-scale guard is the V_tc/V_E test; it gives no point at which its pi-scaling crater law (D_tc = 1.161 (rho_i/rho_t)^(1/3) L^0.78 v_i^0.44 g_E^-0.22 sin^(1/3) theta) stops being valid. Treat Collins outputs as unreliable above roughly the C5 limit (D_tc > 1500 km) and use Section 1-2 values for classification there.

---

## Sources reached / not reached

Reached (full text): Toon et al. 1997 (Wiley PDF); Collins et al. 2005 (Wiley PDF); Toon et al. 2016 (ACP PDF); Morrison, Chapman & Slovic 1993 draft (UO ScholarsBank); Citron & Stewart 2022 (ar5iv); Carter et al. 2020 (ar5iv); Zeng & Jacobsen 2016 (arXiv PDF); Lesher & Spera 2015 (UCSB PDF); Bardeen et al. 2017 (PMC, ~78 % of text).
Abstract only: Chapman & Morrison 1994 (Nature), Sleep & Zahnle 1998 (EarthRef), Sleep et al. 1989 (NTRS).
Failed: Imperial College calculator pages (404); Chapman SwRI page (TLS error); Nature and PNAS publisher pages (paywall / 403).
