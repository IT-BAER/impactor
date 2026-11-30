// Light and heat that an impact puts on the terrain: pure timing and radiometry, no three.js.
// Powers, radii and volumes come from the ImpactResult; VISUAL_ constants cover what the physics core has no value for.
import type { EntrySample, ImpactResult } from '../contracts'
import { blackbodyLuminanceRel, blackbodyRadiance, blackbodyRgb, SUN_TEMPERATURE_K } from './blackbody'
import { EARTH_RADIUS_M, flashCurve, G, headGlowUncappedRadiusM, headPowerW, headTemperatureK, LUMINOUS_EFFICIENCY, plumeState, plumeVeilShare, sampleProfile, UNITS_PER_W_M2, visualFireball, type Schedule } from './schedule'

const STEFAN_BOLTZMANN = 5.670374e-8

/** Mass fires peak 2 to 3 h after ignition and burn for 6 to 12 h (Hiroshima, US Strategic Bombing Survey 1946). */
export const VISUAL_FIRE_PEAK_S = 2.5 * 3600
export const VISUAL_FIRE_BURN_S = 3 * 3600
/** Sooty wood flames radiate like a blackbody near 1500 K once they are metres thick. */
const VISUAL_FLAME_K = 1500
/** Smoke over a mass fire at full strength: vertical optical depth of several near large fires (visual estimate). */
const VISUAL_SMOKE_TAU = 3
/** Smoke left over the burned area once the fires are out, as a share of the full smoke, fading over a day. */
const VISUAL_SMOKE_LINGER = 0.25
const VISUAL_SMOKE_CLEAR_S = 86_400
/** Share of the final darkening that the thermal pulse itself leaves (charred surfaces), before the fires burn the fuel. */
const VISUAL_FLASH_CHAR = 0.4
/** Impact melt starts superheated, above 2370 C in places (Timms et al. 2017, Earth Planet. Sci. Lett. 477, 52). */
const VISUAL_MELT_START_K = 2300
/** Crust plate on a lava lake, and the melt in the cracks between the plates (basalt liquidus near 1500 K). */
const VISUAL_MELT_CRUST_K = 900
const VISUAL_MELT_CRACK_K = 1500
/** The surface falls towards the crust temperature as 1 / sqrt(1 + t / tau), the form of a growing conductive crust. */
const VISUAL_MELT_COOL_S = 120
/** The lake stays below the rim: at most this share of the crater radius. */
const MELT_MAX_RADIUS_FRAC = 0.9

export interface GroundModel {
  schedule: Schedule
  profile: readonly EntrySample[]
  /** Fireball of the physics result: peak radiant power, pulse times and the temperature that power implies. */
  fireball: { peakW: number; tMaxS: number; decayS: number; temperatureK: number } | null
  /** Light of the energy an airburst or burn-up releases at its end point: radiant intensity integral (J/sr) and source. */
  burst: { jSr: number; temperatureK: number; radiusM: number } | null
  fire: { innerRadiusM: number; radiusM: number; igniteEndS: number } | null
  melt: { radiusM: number; startS: number } | null
  /** Rock-vapour atmosphere of a giant impact: radiating temperature and how long its energy lasts. */
  vapor: { temperatureK: number; glowS: number } | null
}

export interface GroundLight {
  /** Position in the ENU frame of the target (m). */
  x: number
  y: number
  z: number
  /** Source radius: the irradiance on a surface facing the light is intensity / (d^2 + radius^2). */
  radiusM: number
  /** Irradiance times distance squared in globe radiance units, linear RGB. */
  rgb: [number, number, number]
}

export interface FireState {
  innerRadiusM: number
  radiusM: number
  /** Flame strength 0..1. */
  strength: number
  /** Burned share of the fuel 0..1. */
  charred: number
  /** Vertical optical depth of the smoke over the burning ring. */
  smokeTau: number
}

export interface VaporState {
  /** Great-circle distance of the front of the rock-vapour layer from ground zero (m); 0 = none. */
  frontM: number
  /** Effective temperature of its top (K); 0 = none. */
  temperatureK: number
  /** Opacity 0..1; by Kirchhoff's law equal to its emissivity, so it clears as it stops glowing. */
  opacity: number
  /** Emitted radiance of its top, linear RGB in globe radiance units. */
  radiance: [number, number, number]
}

export interface VeilState {
  /** Great-circle radius of the curved dust veil from ground zero (m); 0 = none. */
  radiusM: number
  /** Vertical optical depth. */
  tau: number
  /** Emitted radiance while the dust is hot, linear RGB in globe radiance units. */
  radiance: [number, number, number]
}

export interface MeltState {
  radiusM: number
  /** Emitted radiance of the crust plates and of the cracks between them, linear RGB in globe radiance units. */
  plate: [number, number, number]
  crack: [number, number, number]
}

/** Radiance of ground that burns, linear RGB in globe radiance units. */
export const FLAME_RADIANCE: readonly [number, number, number] = blackbodyRadiance(VISUAL_FLAME_K)

function smooth(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

export function groundModel(result: ImpactResult, schedule: Schedule): GroundModel {
  const profile = result.entry.profile
  const last = profile[profile.length - 1]
  const fb = result.regime === 'ground' ? result.fireball : null
  const crater = result.crater

  let fireball: GroundModel['fireball'] = null
  if (fb && fb.irradiationDurationS.value > 0) {
    const tMaxS = Math.max(1e-3, fb.maxRadiationTimeS.value)
    // The integral of fireballPulse is 2/3 tMax for the rise plus the decay time: together the irradiation time.
    const decayS = Math.max(tMaxS, fb.irradiationDurationS.value - (2 / 3) * tMaxS)
    const peakW = fb.radiatedEnergyJ.value / ((2 / 3) * tMaxS + decayS)
    const R = fb.radiusM.value
    // A giant impact's rock-vapour layer takes over at the handover; the rest of the energy radiates from it.
    const shownS = visualFireball(result)!.irradiationDurationS.value
    fireball = {
      peakW,
      tMaxS,
      decayS: Math.max(tMaxS, Math.min(decayS, shownS - (2 / 3) * tMaxS)),
      // A hemisphere of the fireball radius that radiates the peak power (Collins et al. 2005, Eq. 35).
      temperatureK: Math.pow(peakW / (2 * Math.PI * R * R * STEFAN_BOLTZMANN), 0.25),
    }
  }

  let burst: GroundModel['burst'] = null
  if (last && (result.regime === 'airburst' || result.regime === 'burnup')) {
    // Kinetic energy left at the end point, radiated with the bolide luminous efficiency.
    const leftJ = 0.5 * result.massKg.value * last.velocityMS * last.velocityMS
    burst = { jSr: (LUMINOUS_EFFICIENCY * leftJ) / (4 * Math.PI), temperatureK: headTemperatureK(last.velocityMS), radiusM: headGlowUncappedRadiusM(last) }
  }

  let fire: GroundModel['fire'] = null
  if (fb?.ignitionRadiusM && fireball) {
    fire = {
      // No fuel is left under the continuous ejecta blanket, one crater radius beyond the rim (Melosh 1989, ch. 6).
      innerRadiusM: crater && !crater.onSeafloor ? crater.finalDiameterM.value : 0,
      radiusM: fb.ignitionRadiusM.value,
      igniteEndS: fireball.tMaxS + fireball.decayS,
    }
  }

  let melt: GroundModel['melt'] = null
  if (crater && !crater.onSeafloor && crater.meltSheetThicknessM && crater.meltVolumeM3.value > 0) {
    // The drawn bowl is a paraboloid from -depth at the centre to +rim at radius R: a level lake of radius a is
    // (depth + rim) (a / R)^2 deep at the centre and holds pi a^2 h / 2.
    const R = crater.finalDiameterM.value / 2
    const frac = Math.pow((2 * crater.meltVolumeM3.value) / (Math.PI * R * R * (crater.finalDepthM.value + crater.rimHeightM.value)), 0.25)
    melt = { radiusM: R * Math.min(MELT_MAX_RADIUS_FRAC, frac), startS: crater.formationTimeS.value }
  }

  const v = result.vapor
  const vapor = v ? { temperatureK: v.temperatureK.value, glowS: v.glowS.value } : null

  return { schedule, profile, fireball, burst, fire, melt, vapor }
}

/** Time shape of the fireball power: square-root rise to 1 at the thermal maximum, then exponential decay. */
export function fireballPulse(fb: { tMaxS: number; decayS: number }, tS: number): number {
  if (tS <= 0) return 0
  return tS < fb.tMaxS ? Math.sqrt(tS / fb.tMaxS) : Math.exp(-(tS - fb.tMaxS) / fb.decayS)
}

/** Luminous efficacy of a blackbody relative to sunlight: luminance ratio over radiant exitance ratio. */
function efficacyRel(tempK: number): number {
  return blackbodyLuminanceRel(tempK) * Math.pow(SUN_TEMPERATURE_K / tempK, 4)
}

const smp: EntrySample = { tS: 0, altitudeM: 0, velocityMS: 0, diameterM: 0, energyLossJPerM: 0 }
const pt: [number, number, number] = [0, 0, 0]
const chroma: [number, number, number] = [0, 0, 0]

/** Adds light of the given colour temperature and luminance-weighted strength (irradiance x d^2). */
function addLight(rgb: [number, number, number], tempK: number, strength: number): void {
  if (!(strength > 0)) return
  blackbodyRgb(tempK, chroma)
  const k = strength / (0.2126 * chroma[0] + 0.7152 * chroma[1] + 0.0722 * chroma[2])
  rgb[0] += chroma[0] * k
  rgb[1] += chroma[1] * k
  rgb[2] += chroma[2] * k
}

/**
 * The one light an impact puts on the ground. During entry it is the head, a tenth of the energy loss rate
 * radiated into the full sphere. After a ground impact it is the fireball of the physics result, radiating
 * into the upper half space until soot veils it; after an airburst it is the energy released at the burst.
 */
export function groundLight(g: GroundModel, tS: number, out: GroundLight): GroundLight {
  const s = g.schedule
  out.x = 0
  out.y = 0
  out.z = 0
  out.radiusM = 1
  out.rgb[0] = 0
  out.rgb[1] = 0
  out.rgb[2] = 0
  if (tS < s.entryEndS) {
    if (!sampleProfile(g.profile, tS, smp)) return out
    s.path.point(s.path.lengthAtAltitude(smp.altitudeM), pt)
    out.x = pt[0]
    out.y = pt[1]
    out.z = pt[2]
    out.radiusM = headGlowUncappedRadiusM(smp)
    addLight(out.rgb, headTemperatureK(smp.velocityMS), (UNITS_PER_W_M2 * LUMINOUS_EFFICIENCY * headPowerW(smp)) / (4 * Math.PI))
    return out
  }
  const p = s.plume
  let hot = 1
  out.z = s.flash.point[2]
  out.radiusM = Math.max(1, g.burst?.radiusM ?? s.flash.scaleM)
  if (p) {
    const st = plumeState(p, tS)
    // A fireball on the ground is a hemisphere; its light comes from about half its height.
    out.z = st.centerZ + (p.ground ? 0.5 * st.radiusV : 0)
    out.radiusM = st.radiusH
    hot = st.hotness
  }
  const fb = g.fireball
  if (fb) addLight(out.rgb, fb.temperatureK, (UNITS_PER_W_M2 * efficacyRel(fb.temperatureK) * fb.peakW * fireballPulse(fb, tS) * hot) / (2 * Math.PI))
  const b = g.burst
  if (b) {
    const f = s.flash
    addLight(out.rgb, b.temperatureK, (UNITS_PER_W_M2 * b.jSr * flashCurve(s, tS)) / (f.w1 * f.tau1S + (1 - f.w1) * f.tau2S))
  }
  return out
}

/** Fires lit by the thermal pulse: they grow into a mass fire within hours and burn out; the ground stays charred. */
export function fireState(g: GroundModel, tS: number, out: FireState): FireState {
  const f = g.fire
  out.innerRadiusM = f?.innerRadiusM ?? 0
  out.radiusM = f?.radiusM ?? 0
  out.strength = 0
  out.charred = 0
  out.smokeTau = 0
  if (!f || tS <= 0) return out
  const ignited = smooth(0, f.igniteEndS, tS)
  out.strength = ignited * (0.5 + 0.5 * smooth(0, VISUAL_FIRE_PEAK_S, tS)) * Math.exp(-Math.max(0, tS - VISUAL_FIRE_PEAK_S) / VISUAL_FIRE_BURN_S)
  out.charred = ignited * (VISUAL_FLASH_CHAR + (1 - VISUAL_FLASH_CHAR) * (1 - Math.exp(-tS / VISUAL_FIRE_BURN_S)))
  out.smokeTau = VISUAL_SMOKE_TAU * (out.strength + VISUAL_SMOKE_LINGER * out.charred * Math.exp(-tS / VISUAL_SMOKE_CLEAR_S))
  return out
}

/** The part of a ground plume's spreading haze that the flat frame can no longer hold, laid on the curved Earth. */
export function veilState(g: GroundModel, tS: number, out: VeilState): VeilState {
  out.radiusM = 0
  out.tau = 0
  out.radiance.fill(0)
  const p = g.schedule.plume
  if (!p || !p.ground || tS <= 0) return out
  const st = plumeState(p, tS)
  const w = plumeVeilShare(p, st, tS)
  if (!(w > 0)) return out
  out.radiusM = st.radiusH
  // Vertical path through the middle of the flat ball: twice its half height, once for a ground-centred dome.
  out.tau = (p.ballistic ? 1 : 2) * st.sigma * st.radiusV * w
  // The veil's share of the fireball power, spread over its area into the upper half space: mean radiance M / pi.
  const fb = g.fireball
  if (fb) {
    const exitance = (w * fb.peakW * fireballPulse(fb, tS) * st.hotness) / (Math.PI * st.radiusH * st.radiusH)
    addLight(out.radiance, fb.temperatureK, (UNITS_PER_W_M2 * efficacyRel(fb.temperatureK) * exitance) / Math.PI)
  }
  return out
}

/** Share of the glow time over which the spent vapour layer fades from view once its energy is radiated. */
const VAPOR_FADE_SHARE = 0.25

/**
 * Rock-vapour layer of a giant impact: its front advances with the earliest ejecta, on near-grazing orbits at
 * sqrt(g R), to the antipode; it radiates as an opaque blackbody until its energy is spent, then fades.
 */
export function vaporState(g: GroundModel, tS: number, out: VaporState): VaporState {
  out.frontM = 0
  out.temperatureK = 0
  out.opacity = 0
  out.radiance.fill(0)
  const v = g.vapor
  if (!v || tS <= 0) return out
  out.frontM = Math.min(Math.PI * EARTH_RADIUS_M, tS * Math.sqrt(G * EARTH_RADIUS_M))
  out.temperatureK = v.temperatureK
  out.opacity = vaporEmissivity(v.glowS, tS)
  blackbodyRadiance(v.temperatureK, out.opacity, out.radiance)
  return out
}

/** Emissivity of the rock-vapour layer and what it holds: opaque while its energy lasts, then fading. */
export function vaporEmissivity(glowS: number, tS: number): number {
  if (tS <= 0) return 0
  return tS <= glowS ? 1 : Math.exp(-(tS - glowS) / (VAPOR_FADE_SHARE * glowS))
}

/** Melt lake on the floor of a complex crater: white hot when the crater has formed, then crust plates with glowing cracks. */
export function meltState(g: GroundModel, tS: number, out: MeltState): MeltState {
  const m = g.melt
  out.radiusM = 0
  out.plate.fill(0)
  out.crack.fill(0)
  if (!m || tS < m.startS) return out
  out.radiusM = m.radiusM
  const plateK = VISUAL_MELT_CRUST_K + (VISUAL_MELT_START_K - VISUAL_MELT_CRUST_K) / Math.sqrt(1 + (tS - m.startS) / VISUAL_MELT_COOL_S)
  blackbodyRadiance(plateK, 1, out.plate)
  blackbodyRadiance(Math.max(plateK, VISUAL_MELT_CRACK_K), 1, out.crack)
  return out
}
