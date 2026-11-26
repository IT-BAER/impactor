# Impactor: browser impact simulator

**Status:** ready-for-agent

Source: grilling session of 26 November 2026 (5 rounds, all decisions confirmed by the owner).

## Problem Statement

I want to see what really happens when an object hits the Earth: an asteroid, a comet, or any other body. Existing impact calculators give me numbers and flat map circles, and impact games give me spectacle without correct physics. I want both in one place: a realistic Earth I can look at like in a globe viewer, an impact that looks and sounds right, and numbers I can trust because their scientific source is shown.

## Solution

Impactor is a free public website. The player sees a photorealistic Earth, picks an object, aims it by clicking a target or by throwing it from near-Earth space, and watches the entry, the impact and the consequences on a timeline that runs from seconds to hours.

Every number comes from published scaling laws and is shown with its source and its limits. The visuals are procedural effects whose size and timing follow those numbers. Ocean impacts start a simulated wave that travels across the real ocean and floods the coasts it reaches. A results panel shows the effect zones on the map with the cities and the number of people inside each zone. Challenges ask the player to recreate real events.

## User Stories

### Earth and camera

1. As a player, I want to see the whole Earth from orbit with atmosphere and clouds, so that the scene looks real before I do anything.
2. As a player, I want to rotate and zoom from the full globe down to a city-sized view, so that I can choose a target precisely.
3. As a player, I want satellite imagery and terrain relief at close zoom, so that I recognise the place I am aiming at.
4. As a player, I want to pick a date and time, so that the Sun position, day side and night side are correct for it.
5. As a player, I want to see city lights on the night side, so that populated areas are visible in the dark.
6. As a player, I want a director camera that follows the object through entry and frames the impact, so that I do not miss the event.
7. As a player, I want any input to give me the free camera back, so that I can look where I want during the impact.
8. As a player, I want to search for a place by name, so that I can jump to a city without navigating by hand.

### Objects

9. As a player, I want a library of 15 to 20 ready objects (asteroid types, comet, car, airliner, space station, skyscraper, the Moon), so that I can start with one click.
10. As a player, I want each library object to show its mass, size, density and material, so that I know what I am throwing.
11. As a player, I want a custom body with free values for diameter, density, speed, entry angle, direction and strength, so that I can test any case.
12. As a player, I want presets of known events (Chelyabinsk, Tunguska, Barringer, Chicxulub), so that I can compare with history.
13. As a player, I want small or fragile objects to burn up or break apart when physics says so, so that the result is honest even when nothing reaches the ground.
14. As a player, I want to throw something as large as the Moon and get a clearly labelled planet-scale result, so that extreme cases do not produce false precision.

### Aiming

15. As a player, I want to click a target on the globe and set speed, angle and direction, so that I can run an impact in seconds.
16. As a player, I want to throw the object from near-Earth space with a start position and velocity, so that gravity decides where and how it arrives.
17. As a player, I want a preview line of the path before I release the object, so that I can correct my aim.
18. As a player, I want the Moon and the Sun at their real positions for the chosen date to bend the path, so that the throw follows real gravity.
19. As a player, I want a time warp during long flights, so that I do not wait hours for the arrival.
20. As a player, I want a miss, a fly-by or a hit on the Moon to be reported as such, so that a failed throw is also a result.
21. As a player, I want the game to derive entry speed, angle and location from my throw, so that the impact part uses exactly what the trajectory produced.

### Entry and impact

22. As a player, I want to see the entry trail, heating and breakup at the correct altitude, so that I understand what the atmosphere does to the object.
23. As a player, I want an airburst shown as an airburst with its height and energy, so that events without a crater are also shown correctly.
24. As a player, I want the fireball, crater, ejecta and blast wave at true scale relative to the terrain, so that I can judge the size against real geography.
25. As a player, I want the blast and seismic waves to arrive at the correct time for each distance, so that the timing teaches me the physics.
26. As a player, I want the crater to stay on the terrain and the burned area to stay visible, so that the Earth keeps the marks of my impacts.
27. As a player, I want about 10 impacts to add up until I press reset, so that I can compare several impacts side by side.
28. As a player, I want the ground type at the target to be shown (water depth, sedimentary or crystalline rock) and to switch the rock type by hand, so that I know which input shaped the crater.

### Time

29. As a player, I want the entry and the first minute in real time with an optional slow motion, so that I feel the real speed of the event.
30. As a player, I want a time-lapse with a scrubber for the following hours, so that I can follow blast, ejecta and waves around the globe.
31. As a player, I want to replay from any point on the timeline, so that I can watch a phase again.

### Ocean impacts

32. As a player, I want an ocean impact to show the water cavity and the reduced seafloor crater, so that water depth has a visible effect.
33. As a player, I want to watch the wave travel across the real ocean with arrival times at each coast, so that I see which coasts are hit and when.
34. As a player, I want a fine flooding simulation for every affected coast, computed one coast after another with visible progress, so that I see how far the water goes inland everywhere.
35. As a player, I want the rest of the results to be usable while the flooding is still computing, so that I am not blocked for minutes.
36. As a player, I want the tsunami and flooding results labelled with their confidence, so that I do not mistake disputed science for exact numbers.

### Results

37. As a player, I want a results panel with energy, breakup altitude, crater size, fireball radius, thermal radiation, air blast, seismic magnitude and ejecta, so that I get the full picture in numbers.
38. As a player, I want each number to name its source, so that I can check it.
39. As a player, I want the effect zones drawn on the map with the names of the cities inside, so that I can relate the numbers to real places.
40. As a player, I want the estimated number of people inside each zone and inside flooded areas, so that I understand the scale in human terms.
41. As a player, I want long-term global effects described by energy class with a source and shown as a spreading dust veil, so that I know what follows without a fake climate simulation.
42. As a player, I want metric units with an imperial switch and energy also in megatons of TNT, so that I can read values in the units I know.
43. As a player, I want a neutral scientific tone without gore, so that the game stays respectful about real cities.

### Challenges

44. As a player, I want about 8 challenges that ask me to recreate real events within a tolerance, so that I have goals beyond free play.
45. As a player, I want to see how close my attempt was to the target values, so that I can improve it.
46. As a player, I want my challenge progress stored in my browser without an account, so that it is still there next time.

### Sharing and site

47. As a player, I want all settings of an impact stored in the URL, so that a link reproduces my impact exactly.
48. As a player, I want a button that saves a clean screenshot, so that I can share the picture.
49. As a visitor, I want a methods page that lists every formula, its source and its known limits, so that I can judge the accuracy claim.
50. As a visitor, I want an attribution page for all data and models, so that the licences are respected and visible.
51. As a visitor, I want no ads, no tracking and no cookies, so that I can use the site without a consent banner.
52. As a supporter, I want a donation link on the about page, so that I can support the project.

### Quality, performance, accessibility

53. As a player with an integrated GPU, I want a Medium preset that holds 60 fps at 1920x1200, so that the game is smooth on a normal laptop.
54. As a player with a dedicated GPU, I want High and Ultra presets, so that I get the best image my hardware allows.
55. As a player, I want the preset chosen automatically and changeable by hand, so that the game starts in a usable state.
56. As a phone user, I want the game to run on a reduced level, so that I can at least try it.
57. As a player, I want physically timed sound effects with a mute button, so that the blast is heard with the right delay.
58. As a photosensitive player, I want a reduced-flash setting and respect for my reduced-motion preference, so that the impact flash is safe for me.
59. As a player on a slow connection, I want the globe to become interactive quickly and detail to stream in later, so that I am not waiting on a loading screen.

## Implementation Decisions

### Stack

- TypeScript, Vite build, Vitest for tests. Static output only: no backend, no accounts.
- Rendering with three.js on the WebGL 2 renderer. The WebGPU renderer is not used: its maintainers still call it experimental and the cloud package below does not support it.
- Atmosphere and volumetric clouds from the Takram three-geospatial packages (atmosphere, clouds), composited with the `postprocessing` library, which the cloud package requires.
- Hosting on a static host (assumed Cloudflare Pages; the domain is decided at release).

### Modules

- **Physics core.** Pure calculation, no rendering and no browser API. Takes a scenario (object, entry speed, angle, direction, target location, ground type, water depth) and returns the full result: energy, entry and breakup, airburst or crater, fireball, thermal radiation, air blast, seismic, ejecta, validity flags, and an event timeline with the time of each effect at each distance. This is the single source of all numbers; the renderer never computes physics.
- **Scaling laws.** Baseline is Collins, Melosh and Marcus 2005, including its atmospheric breakup model, so that results can be compared with the Earth Impact Effects Program. Every output value carries a source reference and a validity range.
- **Planet-scale mode.** Above a stated size limit the physics core returns energy comparisons only (against crust melting and gravitational binding energy) with a flag "outside the validity of the model". The renderer shows a generic global-melt visual for this flag.
- **Trajectory.** Pure calculation. Restricted n-body: the object is a massless particle under Earth, Moon and Sun gravity. Moon and Sun positions come from an analytic ephemeris for the chosen date. Start range up to about 1 million km from the Earth. Output: hit on Earth (entry speed, angle, direction, location), hit on the Moon, or miss. The same module produces the preview line.
- **Tsunami and flooding solver.** Shallow-water simulation on the GPU. Global grid of a few kilometres over real sea depth for propagation, arrival times and coastal wave heights. Fine local grids nested from the global wave for land flooding, computed for every affected coast one after another with progress reporting. The starting wave comes from published estimates and is labelled uncertain. A CPU reference implementation on a small grid exists for tests.
- **Globe.** Tile streaming for imagery and terrain, date-based lighting, night lights, clouds. Crater deformation and scorch marks are applied on top of the streamed terrain and kept for about 10 impacts.
- **Effects.** Procedural entry trail, breakup, fireball, shock ring, ejecta, dust veil, water cavity and wave surface. Each effect reads size and timing from the event timeline of the physics core.
- **Timeline.** One clock for simulation time with real-time, slow-motion and time-lapse rates and a scrubber. Effects, sound and results panel all follow this clock.
- **Population and places.** A preprocessed population grid and a city list, both static files. Counts people inside each effect zone and inside flooded areas. No fatality estimate.
- **Object library.** 15 to 20 free-licence models, each with verified mass, size, density and strength, plus the custom body. Shape does not change the physics: the object enters the model by mass, density, size and strength.
- **Challenges.** About 8 definitions (target values and tolerances of real events), evaluated against the physics result. Progress in browser local storage.
- **Scenario codec.** Encodes and decodes a full scenario to and from the URL. A decoded link must reproduce the same result.
- **Audio.** Designed sound effects, delayed by the camera distance when the camera is inside the atmosphere, muffled in the orbit view. No music.
- **UI.** Cinematic and minimal: near-black panels, muted desaturated blue accents, thin type, no orange accents, no corner glows. The UI fades out during entry and impact and returns with the results panel and timeline. English only, all text in one place for later translation.

### Data sources

- Far view imagery: NASA Blue Marble. Night lights: NASA Black Marble.
- Close imagery: Sentinel-2 cloudless 2016 by EOX, CC BY 4.0, with the required attribution line.
- Terrain: Terrain Tiles on AWS, with attribution for the underlying sources.
- Population: GHS-POP (EU JRC), CC BY 4.0, preprocessed to a compact static grid.
- Sea depth: a global bathymetry grid (candidate GEBCO).
- Ground type: water depth from the bathymetry; land defaults to sedimentary rock with a manual switch to crystalline rock.

### Quality tiers

- Presets Low, Medium, High, Ultra, chosen automatically, changeable by hand.
- Medium must hold 60 fps at 1920x1200 on the development laptop (integrated Intel Arc 140T), proven on that machine.
- High and Ultra target a dedicated GPU and are tested by the owner on another machine before release.
- Phones run the Low preset; they are not a quality target.

### Release

- Release 1 contains all parts. Internal build order: core impact game, then object library and challenges, then tsunami and flooding, then throw mode. Each internal step ends with a playable build.
- If a part misses the quality bar after a fixed number of attempts, the owner decides per case between more work and moving the part to a later release.

## Testing Decisions

A good test here checks external behaviour through a calculation interface: a scenario goes in, numbers come out, and the numbers are compared with a published reference. Tests do not look at internal formulas, intermediate variables or rendering code.

Three seams are tested automatically, all without a browser:

1. **Scenario to result.** The physics core is run on the worked examples of the papers and on about 20 reference cases from the Earth Impact Effects Program, with a stated tolerance. Covers land impact, airburst, ocean impact, burn-up, and the planet-scale flag. Challenge evaluation and the URL codec round trip are tested at the same seam.
2. **Throw to entry conditions.** The trajectory module is run on cases with known answers: two-body limits with analytic solutions, energy conservation, a known miss, a known Moon hit.
3. **Wave and flood solver.** The CPU reference implementation is run on a small grid against analytic shallow-water solutions (wave speed over constant depth, mass conservation, run-up on a plane beach). The GPU solver is compared with the CPU reference on the same small grid.

Rendering, effects, sound and UI are not covered by automated tests. Each visual feature is checked by one capture from the running game that is looked at and shown to the owner. Frame rate on the Medium preset is measured on the development laptop.

There is no prior art in the repository: it is new. The first tests also bring a CI run on push to the main branch and the test command in the project instructions file.

## Out of Scope

- Real-time fluid or shock simulation of the impact itself (hydrocode).
- Nuclear weapons and any other explosion model.
- Player upload of own 3D models.
- An "indestructible object" switch or any other non-physical mode.
- Street-level zoom, 3D buildings, a ground observer camera.
- Designing asteroid orbits around the Sun.
- A climate simulation; fatality estimates.
- Live weather, music, video export.
- Languages other than English.
- Accounts, a backend, ads, tracking.
- Paid map or tile services.

## Further Notes

### Open checks before the affected part is built

These are not verified yet. Each one can change a decision above.

- Whether the EOX tile server may be used for the traffic of a public site. If not, the close imagery needs another source or own hosting.
- The licence of the bathymetry grid.
- How Collins et al. 2005 handles water depth, and which published estimate is used for the starting wave of a tsunami.
- The vertical accuracy of the terrain data, which limits the accuracy of flooding.
- A free licence and correct physical data for each library model.
- Whether the WebGL fallback path matters at all, since WebGL 2 is the only renderer used.

### Main risks

- **Fine flooding simulation for every coast.** This is the heaviest part and can take many minutes for a large ocean impact. It rests on elevation data with limited accuracy. It is the first candidate for the per-case decision at the quality gate.
- **Everything in release 1.** Nothing is public until four large parts pass.
- **Runtime dependency on third-party tile servers** for close imagery and terrain.
- **High and Ultra presets cannot be tested on the development machine.**

### Assumptions made without a question

TypeScript with Vite and Vitest; Cloudflare Pages as the host; units as in story 42; four quality presets; the breakup model of Collins et al. 2005 as baseline; reduced-flash and reduced-motion support; results usable before flooding finishes; a limit of about 10 kept impacts; a place search (story 8).
