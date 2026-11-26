# Object library: sources, licences, model candidates

Companion to `objects.json` (18 objects). Researched 2026-11-26. No model file was downloaded; every model entry is a candidate for the owner to approve.

## Method

- **Volume-equivalent diameter**: `d = (6 V / pi)^(1/3)`. Each object states the volume used (`volumeM3`) and where it comes from (`volumeBasis`).
- **Bulk density**: `massKg / volumeM3`. For artificial objects the enclosed volume is stated per object. Where it rests on an assumed shape factor, the object is marked `verified: false`.
- **Strength (`strengthPa`)**: the bulk yield strength used for atmospheric breakup, where breakup happens when `rho_air v^2 = Y` (Collins et al. 2005 eq. 10).
  - Asteroids without a measured entry strength use the Collins 2005 eq. 9 density-strength relation `log10(Y) = 2.107 + 0.0624 sqrt(rho)` (docs/science/collins2005-equations.md). It is valid for 1000-8000 kg/m^3.
  - Popova et al. (2011, MAPS 46, 1525) measured 13 meteorite falls. First-breakup bulk strengths were 0.1 to ~1 MPa, severe breakups came at 5-10 MPa, and ~10 MPa was the upper limit for stony material above ~1 kg. Entry strengths were 10^-1 to 10^-2 of the recovered samples' tensile strength (read from the EPSC-DPS2011-1262 abstract, https://meetingorganizer.copernicus.org/EPSC-DPS2011/EPSC-DPS2011-1262.pdf; journal record https://ui.adsabs.harvard.edu/abs/2011M&PS...46.1525P).
  - For a C-type rubble pile the Collins relation gives about 1.8e4 Pa, below Popova's range. Keep this in mind when tuning.
  - Artificial objects: every `strengthPa` is an **engineering estimate**, an order of magnitude of the structural crush stress. The derivation is in each object's notes.
- **Planetary bodies** (Vesta, Ceres, Moon, Everest rock): `strengthPa` is nominal. Gravity dominates and the body is much larger than the 8 km scale height, so atmospheric breakup has no effect on the outcome.
- **Constants**: G = 6.67430e-11 m^3 kg^-1 s^-2 (CODATA 2018); 1 short ton = 907.18474 kg; 1 long ton = 1016.0469 kg; seawater = 1025 kg/m^3.

## Objects

The table rounds values for display; the exact values are in `objects.json`.

| id | category | mass kg | density kg/m^3 | d_eq m | strength Pa | verified |
|---|---|---|---|---|---|---|
| bennu | asteroid | 7.329e10 | 1190 | 489.7 | 1.8e4 (Collins) | yes |
| itokawa | asteroid | 3.51e10 | 1900 | 328 | 6.7e4 (Collins) | yes |
| psyche-fragment | asteroid | 2.18e12 | 4172 | 1000 | 1.4e6 (Collins) | yes (hypothetical size) |
| chelyabinsk | asteroid | 1.34e7 | 3300 | 19.8 | 1e6 (Borovicka 2013) | yes |
| comet-67p | comet | 9.982e12 | 533 | 3293 | 10 (Groussin 2015) | yes |
| meteor-crater-iron | asteroid | 2.68e8 | 8000 | 40 | 4.9e7 (Collins) | yes |
| everest-rock | natural | 1.088e15 | 3000 | 8849 | 3.4e5 (Collins) | yes (hypothetical) |
| vesta | planetary | 2.590e20 | 3460 | 522,770 | nominal | yes |
| ceres | planetary | 9.384e20 | 2162 | 939,400 | nominal | yes |
| moon | planetary | 7.346e22 | 3344 | 3,474,800 | nominal | yes |
| car | artificial | 1226 | 154 | 2.48 | 1e5 (est.) | no |
| city-bus | artificial | 19,500 | 226 | 5.48 | 1e5 (est.) | no |
| a380 | artificial | 575,000 | 237 | 16.67 | 1e5 (est.) | yes |
| iss | artificial | 419,725 | 418 | 12.43 | 1e5 (est.) | no |
| empire-state-building | artificial | 3.311e8 | 316 | 126 | 1e6 (est.) | no |
| aircraft-carrier | artificial | 1.016e8 | 410 | 77.9 | 1e6 (est.) | no |
| tungsten-rod | artificial | 8300 | 19,250 | 0.937 | 1e9 (est.) | no |
| voyager | artificial | 721.9 | 597 | 1.32 | 1e5 (est.) | yes |

Sanity checks: Bennu's derived diameter (489.7 m) matches the published mean diameter (490.06 m). Vesta's mass/volume (3463 kg/m^3) matches the SBDB density (3460). Itokawa's derived diameter (328 m) fits its 535 x 294 x 209 m axes.

## Unverified values (why `verified: false`)

| object | value | reason |
|---|---|---|
| car | enclosed volume = 0.70 x bounding box | Assumed shape factor; it drives density and d_eq. Mass and dimensions are official (VW South Africa spec sheet). |
| city-bus | enclosed volume = 0.90 x bounding box | Assumed shape factor. Mass is the gross vehicle weight (laden), because the Daimler sheet lists no unladen weight. |
| iss | height 20 m | Not on the NASA page; it is a placeholder. Mass and pressurized volume are verified. |
| empire-state-building | footprint 129 x 57 m | Not on the fact sheet. The product matches the official 79,288 ft^2 site area. "Tons" is assumed to mean short tons. |
| aircraft-carrier | enclosed volume = 2.5 x submerged volume; 3rd dimension | Assumed factor. The Navy page labels 134 ft as "Height", but the figure equals the waterline beam. |
| tungsten-rod | 6.1 x 0.3 m dimensions; density 19,250 | Seen only via a search summary of Wikipedia; the 2003 USAF report was not read. Popular mass figures range from 9 to 10.9 t. Pure-W density was not read from a primary handbook. |

Values read only from search-index abstract text, not from the publisher page: the Jorda 2016 67P dimensions (4.34 x 2.60 x 2.12 km). The publisher and HAL pages blocked the fetch.

Values from a press release, not the paper: the Meteor Crater impactor size (40 m) and mass (300,000 tons). Source: University of Arizona release on Melosh & Collins 2005, Nature 434, 157.

## Sources by object

- **bennu**: Lauretta D. S. et al. (2019), Nature 568, 55-60, Table 1, doi:10.1038/s41586-019-1033-6 (read via PMC6557581). Values: mass (7.329 +/- 0.009) x 10^10 kg, volume 0.0615 km^3, density 1190 +/- 13 kg/m^3, mean diameter 490.06 m, equatorial extents 564.73 x 536.10 m, polar extent 498.49 m.
- **itokawa**: Fujiwara A. et al. (2006), Science 312, 1330-1334, doi:10.1126/science.1125841 (abstract via Europe PMC). Values: axes 535, 294, 209 m; mass 3.51 x 10^10 kg; density 1.9 +/- 0.13 g/cm^3.
- **psyche-fragment**: JPL SBDB 16 Psyche, https://ssd-api.jpl.nasa.gov/sbdb.api?sstr=16&phys-par=1. Values: density 4.172 +/- 0.145 g/cm^3 (Farnocchia et al. 2024, AJ 168, 21); 278 x 238 x 171 km, D 222 km (Shepard et al. 2021, PSJ 2, 125).
- **chelyabinsk**:
  - Popova O. P. et al. (2013), Science 342, 1069, doi:10.1126/science.1242642 (full text read). Values: 1.3 x 10^7 kg, 19.8 +/- 4.6 m, 3.3 g/cm^3, 19.16 km/s, fragmentation onset at 0.2 MPa, meteorites ~330 MPa compressive.
  - Borovicka J. et al. (2013), Nature 503, 235, doi:10.1038/nature12671: bulk strength ~1 MPa, breakup at 45-30 km.
  - Brown P. G. et al. (2013), Nature 503, 238, doi:10.1038/nature12741: ~19 m (17-20 m), ~500 kt.
- **comet-67p**:
  - Patzold M. et al. (2016), Nature 530, 63, doi:10.1038/nature16535: GM 666.2 m^3/s^2, mass 9982 x 10^9 kg, 533 +/- 6 kg/m^3, porosity 72-74 %.
  - ESA "Inside Rosetta's comet": volume ~18.7 km^3.
  - Jorda L. et al. (2016), Icarus 277, 257, doi:10.1016/j.icarus.2016.05.002: dimensions.
  - Groussin O. et al. (2015), A&A 583, A32, doi:10.1051/0004-6361/201526379 (arXiv:1509.02707 abstract read): tensile 3-15 Pa (upper limit 150 Pa), shear 4-30 Pa, compressive 30-150 Pa.
- **meteor-crater-iron**: https://www.eurekalert.org/news-releases/679397 for size and mass. Iron density 8000 kg/m^3 is the Collins 2005 preset (docs/science/collins2005-equations.md line 37).
- **everest-rock**: Kathmandu Post, 8 Dec 2020, joint Nepal-China announcement of 8,848.86 m. Dense-rock density 3000 kg/m^3 is the Collins 2005 preset.
- **vesta**: JPL SBDB 4 Vesta, https://ssd-api.jpl.nasa.gov/sbdb.api?sstr=4&phys-par=1, citing Park R. S. et al. 2025, Nature Astronomy, doi:10.1038/s41550-025-02533-7. Values: GM 17.2882844 km^3/s^2, D 522.77 km, extent 569.24 x 554.48 x 452.66 km, density 3.460 g/cm^3.
- **ceres**: Park R. S. et al. (2016), Nature 537, 515, doi:10.1038/nature18955 (PDF read). Values: M = 938.416 x 10^18 kg, 2162 +/- 8 kg/m^3, volume 434.0 x 10^6 km^3, semi-axes 483.1/481.0/445.9 km.
- **moon**: NASA NSSDC Moon Fact Sheet, https://nssdc.gsfc.nasa.gov/planetary/factsheet/moonfact.html.
- **car**: VW South Africa "The New Golf Specifications" (Golf 8.5, 2025), 1.4 TSI. Values: 4282 x 1789 x 1483 mm, curb mass 1226 kg.
- **city-bus**: Daimler Buses "The Citaro. Technical data" (facts-citaro.pdf). Values: 12,135 x 2,550 x 3,095 mm, GVW 19,500 kg.
- **a380**:
  - Airbus "A380 Aircraft Characteristics - Airport and Maintenance Planning", Rev. Dec 01/25, https://www.aircraft.airbus.com/sites/default/files/2025-12/AC_A380_20251201.pdf. Values: MTOW up to 575,000 kg; span 79.75 m; length 72.73 m; fuselage width 7.14 m; pressurized fuselage volume 2,100 m^3; usable fuel 323,546 l.
  - Airbus A380 product page: 73 m, 79.8 m, 24 m.
- **iss**: NASA "Space Station Facts and Figures". Values: 419,725 kg, pressurized 1,005 m^3, habitable 388 m^3, 109 m end-to-end, 67 m module length, 94 m truss.
- **empire-state-building**: ESB fact sheet, https://esbnyc.com/sites/default/files/esb_fact_sheet_final.pdf. Values: 365,000 tons, 37 million ft^3, 1,454 ft to tip, 79,288 ft^2 site.
- **aircraft-carrier**: US Navy AIRLANT, CVN 78 Command History page. Values: 100,000 long tons full load, 1,106 ft length, 256 ft flight deck width, 134 ft "height".
- **tungsten-rod**:
  - Wikipedia "Kinetic bombardment" (search summary only).
  - Plansee W-MMC brochure 09-2021: heavy alloys 17.0-18.8 g/cm^3; DENAL 920-120-25 yield 720 MPa, UTS 1030 MPa.
- **voyager**:
  - NASA NSSDCA Voyager 1 (1977-084A). Values: 721.9 kg; bus 0.47 m high and 1.78 m across flats; HGA 3.66 m; magnetometer boom 13 m.
  - NASA Science Voyager spacecraft page: 3.7 m HGA.

## Licences and attribution text

- **NASA (science.nasa.gov 3D Resources, VTAD resource pages, SVS)**
  - The NASA guidelines (https://www.nasa.gov/nasa-brand-center/images-and-media/) say NASA material is "generally not subject to copyright in the United States".
  - NASA "should be acknowledged as the source".
  - The NASA insignia and logotype are not public domain, and use must not imply NASA endorsement.
  - The GitHub mirror README (nasa/NASA-3D-Resources) says "These assets are free and without copyright".
  - Attribution line: `Model: NASA (<credit on the page>), via science.nasa.gov 3D Resources`.
- **Sketchfab CC BY 4.0**: the licence label was read from the Sketchfab API.
  - Attribution line: `"<title>" by <author> (https://sketchfab.com/<author>) is licensed under CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/)`.
  - Link `https://sketchfab.com/models/<uid>` redirects to the canonical page.
  - Downloading needs a free Sketchfab account.
- **Sketchfab / Poly Pizza CC0**: no attribution required. Crediting the scanning institution is still courteous (WirtualneMuzeaMalopolski for the meteorite scans; Kay Lousberg for the car).
- **67P derived models**: the uploaders license them CC BY, but the data is ESA's.
  - ESA's Rosetta blog states CC BY-SA 3.0 IGO for NAVCAM shape models, with the credit "ESA/Rosetta/NAVCAM, CC BY-SA IGO 3.0".
  - The ESA page for the OSIRIS shape model (sci.esa.int 54728) states no specific licence.
  - ESA's own Sketchfab upload is CC BY-NC, so avoid it.
  - Check the upstream licence before shipping a 67P model.

## Model candidates (none downloaded)

Triangle counts are Sketchfab `faceCount` values; NASA pages do not publish counts.

| object | candidate 1 | candidate 2 | fallback |
|---|---|---|---|
| bennu | NASA VTAD Bennu GLB 0.84 MB, https://science.nasa.gov/resource/bennu-3d-model | NASA SVS 5069 (very high-poly GLBs) | none needed |
| itokawa | NASA VTAD Itokawa GLB 1.61 MB, https://science.nasa.gov/?p=140307 | - | none needed |
| psyche-fragment | Sketchfab marin14 "(16) Psyche - MPCD model", CC BY, 6,464 tris, 0.16 MB | Sketchfab Earth_2 "16 Psyche", CC BY, 16,576 tris, 0.40 MB | scale to 1 km |
| chelyabinsk | Sketchfab "Pultusk" meteorite scan, CC0, 58,912 tris, 14.4 MB | - | procedural noise icosphere |
| comet-67p | Sketchfab steren, CC BY (ESA data), 62,908 tris, 5.29 MB | Sketchfab Tortillon, CC BY (ESA data), 37,390 tris, 9.42 MB | - |
| meteor-crater-iron | Sketchfab "Morasko" iron meteorite scan, CC0, 64,000 tris, 43.6 MB (decimate) | - | procedural |
| everest-rock | **no free model fits** | - | procedural noise-displaced icosphere, or a scaled asteroid shape |
| vesta | NASA VTAD Vesta GLB 4.84 MB | - | - |
| ceres | NASA VTAD Ceres GLB 9.09 MB | - | textured sphere |
| moon | NASA SVS 14959 moon_small.glb / Moon_NASA_LRO_8k_Topo_Small.glb (size not listed) | - | SphereGeometry + LRO colour map |
| car | Poly Pizza Kay Lousberg "Car Hatchback", CC0, glTF | Sketchfab shazzamm low-poly Golf 2, CC BY, 527 tris, 0.10 MB | - |
| city-bus | Sketchfab polylabs1 "City Bus", CC BY, 5,545 tris, 0.36 MB | Sketchfab MaG80 "City bus", CC BY, 14,233 tris, 1.08 MB | - |
| a380 | Sketchfab davidbroutian "Airbus A380", CC BY, 67,580 tris, 4.41 MB | Sketchfab nobilishornet2 "Airbus A380 - 800", CC BY, 6,778 tris, 2.28 MB | - |
| iss | NASA ISS (B) GLB 0.47 MB | NASA ISS (A) GLB ~0.04 MB | - |
| empire-state-building | Sketchfab krprom, CC BY, 15,982 tris, 2.00 MB | Sketchfab microsoft, CC BY, 710 tris, 0.04 MB | - |
| aircraft-carrier | Sketchfab Uxxman "Gerald Ford Aircraft Carrier", CC BY, 2,682 tris, 8.45 MB (texture-heavy) | Sketchfab MirzaArrafiERV_45 "USS Dwight D. Eisenhower", CC BY, 7,996 tris, 2.42 MB | - |
| tungsten-rod | **no model needed** | - | CylinderGeometry(0.15, 0.15, 6.1), metal material |
| voyager | NASA "Voyager Probe (A)" GLB 0.28 MB | NASA "Voyager Probe (B)" GLB 1.64 MB | - |

Objects without a free ready model: **everest-rock** (procedural) and **tungsten-rod** (procedural cylinder). The two meteorite scans (Pultusk, Morasko) stand in for the shapes of Chelyabinsk and the Meteor Crater iron; they are not the actual bodies.

Size note: several candidates are large (Morasko 43.6 MB, Pultusk 14.4 MB, carrier 8.45 MB, Ceres 9.09 MB). Plan a decimation/Draco or meshopt step before bundling.
