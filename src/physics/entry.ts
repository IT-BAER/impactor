// Atmospheric entry, Collins et al. (2005) §3 as implemented in the live EIEP code (collins2005-equations.md §14 items 2-5).
import type { EntrySample } from '../contracts'
import { CD_AIR, G_E, PANCAKE_FACTOR, RHO_SURFACE_AIR, SCALE_HEIGHT_M, TOP_OF_ATMOSPHERE_M } from './constants'

const H = SCALE_HEIGHT_M
const ALPHA = Math.sqrt(PANCAKE_FACTOR * PANCAKE_FACTOR - 1)

export interface EntryInputs {
  diameterM: number
  densityKgM3: number
  velocityMS: number
  sinTheta: number
  strengthPa: number
}

export interface EntryModel {
  /** I_f of Eq. 12 (live constant); >= 1 means the body reaches the ground intact. */
  breakupIndex: number
  breakupAltM: number | null
  /** z_b of Eq. 18; negative when the swarm reaches the ground before spreading to f_p L0. */
  burstAltSignedM: number | null
  /** Ground: speed at the surface. Airburst: residual speed after the burst. */
  endVelocityMS: number
  /** Swarm speed at the burst altitude (Eq. 17 with Eq. 19); null without airburst. */
  burstSwarmVelocityMS: number | null
  /** Swarm diameter at the surface (Eq. 15 at z = 0), L0 when intact. */
  dispersionM: number
  /** Dispersion length scale l (Eq. 16); null when intact. */
  dispersionLengthM: number | null
}

/** Eq. 9: yield strength from density (Pa). */
export function strengthFromDensity(densityKgM3: number): number {
  return 10 ** (2.107 + 0.0624 * Math.sqrt(densityKgM3))
}

/** Live code drag coefficient of Eq. 8: 3 rho0 C_D H / (2 rho_i L0 sin theta); the paper prints 4 in the denominator. */
function dragAv(inp: EntryInputs): number {
  return (3 * RHO_SURFACE_AIR * CD_AIR * H) / (2 * inp.densityKgM3 * inp.diameterM * inp.sinTheta)
}

function terminalVelocity(diameterM: number, densityKgM3: number): number {
  return Math.sqrt((2 * densityKgM3 * diameterM * G_E) / (3 * RHO_SURFACE_AIR * CD_AIR))
}

export function entryModel(inp: EntryInputs): EntryModel {
  const { diameterM: L0, densityKgM3: rhoI, velocityMS: v0, sinTheta, strengthPa: Y } = inp
  const av = dragAv(inp)
  // Eq. 12 with the live constant 5.437 * av (= 8.155 C_D H Y / (rho_i L0 v0^2 sin theta)).
  const If = (5.437 * av * Y) / (RHO_SURFACE_AIR * v0 * v0)
  const intact = (): EntryModel => ({
    breakupIndex: If,
    breakupAltM: null,
    burstAltSignedM: null,
    endVelocityMS: Math.max(terminalVelocity(L0, rhoI), v0 * Math.exp(-av)),
    burstSwarmVelocityMS: null,
    dispersionM: L0,
    dispersionLengthM: null,
  })
  if (If >= 1) return intact()
  // Eq. 11
  const zStar = -H * Math.log(Y / (RHO_SURFACE_AIR * v0 * v0)) - H * (1.308 - 0.314 * If - 1.303 * Math.sqrt(1 - If))
  if (!(zStar > 0)) return intact()
  const vBU = v0 * Math.exp(-av * Math.exp(-zStar / H))
  const rhoStar = RHO_SURFACE_AIR * Math.exp(-zStar / H)
  const l = L0 * sinTheta * Math.sqrt(rhoI / (CD_AIR * rhoStar)) // Eq. 16
  const zb = zStar - 2 * H * Math.log(1 + (l / (2 * H)) * ALPHA) // Eq. 18
  const vFac = 0.75 * Math.sqrt((CD_AIR * RHO_SURFACE_AIR) / rhoI) * Math.exp(-zStar / (2 * H))
  if (zb > 0) {
    // Eq. 17 with Eq. 19
    const vSwarm = vBU * Math.exp((-vFac * (ALPHA / 24)) * (24 + 8 * ALPHA ** 2 + (6 * ALPHA * l) / H + (3 * ALPHA ** 3 * l) / H))
    return {
      breakupIndex: If,
      breakupAltM: zStar,
      burstAltSignedM: zb,
      endVelocityMS: Math.max(terminalVelocity(L0 / 2, rhoI), vSwarm),
      burstSwarmVelocityMS: vSwarm,
      dispersionM: PANCAKE_FACTOR * L0,
      dispersionLengthM: l,
    }
  }
  // Eq. 17 with the errata form of Eq. 20
  const s = H / l
  const e1 = Math.exp(zStar / H)
  const bracket = 3 * (4 + 1 / s ** 2) * e1 + 6 * e1 * e1 - 16 * Math.exp((1.5 * zStar) / H) - 3 / s ** 2 - 2
  const vGround = vBU * Math.exp(-vFac * (s ** 3 / 3) * bracket)
  return {
    breakupIndex: If,
    breakupAltM: zStar,
    burstAltSignedM: zb,
    endVelocityMS: vGround,
    burstSwarmVelocityMS: null,
    dispersionM: L0 * Math.sqrt(1 + 4 * s * s * (Math.exp(zStar / (2 * H)) - 1) ** 2),
    dispersionLengthM: l,
  }
}

/** Eq. 15: swarm diameter below the breakup altitude. */
function pancakeDiameter(L0: number, l: number, zStar: number, z: number): number {
  return L0 * Math.sqrt(1 + ((2 * H) / l) ** 2 * (Math.exp((zStar - z) / (2 * H)) - 1) ** 2)
}

const STEPS_PER_SEGMENT = 2000
const OUTPUT_SAMPLES = 300

/**
 * Entry profile from 100 km down to the burst or the surface, by quadrature of d(ln v)/dz:
 * Eq. 7 above the breakup altitude (live drag factor 3/2) and the Eq. 17 integrand below it.
 * Time from dt = -dz / (v sin theta) along a straight path; tS = 0 at the end point.
 */
export function entryProfile(inp: EntryInputs, model: EntryModel, massKg: number, endAltM: number): EntrySample[] {
  const { diameterM: L0, densityKgM3: rhoI, velocityMS: v0, sinTheta } = inp
  const zStar = model.breakupAltM
  const l = model.dispersionLengthM
  const zTop = TOP_OF_ATMOSPHERE_M
  const zEnd = Math.min(Math.max(0, endAltM), zTop)
  const vTerminal = zStar === null ? terminalVelocity(L0, rhoI) : 0
  const rho = (z: number) => RHO_SURFACE_AIR * Math.exp(-z / H)
  const broken = (z: number) => zStar !== null && l !== null && z < zStar
  const diameter = (z: number) => (broken(z) ? pancakeDiameter(L0, l as number, zStar as number, z) : L0)
  // d(ln v)/dz: positive, speed grows with altitude.
  const dlnv = (z: number) =>
    broken(z)
      ? (0.75 * CD_AIR * rho(z) * diameter(z) ** 2) / (rhoI * L0 ** 3 * sinTheta)
      : (1.5 * CD_AIR * rho(z)) / (rhoI * L0 * sinTheta)

  const nodes: number[] = []
  const breaks = [zTop]
  if (zStar !== null && zStar < zTop && zStar > zEnd) breaks.push(zStar)
  breaks.push(zEnd)
  for (let k = 0; k < breaks.length - 1; k++) {
    const a = breaks[k] as number
    const b = breaks[k + 1] as number
    for (let i = k === 0 ? 0 : 1; i <= STEPS_PER_SEGMENT; i++) nodes.push(a + ((b - a) * i) / STEPS_PER_SEGMENT)
  }
  // Trapezoidal quadrature; at the breakup node the integrand is taken from each side.
  const n = nodes.length
  const lnv = new Float64Array(n)
  lnv[0] = Math.log(v0)
  for (let i = 1; i < n; i++) {
    const za = nodes[i - 1] as number
    const zb = nodes[i] as number
    const mid = 0.5 * (za + zb)
    const fa = broken(mid) === broken(za) ? dlnv(za) : dlnv(mid)
    const fb = broken(mid) === broken(zb) ? dlnv(zb) : dlnv(mid)
    lnv[i] = (lnv[i - 1] as number) - 0.5 * (fa + fb) * (za - zb)
  }
  const v = Array.from(lnv, (x) => Math.max(vTerminal, Math.exp(x)))
  const t = new Float64Array(n)
  for (let i = n - 2; i >= 0; i--) {
    const dz = (nodes[i] as number) - (nodes[i + 1] as number)
    t[i] = (t[i + 1] as number) - (0.5 * (1 / (v[i] as number) + 1 / (v[i + 1] as number)) * dz) / sinTheta
  }
  const samples: EntrySample[] = []
  const pick = new Set<number>()
  for (let j = 0; j < OUTPUT_SAMPLES; j++) pick.add(Math.round((j * (n - 1)) / (OUTPUT_SAMPLES - 1)))
  if (breaks.length === 3) pick.add(STEPS_PER_SEGMENT)
  for (const i of [...pick].sort((a, b) => a - b)) {
    const z = nodes[i] as number
    const vi = v[i] as number
    samples.push({
      tS: t[i] as number,
      altitudeM: z,
      velocityMS: vi,
      diameterM: diameter(z),
      energyLossJPerM: massKg * vi * vi * dlnv(z) * sinTheta,
    })
  }
  return samples
}
