import type { Regime } from '../src/contracts'
import { constantSpeedFronts } from '../src/audio/fixtures'
import { scenarioResult } from '../src/audio/fixtures'
import { createImpactAudio } from '../src/audio'
import type { ImpactAudio } from '../src/audio'

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T
const fronts = constantSpeedFronts()
const scenarios: { label: string; regime: Regime }[] = [
  { label: 'Airburst', regime: 'airburst' },
  { label: 'Ground', regime: 'ground' },
  { label: 'Planet scale', regime: 'planetScale' },
]

let ctx: AudioContext | null = null
let audio: ImpactAudio | null = null
let regime: Regime = 'ground'
let tS = -20
let rate = 1
let playing = true

const dist = $<HTMLInputElement>('dist')
const alt = $<HTMLInputElement>('alt')
const scrub = $<HTMLInputElement>('scrub')
// Slider 0..1 maps logarithmically to 1 km .. 2000 km.
const distanceM = (): number => 1000 * Math.pow(2000, Number(dist.value))

function select(r: Regime): void {
  regime = r
  tS = -20
  scrub.value = String(tS)
  audio?.dispose()
  audio = ctx ? createImpactAudio(ctx, scenarioResult(r), fronts) : null
  for (const b of $('scenarios').querySelectorAll('button')) b.classList.toggle('on', b.dataset.regime === r)
}

for (const s of scenarios) {
  const b = document.createElement('button')
  b.textContent = s.label; b.dataset.regime = s.regime
  b.onclick = () => select(s.regime)
  $('scenarios').append(b)
}
for (const r of [0.1, 1, 60]) {
  const b = document.createElement('button')
  b.textContent = `${r}x`; b.dataset.rate = String(r)
  b.onclick = () => {
    rate = r
    for (const x of $('rates').querySelectorAll('button')) x.classList.toggle('on', x === b)
  }
  if (r === 1) b.classList.add('on')
  $('rates').append(b)
}

$<HTMLButtonElement>('start').onclick = async () => {
  ctx ??= new AudioContext()
  await ctx.resume()
  $<HTMLButtonElement>('start').textContent = 'Audio running'
  $<HTMLButtonElement>('play').disabled = false
  select(regime)
}
$<HTMLButtonElement>('play').onclick = (e) => {
  playing = !playing
  ;(e.currentTarget as HTMLButtonElement).textContent = playing ? 'Pause' : 'Play'
}
$<HTMLInputElement>('mute').onchange = (e) => audio?.setMuted((e.currentTarget as HTMLInputElement).checked)
scrub.oninput = () => { tS = Number(scrub.value) }

let last = performance.now()
function frame(now: number): void {
  const dt = Math.min((now - last) / 1000, 0.25)
  last = now
  if (playing) {
    tS += dt * rate
    scrub.value = String(tS)
  }
  const d = distanceM()
  const a = Number(alt.value)
  audio?.update({ tS, rate, playing, listenerGroundDistanceM: d, listenerAltitudeM: a })
  $('distV').textContent = `${(d / 1000).toFixed(1)} km`
  $('altV').textContent = `${(a / 1000).toFixed(1)} km`
  $('tV').textContent = `${tS.toFixed(1)} s`
  $('readout').textContent = `regime ${regime}   rate ${rate}x   ${playing ? 'playing' : 'paused'}\n` +
    `airblast front ${((fronts('airblast', tS) ?? 0) / 1000).toFixed(1)} km   seismic ${((fronts('seismic', tS) ?? 0) / 1000).toFixed(1)} km`
  requestAnimationFrame(frame)
}
select('ground')
requestAnimationFrame(frame)
