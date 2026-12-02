// Static text of the methods page. Strings are trusted HTML written here; nothing user-supplied is rendered.
// Facts come from docs/science/*.md and the physics report; equation numbers are those of the cited source.

/** Link to a source in the registry section of the page. */
export const src = (id: string): string => `<a class="src-id" href="#src-${id}">${id}</a>`

/** Equation row: equation label, relation (HTML), source ids, optional note (HTML). */
export type EqRow = readonly [eq: string, relation: string, sources: readonly string[], note?: string]

export interface Stage {
  id: string
  title: string
  intro: string
  rows: readonly EqRow[]
}

export const intro = `
<p>Impactor is a free browser simulator. You choose an object, a speed, an angle and a target on a 3D Earth, and it shows what the
impact does. Every number on screen comes from one physics module that uses published scaling laws. This page lists what that module
computes, the equations behind each number, how it was checked, where it stops being valid, and where each equation comes from.</p>

<h3>What it computes</h3>
<ul>
  <li><strong>Regional effects</strong> of a single impactor, from the impact point out to a few thousand kilometres: entry, airburst or
  crater, fireball and thermal radiation, seismic shaking, ejecta, air blast. These follow the Earth Impact Effects Program of
  Collins, Melosh and Marcus (2005) ${src('collins2005')}, with the changes listed under "Paper versus live code" below.</li>
  <li><strong>Tsunami</strong> for ocean impacts. The starting wave is a parabolic water cavity after Ward and Asphaug
  ${src('ward2003')}, capped by the water depth, and it is propagated with a shallow-water solver on a global grid. The solver has no wave
  dispersion. Where the wave reaches a coast, a finer model estimates the flooded land, with the run-up limited after Korycansky and Lynett
  ${src('korycansky2007')}. <strong>Confidence is low</strong>: the science of impact tsunamis is disputed, and the app always labels it so.</li>
  <li><strong>Global effects</strong> are <em>qualitative</em>. They are looked up by impact energy class (atmospheric, local,
  regional, continental, global, mass extinction, and so on) from Toon et al. ${src('toon1997')} and Morrison et al. ${src('mcs1994')}. The
  simulator does not model climate, dust, fires, ozone or ecosystems.</li>
  <li><strong>Planet-scale mode</strong> applies when the bodies are so large that the scaling laws no longer apply. The simulator then
  shows only energy comparisons (oceans vaporised, crust melted, Moon-forming impact, gravitational binding energy) and no crater or
  regional effects.</li>
  <li><strong>Recurrence</strong>: how often an impact of this energy happens somewhere on Earth.</li>
  <li><strong>Energy comparisons</strong>: the impact energy in Hiroshima bombs (15 kt) ${src('malik1985')} and Tsar Bombas (50 Mt)
  ${src('adamsky1994')}, and the recorded impact nearest in energy on a logarithmic scale: Chelyabinsk 2013, about 0.5 Mt
  ${src('brown2013')}; Tunguska 1908, 3-5 Mt ${src('boslough2008')}; Meteor Crater, about 9 Mt ${src('melosh2005')}; Chicxulub,
  about 10<sup>23</sup> J ${src('morgan2022')}. These energies are uncertain by tens of percent (Chicxulub by an order of magnitude).</li>
  <li><strong>Rock-vapour atmosphere</strong> (giant impacts): the energy left in the hot silicate vapour follows the fit
  8.29&times;10<sup>-9</sup> E<sup>1.23</sup> J for 45 degree impacts, which puts 1 to 21 % of the impact energy into it
  ${src('citron2022')}. It wraps the Earth, radiating at about 2300 K (at least 1500 K), and glows until that energy is radiated
  to space; its front advances with the earliest ejecta, on near-grazing orbits at sqrt(gR), and reaches the far side after
  about 42 min ${src('collins2005')}. It is shown only when it would glow longer than that. 5&times;10<sup>27</sup> J
  evaporates one ocean mass; the melted share of the surface is interpolated in log energy between the paper's 1500 km run
  (melt only near the impact) and its 2700 km run (the whole surface melts). The fit is extrapolated below the paper's
  smallest run, as the paper itself does for its 710 km estimate.</li>
</ul>

<h3>What it does not compute</h3>
<ul>
  <li>No weather, terrain shielding or building response in the physics.</li>
  <li>No ablation, no fragment-by-fragment trajectories: the impactor is one sphere that may pancake after breakup.</li>
  <li>No climate or ecological aftermath, no casualty estimate.</li>
  <li>Nothing here is a hazard assessment. It is an educational model with the uncertainties described below.</li>
</ul>
`

export const stages: readonly Stage[] = [
  {
    id: 'entry',
    title: 'Entry: strength, breakup, pancake, airburst',
    intro: `<p>An exponential atmosphere (scale height 8 km, surface density 1 kg/m<sup>3</sup>), drag coefficient C<sub>D</sub> = 2.
    The body is intact until the ram pressure equals its strength, then flattens ("pancake") until it bursts or hits the ground. The game shows a
    profile computed by numerical quadrature of d(ln v)/dz (Eq. 7 above breakup, the Eq. 17 integrand below), 4000 steps from 100 km to
    burst or surface. The closed forms below are the paper's. Regime: <em>airburst</em> if z<sub>b</sub> &gt; 0; <em>ground</em>
    otherwise; <em>burn-up</em> if the overpressure at ground zero of an airburst is below 690 Pa (the live "glass may shatter" threshold);
    <em>planet scale</em> as described under Global effects.</p>`,
    rows: [
      ['1', '<var>E</var> = &frac12; <var>m</var><sub>i</sub> <var>v</var><sub>0</sub><sup>2</sup> = (&pi;/12) &rho;<sub>i</sub> <var>L</var><sub>0</sub><sup>3</sup> <var>v</var><sub>0</sub><sup>2</sup>', ['collins2005']],
      ['5', '&rho;(<var>z</var>) = &rho;<sub>0</sub> exp(&minus;<var>z</var>/<var>H</var>), &rho;<sub>0</sub> = 1 kg/m<sup>3</sup>, <var>H</var> = 8 km', ['collins2005']],
      ['9', 'log<sub>10</sub> <var>Y</var><sub>i</sub> = 2.107 + 0.0624 &radic;&rho;<sub>i</sub> (Pa; &rho;<sub>i</sub> in kg/m<sup>3</sup>), used when no strength is given', ['collins2005']],
      ['8 (live)', '<var>v</var>(<var>z</var>) = <var>v</var><sub>0</sub> exp{&minus;3 &rho;(<var>z</var>) <var>C</var><sub>D</sub> <var>H</var> / (2 &rho;<sub>i</sub> <var>L</var><sub>0</sub> sin&theta;)}', ['collins2005', 'eiepLive'], 'The paper prints 4 in the denominator; the live code and the reference cases use 2.'],
      ['12 (live)', '<var>I</var><sub>f</sub> = 8.155 <var>C</var><sub>D</sub> <var>H</var> <var>Y</var><sub>i</sub> / (&rho;<sub>i</sub> <var>L</var><sub>0</sub> <var>v</var><sub>0</sub><sup>2</sup> sin&theta;)', ['collins2005', 'eiepLive'], 'The paper constant is 4.07. If <var>I</var><sub>f</sub> &ge; 1 the body reaches the surface intact.'],
      ['11', '<var>z</var>* = &minus;<var>H</var> [ ln(<var>Y</var><sub>i</sub> / (&rho;<sub>0</sub> <var>v</var><sub>0</sub><sup>2</sup>)) + 1.308 &minus; 0.314 <var>I</var><sub>f</sub> &minus; 1.303 &radic;(1 &minus; <var>I</var><sub>f</sub>) ]', ['collins2005'], 'Breakup altitude.'],
      ['16', '<var>l</var> = <var>L</var><sub>0</sub> sin&theta; &radic;(&rho;<sub>i</sub> / (<var>C</var><sub>D</sub> &rho;(<var>z</var>*)))', ['collins2005'], 'Dispersion length scale.'],
      ['15', '<var>L</var>(<var>z</var>) = <var>L</var><sub>0</sub> &radic;(1 + (2<var>H</var>/<var>l</var>)<sup>2</sup> (exp{(<var>z</var>* &minus; <var>z</var>)/(2<var>H</var>)} &minus; 1)<sup>2</sup>)', ['collins2005'], 'Pancake spreading.'],
      ['17', '<var>v</var>(<var>z</var>) = <var>v</var>(<var>z</var>*) exp{&minus;&frac34; (<var>C</var><sub>D</sub> &rho;(<var>z</var>*) / (&rho;<sub>i</sub> <var>L</var><sub>0</sub><sup>3</sup> sin&theta;)) &int;<sub><var>z</var></sub><sup><var>z</var>*</sup> exp((<var>z</var>* &minus; <var>z</var>&prime;)/<var>H</var>) <var>L</var><sup>2</sup>(<var>z</var>&prime;) d<var>z</var>&prime;}', ['collins2005']],
      ['18', '<var>z</var><sub>b</sub> = <var>z</var>* &minus; 2<var>H</var> ln[1 + (<var>l</var>/(2<var>H</var>)) &radic;(<var>f</var><sub>p</sub><sup>2</sup> &minus; 1)], <var>f</var><sub>p</sub> = 7', ['collins2005'], 'Airburst altitude. A swarm that reaches the ground first (z<sub>b</sub> &le; 0) strikes with the speed from the Eq. 17 integral.'],
      ['19, 20', 'Closed forms of the Eq. 17 integral for an airburst (19) and a ground strike (20, 2013 errata form)', ['collins2005', 'collins2013']],
    ],
  },
  {
    id: 'crater',
    title: 'Crater',
    intro: `<p>Pi-group scaling for the transient crater, then collapse into a simple or complex final crater. Target densities: sedimentary 2500, crystalline
    2700 (live; the paper prints 2750), water 1000 kg/m<sup>3</sup>. If the swarm is wider than the crater, the live code halves the transient
    diameter instead of only reporting a crater field.</p>
    <p>On the globe a complex crater on land shows a melt lake: the melt volume of Eq. 30 pooled level in the drawn crater bowl. Its look is a visual
    estimate, not a model result: the surface starts near 2300 K (impact melt is superheated, above 2370 &deg;C in places; Timms et al. 2017, Earth Planet. Sci. Lett. 477, 52)
    and crusts over within minutes, with melt near 1500 K in the cracks. Simple craters show no lake, because their melt is mixed into the breccia lens.</p>`,
    rows: [
      ['21', '<var>D</var><sub>tc</sub> = 1.161 (&rho;<sub>i</sub>/&rho;<sub>t</sub>)<sup>1/3</sup> <var>L</var><sup>0.78</sup> <var>v</var><sub>i</sub><sup>0.44</sup> <var>g</var><sup>&minus;0.22</sup> sin<sup>1/3</sup>&theta;', ['collins2005'], 'SI units. <var>v</var><sub>i</sub> is the speed after entry. The constant is 1.365 for the cavity in a water layer.'],
      ['25', '<var>d</var><sub>tc</sub> = <var>D</var><sub>tc</sub> / (2&radic;2)', ['collins2005']],
      ['22', '<var>D</var><sub>fr</sub> = 1.25 <var>D</var><sub>tc</sub>', ['collins2005'], 'Simple crater. Live code: complex if 1.25 D<sub>tc</sub> &ge; 3.2 km.'],
      ['23', '<var>V</var><sub>br</sub> = 0.032 <var>D</var><sub>fr</sub><sup>3</sup>', ['collins2005'], 'Breccia lens volume.'],
      ['48', '<var>h</var><sub>fr</sub> = 0.07 <var>D</var><sub>tc</sub><sup>4</sup> / <var>D</var><sub>fr</sub><sup>3</sup>', ['collins2005'], 'Final rim height.'],
      ['24', '<var>t</var><sub>br</sub> = 2.8 <var>V</var><sub>br</sub> (<var>d</var><sub>tc</sub> + <var>h</var><sub>fr</sub>) / (<var>d</var><sub>tc</sub> <var>D</var><sub>fr</sub><sup>2</sup>)', ['collins2005'], 'Breccia lens thickness.'],
      ['26', '<var>d</var><sub>fr</sub> = <var>d</var><sub>tc</sub> + <var>h</var><sub>fr</sub> &minus; <var>t</var><sub>br</sub>', ['collins2005'], 'Simple crater depth.'],
      ['27', '<var>D</var><sub>fr</sub> = 1.17 <var>D</var><sub>tc</sub><sup>1.13</sup> / <var>D</var><sub>c</sub><sup>0.13</sup>, <var>D</var><sub>c</sub> = 3.2 km', ['collins2005'], 'Complex crater; diameters in km.'],
      ['28 (errata, live)', '<var>d</var><sub>fr</sub> = 37 <var>D</var><sub>fr</sub><sup>0.301</sup> (metres)', ['collins2013', 'eiepLive'], 'The 2005 paper prints 0.4 D<sup>0.3</sup> (km). The errata fit is 0.294 D<sub>km</sub><sup>0.301</sup>; the live code uses the equivalent 37 D<sub>m</sub><sup>0.301</sup>.'],
      ['30', '<var>V</var><sub>m</sub> = 8.9&times;10<sup>&minus;12</sup> <var>E</var> sin&theta; (m<sup>3</sup>, <var>E</var> in J)', ['collins2005'], 'Melt volume, only for v<sub>i</sub> above 12 km/s. Melt sheet thickness from Eq. 31. For water targets the gate uses the water-surface speed and the seafloor energy.'],
      ['46', '<var>V</var><sub>tc</sub> = &pi; <var>D</var><sub>tc</sub><sup>3</sup> / (16&radic;2); transient rim height <var>h</var><sub>tr</sub> = <var>D</var><sub>tc</sub>/14.1', ['collins2005']],
      ['', '<var>T</var> = 0.8 &radic;(<var>D</var>/<var>g</var>)', ['melosh1989'], 'Crater formation time. Not an equation of Collins et al. 2005.'],
    ],
  },
  {
    id: 'thermal',
    title: 'Fireball and thermal radiation',
    intro: `<p>A fireball forms only when the impact speed is at least 15 km/s. Airbursts have no thermal output in the live calculator and none here.
    Luminous efficiency &eta; = 3&times;10<sup>&minus;3</sup> (uncertain by two orders of magnitude), <var>T</var>* = 3000 K.
    Exposure is reduced by the horizon (Earth curvature).</p>
    <p>On the globe the fireball lights the terrain and the clouds with the radiated energy &eta;<var>E</var>: the power rises to &eta;<var>E</var>/&tau;<sub>t</sub> at
    <var>T</var><sub>t</sub> and then decays so that the total stays &eta;<var>E</var>, radiated into the upper half space at the temperature that follows from Eq. 35 (3000 K),
    and dimmed by the clear air of the atmosphere model. Before the impact the light is the bolide itself, with a tenth of its energy loss rate.
    Ground fires are drawn on land inside the distance where trees ignite (Table 1) and outside the continuous ejecta blanket. How they develop is a visual
    estimate, not a model result: they grow into a mass fire within 2 to 3 hours and burn out within about half a day, as the fires at Hiroshima did
    (U.S. Strategic Bombing Survey 1946); flames radiate near 1500 K; fuel is estimated from the brightness of the imagery, so snow, ice and bare sand do not burn.
    Smoke is not drawn, and airbursts light no fires, because the model gives them no thermal output.</p>`,
    rows: [
      ['32', '<var>R</var><sub>f</sub> = 0.002 <var>E</var><sup>1/3</sup> (m, <var>E</var> in J)', ['collins2005'], 'Fireball radius at maximum radiation.'],
      ['33', '<var>T</var><sub>t</sub> = <var>R</var><sub>f</sub> / <var>v</var><sub>i</sub>', ['collins2005'], 'Time of maximum radiation.'],
      ['34', '&Phi; = &eta; <var>E</var> / (2&pi; <var>r</var><sup>2</sup>)', ['collins2005'], 'Thermal exposure, J/m<sup>2</sup>.'],
      ['35', '&tau;<sub>t</sub> = &eta; <var>E</var> / (2&pi; <var>R</var><sub>f</sub><sup>2</sup> &sigma; <var>T</var>*<sup>4</sup>)', ['collins2005'], 'Duration of irradiation.'],
      ['36, 37', '<var>f</var> = (2/&pi;)(&delta; &minus; (<var>h</var>/<var>R</var><sub>f</sub>) sin&delta;), <var>h</var> = (1 &minus; cos&Delta;) <var>R</var><sub>E</sub>, &delta; = arccos(<var>h</var>/<var>R</var><sub>f</sub>)', ['collins2005'], 'Visible fraction of the fireball; zero if <var>h</var> &ge; <var>R</var><sub>f</sub>.'],
      ['39, Table 1', '&Phi;<sub>ign</sub>(<var>E</var>) = &Phi;<sub>ign</sub>(1 Mt) <var>E</var><sub>Mt</sub><sup>1/6</sup>', ['collins2005', 'glasstone1977'], 'Ignition and burn thresholds for clothing, plywood, grass, newspaper, trees and skin.'],
    ],
  },
  {
    id: 'seismic',
    title: 'Seismic shaking',
    intro: `<p>Seismic efficiency 10<sup>&minus;4</sup>. Shaking is reported as an effective magnitude and a Modified Mercalli range. The constants of
    Eqs. 41a and 41c are those of the live code, decided by the reference cases.</p>`,
    rows: [
      ['40', '<var>M</var> = 0.67 log<sub>10</sub> <var>E</var> &minus; 5.87', ['collins2005']],
      ['41a (live)', '<var>M</var><sub>eff</sub> = <var>M</var> &minus; 0.00238 <var>r</var><sub>km</sub> + 0.0658, <var>r</var> &lt; 60 km', ['collins2005', 'eiepLive'], 'The paper prints &minus;0.0238 <var>r</var>.'],
      ['41b', '<var>M</var><sub>eff</sub> = <var>M</var> &minus; 0.0048 <var>r</var><sub>km</sub> &minus; 1.1644, 60 &le; <var>r</var> &lt; 700 km', ['collins2005']],
      ['41c (live)', '<var>M</var><sub>eff</sub> = <var>M</var> &minus; 1.66 log<sub>10</sub>&Delta; &minus; 3.599, <var>r</var> &ge; 700 km (&Delta; in degrees)', ['collins2005', 'eiepLive'], 'The paper prints &minus;6.399.'],
      ['42', '<var>T</var><sub>s</sub> = <var>r</var><sub>km</sub> / 5 (s)', ['collins2005'], 'Arrival of the major shaking.'],
      ['Table 2, 3', 'Effective magnitude to Mercalli range', ['collins2005'], 'Live mapping: 9 or more is X-XII, below 2 is I.'],
    ],
  },
  {
    id: 'ejecta',
    title: 'Ejecta',
    intro: `<p>No ejecta is reported inside the final crater, when it is blocked by the atmosphere (impact energy below 200 Mt, beyond the fireball radius),
    or beyond 10,000 km where the ballistic arrival equation stops being valid.</p>`,
    rows: [
      ['47', '<var>t</var><sub>e</sub> = <var>D</var><sub>tc</sub><sup>4</sup> / (112 <var>r</var><sup>3</sup>)', ['collins2005'], 'Deposit thickness at distance <var>r</var> from the crater centre.'],
      ['49&ndash;52', 'Ballistic flight at 45 degrees: <var>T</var><sub>e</sub> from the orbit of semi-major axis <var>a</var> and eccentricity <var>e</var>, with <var>v</var><sub>e</sub><sup>2</sup> = 2<var>g</var><var>R</var><sub>E</sub> tan(&Delta;/2) / (1 + tan(&Delta;/2))', ['collins2005'], 'Arrival time of ejecta.'],
      ['53', '<var>d</var> = <var>d</var><sub>c</sub> (<var>D</var><sub>fr</sub> / (2<var>r</var><sub>km</sub>))<sup>2.65</sup>, <var>d</var><sub>c</sub> = 2400 (<var>D</var><sub>fr</sub>/2)<sup>&minus;1.62</sup>', ['collins2005'], 'Mean fragment diameter (m).'],
    ],
  },
  {
    id: 'airblast',
    title: 'Air blast',
    intro: `<p>Scaled from a 1 kt explosion: <var>r</var><sub>1</sub> = <var>r</var> / <var>E</var><sub>kt</sub><sup>1/3</sup> and
    <var>z</var><sub>b1</sub> = <var>z</var><sub>b</sub> / <var>E</var><sub>kt</sub><sup>1/3</sup> (Eq. 57). In the regular-reflection region the
    live code uses Collins et al. (2017) in place of Eqs. 55 and 56. A linear blend joins it to the Mach region over a band of width
    0.00328 <var>z</var><sub>b1</sub><sup>2</sup>, assumed centred on <var>r</var><sub>m1</sub>.</p>`,
    rows: [
      ['54', '<var>p</var> = (<var>p</var><sub>x</sub> <var>r</var><sub>x</sub> / (4 <var>r</var><sub>1</sub>)) (1 + 3 (<var>r</var><sub>x</sub>/<var>r</var><sub>1</sub>)<sup>1.3</sup>)', ['collins2005'], '<var>p</var><sub>x</sub> = 75 000 Pa; <var>r</var><sub>x</sub> = 290 + 0.65 <var>z</var><sub>b1</sub> m (live; paper 289). Mach region.'],
      ['Eq. 7 (2017)', '<var>p</var> = 3.14&times;10<sup>11</sup> (<var>r</var><sup>2</sup> + <var>z</var><sub>b</sub><sup>2</sup>)<sup>&minus;1.3</sup> + 1.8&times;10<sup>7</sup> (<var>r</var><sup>2</sup> + <var>z</var><sub>b</sub><sup>2</sup>)<sup>&minus;0.565</sup>', ['collins2017'], 'Regular reflection, 1 kt scaling. Replaces Eqs. 55 and 56.'],
      ['58', '<var>r</var><sub>m1</sub> = 550 <var>z</var><sub>b1</sub> / (1.2 (550 &minus; <var>z</var><sub>b1</sub>))', ['collins2005'], 'Where the Mach region begins.'],
      ['59', '<var>u</var> = (5<var>p</var> / (7<var>P</var><sub>0</sub>)) <var>c</var><sub>0</sub> / (1 + 6<var>p</var> / (7<var>P</var><sub>0</sub>))<sup>1/2</sup>', ['collins2005'], 'Peak wind; <var>P</var><sub>0</sub> = 10<sup>5</sup> Pa, <var>c</var><sub>0</sub> = 330 m/s.'],
      ['64', '<var>T</var><sub>b</sub> = <var>r</var> / <var>c</var><sub>0</sub>', ['collins2005'], 'Arrival time. Live code uses the slant range for airbursts.'],
      ['Table 4', 'Overpressure thresholds for glass, vehicles, trees, wood-frame and masonry buildings, bridges', ['collins2005', 'glasstone1977']],
    ],
  },
  {
    id: 'water',
    title: 'Water impact',
    intro: `<p>The body slows in the water column, then excavates a crater in the seafloor if it still moves faster than its settling speed in water
    (drag of Wünnemann et al. 2010, Eq. 1, balanced by buoyant weight). Bodies with density at or below water always form a crater.
    Thermal radiation and air blast use the energy at the water surface; seismic and ejecta use the energy at the seafloor.</p>`,
    rows: [
      ['65', '<var>v</var><sub>floor</sub> = <var>v</var><sub>surface</sub> exp{&minus;3 &rho;<sub>w</sub> <var>C</var><sub>D</sub> <var>d</var><sub>w</sub> / (2 &rho;<sub>i</sub> <var>L</var> sin&theta;)}, <var>C</var><sub>D</sub> = 0.877', ['collins2005', 'wunnemann2010']],
      ['21', 'Water cavity: <var>D</var><sub>tc</sub> with constant 1.365, &rho;<sub>t</sub> = 1000 kg/m<sup>3</sup>, <var>v</var><sub>i</sub> at the surface. Seafloor crater: constant 1.161, &rho;<sub>t</sub> = 2700, <var>v</var><sub>i</sub> at the seafloor', ['collins2005']],
    ],
  },
  {
    id: 'tsunami',
    title: 'Tsunami (low confidence)',
    intro: `<p>The physics module returns the initial condition; the shallow-water solver in <code>src/ocean</code> propagates it over the
    bathymetry on a latitude-longitude grid (advection terms, optional Coriolis, flooding). The solver is non-dispersive. Impact cavities are about
    as wide as the ocean is deep, so a non-dispersive model overpredicts far-field amplitude. Collins et al.'s own estimates are 1/<var>r</var>
    decays at constant depth, with no shoaling or run-up, and the live calculator prints no tsunami values.</p>
    <p>The wave heights the app shows are therefore the solver's values scaled to the rim-wave law (errata Eqs. 11 and 12). The scale is that law over
    the solver's own crest on a flat ocean of the impact depth, as a function of distance from the impact. The decay with distance then follows
    Collins and Melosh, and the effect of the real sea floor (shoaling, refraction, shadowing by land) stays in the result. Treat every tsunami number as a rough sketch.</p>`,
    rows: [
      ['errata 11', '<var>A</var><sub>rim</sub> = min(<var>D</var><sub>tc</sub>/14.1, <var>H</var>), at <var>R</var> = 3<var>D</var><sub>tc</sub>/4', ['collins2013'], 'Rim-wave amplitude shown with the result.'],
      ['errata 12', '<var>A</var> = <var>A</var><sub>rim</sub> <var>R</var> / <var>r</var>', ['collins2013'], 'Decay with distance, 1/<var>r</var>.'],
      ['errata 13&ndash;15', 'Collapse wave, only if <var>H</var> &gt; 2<var>L</var>: <var>A</var><sub>max</sub> = 0.06 min(<var>d</var><sub>tc</sub>, <var>H</var>) at 5<var>D</var><sub>tc</sub>/2, decay exponent <var>q</var> = 3 exp(&minus;0.8 <var>L</var>/<var>H</var>)', ['collins2013']],
      ['errata 16', '<var>c</var> = &radic;((<var>g</var>&lambda;/2&pi;) tanh(2&pi;<var>H</var>/&lambda;)), &lambda; = 2<var>D</var><sub>tc</sub>', ['collins2013'], 'Arrival time. The form that reproduces the archived legacy outputs.'],
      ['3', '&eta;<sub>0</sub>(<var>r</var>) = &minus;<var>D</var><sub>C</sub> (1 &minus; <var>r</var><sup>2</sup>/<var>R</var><sub>C</sub><sup>2</sup>) for <var>r</var> &le; &radic;2 <var>R</var><sub>C</sub>, else 0', ['ward2003'], 'Solver initial condition. The cavity volume is pushed into the rim. Cavity depth <var>D</var><sub>C</sub> is capped at the water depth.'],
    ],
  },
  {
    id: 'flooding',
    title: 'Coastal flooding (low confidence)',
    intro: `<p>For coasts the wave reaches, the app reruns a box around the coast on the 30 arc-second elevation grid with a wetting and drying
    shallow-water solver (Manning friction 0.025 at sea, 0.04 on land). The open edges of the box take the sea level and the depth-mean velocity
    recorded in the global run. The box has no buildings, sea walls or other defences, and the solver has no dispersion.</p>
    <p>A shallow-water model does not break waves, so on its own it lets a steep impact wave run up too far. The app limits the largest run-up
    in the box to the law Korycansky and Lynett fitted to impact wave trains. If the first run exceeds that limit, the boundary forcing is scaled
    down and the box is run again (three runs at most) until the largest run-up is within 10 % of the limit. The deep-water height
    <var>H</var><sub>0</sub> is the height of the largest incoming wave at the box edge, from its crest to the deeper neighbouring trough. It is brought
    back to deep water with the linear shoaling coefficient and reduced by the 1/<var>r</var> decay from the box edge to the nearest coast.
    Because <var>H</var><sub>0</sub> is a deep-water equivalent, linear shoaling over the sea floor between the box edge and the coast does
    not change it: shoaling depends only on the depth where the wave is measured. What the 1/<var>r</var> step leaves out is refraction, the
    focusing of the wave on headlands and its spreading in bays.
    The slope <var>s</var> is the mean slope between the shore and the breaking depth. It is taken from the box grid, or from the global grid
    two degrees around the box if that slope is gentler and the global grid resolves the shelf with at least three cells (a numerical choice).
    Depth, area and people affected are shown as low confidence.</p>`,
    rows: [
      ['', '<var>u</var><sub>n</sub> = <var>u</var><sub>ext</sub> + &radic;(<var>g</var>/<var>h</var>) (&eta;<sub>ext</sub> &minus; &eta;)', ['flather1976'], 'Open boundary of the box: the global wave enters, the reflected wave leaves.'],
      ['', '&eta;<sub>in</sub> = (&eta; + &radic;(<var>h</var>/<var>g</var>) <var><b>u</b></var>&middot;<var><b>d</b></var>) / 2', ['flather1976'], 'Incoming part of the recorded wave along its travel direction <var><b>d</b></var> (long-wave characteristic), so the part reflected by the coast does not count towards <var>H</var><sub>0</sub>.'],
      ['errata 12', '<var>H</var><sub>0</sub> = max over edge points of (<var>H</var> / <var>K</var><sub>s</sub>) min(1, <var>r</var> / <var>r</var><sub>coast</sub>)', ['collins2013'], 'Wave height <var>H</var> at an edge point at distance <var>r</var> from the impact, shoaling coefficient <var>K</var><sub>s</sub> at its depth, <var>r</var><sub>coast</sub> the distance to the nearest land in the box.'],
      ['', '<var>L</var><sub>0</sub> = <var>g</var><var>T</var><sup>2</sup> / 2&pi;, <var>T</var> = &lambda; / <var>c</var>', ['collins2013'], 'Deep-water wavelength. Period from the wavelength and speed of errata Eq. 16.'],
      ['', '<var>H</var><sub>b</sub> = 0.56 <var>H</var><sub>0</sub> (<var>H</var><sub>0</sub>/<var>L</var><sub>0</sub>)<sup>&minus;1/5</sup>, <var>d</var><sub>b</sub> = <var>H</var><sub>b</sub> / 0.78', ['komar1972'], 'Breaker height and breaking depth. The index 0.78 is the solitary-wave limit of McCowan (1894).'],
      ['', '<var>R</var> / <var>H</var><sub>0</sub> = max(0.22, &xi;), &xi; = <var>s</var> / &radic;(<var>H</var><sub>0</sub>/<var>L</var><sub>0</sub>)', ['korycansky2007'], 'Largest run-up of a breaking impact wave; &xi; is the Iribarren number.'],
      ['2.1', '<var>R</var> / <var>H</var><sub>0</sub> &le; &radic;(&pi; / 2&beta;), tan &beta; = <var>s</var>', ['miche1944', 'allsop1985'], 'Run-up of a wave that does not break, as an upper bound on the law above. Equation number of Allsop et al.'],
    ],
  },
  {
    id: 'global',
    title: 'Global effects',
    intro: `<p>Global effects are a lookup, not a calculation. The class comes from the kinetic energy before entry. Band boundaries are uncertain by about
    an order of magnitude in the sources. Bands from 5&times;10<sup>27</sup> J upward are planet scale and are not fed from the Collins scaling laws.</p>`,
    rows: [],
  },
  {
    id: 'recurrence',
    title: 'Recurrence',
    intro: `<p>The live calculator replaced the paper's Eq. 3 (<var>T</var> = 109 <var>E</var><sub>Mt</sub><sup>0.78</sup> years) with a mass-based fit after
    Bland and Artemieva, then takes the larger of that and 110 <var>E</var><sub>Mt</sub><sup>0.77</sup>. The fit, with mass <var>m</var> in kg and the interval in years:</p>`,
    rows: [
      ['', '<var>m</var> &lt; 3: 10<sup>&minus;4.568</sup> <var>m</var><sup>0.480</sup>;&nbsp; <var>m</var> &lt; 1.7&times;10<sup>10</sup>: 10<sup>&minus;4.739</sup> <var>m</var><sup>0.926</sup>;&nbsp; <var>m</var> &lt; 3.3&times;10<sup>12</sup>: 10<sup>0.922</sup> <var>m</var><sup>0.373</sup>;&nbsp; <var>m</var> &lt; 8.4&times;10<sup>14</sup>: 10<sup>&minus;0.086</sup> <var>m</var><sup>0.454</sup>;&nbsp; otherwise 10<sup>&minus;3.352</sup> <var>m</var><sup>0.672</sup>', ['bland2006', 'eiepLive']],
      ['3 (paper)', '<var>T</var> = 109 <var>E</var><sub>Mt</sub><sup>0.78</sup> years', ['collins2005'], 'Replaced by the fit above.'],
    ],
  },
]

/** Global effect classes in order, from docs/science/global-effects.md section 1.4. */
export const globalBands: readonly { cls: string; from: string; text: string; source: string }[] = [
  { cls: 'atmospheric', from: '0', text: 'Most bodies burst in the upper atmosphere and the ground hazard is negligible.', source: 'toon1997' },
  { cls: 'local', from: '10 Mt', text: 'Destroys a city to large-urban-area footprint; risk no larger than other natural disasters.', source: 'mcs1994' },
  { cls: 'regional', from: '10<sup>3</sup> Mt', text: 'State-sized land devastation and ocean-basin tsunami; from 10<sup>4</sup> Mt stratospheric water and ozone effects start to become global.', source: 'toon1997' },
  { cls: 'continental', from: '10<sup>5</sup> Mt', text: 'Transitional: global optical depth near 10, crop-freezing dust, possible global ozone destruction, hemispheric tsunami.', source: 'toon1997' },
  { cls: 'global', from: '10<sup>6</sup> Mt', text: 'Global catastrophe: ejecta reach the whole planet, photosynthesis stops, fires over more than 10<sup>7</sup> km<sup>2</sup>.', source: 'toon1997' },
  { cls: 'mass extinction', from: '10<sup>7</sup> Mt', text: 'Global firestorm and impact-winter darkness too deep for vision; probable to certain mass extinction.', source: 'toon1997' },
  { cls: 'biosphere at risk', from: '10<sup>9</sup> Mt', text: 'Survival of most life forms is at risk; ocean surface waters may be acidified.', source: 'mcs1994' },
  { cls: 'sterilization', from: '5&times;10<sup>27</sup> J', text: 'The oceans boil away and the steam rains out over thousands of years; only deep or subsurface life can survive.', source: 'citron2022' },
  { cls: 'planet remelt', from: '10<sup>29</sup> J', text: 'The whole surface is melted; near 3&times;10<sup>31</sup> J this is the scale of the Moon-forming collision.', source: 'impactorDerived' },
  { cls: 'planet disrupted', from: '2.24&times;10<sup>32</sup> J', text: "The impact energy exceeds Earth's gravitational binding energy; the planet can be dispersed.", source: 'bindingEnergy' },
]

export const globalNotes = `
<h4>Planet-scale mode</h4>
<p>The scenario is planet scale when the bare Eq. 21 transient diameter exceeds 1500 km (the paper's point where melt volume exceeds crater volume) or when the
transient crater volume exceeds half of Earth's volume (Collins et al. Table 5). A warning is shown from a volume ratio of 0.1. Only energy comparisons are
shown: oceans vaporised (5&times;10<sup>27</sup> J, ${src('citron2022')}), crust melted (6.6&times;10<sup>28</sup> J, a derived order-of-magnitude estimate,
${src('impactorDerived')}), Moon-forming impact (2.87&times;10<sup>31</sup> J, derived from ${src('carter2020')}), and the gravitational binding energy of Earth
(<var>U</var> = 3<var>GM</var><sup>2</sup>/(5<var>R</var>) = 2.24&times;10<sup>32</sup> J, ${src('bindingEnergy')}).</p>`

/** Paper-versus-live table, from the physics report. */
export const paperVsLive: readonly (readonly [item: string, paper: string, live: string, evidence: string])[] = [
  ['Eq. 8 drag factor', '3/4', '3/2', 'breakup and airburst altitudes and speeds in 40 cases'],
  ['Eq. 12 I<sub>f</sub> constant', '4.07', '8.155 (5.437 &times; 3/2)', 'same'],
  ['Crater field', 'report only', '<var>D</var><sub>tc</sub> halved', 'ocean_100m_d1000 (40 m)'],
  ['Crystalline density', '2750', '2700', 'map radius stony1km_cryst, 0.03 %'],
  ['Complex depth (errata Eq. 28)', '0.294 <var>D</var><sub>km</sub><sup>0.301</sup>', '37 <var>D</var><sub>m</sub><sup>0.301</sup>', 'ocean_5km_d4000 prints 960 m (errata gives 949)'],
  ['Eq. 41a', '<var>M</var> &minus; 0.0238 <var>r</var>', '<var>M</var> &minus; 0.00238 <var>r</var> + 0.0658', 'barringer_r10km, VI-VII'],
  ['Eq. 41c', '&minus;6.399', '&minus;3.599', 'chicxulub_r1000km, IV-V'],
  ['Mercalli mapping', 'Table 2', 'live (9 or more is X-XII, below 2 is I)', 'all 27 seismic cases'],
  ['Air blast, regular region', 'Eqs. 55 and 56', 'Collins et al. 2017 Eq. 7', 'Chelyabinsk, 0.05 %'],
  ['Mach <var>r</var><sub>x</sub>', '289 + 0.65 <var>z</var>', '290 + 0.65 <var>z</var>', 'Tunguska'],
  ['Blast energy', '<var>E</var>', 'max(<var>E</var><sub>atm</sub>, <var>E</var><sub>surface</sub>)', 'Chelyabinsk, Tunguska'],
  ['Blast altitude, ground impacts', 'surface burst, <var>T</var> = <var>r</var>/<var>c</var><sub>0</sub>', 'signed Eq. 18 <var>z</var><sub>b</sub> (negative)', 'the simulator follows the paper here; see the limits section'],
  ['Recurrence', 'Eq. 3', 'Bland and Artemieva fit, max with 110 <var>E</var><sup>0.77</sup>', '40 of 40 cases'],
  ['Airburst energy printed', '-', 'energy before entry', '11 of 11 airburst cases'],
  ['Melt gate for water targets', '<var>v</var><sub>i</sub>', 'water-surface speed, seafloor energy', 'ocean_1km_d1000'],
  ['Trees 30 % line', '40 m/s wind', 'never printed (live)', 'tunguska_90deg (52 m/s, no line)'],
  ['Ejecta fragment within 2 radii', 'not computed', 'computed', 'stony1km_r10km'],
  ['Thermal and fireball for airbursts', '-', 'none (live prints none)', '11 airburst cases'],
  ['Mt conversion', '4.18&times;10<sup>15</sup> J', '4.184&times;10<sup>15</sup> J (standard; live templates)', 'atmospheric loss "705.31 Mt"; the live blast uses 4.186&times;10<sup>12</sup> J/kt, a 0.05 % effect'],
]

export const validation = {
  intro: `<p>The reference set is 40 outputs of the live Earth Impact Effects Program (Flask port, commit d65be5d):
  Chelyabinsk, Tunguska, Barringer, Chicxulub and 1 km stony bodies at several distances, angles and rock types, ocean impacts at 100 m to 5 km in 100 m to 4000 m of water,
  two comets and a 2 m stony body. A 41st case (a 0.1 m ice body) returned HTTP 500 from the live server and is skipped.
  Eight archived outputs of the legacy water calculator are used for the water cavity, the arrival time and the collapse wave. The physics module is
  tested against all of them on every test run.</p>
  <h3>Tolerance rule</h3>
  <p>A value matches when it lies within max(1 %, half a unit of the last printed digit). The live calculator prints two significant digits and
  appends ".0", for example "150.0 km" for 154.2 km; the ".0" is a template artefact and is dropped, and integers count at least two significant digits.
  Arrival times are printed as truncated whole seconds, so they are compared with [printed, printed + 1 s). Speeds are compared against the
  miles-per-second figure, which has three digits (the km/s figure has two). Map crater and fireball radii are unrounded and compared at 1 %.</p>`,
  /** field, matched / compared, worst relative error. */
  table: [
    ['Energy before entry (J, Mt)', '40/40, 40/40', '1.34 %, 2.40 %'],
    ['Recurrence interval', '40/40', '5.56 % (printed "0.3")'],
    ['Breakup altitude', '40/40', '0.01 %'],
    ['Airburst altitude, residual velocity, airburst energy', '11/11 each', '0.00 %, 0.50 %, 0.88 %'],
    ['Surface velocity, surface energy, atmospheric loss', '29/29 each', '0.38 %, 2.30 %, 2.46 %'],
    ['Water transient crater diameter', '11/11', '0.91 %'],
    ['Transient diameter and depth, final diameter and depth', '27/27 each', '4.12 %, 2.45 %, 4.18 %, 3.72 % (all within print precision)'],
    ['Map crater radii, final and transient (unrounded)', '27/27 each', '0.03 %'],
    ['Breccia lens thickness, crater type, no-melt flag', '6/6, 27/27, 6/6', 'within print'],
    ['Melt volume', '21/21', '36.7 % (printed "0.01 km^3")'],
    ['Melt sheet thickness (complex craters)', '21/21', '2.58 %'],
    ['Thermal: time of maximum, exposure, duration, effect lines, fireball radius', '18/18 each, 21/21', '0.07 %, 0.26 %, 0.18 %, exact, 0.00 %'],
    ['Seismic magnitude, Mercalli range, arrival', '27/27 each', '0.90 %, exact, truncation rule'],
    ['Ejecta arrival, thickness, fragment size', '18/18 each', '0.62 %, 2.18 %, 4.37 %'],
    ['Air blast arrival, overpressure, wind, damage lines (airbursts)', '11/11 each', 'truncation rule, within print precision, exact'],
    ['Air blast, ground impacts (surface burst, Eq. 54)', '29/29', 'checked against Eq. 54, not the live output'],
    ['Water cavity diameter (legacy outputs)', '8/8', 'within print precision'],
    ['Tsunami arrival (errata Eq. 16, legacy outputs)', '7/7', '-'],
    ['Collapse-wave lower amplitude (legacy outputs)', '2/2 applicable rows', 'compared with the truncation interval'],
  ],
  notCompared: `<p><strong>Not compared</strong> (no output field in the simulator): visible fireball radius, apparent size and flux relative to the Sun, sound level, strewn-field ellipse,
  crater-field note, ejecta deposit type text.</p>
  <p>The paper's own worked example (Table 6, 1.75 km body) is also checked for energy, final diameter, fireball radius, time of maximum radiation, exposure, seismic arrival,
  magnitude and ejecta arrival. Air blast arrival, overpressure, wind and Mercalli intensity are not asserted against the paper, because they differ by design (later errata, the 2017 air blast
  update, and the ground-impact blast source described under the limits).</p>`,
  gaps: `<h3>Known gaps</h3>
  <ul>
    <li><strong>Seafloor crater in deep water.</strong> For the cases ocean_100m_d1000 and ocean_100m_d4000 the live calculator still scales a seafloor crater (40 m deep, 1.1 cm in the other)
    from a seafloor speed of 16 m/s or less, with its seismic and Mercalli fields. The simulator gives no seafloor impact once Eq. 65 drops below the settling speed of the body in water.
    The sources give no criterion that would reproduce the live behaviour, so these fields are listed as known gaps in the test.</li>
    <li><strong>Legacy water calculator, upper amplitude.</strong> The archived upper amplitude follows min(0.07 <var>D</var>, <var>H</var>) <var>D</var>/<var>r</var>, but the errata Eq. 12
    (implemented) gives 0.76 times that, for example 123 m against 163 m for the first archived row. The lower values the legacy calculator printed for <var>H</var> &le; 2<var>L</var> are unexplained.
    Neither is an output field of the simulator.</li>
    <li>Fireball radii [1] and [2] and the air blast map radii of the live code come from an undocumented path and are not reproduced.</li>
  </ul>`,
}

export const limits = {
  paper: [
    ['C1', 'Scope: regional consequences only, from the impact point to a few thousand km away.'],
    ['C2', 'The atmospheric-entry procedure of the paper is applied only to impactors smaller than 1 km; larger bodies are assumed unaffected by the atmosphere.'],
    ['C3', 'The entry model ignores gravity, trajectory bending and Earth curvature, and uses an exponential atmosphere.'],
    ['C4', 'Velocity: 72 km/s is the maximum for a Sun-bound impactor, but the program only caps velocity at the speed of light.'],
    ['C5', 'Crater: above a transient diameter of 1500 km the predicted melt volume exceeds the crater volume; no final crater is meaningful.'],
    ['C6', 'Ejecta: deposit limited to the fireball range below 200 Mt. The ballistic arrival equation (Eq. 49) is valid only below about 10,000 km.'],
    ['C7', 'Air blast: extrapolated from small explosions with uniform air and a flat Earth; reliability falls as impact energy rises. The paper states an overestimate of overpressure by a factor 2 to 5 above about 10,000 Mt.'],
    ['C8', 'Thermal radiation: Earth curvature confines it to a maximum range of 1500 km even for impactors about 20 km across.'],
    ['C9', 'Global environmental consequences (dust, fires, gases, climate, ozone) are explicitly not estimated by the paper; it refers to Toon et al. 1997.'],
    ['C10', 'The paper compares impactor momentum with Earth’s orbital momentum, impactor angular momentum with Earth’s, and the transient crater volume with Earth’s volume (Table 5). No cap on impactor size or energy is stated.'],
  ] as const,
  table5: [
    ['<var>V</var><sub>tc</sub>/<var>V</var><sub>E</sub> &gt; 0.5', 'Earth completely disrupted; debris forms a new asteroid belt'],
    ['0.1 &le; <var>V</var><sub>tc</sub>/<var>V</var><sub>E</sub> &le; 0.5', 'Earth strongly disturbed but loses little mass'],
    ['<var>V</var><sub>tc</sub>/<var>V</var><sub>E</sub> &lt; 0.1', 'Earth not strongly disturbed, negligible mass loss'],
  ] as const,
  more: `
  <h3>Further limits of this implementation</h3>
  <ul>
    <li><strong>Ground-impact air blast.</strong> The simulator treats a ground impact as a surface burst (Eq. 54 with <var>z</var><sub>b</sub> = 0, arrival <var>r</var>/<var>c</var><sub>0</sub>), as the paper does.
    The live calculator places the source at the negative altitude of Eq. 18 instead, which is not physical: for a 1 km stony body its shock appears 120 s after impact, for Chicxulub 245 s,
    and Barringer at 1 km gives 1.5 bar where the surface burst gives 28.7 bar. The 29 ground cases therefore differ from the live output for air blast arrival, overpressure, wind and damage lines;
    the test checks them against Eq. 54 instead.</li>
    <li><strong>Settling criterion.</strong> The seafloor-impact criterion does not apply to bodies with density at or below water, which always form a crater.</li>
    <li><strong>Tsunami.</strong> The solver has no dispersion. Its amplitudes are scaled to the 1/<var>r</var> rim-wave law, which is itself a rough estimate, and the near field
    (within about 5 crater radii) is outside the validity of shallow-water models (Wünnemann et al. 2010). The initial cavity is a deliberately simple starting condition, with amplitude
    capped by the water depth. The scale is measured in a run without advection terms; the app's solver has them, and they steepen a large wave. For a 1 km stony body over a flat
    5 km ocean the scaled heights are up to 9 % above the law within about 900 km and about 5 % below it at 2700 km (measured with the CPU twin of the solver). Always low confidence.</li>
    <li><strong>Coastal flooding.</strong> The run-up limit is a fit to model runs on plane slopes; real coasts are not plane. The deep-water height is carried from the edge of the box
    to the coast with the 1/<var>r</var> law alone, without refraction, so headlands can see higher and bays lower run-up than shown. The elevation grid has 30 arc-second cells (about 900 m) and shows no buildings, sea walls or dunes.</li>
    <li><strong>Global classes.</strong> Boundaries of the energy classes are uncertain by about an order of magnitude. The crust-melt and Moon-forming energies are derived order-of-magnitude values, not published figures.</li>
    <li><strong>Planet scale.</strong> Above the planet-scale threshold only energy comparisons are shown. An energy above the binding energy is necessary, not sufficient, for the planet to be dispersed.</li>
    <li><strong>Uncertain constants.</strong> Crater scaling constants are uncertain within about 0.8 to 1.5, luminous efficiency over two orders of magnitude (10<sup>&minus;4</sup> to 10<sup>&minus;2</sup>),
    seismic efficiency 10<sup>&minus;5</sup> to 10<sup>&minus;3</sup>, ejecta thickness exponent &minus;2.5 to &minus;3.5. Melt is about twice overestimated at angles of 15 degrees or less and
    about ten times underestimated for ice impactors.</li>
  </ul>
  <p>Results outside the model range carry a warning in the app.</p>`,
}

export const privacy = `
<p>Impactor has no tracking, no analytics and sets no cookies. Settings and progress are stored only in your browser (localStorage) and never sent anywhere.
Map imagery and elevation tiles are requested directly from the public servers named in the credits below, which can see your IP address as for any web request.</p>`

export const licences: readonly { name: string; licence: string }[] = [
  { name: 'three.js', licence: 'MIT' },
  { name: 'Takram three-geospatial (@takram/three-geospatial, @takram/three-atmosphere, @takram/three-clouds)', licence: 'MIT' },
  { name: 'postprocessing', licence: 'Zlib' },
  { name: 'astronomy-engine', licence: 'MIT' },
]
