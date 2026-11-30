import { describe, expect, it } from 'vitest'
import type { ImpactResult } from '../contracts'
import { effectsFixtures, fixtureFrontRadiusM } from './fixtures'
import { fireballPulse, fireState, groundLight, groundModel, meltState, vaporState, veilState, type FireState, type GroundLight, type MeltState, type VaporState, type VeilState } from './ground'
import { blackbodyRadiance } from './blackbody'
import { buildSchedule, EARTH_RADIUS_M, FLAT_HAZE_LIMIT_M, G, headPowerW, LUMINOUS_EFFICIENCY, plumeState, plumeVeilShare, UNITS_PER_W_M2, veilShare } from './schedule'

function fixture(id: string): ImpactResult {
  const f = effectsFixtures().find((x) => x.id === id)
  if (!f) throw new Error(`missing fixture ${id}`)
  return f.result
}

function model(result: ImpactResult) {
  return groundModel(result, buildSchedule(result, fixtureFrontRadiusM(result)))
}

const light = (): GroundLight => ({ x: 0, y: 0, z: 0, radiusM: 0, rgb: [0, 0, 0] })
const fire = (): FireState => ({ innerRadiusM: 0, radiusM: 0, strength: 0, charred: 0, smokeTau: 0 })
const veil = (): VeilState => ({ radiusM: 0, tau: 0, radiance: [0, 0, 0] })
const melt = (): MeltState => ({ radiusM: 0, plate: [0, 0, 0], crack: [0, 0, 0] })
const lum = (c: readonly number[]) => 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!

describe('fireball light', () => {
  for (const id of ['iron50m', 'stony1kmLand', 'chicxulub10km']) {
    it(`${id}: the pulse carries the radiated energy of the physics result`, () => {
      const r = fixture(id)
      const fb = model(r).fireball!
      let sum = 0
      let t0 = 0
      // Trapezoid over a log-spaced grid from 1 ms to 40 decay times.
      const n = 4000
      const end = fb.tMaxS + 40 * fb.decayS
      for (let i = 0; i <= n; i++) {
        const t1 = i === 0 ? 0 : 1e-3 * Math.pow(end / 1e-3, i / n)
        sum += 0.5 * (fireballPulse(fb, t0) + fireballPulse(fb, t1)) * (t1 - t0)
        t0 = t1
      }
      expect((sum * fb.peakW) / r.fireball!.radiatedEnergyJ.value).toBeCloseTo(1, 3)
      expect(fireballPulse(fb, -1)).toBe(0)
      expect(fireballPulse(fb, fb.tMaxS)).toBeCloseTo(1, 12)
    })
  }

  it('radiates at the 3000 K of the fireball model: warm light, redder than daylight', () => {
    const r = fixture('stony1kmLand')
    const g = model(r)
    expect(g.fireball!.temperatureK).toBeCloseTo(3000, 0)
    const l = groundLight(g, g.fireball!.tMaxS, light())
    expect(l.rgb[0]).toBeGreaterThan(l.rgb[1])
    expect(l.rgb[1]).toBeGreaterThan(l.rgb[2])
    // At ground zero the light of the fireball is hundreds of times sunlight (1.75 units).
    const e0 = lum(l.rgb) / (l.z * l.z + l.radiusM * l.radiusM)
    expect(e0 / 1.75).toBeGreaterThan(100)
    expect(e0 / 1.75).toBeLessThan(3000)
  })

  it('fades with the soot that veils the fireball and is gone when the glow ends', () => {
    const r = fixture('stony1kmLand')
    const g = model(r)
    const p = g.schedule.plume!
    let prev = Infinity
    for (let t = g.fireball!.tMaxS; t < p.glowEndS; t *= 1.3) {
      const x = lum(groundLight(g, t, light()).rgb)
      expect(x).toBeLessThanOrEqual(prev)
      prev = x
    }
    expect(lum(groundLight(g, p.glowEndS * 1.01, light()).rgb)).toBeLessThan(1e-3 * lum(groundLight(g, g.fireball!.tMaxS, light()).rgb))
  })
})

describe('head light', () => {
  it('before impact the light sits at the head and carries a tenth of its power', () => {
    const r = fixture('stony1kmLand')
    const g = model(r)
    const profile = r.entry.profile
    const s = profile[Math.floor(profile.length * 0.9)]!
    const l = groundLight(g, s.tS, light())
    // The path is a straight line in the flat ENU frame; the profile altitude is spherical.
    expect(Math.abs(l.z - s.altitudeM)).toBeLessThan(0.002 * s.altitudeM)
    expect(Math.hypot(l.x, l.y)).toBeGreaterThan(0)
    expect(lum(l.rgb) / ((UNITS_PER_W_M2 * LUMINOUS_EFFICIENCY * headPowerW(s)) / (4 * Math.PI))).toBeCloseTo(1, 9)
    expect(lum(groundLight(g, profile[0]!.tS - 1, light()).rgb)).toBe(0)
  })

  it('after a ground impact the light starts from zero: nothing beyond the radiated energy of the physics result', () => {
    for (const id of ['iron50m', 'stony1kmLand']) {
      const g = model(fixture(id))
      expect(g.burst).toBeNull()
      const peak = lum(groundLight(g, g.fireball!.tMaxS, light()).rgb)
      expect(lum(groundLight(g, 1e-9 * g.fireball!.tMaxS, light()).rgb)).toBeLessThan(1e-3 * peak)
    }
  })

  it('an airburst radiates a tenth of the kinetic energy left at the burst', () => {
    const r = fixture('airburst20m')
    const g = model(r)
    const v = r.entry.profile.at(-1)!.velocityMS
    let sum = 0
    let t0 = 0
    const n = 4000
    for (let i = 0; i <= n; i++) {
      const t1 = i === 0 ? 0 : 1e-4 * Math.pow(1e7, i / n)
      sum += 0.5 * (lum(groundLight(g, t0, light()).rgb) + lum(groundLight(g, t1, light()).rgb)) * (t1 - t0)
      t0 = t1
    }
    expect(sum / ((UNITS_PER_W_M2 * LUMINOUS_EFFICIENCY * 0.5 * r.massKg.value * v * v) / (4 * Math.PI))).toBeCloseTo(1, 2)
  })

  it('an airburst lights the ground from its burst altitude and then goes dark', () => {
    const r = fixture('airburst20m')
    const g = model(r)
    expect(g.fireball).toBeNull()
    const l = groundLight(g, 0.01, light())
    expect(l.z).toBeGreaterThan(20_000)
    expect(lum(groundLight(g, 600, light()).rgb)).toBeLessThan(1e-6 * lum(l.rgb))
  })
})

describe('ground fires', () => {
  it('burn between the ejecta blanket and the ignition radius of the physics result', () => {
    const r = fixture('stony1kmLand')
    const f = fireState(model(r), 600, fire())
    expect(f.radiusM).toBe(r.fireball!.ignitionRadiusM!.value)
    expect(f.innerRadiusM).toBe(r.crater!.finalDiameterM.value)
  })

  it('start with the thermal pulse, peak within hours and burn out; the ground stays charred', () => {
    const g = model(fixture('stony1kmLand'))
    expect(fireState(g, -1, fire()).strength).toBe(0)
    expect(fireState(g, 0, fire()).strength).toBe(0)
    const early = fireState(g, 1000, fire())
    expect(early.strength).toBeGreaterThan(0.3)
    const peak = fireState(g, 2.5 * 3600, fire())
    expect(peak.strength).toBeGreaterThan(early.strength)
    expect(peak.strength).toBeLessThanOrEqual(1)
    const late = fireState(g, 24 * 3600, fire())
    expect(late.strength).toBeLessThan(0.02)
    let prev = 0
    for (let t = 0.1; t < 2e5; t *= 1.4) {
      const c = fireState(g, t, fire()).charred
      expect(c).toBeGreaterThanOrEqual(prev)
      expect(c).toBeLessThanOrEqual(1)
      prev = c
    }
    expect(late.charred).toBeGreaterThan(0.95)
  })

  it('none without a physics fireball or an ignition radius', () => {
    expect(fireState(model(fixture('airburst20m')), 600, fire()).strength).toBe(0)
    const r = structuredClone(fixture('stony1kmLand'))
    r.fireball!.ignitionRadiusM = null
    const f = fireState(model(r), 600, fire())
    expect(f.strength).toBe(0)
    expect(f.radiusM).toBe(0)
  })
})

describe('fire smoke', () => {
  it('thickens with the flames, lingers over the burned ground and clears within days', () => {
    const g = model(fixture('stony1kmLand'))
    expect(fireState(g, 0, fire()).smokeTau).toBe(0)
    const early = fireState(g, 1000, fire()).smokeTau
    const peak = fireState(g, 2.5 * 3600, fire()).smokeTau
    const out = fireState(g, 24 * 3600, fire()).smokeTau
    const week = fireState(g, 7 * 86400, fire()).smokeTau
    expect(early).toBeGreaterThan(0.5)
    expect(peak).toBeGreaterThan(early)
    expect(out).toBeLessThan(0.3 * peak)
    expect(out).toBeGreaterThan(0)
    expect(week).toBeLessThan(0.01)
  })

  it('none without fires', () => {
    expect(fireState(model(fixture('airburst20m')), 3600, fire()).smokeTau).toBe(0)
  })
})

describe('dust veil', () => {
  it('none while the haze fits the flat frame', () => {
    for (const id of ['iron50m', 'airburst20m']) {
      const g = model(fixture(id))
      for (const t of [10, 600, 7200]) expect(veilState(g, t, veil()).tau).toBe(0)
    }
  })

  it('carries the optical depth the flat plume gives up once its haze outgrows the flat frame', () => {
    const g = model(fixture('chicxulub10km'))
    const p = g.schedule.plume!
    let seen = false
    for (const t of [60, 300, 600, 1800, 3600, 7200, 21600]) {
      const st = plumeState(p, t)
      const w = plumeVeilShare(p, st, t)
      const v = veilState(g, t, veil())
      expect(v.tau).toBeCloseTo((p.ballistic ? 1 : 2) * st.sigma * st.radiusV * w, 9)
      if (st.radiusH < FLAT_HAZE_LIMIT_M) expect(v.tau).toBe(0)
      else if (w > 0) {
        seen = true
        expect(v.radiusM).toBe(st.radiusH)
      }
    }
    expect(seen).toBe(true)
  })

  it('glows while the plume is hot and is dark once it has cooled', () => {
    const g = model(fixture('chicxulub10km'))
    const p = g.schedule.plume!
    const hot = veilState(g, 0.5 * p.glowEndS, veil())
    const cold = veilState(g, 2 * p.glowEndS, veil())
    expect(lum(hot.radiance)).toBeGreaterThan(0)
    expect(lum(cold.radiance)).toBe(0)
    expect(cold.tau).toBeGreaterThan(0)
  })
})

describe('veil of a blown-out plume', () => {
  it('takes the dome over only as it falls back, with its ground-to-top column', () => {
    const g = model(fixture('chicxulub10km'))
    const p = g.schedule.plume!
    expect(p.ballistic).toBe(true)
    const rising = 0.9 * p.stabS
    expect(veilShare(plumeState(p, rising).radiusH)).toBe(1)
    expect(veilState(g, rising, veil()).tau).toBe(0)
    const t = p.stabS + p.riseS
    const st = plumeState(p, t)
    expect(veilState(g, t, veil()).tau).toBeCloseTo(st.sigma * st.radiusV, 9)
  })
})

describe('melt lake', () => {
  it('pools the melt volume in the drawn crater bowl once the crater has formed', () => {
    const r = fixture('stony1kmLand')
    const c = r.crater!
    const g = model(r)
    expect(meltState(g, c.formationTimeS.value * 0.99, melt()).radiusM).toBe(0)
    const m = meltState(g, c.formationTimeS.value + 1, melt())
    const R = c.finalDiameterM.value / 2
    expect(m.radiusM).toBeGreaterThan(0)
    expect(m.radiusM).toBeLessThan(R)
    // Paraboloid bowl: a lake of radius a is (depth + rim) (a/R)^2 deep at the centre and holds pi a^2 h / 2.
    const h = (c.finalDepthM.value + c.rimHeightM.value) * (m.radiusM / R) ** 2
    expect((Math.PI * m.radiusM ** 2 * h) / 2 / c.meltVolumeM3.value).toBeCloseTo(1, 9)
  })

  it('cools from a white-hot surface to a dark crust with glowing cracks', () => {
    const r = fixture('stony1kmLand')
    const g = model(r)
    const t0 = r.crater!.formationTimeS.value
    const fresh = meltState(g, t0 + 1, melt())
    const hour = meltState(g, t0 + 3600, melt())
    expect(lum(fresh.plate)).toBeGreaterThan(100 * lum(hour.plate))
    expect(lum(hour.crack)).toBeGreaterThan(10 * lum(hour.plate))
    expect(lum(fresh.crack)).toBeGreaterThanOrEqual(lum(fresh.plate))
    // Red hot, not white: the red channel leads.
    expect(hour.crack[0]).toBeGreaterThan(hour.crack[1])
    expect(hour.crack[1]).toBeGreaterThan(hour.crack[2])
  })

  it('none for simple craters, seafloor craters and airbursts', () => {
    for (const id of ['iron50m', 'stony1kmOcean', 'airburst20m']) {
      expect(meltState(model(fixture(id)), 5000, melt()).radiusM).toBe(0)
    }
  })
})

describe('rock-vapour layer', () => {
  const qv = (value: number, unit: 'J' | 'K' | 's' | '') => ({ value, unit, source: { id: 't' } })
  const base = fixture('chicxulub10km')
  const r: ImpactResult = {
    ...base,
    vapor: { energyJ: qv(1e27, 'J'), temperatureK: qv(2300, 'K'), glowS: qv(86400, 's'), oceanShare: qv(0.2, ''), meltShare: qv(0, '') },
  }
  const vs = (): VaporState => ({ frontM: 0, temperatureK: 0, opacity: 0, radiance: [0, 0, 0] })

  it('spreads with the earliest ejecta at sqrt(gR) and stops at the antipode', () => {
    const g = model(r)
    expect(vaporState(g, 0, vs()).frontM).toBe(0)
    expect(vaporState(g, 600, vs()).frontM).toBeCloseTo(600 * Math.sqrt(G * EARTH_RADIUS_M), 3)
    expect(vaporState(g, 1e4, vs()).frontM).toBeCloseTo(Math.PI * EARTH_RADIUS_M, 3)
  })

  it('glows as a 2300 K blackbody while its energy lasts, then fades', () => {
    const g = model(r)
    const ref = blackbodyRadiance(2300, 1, [0, 0, 0])
    const a = vaporState(g, 3600, vs())
    expect(lum(a.radiance) / lum(ref)).toBeCloseTo(1, 6)
    expect(a.temperatureK).toBe(2300)
    expect(lum(vaporState(g, 2 * 86400, vs()).radiance)).toBeLessThan(0.1 * lum(ref))
  })

  it('is opaque while it glows and clears as it fades, so no dark shell is left', () => {
    const g = model(r)
    expect(vaporState(g, 3600, vs()).opacity).toBe(1)
    expect(vaporState(g, 3 * 86400, vs()).opacity).toBeLessThan(1e-3)
    expect(vaporState(model(base), 3600, vs()).opacity).toBe(0)
  })

  it('is absent without a vapour atmosphere', () => {
    expect(vaporState(model(base), 3600, vs()).frontM).toBe(0)
  })

  it('takes over from the fireball, whose light keeps its peak power but ends at the handover', () => {
    const giant = structuredClone(r)
    const fb = giant.fireball!
    fb.radiusM.value = 6.8e6
    fb.maxRadiationTimeS.value = 340
    fb.irradiationDurationS.value = 88_000
    const plain = model({ ...giant, vapor: null }).fireball!
    const handed = model(giant).fireball!
    expect(handed.peakW).toBe(plain.peakW)
    expect(handed.temperatureK).toBe(plain.temperatureK)
    const handoverS = 6.8e6 / Math.sqrt(G * EARTH_RADIUS_M)
    expect(handed.decayS).toBeCloseTo(handoverS - (2 / 3) * 340, 6)
    expect(fireballPulse(handed, 3600)).toBeLessThan(0.01)
  })
})
