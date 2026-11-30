// Source registry for the methods page. Every Source.id emitted by the physics core is a key here.

export interface SourceEntry {
  citation: string
  url?: string
  doi?: string
}

export const sources: Record<string, SourceEntry> = {
  collins2005: {
    citation:
      'Collins G. S., Melosh H. J., Marcus R. A. (2005) Earth Impact Effects Program: A Web-based computer program for calculating the regional environmental consequences of a meteoroid impact on Earth. Meteoritics & Planetary Science 40(6):817-840.',
    url: 'https://impact.ese.ic.ac.uk/static/effects.pdf',
    doi: '10.1111/j.1945-5100.2005.tb00157.x',
  },
  collins2013: {
    citation: 'Collins G. S., Melosh H. J. (2013) Errata and Improvements in Earth Impact Effects Program, 13 May 2013 (appended to the paper PDF).',
    url: 'https://impact.ese.ic.ac.uk/static/effects.pdf',
  },
  collins2017: {
    citation:
      'Collins G. S., Lynch E., McAdam R., Davison T. M. (2017) A numerical assessment of simple airblast models of impact airbursts. Meteoritics & Planetary Science 52(8):1542-1560.',
    doi: '10.1111/maps.12873',
  },
  eiepLive: {
    citation:
      'Imperial College London, Earth Impact Effects Program, Flask port impact.py, commit d65be5d (2026-10-30), Apache-2.0. Used where the live calculator differs from the paper; the reference cases come from this code.',
    url: 'https://github.com/ImperialCollegeLondon/impact',
  },
  bland2006: {
    citation: 'Bland P. A., Artemieva N. A. (2006) The rate of small impacts on Earth. Meteoritics & Planetary Science 41(4):607-631 (mass-frequency fit as implemented in the live EIEP code).',
  },
  glasstone1977: {
    citation:
      'Glasstone S., Dolan P. J. (1977) The Effects of Nuclear Weapons, 3rd edition. US Department of Defense and Energy Research and Development Administration (threshold tables as reproduced in Collins et al. 2005, Tables 1 and 4).',
  },
  melosh1989: {
    citation: 'Melosh H. J. (1989) Impact Cratering: A Geologic Process. Oxford University Press.',
  },
  wunnemann2010: {
    citation:
      "Wünnemann K., Collins G. S., Weiss R. (2010) Impact of a cosmic body into Earth's ocean and the generation of large tsunami waves: insight from numerical modeling. Reviews of Geophysics 48, RG4006.",
    doi: '10.1029/2009RG000308',
  },
  ward2003: {
    citation: 'Ward S. N., Asphaug E. (2003) Asteroid impact tsunami of 2880 March 16. Geophysical Journal International 153:F6-F10.',
    doi: '10.1046/j.1365-246X.2003.01944.x',
  },
  korycansky2007: {
    citation: 'Korycansky D. G., Lynett P. J. (2007) Run-up from impact tsunami. Geophysical Journal International 170(3):1076-1088.',
    doi: '10.1111/j.1365-246X.2007.03531.x',
  },
  komar1972: {
    citation: 'Komar P. D., Gaughan M. K. (1972) Airy wave theory and breaker height prediction. Proceedings of the 13th Conference on Coastal Engineering, Vancouver, 405-418.',
    doi: '10.9753/icce.v13.20',
  },
  miche1944: {
    citation: 'Miche R. (1944) Mouvements ondulatoires de la mer en profondeur constante ou décroissante. Annales des Ponts et Chaussées 114 (four parts).',
  },
  allsop1985: {
    citation: 'Allsop N. W. H., Franco L., Hawkes P. J. (1985) Wave run-up on steep slopes: a literature review. Hydraulics Research Wallingford, Report SR 1 (Eq. 2.1 gives the Miche run-up).',
  },
  flather1976: {
    citation: 'Flather R. A. (1976) A tidal model of the north-west European continental shelf. Mémoires de la Société Royale des Sciences de Liège, 6e série, 10:141-164.',
  },
  toon1997: {
    citation: 'Toon O. B., Zahnle K., Morrison D., Turco R. P., Covey C. (1997) Environmental perturbations caused by the impacts of asteroids and comets. Reviews of Geophysics 35(1):41-78.',
    doi: '10.1029/96RG03038',
  },
  mcs1994: {
    citation: 'Morrison D., Chapman C. R., Slovic P. (1994) The impact hazard. In: Gehrels T. (ed.) Hazards Due to Comets and Asteroids, University of Arizona Press (Table 2).',
  },
  malik1985: {
    citation: 'Malik J. (1985) The Yields of the Hiroshima and Nagasaki Nuclear Explosions. Los Alamos National Laboratory report LA-8819 (Hiroshima 15 kt, +-20 %).',
  },
  adamsky1994: {
    citation: "Adamsky V., Smirnov Yu. (1994) Moscow's Biggest Bomb: the 50-Megaton Test of October 1961. Cold War International History Project Bulletin 4:3, 19-21.",
  },
  brown2013: {
    citation: 'Brown P. G. et al. (2013) A 500-kiloton airburst over Chelyabinsk and an enhanced hazard from small impactors. Nature 503:238-241.',
    doi: '10.1038/nature12741',
  },
  boslough2008: {
    citation: 'Boslough M. B. E., Crawford D. A. (2008) Low-altitude airbursts and the impact threat. International Journal of Impact Engineering 35(12):1441-1448 (Tunguska 3-5 Mt).',
    doi: '10.1016/j.ijimpeng.2008.07.053',
  },
  melosh2005: {
    citation: 'Melosh H. J., Collins G. S. (2005) Meteor Crater formed by low-velocity impact. Nature 434:157.',
    doi: '10.1038/434157a',
  },
  morgan2022: {
    citation: 'Morgan J. V., Bralower T. J., Brugger J., Wuennemann K. (2022) The Chicxulub impact and its environmental consequences. Nature Reviews Earth & Environment 3:338-354 (impact energy about 1e23 J).',
    doi: '10.1038/s43017-022-00283-y',
  },
  citron2022: {
    citation: 'Citron R. I., Stewart S. T. (2022) Large Impacts onto the Early Earth: Planetary Sterilization and Iron Delivery. Planetary Science Journal (arXiv:2201.09349).',
    url: 'https://arxiv.org/abs/2201.09349',
  },
  carter2020: {
    citation: 'Carter P. J., Lock S. J., Stewart S. T. (2020) The energy budgets of giant impacts. Journal of Geophysical Research: Planets (arXiv:1912.04936).',
    url: 'https://arxiv.org/abs/1912.04936',
  },
  bindingEnergy: {
    citation:
      'Uniform-sphere gravitational binding energy U = 3GM^2/(5R) with M = 5.97e24 kg, R = 6.37e6 m (2.24e32 J); the PREM density profile gives 2.49e32 J, cross-checked by Zeng L., Jacobsen S. B. (2016) ApJ 829(1):18.',
  },
  impactorDerived: {
    citation:
      'Impactor estimate (order of magnitude): crust mass 0.5 % of Earth mass heated from 15 to 1200 C plus fusion heat, inputs from Lesher C. E., Spera F. J. (2015) The Encyclopedia of Volcanoes, 2nd ed.; see docs/science/global-effects.md §2.3.',
  },
  nist811: {
    citation:
      'Thompson A., Taylor B. N. (2008) Guide for the Use of the International System of Units (SI), NIST Special Publication 811, Appendix B (ton of TNT energy equivalent = 4.184e9 J).',
    url: 'https://www.nist.gov/pml/special-publication-811',
  },
}
