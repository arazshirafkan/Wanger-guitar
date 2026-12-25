import type { OpName } from './ops'
import { ops } from './ops'

export interface JobRequest {
  op: OpName
  args: unknown
}
export type JobMessage =
  { type: 'progress'; value: number } | { type: 'done'; result: unknown } | { type: 'error'; message: string }

self.onmessage = async (e: MessageEvent<JobRequest>) => {
  const post = (m: JobMessage) => self.postMessage(m)
  try {
    const fn = ops[e.data.op] as (a: unknown, p: (v: number) => void) => Promise<unknown>
    post({ type: 'done', result: await fn(e.data.args, (value) => post({ type: 'progress', value })) })
  } catch (err) {
    post({ type: 'error', message: err instanceof Error ? err.message : String(err) })
  }
}
