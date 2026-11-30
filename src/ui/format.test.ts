import { describe, expect, it } from 'vitest'
import type { Quantity } from '../contracts'
import { formatQuantity, formatSimTime, formatSource, sig3 } from './format'

const src = { id: 'collins2005', eq: '(21)' }
const q = (value: number, unit: Quantity['unit']): Quantity => ({ value, unit, source: src })

describe('sig3', () => {
  it('uses 3 significant digits', () => {
    expect(sig3(0)).toBe('0')
    expect(sig3(1234)).toBe('1230')
    expect(sig3(12.3456)).toBe('12.3')
    expect(sig3(0.012345)).toBe('0.0123')
    expect(sig3(999.6)).toBe('1000')
    expect(sig3(-45.678)).toBe('-45.7')
  })
  it('goes scientific for extremes', () => {
    expect(sig3(1.2345e9)).toBe('1.23e9')
    expect(sig3(4.5e-7)).toBe('4.50e-7')
    expect(sig3(Infinity)).toBe('Infinity')
  })
})

describe('formatQuantity', () => {
  it('distances switch between m, km, ft, mi', () => {
    expect(formatQuantity(q(850, 'm'), 'metric')).toBe('850 m')
    expect(formatQuantity(q(12345, 'm'), 'metric')).toBe('12.3 km')
    expect(formatQuantity(q(100, 'm'), 'imperial')).toBe('328 ft')
    expect(formatQuantity(q(16093.44, 'm'), 'imperial')).toBe('10.0 mi')
  })
  it('energy shows J and Mt TNT, kt below 1 Mt', () => {
    expect(formatQuantity(q(4.184e15, 'J'), 'metric')).toBe('4.18e15 J (1.00 Mt TNT)')
    expect(formatQuantity(q(4.184e12, 'J'), 'metric')).toBe('4.18e12 J (1.00 kt TNT)')
    expect(formatQuantity(q(4.184e18, 'J'), 'imperial')).toBe('4.18e18 J (1000 Mt TNT)')
    expect(formatQuantity(q(2.5, 'Mt'), 'metric')).toBe('2.50 Mt')
    expect(formatQuantity(q(0.015, 'Mt'), 'metric')).toBe('15.0 kt')
  })
  it('durations use s, min, h', () => {
    expect(formatQuantity(q(4.567, 's'), 'metric')).toBe('4.57 s')
    expect(formatQuantity(q(150, 's'), 'metric')).toBe('2.50 min')
    expect(formatQuantity(q(7200, 's'), 'metric')).toBe('2.00 h')
    expect(formatQuantity(q(3 * 86400, 's'), 'metric')).toBe('3.00 d')
    expect(formatQuantity(q(2 * 31_557_600, 's'), 'metric')).toBe('2.00 yr')
  })
  it('temperatures in kelvin', () => {
    expect(formatQuantity(q(2300, 'K'), 'metric')).toBe('2300 K')
  })
  it('pressure kPa or psi', () => {
    expect(formatQuantity(q(50000, 'Pa'), 'metric')).toBe('50.0 kPa')
    expect(formatQuantity(q(6894.757, 'Pa'), 'imperial')).toBe('1.00 psi')
  })
  it('thermal exposure kJ/m^2 or MJ/m^2', () => {
    expect(formatQuantity(q(250000, 'J/m^2'), 'metric')).toBe('250 kJ/m²')
    expect(formatQuantity(q(2.5e6, 'J/m^2'), 'metric')).toBe('2.50 MJ/m²')
    expect(formatQuantity(q(2.5e6, 'J/m^2'), 'imperial')).toBe('2.50 MJ/m²')
  })
  it('dimensionless, degrees, extremes', () => {
    expect(formatQuantity(q(6.4321, ''), 'metric')).toBe('6.43')
    expect(formatQuantity(q(45, 'deg'), 'metric')).toBe('45.0°')
    expect(formatQuantity(q(3.2e22, 'kg'), 'metric')).toBe('3.20e22 kg')
    expect(formatQuantity(q(1e-9, 'm'), 'metric')).toBe('1.00e-9 m')
  })
})

describe('formatSource', () => {
  it('joins id, equation and note', () => {
    expect(formatSource({ id: 'collins2005' })).toBe('collins2005')
    expect(formatSource(src)).toBe('collins2005 (21)')
    expect(formatSource({ ...src, note: 'fit' })).toBe('collins2005 (21): fit')
  })
})

describe('formatSimTime', () => {
  it('labels before and after impact', () => {
    expect(formatSimTime(-12.34)).toBe('T-12.3 s')
    expect(formatSimTime(0)).toBe('T+0.0 s')
    expect(formatSimTime(45.6)).toBe('T+45.6 s')
    expect(formatSimTime(250)).toBe('T+4 min 10 s')
    expect(formatSimTime(3900)).toBe('T+1 h 5 min')
  })
})
