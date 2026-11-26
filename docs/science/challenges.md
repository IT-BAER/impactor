# Challenges: sources and reasoning

Companion to `challenges.json` (8 challenges, `version: 1`, parsed by `parseChallenges` in `src/app/challenges.ts`). All sources were read on 2026-11-26.

## Conventions

- `scenario` is the best published estimate of the real event. It is what the game can reveal after a run. Goals are observations (burst height, energy, crater size), never inputs.
- `azimuthDeg` is the direction of travel, clockwise from north. Meteor papers usually give the radiant (where the body came from), so travel = radiant + 180 deg. Each challenge says in `notes` whether the value was inferred this way.
- `verified` has one flag per parameter group (`impactor`, `entry`, `target`, `goals`). `scenario` is the AND of the three scenario groups. `unverified` names every value that is derived, generic or placeholder, and why.
- Tolerances are relative. Each `note` gives the observed spread it covers. For craters the field measurement is far more precise than the model, so those bands cover the spread of published diameters and the scaling uncertainty.
- Extra fields (`epochUtc`, `age`, `verified`, `unverified`, `notes`, `modelCheck`, `referenceSolution`) are ignored by the current parser.

## Model check

`modelCheck` and `referenceSolution` come from a scratch Python port of the EIEP live code (entry: sections 3 and 14 of `collins2005-equations.md`; crater: section 4). The port matched `eiep-reference-cases.json` (Chelyabinsk burst 30 813 m, Tunguska 4 599 m, Barringer 1 400 m, Chicxulub 14 km 150 km after EIEP rounding, ocean 1 km at 4 km depth 4.4 km, 2 m stony 45 544 m). If the Impactor physics core follows the same code, each `referenceSolution` passes all its goals. These are test fixtures, not claims about the real event.

Best-estimate scenarios that pass their own goals: Chelyabinsk, Barringer, Popigai, Chicxulub. The other four fail, and each failure is a limit of the Collins model:

| Challenge | Best estimate gives | Why |
|---|---|---|
| Tunguska | burst 3.7 km at the Chyba 45 deg | The burst height depends strongly on angle. 30 deg gives 8.8 km; the observed 15-20 deg gives 14-18 km. |
| 2008 TC3 | burst 53 km | The density-strength fit (Eq. 9) makes a 1.8 g/cm3 body break up at 63 km. The real body broke at 0.1-0.2 MPa but penetrated to 37 km. |
| Kamil | crater 54.2 m (limit 54.0) | No ablation: the pre-atmospheric 30 t arrives whole. |
| Ries | crater 17.8 km | Eq. 27 turns the 12-13 km transient crater of the hydrocode fit into 18 km, not 24 km. The Collins 2005 Ries-like case (1.75 km, 2700, 20 km/s, 45 deg) gives 24.0 km. |

## Per challenge

- **Chelyabinsk 2013.** All impactor and entry values come from Popova et al. 2013 (Science, PDF read). Popova Table 1 gives the entry azimuth "from south" as 283.2 deg. The CNEOS velocity vector gives a travel azimuth of 279.9 deg, which confirms that 283.2 deg is the direction of travel (WNW). Burst goal: peak radiation at 29.7 km, energy release between 34 and 27 km. Energy goal: 520 kt damage fit, with 441-590 kt from the other methods.
- **Tunguska 1908.** Impactor and entry values are the Chyba et al. 1993 stony case, read in Boslough & Crawford 2008 (58 m, 3.5 g/cm3, 15 km/s, 45 deg). The epicentre, time, heights and azimuths come from the compilation in Farinella et al. 2001; its footnote states that azimuth is measured from north toward east. Fast's 115 deg is the radiant, so travel is 295 deg. Energy band 3-17 Mt covers the 3-5 Mt low estimate and the 10-15 Mt consensus.
- **2008 TC3.** Speed, angle, radiant azimuth 281.6 deg, detonation point and energy come from CNEOS. Mass 35-65 t, density >= 1.8 g/cm3 and flare heights come from Jenniskens & Shaddad 2010. The 37 km explosion is in the Jenniskens et al. 2009 abstract. The diameter is derived: 50 t at 1800 kg/m3 gives 3.8 m.
- **Barringer.** Artemieva & Pierazzo 2011: 1.2 km crater, 18 km/s mean entry speed, 40 m iron, 45 deg. Melosh & Collins 2005 values were read only in the press release. The point is from USGS GNIS. Density and azimuth are not in any source.
- **Kamil.** Folco et al. 2011 (Geology, PDF read): 45 m rim crest, coordinates, sedimentary target, Collins-model fit 1.3 m at 3.5 km/s, assumed 18 km/s and 45 deg, impact from the NW quadrant, pre-atmospheric 20-40 t. The scenario uses the pre-atmospheric size because the model has no ablation.
- **Ries.** Stöffler, Artemieva & Pierazzo 2002 LPSC abstract: D = 24 km, 2.5 g/cm3 projectile, 1.5 km at 20 km/s and 30 deg, WSW-ENE alignment. Travel ENE (67.5 deg) is inferred from that alignment and the moldavite fan.
- **Popigai.** Only the crater (90 km, Earth Impact Database via the NASA ARES table) and the impactor type (L chondrite, Tagle & Claeys 2004) are observations. Size, speed, angle, rock and azimuth are generic and marked as such.
- **Chicxulub.** Collins et al. 2020: centre 21.29 N 89.53 W, 45-60 deg from the northeast, depicted case 17 km, 2630 kg/m3, 12 km/s, 60 deg. Gulick et al. 2019: ~200 km crater, 40-50 km radius transient cavity. The 650 m average water depth appears only on a 2008 talk slide by Gulick that cites Gulick et al. 2008. The crater goal band (144-216 km) covers the published 150-200 km.

## Candidates not used

- **Eltanin** (2.15 Ma, 1-4 km body into a 5 km deep basin, Smit 1997 and Kyte, ODP 178 data report). No crater was found, but the Collins water-layer equation still gives a 3.3 km seafloor crater for a 1 km body. The goal "no crater" is not expressible either: a null crater fails every crater goal.
- **Carancas 2007.** A stony body cannot make a 13.5 m crater in this model. With the Eq. 9 strength (~0.5 MPa), a 1.6-3 m chondrite at 12 km/s breaks up near 45 km and bursts at 37-40 km.
- **Sikhote-Alin 1947.** The model treats the body as one intact iron and gives an ~85 m crater, not the observed field of small craters.

## Sources not reached

- Jenniskens et al. 2009 Nature full text: paywalled; only the abstract was read (PubMed). The usual "4.1 m, 83 t" is therefore not used.
- Chyba et al. 1993 full text: paywalled; abstract read on NTRS, parameters read via Boslough & Crawford 2008.
- Melosh & Collins 2005 Nature full text: paywalled; values read in the press release.
- Stöffler et al. 2002 MAPS full text: HTTP 403; the LPSC abstract by the same authors was used.
- Gersonde et al. 1997 (Eltanin): the AWI repository refused the connection.
- Kring 2007 Barringer guidebook (LPI): HTTP 403.
- Earth Impact Database website: its old domain (passc.net) now serves unrelated content; the NASA ARES table of the database was used.
- Gulick et al. 2008 Nature Geoscience: not read (source of the 650 m water depth, seen only on a slide).
- Karro et al. 2025 (Ries diameter): the server returned a zip archive, which was not opened.
