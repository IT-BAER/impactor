import { runFlood, type FloodRunInput, type FloodRunReport } from './job'
import type { FloodResult } from '../../contracts/ocean'

export type FloodWorkerReply =
  | { type: 'progress'; id: string; fraction: number }
  | { type: 'done'; result: FloodResult; report?: FloodRunReport }
  | { type: 'error'; id: string; message: string }

interface WorkerScope {
  onmessage: ((e: MessageEvent<FloodRunInput>) => void) | null
  postMessage(message: FloodWorkerReply, transfer?: Transferable[]): void
}
const scope = self as unknown as WorkerScope

scope.onmessage = (e) => {
  const input = e.data
  try {
    let last = -1
    let report: FloodRunReport | undefined
    const result = runFlood(input, (fraction) => {
      const pct = Math.floor(fraction * 100)
      if (pct === last) return
      last = pct
      scope.postMessage({ type: 'progress', id: input.id, fraction })
    }, (r) => (report = r))
    scope.postMessage({ type: 'done', result, ...(report ? { report } : {}) }, [result.depth.data.buffer])
  } catch (err) {
    scope.postMessage({ type: 'error', id: input.id, message: (err as Error).message })
  }
}
