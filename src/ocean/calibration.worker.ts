import type { TsunamiSource } from '../contracts/impact'
import { calibrationTable, cellScale, type CalibrationTable } from './calibration'
import type { GridShape } from './dispersion'

export interface CalibrationRequest {
  source: TsunamiSource
  grid: GridShape
}

export type CalibrationReply = { type: 'done'; table: CalibrationTable; scale: Float32Array; ms: number } | { type: 'error'; message: string }

interface WorkerScope {
  onmessage: ((e: MessageEvent<CalibrationRequest>) => void) | null
  postMessage(message: CalibrationReply, transfer?: Transferable[]): void
}
const scope = self as unknown as WorkerScope

scope.onmessage = (e) => {
  try {
    const t0 = performance.now()
    const { source, grid } = e.data
    const table = calibrationTable(source, grid)
    const scale = cellScale(table, source, grid)
    scope.postMessage({ type: 'done', table, scale, ms: performance.now() - t0 }, [scale.buffer])
  } catch (err) {
    scope.postMessage({ type: 'error', message: (err as Error).message })
  }
}
