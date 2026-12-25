import { instrumentNote, pluck } from '@/dsp/synth'
import { rng } from '@/dsp/util'

export const SR = 48000

export function sine(hz: number, sec: number, sr = SR, amp = 0.5): Float32Array {
  return Float32Array.from(
    { length: Math.round(sec * sr) },
    (_, i) => amp * Math.sin((2 * Math.PI * hz * i) / sr),
  )
}

export function noise(sec: number, amp: number, sr = SR, seed = 1): Float32Array {
  const r = rng(seed)
  return Float32Array.from({ length: Math.round(sec * sr) }, () => amp * (r() * 2 - 1))
}

export function mix(...xs: Float32Array[]): Float32Array {
  const o = new Float32Array(Math.max(...xs.map((x) => x.length)))
  for (const x of xs) for (let i = 0; i < x.length; i++) o[i]! += x[i]!
  return o
}

/** Glottal-like harmonic tone through fixed formants; `midi(t)` is the pitch contour. */
export function voice(midi: (t: number) => number, sec: number, sr = SR): Float32Array {
  const n = Math.round(sec * sr)
  const o = new Float32Array(n)
  let ph = 0
  const formants = [
    [700, 110],
    [1220, 140],
    [2600, 200],
  ] as const
  for (let i = 0; i < n; i++) {
    const hz = 440 * 2 ** ((midi(i / sr) - 69) / 12)
    ph += hz / sr
    let v = 0
    for (let h = 1; h * hz < 5000; h++) {
      let g = 0.05
      for (const [f, b] of formants) g += 1 / (1 + ((h * hz - f) / b) ** 2)
      v += (g / h) * Math.sin(2 * Math.PI * h * ph)
    }
    o[i] = 0.3 * v * Math.min(1, i / 480, (n - i) / 480)
  }
  return o
}

export interface Ev {
  t: number
  midis: number[]
  dur: number
  vel?: number
}
/** Plucked-string performance; notes are damped at the end of their duration. */
export function perform(evs: Ev[], sec: number, sr = SR): Float32Array {
  const o = new Float32Array(Math.round(sec * sr))
  for (const e of evs)
    e.midis.forEach((m, k) => {
      const b = Number.isInteger(m) ? instrumentNote('guitar', m, sr) : pluck(m, 4, sr)
      const at = Math.round((e.t + k * 0.004) * sr)
      const n = Math.round(e.dur * sr)
      for (let i = 0; i < n && at + i < o.length && i < b.length; i++)
        o[at + i]! += (0.5 * (e.vel ?? 1) * b[i]! * Math.min(1, (n - i) / 960)) / Math.sqrt(e.midis.length)
    })
  return o
}
export const cents = (a: number, b: number): number => 1200 * Math.log2(a / b)
