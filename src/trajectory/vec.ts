export type V3 = [number, number, number]
/** Row-major 3x3 matrix. */
export type Mat3 = [number, number, number, number, number, number, number, number, number]

export const add = (a: readonly number[], b: readonly number[]): V3 => [a[0]! + b[0]!, a[1]! + b[1]!, a[2]! + b[2]!]
export const sub = (a: readonly number[], b: readonly number[]): V3 => [a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!]
export const scale = (a: readonly number[], s: number): V3 => [a[0]! * s, a[1]! * s, a[2]! * s]
export const dot = (a: readonly number[], b: readonly number[]): number => a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!
export const norm = (a: readonly number[]): number => Math.hypot(a[0]!, a[1]!, a[2]!)
export const cross = (a: readonly number[], b: readonly number[]): V3 => [
  a[1]! * b[2]! - a[2]! * b[1]!,
  a[2]! * b[0]! - a[0]! * b[2]!,
  a[0]! * b[1]! - a[1]! * b[0]!,
]

export const mulMat = (m: Mat3, v: readonly number[]): V3 => [
  m[0] * v[0]! + m[1] * v[1]! + m[2] * v[2]!,
  m[3] * v[0]! + m[4] * v[1]! + m[5] * v[2]!,
  m[6] * v[0]! + m[7] * v[1]! + m[8] * v[2]!,
]

export const mulMatT = (m: Mat3, v: readonly number[]): V3 => [
  m[0] * v[0]! + m[3] * v[1]! + m[6] * v[2]!,
  m[1] * v[0]! + m[4] * v[1]! + m[7] * v[2]!,
  m[2] * v[0]! + m[5] * v[1]! + m[8] * v[2]!,
]
