/** Position (m) and velocity (m/s), concatenated. */
export type State6 = [number, number, number, number, number, number]
/** Time derivative of the state at tS (seconds since the throw). */
export type Deriv = (tS: number, y: State6) => State6

export interface StepResult {
  y: State6
  /** Derivative at the step end (first stage of the next step, FSAL). */
  k7: State6
  /** Norm of the embedded 5(4) position error estimate, metres. */
  errPosM: number
}

// Dormand-Prince 5(4) tableau (Dormand & Prince 1980).
const A2 = [1 / 5]
const A3 = [3 / 40, 9 / 40]
const A4 = [44 / 45, -56 / 15, 32 / 9]
const A5 = [19372 / 6561, -25360 / 2187, 64448 / 6561, -212 / 729]
const A6 = [9017 / 3168, -355 / 33, 46732 / 5247, 49 / 176, -5103 / 18656]
const B5 = [35 / 384, 0, 500 / 1113, 125 / 192, -2187 / 6784, 11 / 84]
const E = [71 / 57600, 0, -71 / 16695, 71 / 1920, -17253 / 339200, 22 / 525, -1 / 40]

function combine(y: State6, hS: number, ks: readonly State6[], coefs: readonly number[]): State6 {
  const out: State6 = [y[0], y[1], y[2], y[3], y[4], y[5]]
  for (let s = 0; s < coefs.length; s++) {
    const w = hS * coefs[s]!
    if (w === 0) continue
    const k = ks[s]!
    for (let i = 0; i < 6; i++) out[i] = out[i]! + w * k[i]!
  }
  return out
}

/** One Dormand-Prince step of size hS from (tS, y), with k1 = f(tS, y). */
export function dp45Step(f: Deriv, tS: number, y: State6, k1: State6, hS: number): StepResult {
  const k2 = f(tS + hS / 5, combine(y, hS, [k1], A2))
  const k3 = f(tS + (3 * hS) / 10, combine(y, hS, [k1, k2], A3))
  const k4 = f(tS + (4 * hS) / 5, combine(y, hS, [k1, k2, k3], A4))
  const k5 = f(tS + (8 * hS) / 9, combine(y, hS, [k1, k2, k3, k4], A5))
  const k6 = f(tS + hS, combine(y, hS, [k1, k2, k3, k4, k5], A6))
  const yNew = combine(y, hS, [k1, k2, k3, k4, k5, k6], B5)
  const k7 = f(tS + hS, yNew)
  const ks = [k1, k2, k3, k4, k5, k6, k7]
  let ex = 0
  let ey = 0
  let ez = 0
  for (let s = 0; s < 7; s++) {
    const w = hS * E[s]!
    const k = ks[s]!
    ex += w * k[0]
    ey += w * k[1]
    ez += w * k[2]
  }
  return { y: yNew, k7, errPosM: Math.hypot(ex, ey, ez) }
}
