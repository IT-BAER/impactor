// Pure timing and shape logic of the impact visuals: no three.js, no rendering.
// Sizes and times come from the ImpactResult and the injected front function. Where the
// result has no field for a purely visual quantity (cloud lifetimes, drift), a named
// VISUAL_ constant or a stated kinematic estimate is used instead.
import type { EntrySample, FireballResult, Front, ImpactResult, Quantity, Regime } from '../contracts'
import { G_E } from '../physics/constants'
import { modelOf } from '../physics/impact'
import { blackbodyLuminanceRel, SUN_DISC_LUMINANCE } from './blackbody'

export const G = G_E
export const EARTH_RADIUS_M = 6_371_000
const MT_J = 4.184e15

/** Emissivity decay of the glowing (persistent) train behind the head; bright bolide trains glow for seconds. */
export const VISUAL_ION_TAU_S = 3
/** Cooling time of the hot wake gas from the head temperature towards a dull red glow. */
export const VISUAL_TRAIN_COOL_TAU_S = 0.8
/** Fade time of the persistent dust and smoke trail; the Chelyabinsk trail stayed visible for hours. */
export const VISUAL_DUST_TRAIL_TAU_S = 1800
/** Lateral turbulent spreading of trail dust. */
export const VISUAL_DUST_SPREAD_MS = 4
/** Luminous efficiency of large bolides, of order 0.1 (Brown et al. 2002, Nature 420, 294). */
export const LUMINOUS_EFFICIENCY = 0.1
/** Globe radiance units per W/m^2 of daylight-like light: 1.75 units of solar illuminance per 1361 W/m^2. */
export const UNITS_PER_W_M2 = 1.75 / 1361
/** Ablation coefficient sigma = 0.014 s^2/km^2 (Ceplecha et al. 1998, Space Sci. Rev. 84, 327): kg ablated per J. */
export const ABLATION_KG_PER_J = 1.4e-8
/** Mass extinction of ~1 um silicate dust, 3 Q / (4 rho r) with Q = 2, rho = 2500 kg/m^3. */
export const DUST_EXTINCTION_M2_PER_KG = 600
/** Initial trail radius as a fraction of the cylindrical blast radius sqrt(E'/p); about 2 km wide for Chelyabinsk. */
export const VISUAL_TRAIL_WIDTH_FRAC = 0.12
/** Steepest change of the dust-trail radius along the path (radius per metre); smooths steps in the entry profile. */
export const VISUAL_TRAIL_TAPER = 0.25
/** Atmospheric scale heights beyond the body that the entry glow can extend (visual estimate). */
export const VISUAL_GLOW_SCALE_HEIGHTS = 3
/** Air pressure scale height for the trail width. */
const PRESSURE_SCALE_HEIGHT_M = 7400
/** Plumes larger than the scale height blow out of the atmosphere and rise ballistically (Melosh 1989, ch. 9). */
const ATMOSPHERE_SCALE_HEIGHT_M = 8000
/** Buoyant clouds stop below the mesopause; the 50 Mt Tsar Bomba cloud topped out near 67 km. */
const BUOYANT_TOP_CAP_M = 80_000
/** Display cap of ballistic vapour plumes (the flat ENU frame holds up to a few hundred km). */
const BALLISTIC_TOP_CAP_M = 500_000
/** Water thinner than this fraction of the impactor diameter has no visible water phase. */
const VISUAL_MIN_WATER_FRACTION = 0.1
/** Fade time of a non-ground smoke cloud (airburst remnant). */
export const VISUAL_CLOUD_TAU_S = 600
/** Base fade time of the long-term haze over a ground impact. */
export const VISUAL_HAZE_TAU_S = 5400
/** Fade time of lingering water spray and steam. */
export const VISUAL_STEAM_TAU_S = 1200
/**
 * Effective mass extinction of the ejecta curtain: about 10 % of the mass in ~100 um fines (3 Q / (4 rho a)
 * = 6 m^2/kg with Q = 2), coarse blocks add little cross-section. Order-of-magnitude estimate.
 */
const CURTAIN_EXTINCTION_M2_PER_KG = 1
/** Excavated mass as rho x 0.1 D_t^3 (about a third of the transient cavity volume; Melosh 1989, ch. 5, order of magnitude). */
const EXCAVATED_VOLUME_FRAC = 0.1
const TARGET_DENSITY_KG_M3 = 2500
/** Ejecta mass landing beyond range x falls as (x / R_t)^-3mu/2 with mu = 0.4 (Housen et al. 1983 point-source scaling). */
const EJECTA_RANGE_EXPONENT = 0.6
/**
 * Ejecta in flight lie on a 45 degree inverted cone (Oberbeck 1975, Moon 12, 91; Melosh 1989, ch. 6): a particle
 * launched at 45 degrees with speed v is at height (v / v_base - 1) x g t^2 / 2 up the sheet, where v_base is the
 * speed landing now. The ejected mass faster than v falls as v^-3mu (Housen and Holsapple 2011, Icarus 211, 856,
 * mu = 0.4), so the drawn sheet ends where the faster quarter of the mass in flight begins: k = 0.25^(-1/(3 mu)).
 */
const CURTAIN_TOP_SPEED_RATIO = Math.pow(0.25, -1 / (3 * 0.4))
/** Condensation (Wilson) cloud lifetime at 21 kt: Crossroads Baker, a few seconds, at maximum extent near 9 s
 * (Shurcliff 1947, Bombs at Bikini, p. 115; DNA EM-1). Blast times scale with W^(1/3) (Glasstone and Dolan 1977, 3.60). */
const WILSON_CLOUD_END_S_21KT = 10
/** Peak opacity of the condensation shell at its Fresnel edge. */
const SHELL_PEAK_ALPHA = 0.16
/** The shell is a hemisphere in the flat ENU frame; beyond a few hundred km the curved ground breaks that. */
const SHELL_MAX_M = 400_000
/**
 * Cap of the planet-scale transient radius (Eq. 21 extrapolated): rim ejecta, v ~ sqrt(g R_t) at 45 degrees, then
 * land within 15 % of their flat-ground range (Collins et al. 2005, Eq. 52), so the cone curtain stays meaningful.
 */
export const VISUAL_PLANET_TRANSIENT_RADIUS_CAP_M = EARTH_RADIUS_M / 4
/** Planet-scale ejecta range drawn: the frame's ground z = -r^2 / 2R stays within 4 % of the sphere up to R / 2. */
export const VISUAL_PLANET_EJECTA_RANGE_M = EARTH_RADIUS_M / 2

export type SubEffect =
  | 'entryHead'
  | 'fragments'
  | 'ionTrail'
  | 'dustTrail'
  | 'flash'
  | 'fireball'
  | 'plume'
  | 'haze'
  | 'shock'
  | 'ejecta'
  | 'waterCavity'
  | 'crown'
  | 'steam'

export const SUB_EFFECTS: readonly SubEffect[] = [
  'entryHead',
  'fragments',
  'ionTrail',
  'dustTrail',
  'flash',
  'fireball',
  'plume',
  'haze',
  'shock',
  'ejecta',
  'waterCavity',
  'crown',
  'steam',
]

export type FrontFn = (front: Front, tS: number) => number | null

/** Tabulated front radius over log-spaced times; inverts radius to arrival time. */
export class FrontTable {
  readonly times: Float64Array
  readonly radii: Float64Array
  readonly firstS: number | null

  constructor(fn: FrontFn, front: Front, minS = 1e-3, maxS = 3e5, n = 480) {
    this.times = new Float64Array(n)
    this.radii = new Float64Array(n)
    let first: number | null = null
    for (let i = 0; i < n; i++) {
      const t = minS * Math.pow(maxS / minS, i / (n - 1))
      const r = fn(front, t)
      this.times[i] = t
      this.radii[i] = r !== null && Number.isFinite(r) && r > 0 ? r : NaN
      if (first === null && !Number.isNaN(this.radii[i]!)) first = t
    }
    this.firstS = first
  }

  /** Largest radius the front reaches in the table range (0 if it never starts). */
  get maxRadiusM(): number {
    let m = 0
    for (const r of this.radii) if (r > m) m = r
    return m
  }

  /** First time the front reaches radiusM, or null if it never does in the table range. */
  timeAtRadius(radiusM: number): number | null {
    let prevT = 0
    let prevR = 0
    for (let i = 0; i < this.times.length; i++) {
      const r = this.radii[i]!
      if (Number.isNaN(r)) continue
      const t = this.times[i]!
      if (r >= radiusM) {
        if (prevR <= 0 || r === prevR) return t
        return prevT + ((radiusM - prevR) / (r - prevR)) * (t - prevT)
      }
      prevT = t
      prevR = r
    }
    return null
  }
}

/** Straight entry path ending at the burst or impact point straight above the ENU origin. */
export class EntryPath {
  /** Unit vector from the end point back up the path (ENU). */
  readonly up: [number, number, number]
  readonly endAltM: number
  private readonly sinA: number

  constructor(angleDeg: number, azimuthDeg: number, endAltM: number) {
    const a = (Math.min(90, Math.max(1, angleDeg)) * Math.PI) / 180
    const az = (azimuthDeg * Math.PI) / 180
    this.sinA = Math.sin(a)
    this.up = [-Math.cos(a) * Math.sin(az), -Math.cos(a) * Math.cos(az), Math.sin(a)]
    this.endAltM = endAltM
  }

  /** Distance back along the path where the altitude above a spherical Earth equals altM. */
  lengthAtAltitude(altM: number): number {
    if (altM <= this.endAltM) return 0
    const rb = EARTH_RADIUS_M + this.endAltM
    const rh = EARTH_RADIUS_M + altM
    const s = rb * this.sinA
    return -s + Math.sqrt(s * s + rh * rh - rb * rb)
  }

  altitudeAtLength(lengthM: number): number {
    const x = lengthM * this.up[0]
    const y = lengthM * this.up[1]
    const z = this.endAltM + lengthM * this.up[2] + EARTH_RADIUS_M
    return Math.sqrt(x * x + y * y + z * z) - EARTH_RADIUS_M
  }

  point(lengthM: number, out: [number, number, number]): [number, number, number] {
    out[0] = lengthM * this.up[0]
    out[1] = lengthM * this.up[1]
    out[2] = this.endAltM + lengthM * this.up[2]
    return out
  }
}

/** Linear interpolation of the entry profile at tS; false outside the profile. */
export function sampleProfile(profile: readonly EntrySample[], tS: number, out: EntrySample): boolean {
  const n = profile.length
  if (n === 0) return false
  const first = profile[0]!
  const last = profile[n - 1]!
  if (tS < first.tS || tS > last.tS) return false
  let lo = 0
  let hi = n - 1
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1
    if (profile[mid]!.tS <= tS) lo = mid
    else hi = mid
  }
  const a = profile[lo]!
  const b = profile[hi]!
  const w = b.tS > a.tS ? (tS - a.tS) / (b.tS - a.tS) : 0
  out.tS = tS
  out.altitudeM = a.altitudeM + (b.altitudeM - a.altitudeM) * w
  out.velocityMS = a.velocityMS + (b.velocityMS - a.velocityMS) * w
  out.diameterM = a.diameterM + (b.diameterM - a.diameterM) * w
  out.energyLossJPerM = a.energyLossJPerM + (b.energyLossJPerM - a.energyLossJPerM) * w
  return true
}

/** Time at which the descending profile passes altM; null if outside its altitude range. */
export function timeAtAltitude(profile: readonly EntrySample[], altM: number): number | null {
  for (let i = 1; i < profile.length; i++) {
    const a = profile[i - 1]!
    const b = profile[i]!
    if (a.altitudeM >= altM && b.altitudeM <= altM) {
      const span = a.altitudeM - b.altitudeM
      const w = span > 0 ? (a.altitudeM - altM) / span : 0
      return a.tS + (b.tS - a.tS) * w
    }
  }
  return null
}

/** Visual head temperature from speed: plasma around faster bodies glows hotter and bluer. */
export function headTemperatureK(velocityMS: number): number {
  return Math.min(11_000, Math.max(3000, 2500 + 0.3 * velocityMS))
}

/** Luminous power proxy of the head, energy loss per metre times speed (W). */
export function headPowerW(s: EntrySample): number {
  return Math.max(0, s.energyLossJPerM * s.velocityMS)
}

/** Unclamped luminance of the head plasma in globe radiance units. */
export function headLuminance(s: EntrySample): number {
  return SUN_DISC_LUMINANCE * blackbodyLuminanceRel(headTemperatureK(s.velocityMS))
}

/**
 * Radius of a disc at the head temperature that radiates the head's light, I = tau P / (4 pi) W/sr:
 * the flux at distance d is L pi r^2 / d^2 in globe units, so r = sqrt(k I / (pi L)).
 */
export function headGlowUncappedRadiusM(s: EntrySample): number {
  const I = (LUMINOUS_EFFICIENCY * headPowerW(s)) / (4 * Math.PI)
  const L = headLuminance(s)
  return Math.max(0.5 * s.diameterM, L > 0 ? Math.sqrt((UNITS_PER_W_M2 * I) / (Math.PI * L)) : 0)
}

/**
 * Drawn glow radius: the shock layer and vapour reach only a few scale heights beyond the body, since the air
 * density falls e-fold per scale height. The flux the cap removes is restored by headGlowFluxFactor.
 */
export function headGlowRadiusM(s: EntrySample): number {
  return Math.min(headGlowUncappedRadiusM(s), 0.5 * s.diameterM + VISUAL_GLOW_SCALE_HEIGHTS * ATMOSPHERE_SCALE_HEIGHT_M)
}

/** Brightness factor (uncapped / capped)^2 that keeps the emitted intensity of a capped glow; 1 when uncapped. */
export function headGlowFluxFactor(s: EntrySample): number {
  const r = headGlowRadiusM(s)
  const ratio = r > 0 ? headGlowUncappedRadiusM(s) / r : 1
  return ratio * ratio
}

/**
 * Initial radius of the dust trail: a fraction of the cylindrical blast radius sqrt(E'/p), at most the body
 * diameter or the glow ceiling (the blast radius diverges as p falls towards the top of the atmosphere).
 */
export function trailRadiusM(s: EntrySample): number {
  const p = 101_325 * Math.exp(-Math.max(0, s.altitudeM) / PRESSURE_SCALE_HEIGHT_M)
  const blast = VISUAL_TRAIL_WIDTH_FRAC * Math.sqrt(Math.max(0, s.energyLossJPerM) / p)
  return Math.max(s.diameterM, Math.min(blast, 0.5 * s.diameterM + VISUAL_GLOW_SCALE_HEIGHTS * ATMOSPHERE_SCALE_HEIGHT_M))
}

/** Optical depth across a dust trail of radius r from the ablated mass per metre of path. */
export function trailOpticalDepth(energyLossJPerM: number, radiusM: number): number {
  return (DUST_EXTINCTION_M2_PER_KG * ABLATION_KG_PER_J * Math.max(0, energyLossJPerM)) / Math.max(1, 2 * radiusM)
}

function estimate(value: number, unit: 's' | 'm', eq: string): Quantity {
  return { value, unit, source: { id: 'glasstone-dolan-1977', eq, note: 'visual estimate, not a physics output' } }
}

/**
 * Fireball used by the visuals: the physics result, or for airbursts (no thermal output in the Collins
 * model) a nuclear-test estimate with W in kt: max air-burst radius 0.061 W^0.4 km (Glasstone and Dolan
 * 1977, 2.127: twice the breakaway radius), thermal maximum 0.0417 W^0.44 s (G&D ch. VII), most of the
 * thermal pulse within 10 t_max.
 */
export type VisualFireball = Pick<FireballResult, 'radiusM' | 'maxRadiationTimeS' | 'irradiationDurationS'>

export function visualFireball(result: ImpactResult): VisualFireball | null {
  const f = result.fireball
  if (f) {
    // Eq. 35 assumes a fireball inside the atmosphere; in a giant impact the rock-vapour layer takes over the
    // glow once its front, at sqrt(g R), passes the fireball radius.
    const handoverS = f.radiusM.value / Math.sqrt(G * EARTH_RADIUS_M)
    if (!result.vapor || f.irradiationDurationS.value <= handoverS) return f
    const note = 'visual: fireball glow handed over to the rock-vapour layer'
    return { ...f, irradiationDurationS: { value: handoverS, unit: 's', source: { id: 'citron2022', eq: 'Sec. 4.1.1', note } } }
  }
  if (result.regime !== 'airburst') return null
  const kt = result.entry.releasedEnergyJ.value / 4.184e12
  if (!(kt > 0)) return null
  const tMax = 0.0417 * Math.pow(kt, 0.44)
  return {
    radiusM: estimate(61 * Math.pow(kt, 0.4), 'm', '2.127'),
    maxRadiationTimeS: estimate(tMax, 's', 'ch. VII'),
    irradiationDurationS: estimate(10 * tMax, 's', 'ch. VII'),
  }
}

/** Cloud-top height: fit to the Glasstone and Dolan 1977 cloud-height chart (1 Mt about 22 km, 10 Mt about 35 km). */
export function cloudTopM(energyJ: number): number {
  return 22_000 * Math.pow(Math.max(1e-9, energyJ / MT_J), 0.2)
}

export interface FlashParams {
  tau1S: number
  tau2S: number
  w1: number
  endS: number
  /** Size of the light source for the camera brightness falloff. */
  scaleM: number
  /** Burst point (ENU). */
  point: [number, number, number]
}

export interface PlumeParams {
  radiusM: number
  tMaxS: number
  tDurS: number
  burstAltM: number
  ground: boolean
  water: boolean
  mushroom: boolean
  /** Blown out of the atmosphere: ballistic rise instead of a buoyant one. */
  ballistic: boolean
  /** A rock-vapour layer spreads over the globe: it is the blown-out dome's own vapour (Citron and Stewart 2022). */
  vaporLayer: boolean
  stem: boolean
  stabHeightM: number
  liftS: number
  riseS: number
  stabS: number
  glowEndS: number
  spreadMS: number
  fadeS: number
  endS: number
}

export interface ShockParams {
  burstAltM: number
  scaleM: number
  groundStartS: number | null
  startS: number
  endS: number
  endShellM: number
  skirtStrength: number
  /** End of the condensation (Wilson) cloud. */
  shellEndS: number
}

export interface EjectaParams {
  transientRadiusM: number
  excavationS: number
  maxRangeM: number
  strength: number
  fallbackFadeS: number
  endS: number
  table: FrontTable | null
  /** Constant front speed (planet scale: circular speed sqrt(g R)); null = table or flat ballistics. */
  frontSpeedMS: number | null
}

export interface WaterParams {
  cavityRadiusM: number
  cavityDepthM: number
  formS: number
  collapseEndS: number
  crownHeightM: number
  crownEndS: number
  steamStartS: number
  steamHeightM: number
  steamRiseS: number
  steamEndS: number
}

export interface Schedule {
  regime: Regime
  entryStartS: number
  entryEndS: number
  breakupS: number | null
  ionEndS: number
  dustEndS: number
  path: EntryPath
  flash: FlashParams
  plume: PlumeParams | null
  shock: ShockParams | null
  ejecta: EjectaParams | null
  water: WaterParams | null
}

function clamp(x: number, a: number, b: number): number {
  return Math.min(b, Math.max(a, x))
}

/** Ballistic time of flight for range D at 45 degrees; kinematic fallback when no front exists. */
export function ballisticTimeS(rangeM: number): number {
  return Math.sqrt((2 * Math.max(0, rangeM)) / G)
}

/** Formation time of a transient cavity of diameter D, order sqrt(D/g) (visual timing estimate). */
export function formationTimeS(diameterM: number): number {
  return 0.8 * Math.sqrt(diameterM / G)
}

export function buildSchedule(result: ImpactResult, front: FrontFn): Schedule {
  const profile = result.entry.profile
  const entryStartS = profile[0]?.tS ?? 0
  const entryEndS = profile[profile.length - 1]?.tS ?? 0
  const airAlt = result.entry.airburstAltitudeM?.value ?? null
  const burstAltM =
    result.regime === 'airburst' && airAlt !== null
      ? airAlt
      : result.regime === 'burnup' || result.regime === 'planetScale'
        ? (airAlt ?? (result.regime === 'burnup' ? (profile[profile.length - 1]?.altitudeM ?? 0) : 0))
        : 0
  const sc = result.scenario.entry
  const path = new EntryPath(sc.angleDeg, sc.azimuthDeg, burstAltM)
  const breakupAlt = result.entry.breakupAltitudeM?.value ?? null
  const breakupS = breakupAlt !== null ? timeAtAltitude(profile, breakupAlt) : null

  const fb = visualFireball(result)
  const crater = result.crater
  const w0 = result.water
  const water = w0 && w0.depthM >= VISUAL_MIN_WATER_FRACTION * result.scenario.impactor.diameterM ? w0 : null
  const lastSample = profile[profile.length - 1]
  const terminalScale = lastSample ? 3 * headGlowUncappedRadiusM(lastSample) : 10
  // A planet-scale body takes about L / v to bury itself (contact and compression, Melosh 1989, ch. 4); the
  // jetting region is about the size of the body.
  const planet = result.regime === 'planetScale'
  const bodyD = result.scenario.impactor.diameterM
  const contactS = bodyD / result.scenario.entry.velocityMS
  const scaleM = fb?.radiusM.value ?? (crater ? crater.transientDiameterM.value / 2 : planet ? bodyD / 2 : terminalScale)

  const tau1S = fb ? Math.max(0.01, fb.maxRadiationTimeS.value) : 0.05
  const tau2S = fb ? Math.max(4 * tau1S, fb.irradiationDurationS.value / 3) : planet ? Math.max(0.5, contactS) : 0.5
  const flash: FlashParams = {
    tau1S,
    tau2S,
    w1: 0.55,
    endS: Math.max(tau1S, tau2S) * Math.log(2000),
    scaleM,
    point: [0, 0, burstAltM],
  }

  let plume: PlumeParams | null = null
  if (fb) {
    const R = fb.radiusM.value
    const tMaxS = Math.max(1e-3, fb.maxRadiationTimeS.value)
    const tDurS = Math.max(2 * tMaxS, fb.irradiationDurationS.value)
    const mt = result.entry.releasedEnergyJ.value / MT_J
    const ground = result.regime === 'ground'
    const mushroom = mt >= 1
    const blowout = ground && R > ATMOSPHERE_SCALE_HEIGHT_M
    const top = Math.min(cloudTopM(result.entry.releasedEnergyJ.value), blowout ? BALLISTIC_TOP_CAP_M : BUOYANT_TOP_CAP_M)
    const stabHeightM = Math.max(burstAltM + 2 * R, top)
    // Buoyant rise after the thermal pulse (kinematic estimate); a blown-out plume rises ballistically at once.
    const liftS = blowout ? tMaxS : Math.max(0.5 * tDurS, 5 * tMaxS)
    const riseS = blowout ? Math.sqrt((2 * (stabHeightM - burstAltM)) / G) : 8 * Math.sqrt((stabHeightM - burstAltM) / G)
    const stabS = liftS + riseS
    const fadeS = ground ? VISUAL_HAZE_TAU_S * (1 + Math.log10(Math.max(1, mt)) / 4) : mushroom ? 3 * VISUAL_CLOUD_TAU_S : VISUAL_CLOUD_TAU_S
    plume = {
      radiusM: R,
      tMaxS,
      tDurS,
      burstAltM,
      ground,
      water: water !== null,
      mushroom,
      ballistic: blowout,
      vaporLayer: result.vapor != null,
      stem: !blowout && (ground || (mushroom && burstAltM < 1.5 * R)),
      stabHeightM,
      liftS,
      riseS,
      stabS,
      glowEndS: 2 * tDurS,
      spreadMS: ground || mushroom ? Math.max(15, stabHeightM / 600) : 5,
      fadeS,
      endS: Math.max(3 * tDurS, stabS + 5 * fadeS),
    }
  }

  let shock: ShockParams | null = null
  if (result.regime === 'airburst' || result.regime === 'ground') {
    const table = new FrontTable(front, 'airblast')
    if (table.firstS !== null) {
      const endShellM = Math.max(30 * scaleM, 2 * burstAltM)
      const groundEnd = Math.sqrt(Math.max(0, endShellM * endShellM - burstAltM * burstAltM))
      const endS = table.timeAtRadius(groundEnd) ?? table.times[table.times.length - 1]!
      shock = {
        burstAltM,
        scaleM,
        groundStartS: table.firstS,
        startS: burstAltM > 0 ? 0 : table.firstS,
        endS,
        endShellM,
        skirtStrength: result.regime === 'ground' ? 1 : Math.exp(-burstAltM / (3 * scaleM)),
        shellEndS: WILSON_CLOUD_END_S_21KT * Math.cbrt(result.entry.releasedEnergyJ.value / 4.184e12 / 21),
      }
    }
  }

  let ejecta: EjectaParams | null = null
  if (crater && result.regime === 'ground') {
    const Rt = crater.transientDiameterM.value / 2
    const strength = water ? clamp((water.cavityDepthM.value - water.depthM) / water.cavityDepthM.value, 0, 1) : 1
    if (strength > 0) {
      const tbl = new FrontTable(front, 'ejecta')
      const table = tbl.firstS !== null ? tbl : null
      // The physics front ends at the ballistic reach; the curtain must fade out by then.
      const maxRangeM = Math.min(8 * Rt, table?.maxRadiusM ?? Infinity)
      const tLand = table?.timeAtRadius(maxRangeM) ?? ballisticTimeS(maxRangeM)
      const fallbackFadeS = Math.max(60, 0.5 * tLand)
      ejecta = {
        transientRadiusM: Rt,
        excavationS: crater.formationTimeS.value > 0 ? crater.formationTimeS.value : formationTimeS(crater.transientDiameterM.value),
        maxRangeM,
        strength,
        fallbackFadeS,
        endS: tLand + 5 * fallbackFadeS,
        table,
        frontSpeedMS: null,
      }
    }
  } else if (planet) {
    // Visual estimate: the Collins Eq. 21 transient crater lies outside the scaling law here. The front runs at the
    // first arrival D / sqrt(g R) (physics firstArrival), the same front as the rock-vapour layer.
    const Rt = Math.min(modelOf(result).bareTransientM / 2, VISUAL_PLANET_TRANSIENT_RADIUS_CAP_M)
    const frontSpeedMS = Math.sqrt(G * EARTH_RADIUS_M)
    const maxRangeM = Math.min(8 * Rt, VISUAL_PLANET_EJECTA_RANGE_M)
    const tLand = maxRangeM / frontSpeedMS
    const fallbackFadeS = Math.max(60, 0.5 * tLand)
    ejecta = {
      transientRadiusM: Rt,
      excavationS: formationTimeS(2 * Rt),
      maxRangeM,
      strength: 1,
      fallbackFadeS,
      endS: tLand + 5 * fallbackFadeS,
      table: null,
      frontSpeedMS,
    }
  }

  let waterP: WaterParams | null = null
  if (water && result.regime !== 'burnup' && result.regime !== 'airburst') {
    const Rc = water.cavityDiameterM.value / 2
    const Dc = water.cavityDepthM.value
    const formS = water.cavityFormationTimeS.value > 0 ? water.cavityFormationTimeS.value : formationTimeS(water.cavityDiameterM.value)
    const steamHeightM = 3 * Dc
    const steamRiseS = 8 * Math.sqrt(steamHeightM / G)
    const steamStartS = 0.5 * formS
    waterP = {
      cavityRadiusM: Rc,
      cavityDepthM: Dc,
      formS,
      collapseEndS: 2.2 * formS,
      crownHeightM: 0.5 * Dc,
      crownEndS: 2.5 * formS,
      steamStartS,
      steamHeightM,
      steamRiseS,
      steamEndS: steamStartS + steamRiseS + 5 * VISUAL_STEAM_TAU_S,
    }
  }

  return {
    regime: result.regime,
    entryStartS,
    entryEndS,
    breakupS,
    ionEndS: entryEndS + 8 * VISUAL_ION_TAU_S,
    // A body far larger than the atmosphere punches a hole through it instead of leaving a meteor trail.
    dustEndS: planet ? entryStartS : entryEndS + 6 * VISUAL_DUST_TRAIL_TAU_S,
    path,
    flash,
    plume,
    shock,
    ejecta,
    water: waterP,
  }
}

export type ActiveSet = Record<SubEffect, boolean>

export function activeEffects(s: Schedule, tS: number): ActiveSet {
  const p = s.plume
  const w = s.water
  const inEntry = tS >= s.entryStartS
  return {
    entryHead: inEntry && tS < s.entryEndS,
    fragments: s.breakupS !== null && tS >= s.breakupS && tS < s.entryEndS,
    ionTrail: inEntry && tS < s.ionEndS,
    dustTrail: inEntry && tS < s.dustEndS,
    flash: tS >= 0 && tS < s.flash.endS,
    fireball: p !== null && tS >= 0 && tS < p.glowEndS,
    plume: p !== null && tS >= p.tDurS && tS < (p.ground ? p.stabS : p.endS),
    haze: p !== null && p.ground && tS >= p.stabS && tS < p.endS,
    shock: s.shock !== null && tS >= s.shock.startS && tS < s.shock.endS,
    ejecta: s.ejecta !== null && tS >= 0 && tS < s.ejecta.endS,
    waterCavity: w !== null && tS >= 0 && tS < w.collapseEndS,
    crown: w !== null && tS >= 0 && tS < w.crownEndS,
    steam: w !== null && tS >= w.steamStartS && tS < w.steamEndS,
  }
}

/** Time shape of the impact flash: 0 before impact, 1 at impact, monotonic decay after. */
export function flashCurve(s: Schedule, tS: number): number {
  if (tS < 0) return 0
  const f = s.flash
  return f.w1 * Math.exp(-tS / f.tau1S) + (1 - f.w1) * Math.exp(-tS / f.tau2S)
}

/** Fireball effective temperature: hot flash, thermal maximum, then cooling to a dull glow. */
export function fireballTemperatureK(p: PlumeParams, tS: number): number {
  const knots: [number, number][] = [
    [0.01 * p.tMaxS, 14_000],
    [p.tMaxS, 6500],
    [p.tDurS, 2500],
    [3 * p.tDurS, 800],
    [10 * p.tDurS, 400],
  ]
  if (tS <= knots[0]![0]) return knots[0]![1]
  for (let i = 1; i < knots.length; i++) {
    const [t1, T1] = knots[i]!
    if (tS <= t1) {
      const [t0, T0] = knots[i - 1]!
      const w = Math.log(tS / t0) / Math.log(t1 / t0)
      return Math.exp(Math.log(T0) + (Math.log(T1) - Math.log(T0)) * w)
    }
  }
  return knots[knots.length - 1]![1]
}

function easeOut(x: number): number {
  const c = clamp(x, 0, 1)
  return 1 - (1 - c) * (1 - c)
}

/**
 * Fraction of the buoyant cloud rise: fast at first, then settling, like the 1 Mt cloud-rise table of
 * Glasstone and Dolan 1977 (about 30 % at 1 min, 55 % at 2 min, 80 % at 4 min of a 10 min rise).
 */
function buoyantRise(x: number): number {
  const c = clamp(x, 0, 1)
  return (1 - Math.exp(-3 * c)) / (1 - Math.exp(-3))
}

function smooth(a: number, b: number, x: number): number {
  const t = clamp((x - a) / (b - a), 0, 1)
  return t * t * (3 - 2 * t)
}

/** Largest plume haze radius drawn in the flat ENU frame (the ground falls 28 km below it there). */
export const FLAT_HAZE_LIMIT_M = 600_000

/** Share of a ground plume's haze carried by the curved veil on the globe: 0 in the flat frame, 1 from 1.5 limits. */
export function veilShare(radiusHM: number): number {
  return smooth(FLAT_HAZE_LIMIT_M, 1.5 * FLAT_HAZE_LIMIT_M, radiusHM)
}

/** Veil share of a plume's haze; a blown-out dome hands over only while its material falls back (apex to 2x apex time). */
export function plumeVeilShare(p: PlumeParams, st: PlumeState, tS: number): number {
  if (!p.ground) return 0
  const w = veilShare(st.radiusH)
  return p.ballistic && !p.vaporLayer ? w * smooth(p.stabS, p.stabS + p.riseS, tS) : w
}

export interface PlumeState {
  /** Ellipsoid cloud: centre height, horizontal and vertical radius, extinction per metre. */
  centerZ: number
  radiusH: number
  radiusV: number
  sigma: number
  /** Stem (dust column): radius, top height, extinction per metre. */
  stemRadius: number
  stemTop: number
  stemSigma: number
  temperatureK: number
  /** 0..1 weight of thermal emission. */
  hotness: number
  /** Surface brightness of the glow against a fireball of the cloud's own size: a larger dome spreads the same power. */
  glowScale: number
  /** 0..1 blend of the cap from ellipsoid to vortex ring. */
  torus: number
}

/** Shape of the fireball, mushroom cloud, dust column and haze as a function of time. */
export function plumeState(p: PlumeParams, tS: number): PlumeState {
  const R = p.radiusM
  const t = Math.max(0, tS)
  const grow = t < p.tMaxS ? Math.max(0.03, Math.pow(t / p.tMaxS, 0.4)) : Math.min(1.4, 1 + 0.08 * Math.log(t / p.tMaxS))
  const e = p.ballistic ? easeOut((t - p.liftS) / p.riseS) : buoyantRise((t - p.liftS) / p.riseS)
  const centerZ = p.burstAltM + (p.stabHeightM - p.burstAltM) * e
  const r = R * grow * (1 + (p.mushroom ? 0.6 : 0.3) * e)
  let radiusH = r * (1 + (p.mushroom ? 0.8 : 0.2) * e)
  let radiusV = r * (1 - (p.mushroom ? 0.45 : 0.1) * e)
  const temperatureK = fireballTemperatureK(p, t)
  // Soot and dust veil the cooling fireball from about half the thermal pulse on.
  const hotness = 1 - smooth(0.5 * p.tDurS, p.glowEndS, t)
  let tau = 8 - 3 * smooth(p.tDurS, p.glowEndS, t)
  const after = Math.max(0, t - p.stabS)
  if (p.ballistic) return ballisticPlumeState(p, t, R * grow, tau, after, temperatureK, hotness)
  if (p.ground) {
    const radiusStab = radiusH
    radiusH += p.spreadMS * after
    radiusV *= 1 - 0.4 * smooth(0, p.fadeS, after)
    const dilution = (radiusStab / radiusH) * (radiusStab / radiusH)
    tau *= Math.max(dilution, 0.04) * Math.exp(-after / p.fadeS)
  } else {
    radiusH += 0.3 * p.spreadMS * after
    const sinceCool = Math.max(0, t - p.tDurS)
    tau *= Math.exp(-sinceCool / p.fadeS)
  }
  let stemRadius = 0
  let stemTop = 0
  let stemSigma = 0
  if (p.stem) {
    stemRadius = R * (0.22 + 0.18 * e)
    stemTop = Math.max(0, centerZ - 0.6 * radiusV)
    const fadeStem = Math.min(p.fadeS, 1800)
    const tauStem = 3 * smooth(0.3 * p.liftS, p.liftS + 0.3 * p.riseS, t) * Math.exp(-after / fadeStem)
    stemSigma = stemTop > 0 ? tauStem / stemRadius : 0
  }
  return {
    centerZ,
    radiusH,
    radiusV,
    sigma: tau / Math.max(1, radiusV),
    stemRadius,
    stemTop,
    stemSigma,
    temperatureK,
    hotness,
    glowScale: 1,
    torus: (p.mushroom ? 0.9 : 0.5) * e,
  }
}

/**
 * Blown-out vapour plume (Melosh 1989, ch. 9): matter thrown from ground zero at speed v fills a sphere of radius v t
 * whose centre falls at g t^2 / 2. Its part above ground, drawn as a ground-centred dome of the same top and base, rises
 * to H = v^2 / 2g, falls back out to the range v^2 / g = 2H and leaves its fines as a spreading haze layer.
 */
function ballisticPlumeState(p: PlumeParams, t: number, r: number, tau0: number, after: number, temperatureK: number, hotness: number): PlumeState {
  const H = p.stabHeightM - p.burstAltM
  // riseS = sqrt(2H / g) is the time to the apex, v / g.
  const v = G * p.riseS
  const u = Math.max(0, t - p.liftS)
  const s = v * u
  const c = 0.5 * G * u * u
  const uFar = Math.SQRT2 * p.riseS
  const base = u <= uFar ? Math.sqrt(Math.max(0, s * s - c * c)) : 2 * H + p.spreadMS * (u - uFar)
  const radiusH = r + base
  const top = r + Math.max(0, s - c)
  // Fallen-back fines settle in a layer no higher than buoyant clouds rise (visual estimate).
  const layer = Math.min(2 * p.radiusM, BUOYANT_TOP_CAP_M) * (1 - 0.4 * smooth(0, p.fadeS, after))
  const radiusV = u < p.riseS ? top : Math.max(layer, top)
  let tau = tau0
  if (after > 0) {
    const radiusStab = r + Math.sqrt(3) * H
    const dilution = (radiusStab / radiusH) * (radiusStab / radiusH)
    tau *= Math.max(Math.min(1, dilution), 0.04) * Math.exp(-after / p.fadeS)
  }
  return {
    centerZ: p.burstAltM,
    radiusH,
    radiusV,
    sigma: tau / Math.max(1, radiusV),
    stemRadius: 0,
    stemTop: 0,
    stemSigma: 0,
    temperatureK,
    hotness,
    glowScale: Math.min(1, (r * r) / (radiusH * Math.max(radiusV, r))),
    torus: 0,
  }
}

/** Steam column over a water impact, in the same shape terms as the plume. */
export function steamState(w: WaterParams, tS: number): PlumeState {
  const t = tS - w.steamStartS
  const e = easeOut(t / w.steamRiseS)
  const Rc = w.cavityRadiusM
  const top = Math.max(0.05 * w.steamHeightM, w.steamHeightM * e)
  const fade = Math.exp(-Math.max(0, t - w.steamRiseS) / VISUAL_STEAM_TAU_S) * smooth(0, 0.3 * w.formS, t)
  const radiusH = 0.45 * Rc * (1 + 0.6 * e)
  const radiusV = 0.35 * Rc * (1 + 0.4 * e)
  const stemRadius = 0.28 * Rc
  return {
    centerZ: top,
    radiusH,
    radiusV,
    sigma: (4 * fade) / radiusV,
    stemRadius,
    stemTop: top - 0.5 * radiusV,
    stemSigma: (2.5 * fade) / stemRadius,
    temperatureK: 300,
    hotness: 0,
    glowScale: 1,
    torus: 0,
  }
}

export interface CavityState {
  radiusM: number
  depthM: number
}

export function cavityState(w: WaterParams, tS: number): CavityState {
  const t = Math.max(0, tS)
  const g = Math.max(0.02, Math.pow(Math.min(1, t / w.formS), 0.4))
  const radiusM = w.cavityRadiusM * g
  let depthM = w.cavityDepthM * g
  if (t > w.formS) {
    const c = clamp((t - w.formS) / (w.collapseEndS - w.formS), 0, 1)
    depthM = w.cavityDepthM * 0.5 * (1 + Math.cos(Math.PI * c))
  }
  return { radiusM, depthM }
}

/** Crown splash wall height: rises with the cavity and falls back. */
export function crownHeightM(w: WaterParams, tS: number): number {
  const x = clamp(tS / w.crownEndS, 0, 1)
  return w.crownHeightM * 4 * x * (1 - x)
}

/** Arrival time of ejecta at ground range D, from the physics front or ballistic fallback. */
export function ejectaArrivalS(e: EjectaParams, rangeM: number): number {
  if (e.frontSpeedMS !== null) return Math.max(0, rangeM) / e.frontSpeedMS
  return e.table?.timeAtRadius(rangeM) ?? ballisticTimeS(rangeM)
}

export interface CurtainState {
  baseRadiusM: number
  heightM: number
  /** Visibility envelope (onset, end fade, water damping), 0..1. */
  alpha: number
  /** Optical depth through the sheet, normal to it. */
  tau: number
}

/**
 * Optical depth normal to the curtain with its base at range r: the mass still in flight, M_e (R_t / r)^0.6,
 * spread over a 45 degree cone of area about 10 r^2, times the fines' mass extinction.
 */
export function curtainOpticalDepth(transientRadiusM: number, baseRadiusM: number): number {
  const Rt = transientRadiusM
  const r = Math.max(Rt, baseRadiusM)
  const massKg = TARGET_DENSITY_KG_M3 * EXCAVATED_VOLUME_FRAC * Math.pow(2 * Rt, 3) * Math.pow(Rt / r, EJECTA_RANGE_EXPONENT)
  return (CURTAIN_EXTINCTION_M2_PER_KG * massKg) / (10 * r * r)
}

export function curtainState(e: EjectaParams, tS: number, front: FrontFn): CurtainState {
  const Rt = e.transientRadiusM
  const t = Math.max(0, tS)
  const rim = Rt * Math.pow(Math.min(1, t / e.excavationS), 0.4)
  const f = e.frontSpeedMS !== null ? e.frontSpeedMS * t : e.table ? front('ejecta', t) : 0.5 * G * t * t
  // A front that has started and then ends has passed its reach: the curtain has landed, not fallen back to the rim.
  const landed = f === null && e.table !== null && e.table.firstS !== null && t > e.table.firstS
  const baseRadiusM = landed ? e.maxRangeM : Math.min(e.maxRangeM, Math.max(rim, f ?? 0))
  const heightM = Math.min(BALLISTIC_TOP_CAP_M, (CURTAIN_TOP_SPEED_RATIO - 1) * 0.5 * G * t * t)
  // The last, thinnest part of the curtain thins out over the final quarter of the modelled range.
  const alpha = e.strength * smooth(0, 0.05 * e.excavationS, t) * (1 - smooth(0.75 * e.maxRangeM, e.maxRangeM, baseRadiusM))
  return { baseRadiusM, heightM, alpha, tau: curtainOpticalDepth(Rt, baseRadiusM) }
}

/**
 * Opacity of the thin condensation shell: it forms once the shock leaves the fireball, thins as it grows and is
 * gone after the Wilson-cloud lifetime (the negative phase has passed and the air has warmed again).
 */
export function condensationShellAlpha(s: ShockParams, rs: number | null, tS: number): number {
  if (rs === null || tS >= s.shellEndS) return 0
  const L = s.scaleM
  return (
    SHELL_PEAK_ALPHA *
    smooth(L, 1.6 * L, rs) *
    Math.exp(-Math.max(0, rs - 1.6 * L) / (6 * L)) *
    (1 - smooth(0.5 * SHELL_MAX_M, SHELL_MAX_M, rs)) *
    (1 - smooth(0.5 * s.shellEndS, s.shellEndS, tS))
  )
}

/** 3D radius of the shock shell around the burst point. */
export function shockShellRadiusM(s: ShockParams, tS: number, front: FrontFn): number | null {
  if (tS <= 0) return null
  const rg = front('airblast', tS)
  if (rg !== null && rg > 0) return Math.sqrt(rg * rg + s.burstAltM * s.burstAltM)
  if (s.burstAltM > 0 && s.groundStartS !== null && tS < s.groundStartS) {
    return s.burstAltM * Math.pow(tS / s.groundStartS, 0.6)
  }
  return null
}
