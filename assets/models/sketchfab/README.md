# Sketchfab drop folder

Download each model below and save it in this folder under the given file name. Downloading needs a free Sketchfab account. On the model page, click **Download 3D Model** and choose **glTF** (the zip) or **GLB**. Either works; keep the name as listed (`<id>.zip` or `<id>.glb`).

Do not rename the models inside the zip. Licences were read from the Sketchfab API on 26 November 2026; check that the label on the page still matches before you download.

| File name | Object | Model | Author | Licence | Tris |
|---|---|---|---|---|---|
| `chelyabinsk` | Chelyabinsk stand-in | [“Pułtusk” meteorite](https://sketchfab.com/models/737a8574cd2d4dc5a1c35388fdae353c) | WirtualneMuzeaMalopolski | CC0 | 58,912 |
| `meteor-crater-iron` | Meteor Crater iron stand-in | [“Morasko” iron meteorite](https://sketchfab.com/models/37fd0d100a3246f2892ece5f8d178c06) | WirtualneMuzeaMalopolski | CC0 | 64,000 |
| `psyche-fragment` | 16 Psyche | [(16) Psyche - MPCD model](https://sketchfab.com/models/3e6c11389df24e0799a49e2247af6023) | marin14 | CC BY 4.0 | 6,464 |
| `comet-67p` | Comet 67P | [ESA Rosetta: Comet and Philae's landing site](https://sketchfab.com/models/464c6be099f046bc9716a587c06a81b6) | steren | CC BY 4.0 (ESA data, see note) | 62,908 |
| `city-bus` | City bus | [City Bus](https://sketchfab.com/models/dd99ebfc07e54d4fa674fd07b4bbef92) | polylabs1 | CC BY 4.0 | 5,545 |
| `a380` | Airbus A380 | [Airbus A380 - 841 Lufthansa](https://sketchfab.com/models/0de836a0d2b04fdf92f0d56c7886c82b) | nobilishornet2 | CC BY 4.0 | 6,778 |
| `aircraft-carrier` | Aircraft carrier | [Gerald R. Ford Aircraft Carrier](https://sketchfab.com/models/99447dc3fa484a219b2d8f60c08fefbc) | _WonderBoy_ | CC BY 4.0 | 20,412 |
| `empire-state-building` | Empire State Building | [Empire State Building](https://sketchfab.com/models/0b5b5e4c66a7433f8f8ad24536eac167) | krprom | CC BY 4.0 | 15,982 |
| `car` | Car | [Stylized low-poly Volkswagen Golf 2](https://sketchfab.com/models/5a707141a9ff4ec78c70b44868f3100c) | shazzamm | CC BY 4.0 | 527 |

Notes:

- The A380 and carrier picks are the lighter candidates from `docs/science/objects.md` (the 67,580-tri A380 and the 8.45 MB texture-heavy carrier would bloat the bundle). If you prefer the detailed A380, use [davidbroutian's model](https://sketchfab.com/models/98d21f9c8104445f814cef47ef992889) instead, same file name.
- 67P: the uploader licenses the model CC BY, but the shape data is ESA's (NAVCAM shape models are CC BY-SA 3.0 IGO). The credit line will name both. Skip ESA's own upload, which is CC BY-NC.
- Everything here gets decimated and compressed (meshopt) before it goes into `public/models`. The originals stay in this folder and are not committed (see `.gitignore`).
