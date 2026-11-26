import '../src/ui/styles.css'
import { createSimClock } from '../src/ui/clock'
import {
  fixtureEffects, fixtureEvents, fixturePopulation, fixturePresets, fixtureResult, fixtureScenario, fixtureZones,
} from '../src/ui/fixtures'
import { encodeShared } from '../src/ui/codec'
import { createFadeController } from '../src/ui/panels/fade'
import { createParameterPanel } from '../src/ui/panels/parameters'
import { createResultsPanel } from '../src/ui/panels/results'
import { createTimelineBar } from '../src/ui/panels/timeline'
import { createTopBar } from '../src/ui/panels/topbar'

const $ = (id: string) => document.getElementById(id)!
const app = $('app')

const clock = createSimClock()
clock.setRange(-60, 6 * 3600)

const results = createResultsPanel($('right'), {
  units: 'metric',
  initialDistanceM: 10000,
  onDistanceChange: () => results.setDistanceEffects(fixtureEffects),
})
results.setResult(fixtureResult)
results.setDistanceEffects(fixtureEffects)
results.setZones(fixtureZones)
results.setPopulation(fixturePopulation)

const params = createParameterPanel($('left'), {
  initial: { ...fixtureScenario.impactor, ...fixtureScenario.entry, rock: fixtureScenario.target.rock },
  presets: fixturePresets,
  autoStrengthPa: (rho) => 10 ** (2.107 + 0.0624 * Math.sqrt(rho)),
  onChange: (v) => console.log('parameters', v),
  onLaunch: () => {
    clock.seek(clock.startS)
    clock.play()
  },
})
params.setWaterDepth(null)

createTimelineBar($('bottom'), clock, fixtureEvents)

const fade = createFadeController(app)
const topbar = createTopBar($('top'), {
  initial: { epochMs: Date.UTC(2026, 5, 1, 12, 0), quality: 'medium', units: 'metric', muted: false, reducedFlash: false },
  onEpochChange: (ms) => console.log('epoch', ms),
  onQualityChange: (qv) => console.log('quality', qv),
  onUnitsChange: (u) => results.setUnits(u),
  onMuteChange: (m) => console.log('muted', m),
  onReducedFlashChange: (f) => console.log('reduced flash', f),
  getShareUrl: () => `${location.origin}/?${encodeShared({ scenario: fixtureScenario, epochMs: Date.UTC(2026, 5, 1, 12, 0) })}`,
  onScreenshot: () => console.log('screenshot'),
})
void topbar

const cinematic = document.createElement('button')
cinematic.type = 'button'
cinematic.className = 'ui-button'
cinematic.textContent = 'Toggle cinematic'
cinematic.addEventListener('click', () => fade.setCinematic(!fade.cinematic))
$('tools').append(cinematic)

let last = performance.now()
function frame(now: number) {
  clock.tick((now - last) / 1000)
  last = now
  requestAnimationFrame(frame)
}
requestAnimationFrame(frame)
