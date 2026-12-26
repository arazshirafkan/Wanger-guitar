import { getFFT } from './fft'
import { onsetEnvelope } from './rhythm'
import { clamp, mean } from './util'

export interface Alignment {
  /** Seconds to add to the position of `other` so that it lines up with `reference`. */
  offset: number
  confidence: number
}

/** Offset between two recordings of the same music from cross-correlated onset envelopes. */
export function alignRecordings(
  reference: Float32Array,
  other: Float32Array,
  sr: number,
  maxOffset = 15,
): Alignment {
  const a = onsetEnvelope(reference, sr)
  const b = onsetEnvelope(other, sr)
  const ma = mean(a.env)
  const mb = mean(b.env)
  const x = a.env.map((v) => v - ma)
  const y = b.env.map((v) => v - mb)
  const max = Math.min(Math.round(maxOffset * a.rate), Math.max(x.length, y.length) - 1)
  const c: number[] = []
  let ex = 0
  let ey = 0
  for (const v of x) ex += v * v
  for (const v of y) ey += v * v
  const den = Math.sqrt(ex * ey) || 1
  for (let lag = -max; lag <= max; lag++) {
    let s = 0
    for (let i = Math.max(0, lag); i < x.length && i - lag < y.length; i++) s += x[i]! * y[i - lag]!
    c.push(s / den)
  }
  let k = 0
  for (let i = 1; i < c.length; i++) if (c[i]! > c[k]!) k = i
  let second = 0
  for (let i = 0; i < c.length; i++) if (Math.abs(i - k) > a.rate * 0.12) second = Math.max(second, c[i]!)
  const p = c[k - 1] ?? c[k]!
  const q = c[k + 1] ?? c[k]!
  const d = p - 2 * c[k]! + q
  const frac = d < 0 ? (0.5 * (p - q)) / d : 0
  return {
    offset: (k - max + frac) / a.rate,
    confidence: clamp(c[k]! * 1.2, 0, 1) * clamp((c[k]! - second) / (c[k]! || 1) / 0.25, 0, 1),
  }
}

/** Lag of `ref` inside `x` by FFT cross-correlation; `sharpness` is the peak over the mean magnitude. */
export function crossCorrelationPeak(x: Float32Array, ref: Float32Array): { lag: number; sharpness: number } {
  let n = 1
  while (n < x.length + ref.length) n *= 2
  const fft = getFFT(n)
  const ar = new Float64Array(n)
  const ai = new Float64Array(n)
  const br = new Float64Array(n)
  const bi = new Float64Array(n)
  ar.set(x)
  br.set(ref)
  fft.forward(ar, ai)
  fft.forward(br, bi)
  for (let i = 0; i < n; i++) {
    const re = ar[i]! * br[i]! + ai[i]! * bi[i]!
    // conjugated, so a second forward transform acts as the inverse
    ai[i] = -(ai[i]! * br[i]! - ar[i]! * bi[i]!)
    ar[i] = re
  }
  fft.forward(ar, ai)
  let top = 0
  let lag = 0
  let sum = 0
  const last = Math.max(1, x.length - ref.length + 1)
  for (let i = 0; i < last; i++) {
    const v = Math.abs(ar[i]!)
    sum += v
    if (v > top) {
      top = v
      lag = i
    }
  }
  return { lag, sharpness: sum > 0 ? (top * last) / sum : 0 }
}
