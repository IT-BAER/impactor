// Effects harness: flat ground at an equatorial ENU frame (ECEF-scale coordinates on purpose),
// sky gradient, orbit camera, fixture scenarios, time scrubber, quality and fps readout.
import {
  ACESFilmicToneMapping,
  BackSide,
  CircleGeometry,
  Color,
  DirectionalLight,
  Group,
  HemisphereLight,
  LineBasicMaterial,
  LineLoop,
  BufferGeometry,
  Float32BufferAttribute,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  SRGBColorSpace,
  Vector3,
  WebGLRenderer,
} from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import type { ImpactVisual, QualityPreset } from '../src/contracts'
import { createImpactVisual } from '../src/effects'
import { effectsFixtures, fixtureFrontRadiusM, type EffectsFixture } from '../src/effects/fixtures'
import { activeEffects, buildSchedule, SUB_EFFECTS, type Schedule } from '../src/effects/schedule'

const errBox = document.getElementById('errors') as HTMLPreElement
const seen = new Set<string>()
function showError(msg: string): void {
  if (seen.has(msg)) return
  seen.add(msg)
  errBox.style.display = 'block'
  errBox.textContent += `${msg}\n\n`
}
window.addEventListener('error', (e) => showError(`${e.message}\n  at ${e.filename}:${e.lineno}:${e.colno}`))
window.addEventListener('unhandledrejection', (e) => showError(`Unhandled rejection: ${String(e.reason?.stack ?? e.reason)}`))

const $ = <T extends HTMLElement>(id: string): T => {
  const el = document.getElementById(id)
  if (!el) throw new Error(`missing element #${id}`)
  return el as T
}

function shaderErrorReport(gl: WebGLRenderingContext, program: WebGLProgram, vs: WebGLShader, fs: WebGLShader): string {
  const parts: string[] = [`Shader error: ${gl.getProgramInfoLog(program) ?? ''}`]
  for (const [name, sh] of [
    ['vertex', vs],
    ['fragment', fs],
  ] as const) {
    const log = gl.getShaderInfoLog(sh) ?? ''
    if (!log.trim()) continue
    parts.push(`${name}: ${log.trim()}`)
    const src = (gl.getShaderSource(sh) ?? '').split('\n')
    for (const m of log.matchAll(/ERROR: \d+:(\d+)/g)) {
      const line = Number(m[1])
      for (let i = Math.max(1, line - 2); i <= Math.min(src.length, line + 2); i++) parts.push(`  ${i}${i === line ? ' >' : '  '} ${src[i - 1]}`)
    }
  }
  return parts.join('\n')
}

// ENU at lat 0 / lon 0: east = +Y, north = +Z, up = +X, origin on the equator.
const EARTH_A = 6378137
const enu = new Matrix4().set(0, 0, 1, EARTH_A, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1)
const enuRot = new Matrix4().extractRotation(enu)
const toWorld = (x: number, y: number, z: number, out = new Vector3()): Vector3 => out.set(x, y, z).applyMatrix4(enu)

function main(): void {
  const canvas = document.createElement('canvas')
  document.body.prepend(canvas)
  const gl = canvas.getContext('webgl2', { antialias: true })
  if (!gl) throw new Error('WebGL 2 is not available in this browser.')
  const renderer = new WebGLRenderer({ canvas, context: gl, antialias: true, logarithmicDepthBuffer: true, powerPreference: 'high-performance' })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
  renderer.outputColorSpace = SRGBColorSpace
  renderer.toneMapping = ACESFilmicToneMapping
  renderer.debug.onShaderError = (g, program, vs, fs) => showError(shaderErrorReport(g, program, vs, fs))

  const scene = new Scene()
  scene.background = new Color(0x05070a)
  const camera = new PerspectiveCamera(50, 1, 1, 2e9)
  camera.up.set(1, 0, 0)

  // Sun at 30 deg elevation, from the south-east.
  const el = (30 * Math.PI) / 180
  const az = (135 * Math.PI) / 180
  const sunDirection = new Vector3(Math.sin(az) * Math.cos(el), Math.cos(az) * Math.cos(el), Math.sin(el)).applyMatrix4(enuRot).normalize()

  const sky = new Mesh(
    new SphereGeometry(1, 48, 24),
    new ShaderMaterial({
      side: BackSide,
      depthTest: false,
      depthWrite: false,
      uniforms: { uUp: { value: new Vector3(1, 0, 0) }, uSun: { value: sunDirection } },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * vDir * 100.0, 1.0);
          gl_Position.z = gl_Position.w * 0.999999;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uUp;
        uniform vec3 uSun;
        varying vec3 vDir;
        void main() {
          vec3 d = normalize(vDir);
          float h = dot(d, uUp);
          vec3 zenith = vec3(0.05, 0.13, 0.33);
          vec3 horizon = vec3(0.42, 0.52, 0.66);
          vec3 col = mix(horizon, zenith, pow(clamp(h, 0.0, 1.0), 0.45));
          col = mix(col, vec3(0.05, 0.06, 0.07), smoothstep(0.0, -0.08, h));
          col += vec3(1.0, 0.95, 0.85) * pow(max(dot(d, uSun), 0.0), 900.0) * 30.0;
          col += vec3(0.5, 0.45, 0.35) * pow(max(dot(d, uSun), 0.0), 12.0) * 0.25;
          gl_FragColor = vec4(col * 0.9, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }),
  )
  sky.renderOrder = -100
  sky.matrixAutoUpdate = false
  sky.frustumCulled = false
  scene.add(sky)

  const ground = new Group()
  ground.matrixAutoUpdate = false
  ground.matrix.copy(enu)
  scene.add(ground)
  const groundMat = new MeshStandardMaterial({ color: 0x4f4a40, roughness: 1, metalness: 0 })
  const plane = new Mesh(new CircleGeometry(4e6, 128), groundMat)
  ground.add(plane)
  const ringMat = new LineBasicMaterial({ color: 0x4a5a6e, transparent: true, opacity: 0.55 })
  for (const r of [1e3, 1e4, 1e5, 1e6]) {
    const pts: number[] = []
    for (let i = 0; i < 256; i++) {
      const a = (i / 256) * Math.PI * 2
      pts.push(Math.cos(a) * r, Math.sin(a) * r, Math.max(1, r * 2e-4))
    }
    const g = new BufferGeometry()
    g.setAttribute('position', new Float32BufferAttribute(pts, 3))
    ground.add(new LineLoop(g, ringMat))
  }

  const sun = new DirectionalLight(0xfff4e6, 3)
  sun.position.copy(sunDirection).multiplyScalar(1e7).add(toWorld(0, 0, 0))
  sun.target.position.copy(toWorld(0, 0, 0))
  scene.add(sun, sun.target, new HemisphereLight(0x8fa6c4, 0x2a261f, 0.7))

  const effectsRoot = new Group()
  effectsRoot.name = 'effectsRoot'
  scene.add(effectsRoot)

  const controls = new OrbitControls(camera, canvas)
  controls.enableDamping = true
  controls.minDistance = 5
  controls.maxDistance = 2e7
  controls.zoomSpeed = 1.6

  const fixtures = effectsFixtures()
  const scenarioSel = $<HTMLSelectElement>('scenario')
  for (const f of fixtures) scenarioSel.add(new Option(f.label, f.id))
  const qualitySel = $<HTMLSelectElement>('quality')
  const rateSel = $<HTMLSelectElement>('rate')
  const playBtn = $<HTMLButtonElement>('play')
  const scrub = $<HTMLInputElement>('scrub')
  const timeEl = $<HTMLSpanElement>('time')
  const statsEl = $<HTMLDivElement>('stats')
  const activeEl = $<HTMLDivElement>('active')
  const exposureEl = $<HTMLInputElement>('exposure')
  const reducedEl = $<HTMLInputElement>('reduced')

  let fixture: EffectsFixture = fixtures[0]!
  let schedule: Schedule = buildSchedule(fixture.result, fixtureFrontRadiusM(fixture.result))
  let visual: ImpactVisual | null = null
  let tS = schedule.entryStartS
  let playing = false
  const T_MAX = 3600

  // Scrubber: first quarter is the entry (linear), the rest 0..1 h on a log-like scale.
  const toT = (x: number): number => {
    const f = x / 10000
    if (f < 0.25) return schedule.entryStartS * (1 - f / 0.25)
    const y = (f - 0.25) / 0.75
    return (T_MAX * (Math.pow(10, 3 * y) - 1)) / 999
  }
  const fromT = (t: number): number => {
    if (t <= 0) return 10000 * 0.25 * (1 - t / schedule.entryStartS)
    const y = Math.log10((t * 999) / T_MAX + 1) / 3
    return 10000 * (0.25 + 0.75 * Math.min(1, y))
  }

  const rebuild = (): void => {
    try {
      visual?.dispose()
      visual = null
      const ctx = {
        root: effectsRoot,
        camera,
        enu,
        sunDirection,
        quality: qualitySel.value as QualityPreset,
        frontRadiusM: fixtureFrontRadiusM(fixture.result),
      }
      visual = createImpactVisual(ctx, fixture.result)
      groundMat.color.set(fixture.result.water ? 0x0a1d2a : 0x4f4a40)
      groundMat.roughness = fixture.result.water ? 0.25 : 1
    } catch (e) {
      showError(`createImpactVisual failed: ${(e as Error).stack ?? String(e)}`)
    }
  }

  const sizeScale = (): number => {
    const r = fixture.result
    return Math.max(r.fireball?.radiusM.value ?? 0, (r.crater?.transientDiameterM.value ?? 0) / 2, (r.water?.cavityDiameterM.value ?? 0) / 2, 500)
  }

  const frame = (target: Vector3, dist: number, headingDeg: number, pitchDeg: number): void => {
    const h = (headingDeg * Math.PI) / 180
    const p = (pitchDeg * Math.PI) / 180
    const offs = new Vector3(Math.sin(h) * Math.cos(p), Math.cos(h) * Math.cos(p), Math.sin(p)).multiplyScalar(dist).applyMatrix4(enuRot)
    controls.target.copy(target)
    camera.position.copy(target).add(offs)
    controls.update()
  }

  const sideHeading = (): number => fixture.result.scenario.entry.azimuthDeg + 90
  const frameImpact = (): void => {
    const z = schedule.flash.point[2]
    frame(toWorld(0, 0, z + 0.3 * sizeScale()), 10 * sizeScale(), sideHeading(), 10)
  }
  const frameWide = (): void => {
    const z = schedule.flash.point[2]
    frame(toWorld(0, 0, z + 2 * sizeScale()), 60 * sizeScale(), sideHeading() + 30, 18)
  }
  const frameHigh = (): void => frame(toWorld(0, 0, 0), 40 * sizeScale(), sideHeading(), 80)
  const frameEntry = (): void => {
    const L = schedule.path.lengthAtAltitude(55_000)
    const pt: [number, number, number] = [0, 0, 0]
    schedule.path.point(L * 0.5, pt)
    frame(toWorld(pt[0], pt[1], pt[2]), Math.max(2e4, 1.1 * L), sideHeading(), 8)
  }

  const selectScenario = (): void => {
    fixture = fixtures.find((f) => f.id === scenarioSel.value) ?? fixtures[0]!
    schedule = buildSchedule(fixture.result, fixtureFrontRadiusM(fixture.result))
    tS = schedule.entryStartS
    rebuild()
    frameEntry()
  }

  scenarioSel.addEventListener('change', selectScenario)
  qualitySel.addEventListener('change', rebuild)
  playBtn.addEventListener('click', () => {
    playing = !playing
    playBtn.textContent = playing ? 'Pause' : 'Play'
  })
  scrub.addEventListener('input', () => {
    tS = toT(Number(scrub.value))
  })
  for (const b of document.querySelectorAll<HTMLButtonElement>('button[data-t]')) {
    b.addEventListener('click', () => {
      tS = b.dataset.t === 'entry' ? schedule.entryStartS : Number(b.dataset.t)
    })
  }
  $('frameEntry').addEventListener('click', frameEntry)
  $('frameImpact').addEventListener('click', frameImpact)
  $('frameWide').addEventListener('click', frameWide)
  $('frameHigh').addEventListener('click', frameHigh)

  const resize = (): void => {
    renderer.setSize(window.innerWidth, window.innerHeight)
    camera.aspect = window.innerWidth / window.innerHeight
    camera.updateProjectionMatrix()
  }
  window.addEventListener('resize', resize)
  resize()
  selectScenario()

  let last = performance.now()
  let fpsFrames = 0
  let fpsTime = 0
  let fps = 0
  const fmt = (t: number): string => {
    const a = Math.abs(t)
    if (a < 120) return `${t.toFixed(2)} s`
    if (a < 7200) return `${(t / 60).toFixed(1)} min`
    return `${(t / 3600).toFixed(2)} h`
  }

  renderer.setAnimationLoop(() => {
    const now = performance.now()
    const dt = Math.min(0.1, (now - last) / 1000)
    last = now
    fpsFrames++
    fpsTime += dt
    if (fpsTime >= 0.5) {
      fps = fpsFrames / fpsTime
      fpsFrames = 0
      fpsTime = 0
    }
    const prev = tS
    if (playing) tS = Math.min(T_MAX, tS + dt * Number(rateSel.value))
    if (document.activeElement !== scrub) scrub.value = String(Math.round(fromT(tS)))
    controls.update()
    try {
      visual?.update(tS, tS - prev)
      const flash = visual?.flashIntensity(tS) ?? 0
      const base = Math.pow(2, Number(exposureEl.value)) * 0.6
      renderer.toneMappingExposure = base / (1 + (reducedEl.checked ? 60 : 8) * flash)
      const act = activeEffects(schedule, tS)
      activeEl.textContent = `Active: ${SUB_EFFECTS.filter((k) => act[k]).join(', ') || 'none'}`
      timeEl.textContent = fmt(tS)
      const info = renderer.info.render
      statsEl.textContent = `${fps.toFixed(0)} fps   flash ${flash.toFixed(3)}   calls ${info.calls}   tris ${info.triangles}   cam ${(camera.position.distanceTo(controls.target) / 1000).toFixed(1)} km`
      renderer.render(scene, camera)
    } catch (e) {
      playing = false
      playBtn.textContent = 'Play'
      showError(`Frame failed at t=${tS.toFixed(3)}: ${(e as Error).stack ?? String(e)}`)
    }
  })
}

try {
  main()
} catch (e) {
  showError(`Harness start failed: ${(e as Error).stack ?? String(e)}`)
}
