export const dbToGain = (db: number): number => Math.pow(10, db / 20)
export const gainToDb = (g: number): number => (g > 1e-9 ? 20 * Math.log10(g) : -180)
export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v)
export const hzToMidi = (hz: number): number => 69 + 12 * Math.log2(hz / 440)
export const midiToHz = (m: number): number => 440 * Math.pow(2, (m - 69) / 12)

export function mean(a: ArrayLike<number>): number {
  if (!a.length) return 0
  let s = 0
  for (let i = 0; i < a.length; i++) s += a[i]!
  return s / a.length
}

export function std(a: ArrayLike<number>): number {
  if (a.length < 2) return 0
  const m = mean(a)
  let s = 0
  for (let i = 0; i < a.length; i++) s += (a[i]! - m) ** 2
  return Math.sqrt(s / a.length)
}

export function median(a: ArrayLike<number>): number {
  return percentile(a, 0.5)
}

export function percentile(a: ArrayLike<number>, p: number): number {
  if (!a.length) return 0
  const s = Float64Array.from(a).sort()
  const i = clamp(p, 0, 1) * (s.length - 1)
  const lo = Math.floor(i)
  const hi = Math.min(s.length - 1, lo + 1)
  return s[lo]! + (s[hi]! - s[lo]!) * (i - lo)
}

export function rms(x: Float32Array, start = 0, end = x.length): number {
  let s = 0
  for (let i = start; i < end; i++) s += x[i]! * x[i]!
  return end > start ? Math.sqrt(s / (end - start)) : 0
}

export function peak(x: Float32Array): number {
  let p = 0
  for (let i = 0; i < x.length; i++) {
    const a = Math.abs(x[i]!)
    if (a > p) p = a
  }
  return p
}

export function toMono(channels: Float32Array[]): Float32Array {
  if (channels.length === 1) return channels[0]!
  const n = channels[0]!.length
  const out = new Float32Array(n)
  for (const c of channels) for (let i = 0; i < n; i++) out[i]! += c[i]! / channels.length
  return out
}

/** Deterministic PRNG so renders and tests are reproducible. */
export function rng(seed: number): () => number {
  let s = seed >>> 0 || 1
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export type Progress = (fraction: number) => void
