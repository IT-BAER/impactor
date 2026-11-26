import { DataTexture, FloatType, NearestFilter, RGBAFormat } from 'three'
import type { GeoPoint, OceanOverlay, QualityPreset } from '../src/contracts'
import { createGlobe, globeAttributions, type GlobeInstance } from '../src/globe'

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
const errorsEl = $<HTMLDivElement>('errors')
const readout = $<HTMLDivElement>('readout')
const errorLines: string[] = []

function showError(message: string): void {
  errorLines.push(`${new Date().toISOString().slice(11, 19)} ${message}`)
  if (errorLines.length > 60) errorLines.shift()
  errorsEl.textContent = errorLines.join('\n')
  errorsEl.style.display = 'block'
  errorsEl.scrollTop = errorsEl.scrollHeight
}

window.addEventListener('error', (e) => showError(`error: ${e.message} (${e.filename}:${e.lineno})`))
window.addEventListener('unhandledrejection', (e) => showError(`unhandled: ${String((e.reason as Error)?.stack ?? e.reason)}`))
const origError = console.error.bind(console)
console.error = (...args: unknown[]) => {
  origError(...args)
  showError(args.map((a) => (a instanceof Error ? a.message : String(a))).join(' '))
}

const CITIES: { name: string; point: GeoPoint; range: number }[] = [
  { name: 'Vienna', point: { latDeg: 48.2082, lonDeg: 16.3738 }, range: 25_000 },
  { name: 'New York', point: { latDeg: 40.7128, lonDeg: -74.006 }, range: 30_000 },
  { name: 'Tokyo', point: { latDeg: 35.6762, lonDeg: 139.6503 }, range: 40_000 },
  { name: 'Rio', point: { latDeg: -22.9068, lonDeg: -43.1729 }, range: 30_000 },
  { name: 'Cairo', point: { latDeg: 30.0444, lonDeg: 31.2357 }, range: 60_000 },
  { name: 'Himalaya', point: { latDeg: 27.9881, lonDeg: 86.925 }, range: 45_000 },
  { name: 'Grand Canyon', point: { latDeg: 36.1069, lonDeg: -112.1129 }, range: 30_000 },
  { name: 'Barringer', point: { latDeg: 35.0277, lonDeg: -111.0225 }, range: 12_000 },
]

const dateInput = $<HTMLInputElement>('date')
const timeInput = $<HTMLInputElement>('time')
const timeLabel = $<HTMLSpanElement>('timeLabel')
const qualitySelect = $<HTMLSelectElement>('quality')

function toLocalInput(ms: number): string {
  return new Date(ms).toISOString().slice(0, 16)
}

const params = new URLSearchParams(location.search)
const num = (k: string): number | undefined => (params.has(k) && Number.isFinite(Number(params.get(k))) ? Number(params.get(k)) : undefined)
// date: epoch ms or ISO string.
const dateParam = params.get('date')
let epochMs = dateParam ? (Number.isFinite(Number(dateParam)) ? Number(dateParam) : Date.parse(dateParam)) : Date.now()
let lastPick: GeoPoint = { latDeg: 48.2082, lonDeg: 16.3738 }
let pickText = 'click the globe to pick'

/** Synthetic tsunami east of Japan: a Gaussian ring (eta in r) with a decaying maximum (g). */
function syntheticOcean(): Omit<OceanOverlay, 'mode'> {
  const bounds = { westDeg: 135, southDeg: 25, eastDeg: 165, northDeg: 50 }
  const w = 360
  const h = 300
  const data = new Float32Array(w * h * 4)
  const c = { lat: 37, lon: 150 }
  const r0 = 4
  const width = 0.5
  for (let j = 0; j < h; j++) {
    const lat = bounds.northDeg - ((j + 0.5) * (bounds.northDeg - bounds.southDeg)) / h
    for (let i = 0; i < w; i++) {
      const lon = bounds.westDeg + ((i + 0.5) * (bounds.eastDeg - bounds.westDeg)) / w
      const dx = (lon - c.lon) * Math.cos(lat * (Math.PI / 180))
      const r = Math.hypot(dx, lat - c.lat)
      const k = (j * w + i) * 4
      data[k] = 1.5 * Math.exp(-(((r - r0) / width) ** 2)) - 0.6 * Math.exp(-(((r - r0 + 1.4 * width) / width) ** 2))
      data[k + 1] = r <= r0 + width ? 20 * Math.exp(-r / 1.2) + 0.02 : 0
      data[k + 2] = -1
      data[k + 3] = 1
    }
  }
  const t = new DataTexture(data, w, h, RGBAFormat, FloatType)
  t.minFilter = t.magFilter = NearestFilter
  t.needsUpdate = true
  return { etaTexture: t, maxEtaTexture: t, bounds }
}

function syncDateUi(): void {
  dateInput.value = toLocalInput(epochMs)
  const d = new Date(epochMs)
  timeInput.value = String(d.getUTCHours() * 60 + d.getUTCMinutes())
  timeLabel.textContent = d.toISOString().slice(11, 16)
}

async function main(): Promise<void> {
  $<HTMLDivElement>('credits').textContent = globeAttributions.slice(0, 4).join(' | ')
  const quality = (new URLSearchParams(location.search).get('quality') as QualityPreset | null) ?? 'medium'
  qualitySelect.value = quality
  syncDateUi()
  let globe: GlobeInstance
  try {
    globe = await createGlobe($('globe'), { quality, epochMs })
  } catch (e) {
    showError(`createGlobe failed: ${(e as Error).stack ?? String(e)}`)
    return
  }
  $('globe').addEventListener('globe-error', (e) => showError((e as CustomEvent<string>).detail))

  dateInput.addEventListener('change', () => {
    const ms = Date.parse(`${dateInput.value}:00Z`)
    if (Number.isFinite(ms)) {
      epochMs = ms
      globe.setDate(epochMs)
      syncDateUi()
    }
  })
  timeInput.addEventListener('input', () => {
    const d = new Date(epochMs)
    const minutes = Number(timeInput.value)
    epochMs = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), Math.floor(minutes / 60), minutes % 60)
    globe.setDate(epochMs)
    syncDateUi()
  })
  qualitySelect.addEventListener('change', () => globe.setQuality(qualitySelect.value as QualityPreset))

  const cities = $<HTMLDivElement>('cities')
  for (const c of CITIES) {
    const b = document.createElement('button')
    b.textContent = c.name
    b.addEventListener('click', () => {
      lastPick = c.point
      void globe.flyTo(c.point, c.range, 5)
    })
    cities.appendChild(b)
  }
  $('orbit').addEventListener('click', () => void globe.flyTo(lastPick, 1.5e7, 4))
  $('scar').addEventListener('click', () => {
    const id = globe.addScar({
      point: lastPick,
      craterDiameterM: 4000,
      craterDepthM: 600,
      rimHeightM: 180,
      scorchRadiusM: 14000,
      ejectaRadiusM: 9000,
    })
    console.log('scar', id, lastPick)
  })
  $('clearScars').addEventListener('click', () => globe.clearScars())

  const ocean = syntheticOcean()
  const oceanModes = ['off', 'eta', 'max'] as const
  let oceanMode = 0
  $('ocean').addEventListener('click', () => {
    oceanMode = (oceanMode + 1) % oceanModes.length
    const mode = oceanModes[oceanMode]!
    globe.setOceanOverlay(mode === 'off' ? null : { ...ocean, mode })
    $('ocean').textContent = `Ocean overlay: ${mode}`
  })
  $('capture').addEventListener('click', async () => {
    try {
      const url = URL.createObjectURL(await globe.captureFrame())
      const a = document.createElement('a')
      a.href = url
      a.download = `globe-${new Date().toISOString().replace(/[:.]/g, '-')}.png`
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (e) {
      showError((e as Error).message)
    }
  })

  let down = { x: 0, y: 0 }
  globe.canvas.addEventListener('pointerdown', (e) => (down = { x: e.clientX, y: e.clientY }))
  globe.canvas.addEventListener('pointerup', (e) => {
    if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4) return
    const p = globe.pickGeo(e.clientX, e.clientY)
    if (p) {
      lastPick = p
      pickText = `pick ${p.latDeg.toFixed(5)}, ${p.lonDeg.toFixed(5)}`
    } else pickText = 'pick: missed the Earth'
  })

  // FPS: average over 2 s on the page, JSON line to the console every 5 s.
  let frames = 0
  let windowStart = performance.now()
  let fps = 0
  let lastLog = performance.now()
  globe.onFrame(() => {
    frames++
    const now = performance.now()
    if (now - windowStart >= 2000) {
      fps = (frames * 1000) / (now - windowStart)
      frames = 0
      windowStart = now
    }
    const s = globe.stats()
    readout.textContent = [
      `fps ${fps.toFixed(1)} (2 s avg)  ${s.quality}`,
      `tiles ${s.rendered} drawn, ${s.ready} cached, L${s.maxLevel}`,
      `loading ${s.loading}, queued ${s.pending}, errors ${s.errors}`,
      `draw calls ${s.drawCalls}, tris ${(s.triangles / 1000).toFixed(0)}k`,
      `altitude ${(s.altitudeM / 1000).toFixed(2)} km`,
      pickText,
    ].join('\n')
    if (now - lastLog >= 5000) {
      lastLog = now
      console.log(
        `GLOBE_FPS ${JSON.stringify({
          fps: Number(fps.toFixed(1)),
          quality: s.quality,
          width: globe.canvas.width,
          height: globe.canvas.height,
          tiles: s.rendered,
          drawCalls: s.drawCalls,
          triangles: s.triangles,
          altitudeKm: Number((s.altitudeM / 1000).toFixed(2)),
        })}`,
      )
    }
  })
  qualitySelect.addEventListener('change', () => (frames = 0))
  // Camera from URL: lat, lon (deg), range (m from target), heading, pitch (deg); ae=0 fixes exposure, ec = compensation EV.
  const lat = num('lat')
  const lon = num('lon')
  if (lat !== undefined && lon !== undefined) {
    lastPick = { latDeg: lat, lonDeg: lon }
    await globe.flyTo(lastPick, num('range') ?? 2e4, 0, { headingDeg: num('heading') ?? 0, pitchDeg: num('pitch') ?? -90 })
  }
  if (params.get('ae') === '0') globe.setExposure({ auto: false })
  if (num('ec') !== undefined) globe.setExposure({ compensationEv: num('ec') })
  ;(window as unknown as { globe: GlobeInstance }).globe = globe
}

void main()
