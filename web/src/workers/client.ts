import type { JobMessage } from './dsp.worker'
import type { OpName, Ops } from './ops'

export interface JobOptions {
  onProgress?: (p: number) => void
  signal?: AbortSignal
}

export type JobResult<K extends OpName> = Awaited<ReturnType<Ops[K]>>

const MAX_PARALLEL = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 4) - 2))
let running = 0
const waiting: (() => void)[] = []

/** Run a DSP operation off the main thread. Each job owns its worker, so cancelling really stops the work. */
export async function runJob<K extends OpName>(
  op: K,
  args: Parameters<Ops[K]>[0],
  o: JobOptions = {},
): Promise<JobResult<K>> {
  if (running >= MAX_PARALLEL) await new Promise<void>((r) => waiting.push(r))
  running++
  try {
    o.signal?.throwIfAborted()
    return await new Promise<JobResult<K>>((resolve, reject) => {
      const w = new Worker(new URL('./dsp.worker.ts', import.meta.url), { type: 'module' })
      const end = (fn: () => void) => {
        w.terminate()
        o.signal?.removeEventListener('abort', abort)
        fn()
      }
      const abort = () => end(() => reject(new DOMException('Cancelled', 'AbortError')))
      o.signal?.addEventListener('abort', abort)
      w.onmessage = (e: MessageEvent<JobMessage>) => {
        const m = e.data
        if (m.type === 'progress') o.onProgress?.(m.value)
        else if (m.type === 'done') end(() => resolve(m.result as JobResult<K>))
        else end(() => reject(new Error(m.message)))
      }
      w.onerror = (e) => end(() => reject(new Error(e.message || 'Worker failed')))
      w.postMessage({ op, args })
    })
  } finally {
    running--
    waiting.shift()?.()
  }
}

export const isAbort = (e: unknown): boolean => e instanceof DOMException && e.name === 'AbortError'
