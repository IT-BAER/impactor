import '../ui/styles.css'
import './app.css'
import { Vector3 } from 'three'
import type { EffectZone, GeoPoint, ImpactResult, ImpactVisual, QualityPreset, Scenario } from '../contracts'
import { createElevationService } from '../data/elevation'
import { distanceM, EARTH_RADIUS_M } from '../data/geo'
import { httpFetchFile } from '../data/manifest'
import { createPlacesService } from '../data/places'
import { createPopulationService } from '../data/population'
import { createImpactAudio, type ImpactAudio } from '../audio'
import { createImpactVisual } from '../effects'
import { createGlobe } from '../globe'
import { bootDone, bootStep, nextPaint, waitForGlobe } from './boot'
import { physics } from '../physics'
import { strengthFromDensity } from '../physics/entry'
import { trajectory } from '../trajectory'
import { createSimClock } from '../ui/clock'
import { decodeShared, encodeShared } from '../ui/codec'
import type { UnitSystem } from '../ui/format'
import { createFadeController } from '../ui/panels/fade'
import { createParameterPanel, type ParameterValues } from '../ui/panels/parameters'
import { createResultsPanel } from '../ui/panels/results'
import { createTimelineBar } from '../ui/panels/timeline'
import { createTopBar } from '../ui/panels/topbar'
import { gpuName, initialQuality, QualityGovernor, readStoredQuality, storeQuality } from './autoQuality'
import { destinationPoint } from './geodesy'
import { approachShot, type Frame, framingRangeM, framingView, postBurstShot, simulationWindowS } from './director'
import { createTargetMarker } from './marker'
import { startTsunami, type TsunamiRun } from './tsunami'
import { createPathLine } from './pathLine'
import { createThrowPanel, type ThrowValues } from './throwPanel'
import { throwInput } from './throwSetup'
import { createObjectCard, libraryObjects, libraryPresets, matchesObject } from './library'
import { loadObjectModel, proceduralObjectModel } from './objectModel'
import { createZoneRings } from './zoneRings'
import { coastalProbes, coastRows, type CoastProbe } from './coasts'
import { startFlood, type FloodRun } from './flood'
import { createCoastPanel } from './coastPanel'
import { challengeScenario, libraryChallenges, type LibraryChallenge } from './challengeData'
import { evaluateChallenge, loadProgress, recordPass } from './challenges'
import { createChallengePanel } from './challengePanel'

const CLICK_SLOP_PX = 5
const CLICK_MAX_MS = 450
/** Smallest clear share the framing plans for. */
const MIN_CLEAR = 0.25
/** Scale the measured free shares to the director's defaults (0.45 and 0.75 at 1568 x 737). */
const H_MARGIN = 0.91
const V_MARGIN = 1
/** Without panels the event keeps this share of the half frame, so the entry head does not sit at the screen edge. */
const CINEMATIC_CLEAR = 0.85
const POPULATION_DEBOUNCE_MS = 300
/** Zone rings stay hidden while the first real-time minute plays. */
const RINGS_HIDDEN_UNTIL_S = 60
/** Coast table size and refresh period (wall clock); each refresh costs one GPU readback per row. */
const COAST_ROWS = 20
const COAST_SAMPLE_S = 2
// Start level of the reduced-flash rise limit: 1 % of sunlight at 13 km (impact light units, irradiance x m^2).
const GLOW_RISE_FLOOR = 3e6
/** A launch counts for the selected challenge when the target is this close to the event point. */
const CHALLENGE_RADIUS_M = 100e3

const DEFAULT_VALUES: ParameterValues = {
  diameterM: 60,
  densityKgM3: 3000,
  velocityMS: 17000,
  angleDeg: 35,
  azimuthDeg: 90,
  rock: 'sedimentary',
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, parent?: HTMLElement): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag)
  e.className = className
  parent?.append(e)
  return e
}

function formatLatLon(p: GeoPoint): string {
  const lat = `${Math.abs(p.latDeg).toFixed(2)}° ${p.latDeg >= 0 ? 'N' : 'S'}`
  const lon = `${Math.abs(p.lonDeg).toFixed(2)}° ${p.lonDeg >= 0 ? 'E' : 'W'}`
  return `${lat}, ${lon}`
}

function formatKm(m: number): string {
  return m < 10e3 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m / 1000).toLocaleString('en')} km`
}

export async function startGame(app: HTMLElement): Promise<void> {
  app.classList.add('app')
  const globeHost = el('div', 'app-globe', app)
  const markerLayer = el('div', 'app-markers', app)
  const flashEl = el('div', 'app-flash', app)
  const ui = el('div', 'app-ui ui-root', app)
  const top = el('div', 'app-top', ui)
  const left = el('div', 'app-left ui-fade', ui)
  const center = el('div', 'app-center ui-fade', ui)
  const right = el('div', 'app-right ui-fade', ui)
  const bottom = el('div', 'app-bottom', ui)
  const status = el('div', 'app-status', ui)
  status.setAttribute('role', 'status')

  let statusTimer = 0
  const showStatus = (text: string, ms = 6000) => {
    status.textContent = text
    status.dataset.on = 'true'
    window.clearTimeout(statusTimer)
    statusTimer = window.setTimeout(() => (status.dataset.on = 'false'), ms)
  }

  // Shared link state, if any.
  const shared = location.search.length > 1 ? decodeShared(location.search) : null
  if (shared && 'error' in shared) showStatus(`The share link could not be read: ${shared.error}.`)
  const sharedState = shared && !('error' in shared) ? shared : null

  let values: ParameterValues = sharedState
    ? { ...sharedState.scenario.impactor, ...sharedState.scenario.entry, rock: sharedState.scenario.target.rock }
    : { ...DEFAULT_VALUES }
  let target: GeoPoint | null = sharedState?.scenario.target.point ?? null
  let waterDepthM = sharedState?.scenario.target.waterDepthM ?? 0
  let epochMs = sharedState?.epochMs ?? Math.round(Date.now() / 60000) * 60000
  const storedQuality = readStoredQuality(localStorage)
  let quality: QualityPreset = initialQuality(gpuName(), storedQuality)
  const governor = new QualityGovernor()
  if (storedQuality) governor.stop()
  let units: UnitSystem = 'metric'
  let muted = false
  let reducedFlash = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  let glowShown = 0
  let zonesOn = true

  bootStep('Preparing the globe and the atmosphere')
  await nextPaint()
  const globe = await createGlobe(globeHost, { quality, epochMs })
  bootStep('Loading terrain')
  globeHost.addEventListener('globe-error', (e) => showStatus(`Renderer: ${(e as CustomEvent<string>).detail}`))

  const fetchFile = httpFetchFile(`${import.meta.env.BASE_URL}data/`)
  const population = createPopulationService(fetchFile)
  const places = createPlacesService(fetchFile)
  const elevation = createElevationService(fetchFile)

  const clock = createSimClock()
  clock.setRange(-60, 6 * 3600)

  let current: ImpactResult | null = null
  let zones: EffectZone[] = []
  let active: ImpactResult | null = null
  let activeEpochMs = epochMs
  let visual: ImpactVisual | null = null
  let scarAdded = false
  let tsunami: TsunamiRun | null = null
  let flood: FloodRun | null = null
  let floodLine = ''
  let floodShown = 0
  let coastProbes: CoastProbe[] = []
  let coastCellKm = 0
  let coastTimer = 0
  let coastReading = false
  let audioCtx: AudioContext | null = null
  let audio: ImpactAudio | null = null
  let waveMode: 'eta' | 'max' = 'eta'
  let distanceSel = 10e3
  const sun = new Vector3()

  const rings = createZoneRings(globe)
  const marker = createTargetMarker(globe, markerLayer)

  // Center column: target readout and view toggles.
  const targetBox = el('div', 'app-target ui-panel', center)
  const targetLine = el('div', 'app-target-line', targetBox)
  const targetSub = el('div', 'app-target-sub ui-muted', targetBox)
  const tools = el('div', 'app-tools', targetBox)
  const zonesBtn = el('button', 'ui-button', tools)
  zonesBtn.type = 'button'
  const cinematicBtn = el('button', 'ui-button', tools)
  cinematicBtn.type = 'button'
  cinematicBtn.textContent = 'Cinematic'
  const waveBtn = el('button', 'ui-button', tools)
  waveBtn.type = 'button'
  waveBtn.hidden = true
  const syncWaveBtn = () => (waveBtn.textContent = waveMode === 'eta' ? 'Show max wave' : 'Show moving wave')
  syncWaveBtn()
  waveBtn.addEventListener('click', () => {
    waveMode = waveMode === 'eta' ? 'max' : 'eta'
    syncWaveBtn()
    tsunami?.setMode(waveMode)
  })
  const syncZonesBtn = () => {
    zonesBtn.textContent = zonesOn ? 'Hide zones' : 'Show zones'
    zonesBtn.setAttribute('aria-pressed', String(zonesOn))
  }
  syncZonesBtn()
  zonesBtn.addEventListener('click', () => {
    zonesOn = !zonesOn
    syncZonesBtn()
  })

  const results = createResultsPanel(right, {
    units,
    initialDistanceM: distanceSel,
    onDistanceChange: (d) => {
      distanceSel = d
      results.setDistanceEffects(current ? physics.effectsAt(current, d) : null)
    },
  })
  const coasts = createCoastPanel(right, units)

  const buildScenario = (point: GeoPoint): Scenario => ({
    impactor: {
      diameterM: values.diameterM,
      densityKgM3: values.densityKgM3,
      ...(values.strengthPa !== undefined ? { strengthPa: values.strengthPa } : {}),
      ...(values.objectId !== undefined ? { objectId: values.objectId } : {}),
    },
    entry: { velocityMS: values.velocityMS, angleDeg: values.angleDeg, azimuthDeg: values.azimuthDeg },
    target: { point, rock: values.rock, waterDepthM },
  })

  let popTimer = 0
  let popGen = 0
  const updatePopulation = (point: GeoPoint, list: EffectZone[]) => {
    const gen = ++popGen
    results.setPopulation(new Map(list.map((z) => [z.id, null])))
    window.clearTimeout(popTimer)
    popTimer = window.setTimeout(async () => {
      const counts = new Map<string, number | null>(list.map((z) => [z.id, null]))
      for (const z of list) {
        try {
          counts.set(z.id, Math.round(await population.countWithin(point, z.radiusM)))
        } catch (e) {
          counts.delete(z.id)
          console.warn('[population]', (e as Error).message)
        }
        if (gen !== popGen) return
        results.setPopulation(new Map(counts))
      }
    }, POPULATION_DEBOUNCE_MS)
  }

  const recompute = () => {
    if (!target) {
      current = null
      zones = []
      results.setResult(null)
      results.setZones([])
      results.setDistanceEffects(null)
      rings.set(null, [])
      return
    }
    try {
      current = physics.computeImpact(buildScenario(target))
    } catch (e) {
      current = null
      showStatus(`Calculation failed: ${(e as Error).message}`)
      return
    }
    zones = physics.zones(current)
    results.setResult(current)
    results.setZones(zones)
    results.setDistanceEffects(physics.effectsAt(current, distanceSel))
    rings.set(target, zones)
    updatePopulation(target, zones)
  }

  const params = createParameterPanel(left, {
    initial: values,
    presets: libraryPresets,
    autoStrengthPa: strengthFromDensity,
    units,
    onChange: (v) => {
      const obj = libraryObjects.find((o) => o.id === v.objectId)
      if (obj && !matchesObject(obj, v.diameterM, v.densityKgM3)) {
        // The body was edited after picking: it is a custom body now, strength follows from density again.
        const { objectId: _o, strengthPa: _s, ...rest } = v
        v = rest
        params.setValues(v)
      } else if (obj && v.strengthPa !== obj.strengthPa) {
        // Only the strength was edited: keep the player's strength, the body is no longer the library object.
        const { objectId: _o, ...rest } = v
        v = rest
      }
      values = v
      objectCard.show(libraryObjects.find((o) => o.id === v.objectId) ?? null)
      recompute()
    },
    onLaunch: () => void launch(),
  })

  const objectCard = createObjectCard(left)

  // Challenges: the target, rock, water depth of the time and (for historic events) the date come from the challenge.
  let challenge: LibraryChallenge | null = null
  const challengeHere = (p: GeoPoint) => challenge !== null && distanceM(p, challenge.point) < CHALLENGE_RADIUS_M
  const challengePanel = createChallengePanel(left, {
    challenges: libraryChallenges,
    progress: loadProgress(localStorage),
    estimateMisses: (c) => !evaluateChallenge(c, physics.computeImpact(challengeScenario(c, c.scenario))).passed,
    onSelect: (c) => {
      challenge = c as LibraryChallenge | null
      if (!challenge) return
      values = { ...values, rock: challenge.scenario.target.rock }
      params.setValues(values)
      const t = Date.parse(challenge.epochUtc ?? '')
      if (Number.isFinite(t)) {
        epochMs = t
        topbar.set({ epochMs })
        if (!active) globe.setDate(t)
      }
      void setTarget(challenge.point)
      void globe.flyTo(challenge.point, 1.5e6, 2)
    },
  })
  const challengesBtn = el('button', 'ui-button', tools)
  challengesBtn.type = 'button'
  challengesBtn.textContent = 'Challenges'
  challengesBtn.setAttribute('aria-pressed', 'false')
  challengesBtn.addEventListener('click', () => {
    const on = challengesBtn.getAttribute('aria-pressed') !== 'true'
    challengesBtn.setAttribute('aria-pressed', String(on))
    challengePanel.setVisible(on)
  })

  let pickGen = 0
  const setTarget = async (point: GeoPoint) => {
    target = point
    marker.set(point)
    targetLine.textContent = formatLatLon(point)
    targetSub.textContent = 'Reading terrain and nearest city…'
    const gen = ++pickGen
    const [elev, city] = await Promise.all([
      elevation.elevationAt(point).catch(() => null),
      places.nearest(point).catch(() => null),
    ])
    if (gen !== pickGen) return
    waterDepthM = elev !== null && elev < 0 ? -elev : 0
    if (challenge && challengeHere(point)) waterDepthM = challenge.scenario.target.waterDepthM
    params.setWaterDepth(waterDepthM > 0 ? waterDepthM : null, units)
    const surface = elev === null ? 'surface height unknown' : elev < 0 ? `ocean, ${Math.round(-elev).toLocaleString('en')} m deep` : `land, ${Math.round(elev).toLocaleString('en')} m above sea level`
    const near = city ? `${formatKm(distanceM(point, city))} from ${city.name} (${city.countryCode})` : ''
    targetSub.textContent = [surface, near].filter(Boolean).join(' · ')
    recompute()
  }

  const stopVisual = () => {
    visual?.dispose()
    visual = null
    globe.setImpactGlow(null)
    flood?.dispose()
    flood = null
    floodLine = ''
    floodShown = 0
    tsunami?.dispose()
    tsunami = null
    coastProbes = []
    coasts.setRows(null)
    audio?.dispose()
    audio = null
    waveBtn.hidden = true
    active = null
    flashEl.style.opacity = '0'
  }

  const makeVisual = (result: ImpactResult, point: GeoPoint): ImpactVisual => {
    const v = createImpactVisual(
      {
        root: globe.effectsRoot,
        camera: globe.camera,
        enu: globe.enuFrame(point),
        sunDirection: sun,
        quality,
        frontRadiusM: (front, tS) => physics.frontRadiusM(result, front, tS),
      },
      result,
    )
    // A library object flies in as itself, at its real size (half the diagonal of its bounding box).
    const obj = libraryObjects.find((o) => o.id === result.scenario.impactor.objectId)
    if (obj) {
      const radiusM = 0.5 * Math.hypot(...obj.dimensionsM)
      void loadObjectModel(obj.id).then((m) => {
        if (visual === v) v.setBodyShape(m ?? proceduralObjectModel(obj), radiusM)
      })
    }
    return v
  }

  // The canvas part free of UI, from the live layout: the panels sit in a CSS grid and fade out in Cinematic mode.
  // Margins scale the measured shares to the 0.45 and 0.75 the director's defaults use at 1568 x 737 (H_MARGIN, V_MARGIN).
  function measureFrame(): Frame | undefined {
    const c = globe.canvas.getBoundingClientRect()
    if (c.width <= 0 || c.height <= 0) return undefined
    const aspect = c.width / c.height
    if (fade.cinematic) return { aspect, clearHalfWidth: CINEMATIC_CLEAR, clearHalfHeight: CINEMATIC_CLEAR }
    const present = (e: HTMLElement) => {
      const r = e.getBoundingClientRect()
      return r.width > 0 && r.height > 0 ? r : null
    }
    const l = present(left)
    const rt = present(right)
    const t = present(top)
    const b = present(bottom)
    const cx = c.left + c.width / 2
    const cy = c.top + c.height / 2
    const share = (free: number, half: number, margin: number) => Math.min(1, Math.max(MIN_CLEAR, (free / half) * margin))
    // Below MIN_CLEAR the panels overlap the event; the frame is not widened further.
    return {
      aspect,
      clearHalfWidth: share(Math.min(l ? cx - l.right : c.width, rt ? rt.left - cx : c.width), c.width / 2, H_MARGIN),
      clearHalfHeight: share(Math.min(t ? cy - t.bottom : c.height, b ? b.top - cy : c.height), c.height / 2, V_MARGIN),
    }
  }

  // Second camera shot after the burst, framed when it fires; dropped once the user has moved the camera since launch.
  // main: the move from the approach shot to the main framing, followed by the post-burst shot if there is one.
  let shot: { result: ImpactResult; point: GeoPoint; atS: number; main: boolean } | null = null
  let cameraTouched = false
  let launchGen = 0
  async function launch(): Promise<void> {
    if (!target || !current) {
      showStatus('Click the globe to choose a target first.')
      return
    }
    const gen = ++launchGen
    shot = null
    const result = current
    const ctx = (audioCtx ??= new AudioContext())
    void ctx.resume()
    const point = target
    stopVisual()
    clock.pause()
    // The wave setup (grid, amplitude calibration worker) runs during the fly-to; nothing shows until its first update.
    const src = result.tsunami && result.scenario.target.waterDepthM > 0 ? result.tsunami : null
    const waveStart = src ? startTsunami(globe, src, () => elevation.globalGrid()).then((run) => ({ run }), (error: Error) => ({ error })) : null
    const frame = measureFrame()
    const approach = approachShot(result)
    if (approach) await globe.flyTo(destinationPoint(point, approach.bearingDeg, approach.groundDistanceM), approach.rangeM, 2.5, approach.view)
    else await globe.flyTo(point, framingRangeM(result, frame), 2.5, framingView(result, frame))
    if (gen !== launchGen) {
      void waveStart?.then((w) => 'run' in w && w.run.dispose())
      return
    }
    const { startS, endS } = simulationWindowS(result)
    clock.setRange(startS, endS)
    clock.seek(startS)
    timeline.setEvents(physics.timeline(result))
    globe.sunDirection(sun)
    active = result
    activeEpochMs = epochMs
    if (challenge && challengeHere(point)) {
      const outcome = evaluateChallenge(challenge, result)
      challengePanel.showOutcome(outcome)
      if (outcome.passed) {
        challengePanel.setProgress(recordPass(localStorage, challenge.id))
        showStatus(`Challenge passed: ${challenge.name}.`)
      }
    }
    scarAdded = false
    visual = makeVisual(result, point)
    audio = createImpactAudio(ctx, result, (front, tS) => physics.frontRadiusM(result, front, tS))
    audio.setMuted(muted)
    if (waveStart && src) {
      waveStart
        .then(async (w) => {
          if ('error' in w) throw w.error
          const run = w.run
          if (gen !== launchGen) return run.dispose()
          tsunami = run
          run.setMode(waveMode)
          waveBtn.hidden = false
          const g = run.grid
          const halfWidthM = ((g.eastDeg - g.westDeg) / 2) * 111_195
          const cities = await places.citiesWithin(src.center, Math.min(2.0e7, halfWidthM * 1.5), 4000).catch(() => [])
          if (gen !== launchGen) return
          coastProbes = coastalProbes(g, cities, COAST_ROWS)
          flood = startFlood(globe, run, elevation, coastalProbes(g, cities, 200), population)
          coastCellKm = ((g.northDeg - g.southDeg) / g.height) * 111.195
          coastTimer = COAST_SAMPLE_S
        })
        .catch((e) => showStatus(`Tsunami simulation failed: ${(e as Error).message}`))
    }
    if (!result.validity.inModelRange) showStatus(result.validity.warnings[0] ?? 'This impact is outside the range of the scaling laws.', 9000)
    const s = postBurstShot(result)
    shot = approach ? { result, point, atS: approach.endS, main: true } : s ? { result, point, atS: s.atS, main: false } : null
    cameraTouched = false
    clock.play()
  }

  // Throw mode: the start lies above the target; Earth, Moon and Sun gravity decide where it lands.
  const path = createPathLine(globe.effectsRoot)
  let throwOn = false
  let throwValues: ThrowValues = { distanceM: 1e8, speedMS: 2000, offsetDeg: 5, offsetBearingDeg: 90 }
  let previewTimer = 0
  const schedulePreview = () => {
    window.clearTimeout(previewTimer)
    previewTimer = window.setTimeout(() => {
      if (!throwOn || !target) return path.set(null)
      path.set(trajectory.preview(throwInput(epochMs, { ...throwValues, subPoint: target }), 600))
    }, 120)
  }
  const throwPanel = createThrowPanel(left, {
    initial: throwValues,
    onChange: (v) => {
      throwValues = v
      schedulePreview()
    },
    onRelease: () => void release(),
  })
  const throwBtn = el('button', 'ui-button', tools)
  throwBtn.type = 'button'
  const syncThrowBtn = () => {
    throwBtn.textContent = throwOn ? 'Aim by click' : 'Throw from space'
    throwBtn.setAttribute('aria-pressed', String(throwOn))
  }
  syncThrowBtn()
  throwBtn.addEventListener('click', () => {
    throwOn = !throwOn
    syncThrowBtn()
    throwPanel.setVisible(throwOn)
    if (!throwOn) return path.set(null)
    schedulePreview()
    if (target) void globe.flyTo(target, Math.min(2.5 * throwValues.distanceM, 9e8), 2)
  })

  async function release(): Promise<void> {
    if (!target) {
      showStatus('Click the globe to choose the point the throw starts above.')
      return
    }
    const out = trajectory.propagate(throwInput(epochMs, { ...throwValues, subPoint: target }))
    path.set(out.path)
    if (out.kind === 'earth') {
      values = { ...values, ...out.entry }
      params.setValues(values)
      epochMs = out.entryEpochMs
      topbar.set({ epochMs })
      globe.setDate(epochMs)
      throwPanel.setOutcome(`Hits the Earth at ${formatLatLon(out.point)}: ${(out.entry.velocityMS / 1000).toFixed(1)} km/s, ${out.entry.angleDeg.toFixed(0)}° above the horizon.`)
      await setTarget(out.point)
      await launch()
    } else if (out.kind === 'moon') {
      throwPanel.setOutcome(`Hits the Moon at ${formatLatLon(out.point)} with ${(out.speedMS / 1000).toFixed(1)} km/s on ${new Date(out.hitEpochMs).toUTCString()}.`)
    } else {
      throwPanel.setOutcome(`Misses the Earth. Closest approach ${formatKm(out.closestApproachM - EARTH_RADIUS_M)} above the surface on ${new Date(out.closestEpochMs).toUTCString()}.`)
    }
  }

  const timeline = createTimelineBar(bottom, clock, [])
  const fade = createFadeController(ui)
  cinematicBtn.addEventListener('click', () => fade.setCinematic(!fade.cinematic))
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && fade.cinematic) fade.setCinematic(false)
  })

  const shareState = () => (target ? { scenario: buildScenario(target), epochMs } : null)
  const topbar = createTopBar(top, {
    initial: { epochMs, quality, units, muted, reducedFlash },
    links: [
      { text: 'Methods', href: `${import.meta.env.BASE_URL}methods.html`, newTab: true },
      { text: 'Buy me a coffee', href: 'https://buymeacoffee.com/itbaer', newTab: true },
      { text: 'PayPal', href: 'https://www.paypal.com/donate/?hosted_button_id=5XXRC7THMTRRS', newTab: true },
    ],
    onEpochChange: (ms) => {
      epochMs = ms
      if (!active) globe.setDate(ms)
    },
    onQualityChange: (qv) => {
      quality = qv
      governor.stop()
      storeQuality(localStorage, qv)
      globe.setQuality(qv)
      if (active && target) {
        visual?.dispose()
        visual = makeVisual(active, target)
        visual.update(clock.tS, 0)
      }
    },
    onUnitsChange: (u) => {
      units = u
      results.setUnits(u)
      params.setUnits(u)
      coasts.setUnits(u)
      params.setWaterDepth(waterDepthM > 0 ? waterDepthM : null, u)
    },
    onMuteChange: (m) => {
      muted = m
      audio?.setMuted(m)
    },
    onReducedFlashChange: (f) => (reducedFlash = f),
    getShareUrl: () => {
      const s = shareState()
      return s ? `${location.origin}${location.pathname}?${encodeShared(s)}` : `${location.origin}${location.pathname}`
    },
    onScreenshot: () => void screenshot(),
  })

  async function screenshot(): Promise<void> {
    app.dataset.capturing = 'true'
    try {
      const blob = await globe.captureFrame()
      const a = document.createElement('a')
      a.href = URL.createObjectURL(blob)
      a.download = `impactor-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.png`
      a.click()
      window.setTimeout(() => URL.revokeObjectURL(a.href), 10000)
    } catch (e) {
      showStatus(`Screenshot failed: ${(e as Error).message}`)
    } finally {
      delete app.dataset.capturing
    }
  }

  // Click (not drag) on the globe picks the target.
  let down: { x: number; y: number; t: number } | null = null
  globe.canvas.addEventListener('pointerdown', (e) => {
    down = e.button === 0 ? { x: e.clientX, y: e.clientY, t: performance.now() } : null
  })
  globe.canvas.addEventListener('pointerdown', () => (cameraTouched = true))
  globe.canvas.addEventListener('wheel', () => (cameraTouched = true), { passive: true })
  globe.canvas.addEventListener('pointerup', (e) => {
    if (!down) return
    const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y)
    const quick = performance.now() - down.t < CLICK_MAX_MS
    down = null
    if (moved > CLICK_SLOP_PX || !quick) return
    const p = globe.pickGeo(e.clientX, e.clientY)
    if (p) void setTarget(p).then(schedulePreview)
  })

  globe.onFrame((dtS) => {
    const lower = governor.tick(dtS, quality)
    if (lower) {
      quality = lower
      globe.setQuality(lower)
      topbar.set({ quality: lower })
      showStatus(`Frame rate was low, quality set to ${lower}. You can change it in the top bar.`)
    }
    const step = clock.tick(Math.min(dtS, 0.25))
    if (shot && active && clock.tS >= shot.atS) {
      const { result, point, main } = shot
      shot = null
      if (main) {
        const frame = measureFrame()
        if (!cameraTouched) void globe.flyTo(point, framingRangeM(result, frame), 2.5, framingView(result, frame))
        const next = postBurstShot(result, frame)
        shot = next ? { result, point, atS: next.atS, main: false } : null
      } else {
        const s = cameraTouched ? null : postBurstShot(result, measureFrame())
        if (s) void globe.flyTo(point, s.rangeM, s.durationS, s.view)
      }
    }
    if (active) globe.setDate(activeEpochMs + clock.tS * 1000)
    globe.sunDirection(sun)
    let flash = 0
    if (visual && active) {
      visual.update(clock.tS, step)
      tsunami?.update(clock.tS)
      if (flood) {
        flood.update()
        const st = flood.status
        const r = st.running
        let line = r ? `Flooding: coast ${r.index} of ${r.total} (${r.label}, ${r.percent} %)` : ''
        if (st.done.length > floodShown) {
          floodShown = st.done.length
          const d = st.done[st.done.length - 1]!
          line = `Flooded near ${d.job.label}: ${(d.result.floodedAreaM2 / 1e6).toFixed(0)} km², up to ${d.result.maxDepthM.toFixed(1)} m deep${d.result.floodedPeople !== undefined ? `, ${Math.round(d.result.floodedPeople).toLocaleString('en-US')} people` : ''} (low confidence)`
        }
        if (line && line !== floodLine) showStatus(line, 8000)
        floodLine = line || floodLine
      }
      coastTimer += dtS
      if (tsunami && coastProbes.length && coastTimer >= COAST_SAMPLE_S && !coastReading) {
        coastTimer = 0
        coastReading = true
        const run = tsunami
        const probes = coastProbes
        run
          .sampleAsync(probes.map((p) => p.cellPoint))
          .then((s) => {
            // Drop results for a run or probe set that was replaced while the readback was in flight.
            if (tsunami === run && coastProbes === probes) coasts.setRows(coastRows(probes, (p) => s[probes.indexOf(p)]!), coastCellKm)
          })
          .catch((e: Error) => console.warn('coasts: readback failed:', e.message))
          .finally(() => (coastReading = false))
      }
      if (audio) {
        const cam = globe.camera.position
        const r = cam.length()
        const sub = { latDeg: (Math.asin(cam.z / r) * 180) / Math.PI, lonDeg: (Math.atan2(cam.y, cam.x) * 180) / Math.PI }
        audio.update({
          tS: clock.tS,
          rate: clock.rate,
          playing: clock.playing,
          listenerGroundDistanceM: distanceM(sub, active.scenario.target.point),
          // Spherical altitude; the error against the ellipsoid (< 15 km) only shifts the 30-80 km muffle band.
          listenerAltitudeM: r - EARTH_RADIUS_M,
        })
      }
      flash = visual.flashIntensity(clock.tS)
      const glow = visual.groundGlow(clock.tS)
      const li = glow.light.intensity
      const peak = Math.max(li[0], li[1], li[2])
      // Reduced flash lets the impact light rise at most fourfold per second; it falls freely.
      const shown = reducedFlash ? Math.min(peak, Math.max(glowShown * 4 ** dtS, GLOW_RISE_FLOOR)) : peak
      if (peak > 0 && shown < peak) for (let k = 0; k < 3; k++) li[k] = li[k]! * (shown / peak)
      glowShown = shown
      globe.setImpactGlow(glow)
      const crater = active.crater
      if (!scarAdded && crater && !crater.onSeafloor && target && clock.tS >= crater.formationTimeS.value) {
        scarAdded = true
        const blast = zones.filter((z) => z.kind !== 'seismic' && z.severity >= 4).reduce((m, z) => Math.max(m, z.radiusM), 0)
        globe.addScar({
          point: active.scenario.target.point,
          craterDiameterM: crater.finalDiameterM.value,
          craterDepthM: crater.finalDepthM.value,
          rimHeightM: crater.rimHeightM.value,
          scorchRadiusM: Math.max(active.fireball?.radiusM.value ?? 0, blast),
          // Continuous ejecta blanket reaches about one crater radius beyond the rim (Melosh 1989, ch. 6).
          ejectaRadiusM: crater.finalDiameterM.value,
        })
      }
    }
    // Reduced flash darkens the frame against the flash instead of adding light.
    flashEl.style.background = reducedFlash ? '#000' : '#f4f7fb'
    flashEl.style.opacity = String(reducedFlash ? 0.75 * flash : 0.45 * flash)
    const inIntro = visual !== null && clock.playing && clock.tS < RINGS_HIDDEN_UNTIL_S
    rings.setOpacity(zonesOn && !inIntro ? 1 : 0)
    marker.setVisible(!inIntro)
    marker.update()
  })

  // Dev captures: ?<share state>&autolaunch=1[&seek=<tS>] launches at once and optionally pauses at tS.
  const dev = import.meta.env.DEV ? new URLSearchParams(location.search) : null
  if (import.meta.env.DEV) {
    if (dev?.get('cinematic') === '1') fade.setCinematic(true)
    Object.assign(window, {
      __impactor: { globe, clock, physics, launch, get current() { return current }, get active() { return active }, get target() { return target }, get flood() { return flood } },
    })
  }

  params.setWaterDepth(null)
  if (sharedState && target && dev?.get('autolaunch') === '1') {
    const seek = dev.get('seek')
    void setTarget(target).then(async () => {
      await launch()
      if (seek !== null && Number.isFinite(Number(seek))) {
        const goal = Number(seek)
        // Run up to the frame instead of jumping, so solver and effects state are consistent.
        while (clock.tS < goal && active) await new Promise((r) => requestAnimationFrame(r))
        clock.pause()
        clock.seek(goal)
        Object.assign(window, { __impactorReady: true })
      } else {
        Object.assign(window, { __impactorReady: true })
      }
    })
  } else if (sharedState && target) {
    void setTarget(target)
    const cam = sharedState.camera
    void globe.flyTo(cam?.point ?? target, cam?.rangeM ?? 2e6, 2)
  } else {
    targetLine.textContent = 'No target'
    targetSub.textContent = 'Click the globe to choose where it hits.'
  }
  void waitForGlobe(() => globe.stats()).then(bootDone)
}
