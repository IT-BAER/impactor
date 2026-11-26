import type { Preset } from '../ui/panels/parameters'

// Generic bodies; historic events with sourced parameters come with the challenge set.
export const genericPresets: Preset[] = [
  { id: 'stone-20', name: 'Stony, 20 m', category: 'Generic', scenarioPatch: { impactor: { diameterM: 20, densityKgM3: 3300 }, entry: { velocityMS: 19000, angleDeg: 20 } } },
  { id: 'stone-60', name: 'Stony, 60 m', category: 'Generic', scenarioPatch: { impactor: { diameterM: 60, densityKgM3: 3000 }, entry: { velocityMS: 17000, angleDeg: 35 } } },
  { id: 'iron-50', name: 'Iron, 50 m', category: 'Generic', scenarioPatch: { impactor: { diameterM: 50, densityKgM3: 7800 }, entry: { velocityMS: 15000, angleDeg: 45 } } },
  { id: 'stone-300', name: 'Stony, 300 m', category: 'Generic', scenarioPatch: { impactor: { diameterM: 300, densityKgM3: 3000 }, entry: { velocityMS: 19000, angleDeg: 45 } } },
  { id: 'comet-1k', name: 'Comet, 1 km', category: 'Generic', scenarioPatch: { impactor: { diameterM: 1000, densityKgM3: 600 }, entry: { velocityMS: 51000, angleDeg: 45 } } },
  { id: 'stone-10k', name: 'Stony, 10 km', category: 'Generic', scenarioPatch: { impactor: { diameterM: 10000, densityKgM3: 2700 }, entry: { velocityMS: 20000, angleDeg: 60 } } },
  { id: 'body-500k', name: 'Dwarf body, 500 km', category: 'Generic', scenarioPatch: { impactor: { diameterM: 500000, densityKgM3: 2500 }, entry: { velocityMS: 15000, angleDeg: 45 } } },
]
