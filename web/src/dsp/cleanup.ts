import { Biquad } from './biquad'
import { spectrogram, stftProcess } from './fft'
import type { Progress } from './util'
import { clamp, gainToDb, mean, median, percentile } from './util'

export interface AudioHealth {
  noiseFloorDb: number
  signalDb: number
  /** 50, 60 or 0 when no mains hum stands out. */
  humHz: number
  humDb: number
  clicks: number
  dcOffset: number
  clippedRuns: number
  silence: { start: number; end: number }[]
}

export function frameLevels(x: Float32Array, sr: number, ms = 20): Float32Array {
  const n = Math.max(1, Math.round((sr * ms) / 1000))
  const out = new Float32Array(Math.ceil(x.length / n))
  for (let f = 0; f < out.length; f++) {
    let e = 0
    const to = Math.min(x.length, (f + 1) * n)
    for (let i = f * n; i < to; i++) e += x[i]! * x[i]!
    out[f] = gainToDb(Math.sqrt(e / Math.max(1, to - f * n)))
  }
  return out
}

export function detectSilence(
  x: Float32Array,
  sr: number,
  thresholdDb = -50,
  minSec = 0.4,
): { start: number; end: number }[] {
  const lv = frameLevels(x, sr)
  const out: { start: number; end: number }[] = []
  let from = -1
  for (let f = 0; f <= lv.length; f++) {
    const quiet = f < lv.length && lv[f]! < thresholdDb
    if (quiet && from < 0) from = f
    if (!quiet && from >= 0) {
      if ((f - from) * 0.02 >= minSec)
        out.push({ start: from * 0.02, end: Math.min(f * 0.02, x.length / sr) })
      from = -1
    }
  }
  return out
}

/** Flat-topped peaks: ≥3 identical samples near full scale, or ≥6 identical samples at the file's own maximum. */
export function detectClipping(x: Float32Array): { count: number; positions: number[] } {
  let top = 0
  for (let i = 0; i < x.length; i++) top = Math.max(top, Math.abs(x[i]!))
  if (top < 0.5) return { count: 0, positions: [] }
  const positions: number[] = []
  let run = 1
  for (let i = 1; i <= x.length; i++) {
    if (i < x.length && Math.abs(x[i]! - x[i - 1]!) < 1e-6) {
      run++
      continue
    }
    const level = Math.abs(x[i - 1]!)
    if (run >= (level >= 0.985 ? 3 : 6) && level >= top * 0.999) positions.push(i - run)
    run = 1
  }
  return { count: positions.length, positions }
}

export const dcOffset = (x: Float32Array): number => mean(x)

export function removeDc(x: Float32Array): Float32Array {
  const m = mean(x)
  return Float32Array.from(x, (v) => v - m)
}

export function detectHum(x: Float32Array, sr: number): { hz: number; db: number } {
  const size = 16384 * (sr > 60000 ? 2 : 1)
  if (x.length < size) return { hz: 0, db: 0 }
  const s = spectrogram(x, sr, size, size / 2)
  const bin = sr / size
  // a low percentile over time keeps steady hum and drops musical notes
  const steady = (hz: number) => {
    const b = Math.round(hz / bin)
    const pick = (k: number) => {
      const v: number[] = []
      for (let f = 1; f < s.frames - 1; f++) v.push(s.mag[f * s.bins + k]!)
      return percentile(v, 0.2)
    }
    const c = Math.max(pick(b - 1), pick(b), pick(b + 1))
    const around = median([-9, -8, -7, -6, 6, 7, 8, 9].map((d) => pick(b + d)))
    return gainToDb(c) - gainToDb(around)
  }
  const r = [50, 60].map((hz) => ({ hz, db: mean([steady(hz), steady(hz * 2), steady(hz * 3)]) }))
  const best = r[0]!.db > r[1]!.db ? r[0]! : r[1]!
  return best.db > 10 ? best : { hz: 0, db: 0 }
}

export function removeHum(x: Float32Array, sr: number, hz: number, harmonics = 8, q = 35): Float32Array {
  const y = x.slice()
  for (let h = 1; h <= harmonics && hz * h < sr * 0.45; h++)
    new Biquad().set('notch', hz * h, sr, q).process(y)
  return y
}

function clickRuns(x: Float32Array, sr: number, sensitivity: number): [number, number][] {
  const d = new Float32Array(x.length)
  for (let i = 2; i < x.length - 2; i++)
    d[i] = Math.abs(x[i - 2]! - 4 * x[i - 1]! + 6 * x[i]! - 4 * x[i + 1]! + x[i + 2]!)
  const block = Math.round(sr * 0.02)
  const maxLen = Math.round(sr * 0.0015)
  const runs: [number, number][] = []
  const k = 30 - 20 * sensitivity
  for (let s = 0; s < x.length; s += block) {
    const seg = d.subarray(s, Math.min(x.length, s + block))
    const sub: number[] = []
    for (let i = 0; i < seg.length; i += 4) sub.push(seg[i]!)
    const thr = Math.max(median(sub) * k, 0.02)
    for (let i = 0; i < seg.length; i++) {
      if (seg[i]! <= thr) continue
      const p = s + i
      const last = runs[runs.length - 1]
      if (last && p - last[1] <= 8) last[1] = p
      else runs.push([p, p])
    }
  }
  const energy = (from: number) => {
    let e = 0
    for (let i = from; i < from + 200; i++) e += (x[i] ?? 0) ** 2
    return e
  }
  // a pick attack is also a discontinuity, but the level afterwards stays up
  const isAttack = (a: number, b: number) => energy(b + 2) > 8 * energy(a - 202) + 1e-6
  return runs
    .map(([a, b]): [number, number] => [a - 1, b + 1])
    .filter(([a, b]) => b - a <= maxLen && a > 64 && b < x.length - 64 && !isAttack(a, b))
}

/** Repair clicks by least-squares autoregressive interpolation (Janssen et al. 1986). */
export function declick(
  x: Float32Array,
  sr: number,
  sensitivity = 0.5,
): { audio: Float32Array; repaired: number } {
  const y = x.slice()
  const runs = clickRuns(x, sr, sensitivity)
  for (const [a, b] of runs) lsar(y, a, b - a + 1)
  return { audio: y, repaired: runs.length }
}

function lsar(x: Float32Array, at: number, gap: number): void {
  const order = 32
  const ctx = 512
  const s = Math.max(0, at - ctx)
  const e = Math.min(x.length, at + gap + ctx)
  const g = at - s
  const seg = Float64Array.from(x.subarray(s, e))
  const l0 = seg[g - 1] ?? 0
  const l1 = seg[g + gap] ?? 0
  for (let i = 0; i < gap; i++) seg[g + i] = l0 + ((l1 - l0) * (i + 1)) / (gap + 1)
  for (let pass = 0; pass < 3; pass++) {
    const r = new Float64Array(order + 1)
    for (let k = 0; k <= order; k++) for (let i = k; i < seg.length; i++) r[k]! += seg[i]! * seg[i - k]!
    if (r[0]! < 1e-9) return
    r[0]! *= 1 + 1e-7
    // Levinson–Durbin
    const a = new Float64Array(order + 1)
    a[0] = 1
    let err = r[0]!
    for (let i = 1; i <= order; i++) {
      let acc = r[i]!
      for (let j = 1; j < i; j++) acc += a[j]! * r[i - j]!
      const k = -acc / err
      const t = a.slice()
      for (let j = 1; j < i; j++) a[j] = t[j]! + k * t[i - j]!
      a[i] = k
      err *= 1 - k * k
    }
    const c = new Float64Array(order + 1)
    for (let l = 0; l <= order; l++) for (let j = 0; j + l <= order; j++) c[l]! += a[j]! * a[j + l]!
    const B: Float64Array[] = []
    const rhs = new Float64Array(gap)
    for (let i = 0; i < gap; i++) {
      const row = new Float64Array(gap)
      for (let j = 0; j < gap; j++) row[j] = c[Math.abs(i - j)] ?? 0
      for (let l = -order; l <= order; l++) {
        const q = i + l
        if (q >= 0 && q < gap) continue
        rhs[i]! -= c[Math.abs(l)]! * (seg[g + q] ?? 0)
      }
      B.push(row)
    }
    const sol = solve(B, rhs)
    if (!sol) return
    for (let i = 0; i < gap; i++) seg[g + i] = sol[i]!
  }
  for (let i = 0; i < gap; i++) x[at + i] = seg[g + i]!
}

function solve(A: Float64Array[], b: Float64Array): Float64Array | null {
  const n = b.length
  for (let i = 0; i < n; i++) {
    let p = i
    for (let r = i + 1; r < n; r++) if (Math.abs(A[r]![i]!) > Math.abs(A[p]![i]!)) p = r
    if (Math.abs(A[p]![i]!) < 1e-14) return null
    ;[A[i], A[p]] = [A[p]!, A[i]!]
    ;[b[i], b[p]] = [b[p]!, b[i]!]
    for (let r = i + 1; r < n; r++) {
      const f = A[r]![i]! / A[i]![i]!
      for (let c = i; c < n; c++) A[r]![c]! -= f * A[i]![c]!
      b[r]! -= f * b[i]!
    }
  }
  const x = new Float64Array(n)
  for (let i = n - 1; i >= 0; i--) {
    let s = b[i]!
    for (let c = i + 1; c < n; c++) s -= A[i]![c]! * x[c]!
    x[i] = s / A[i]![i]!
  }
  return x
}

const NR_SIZE = 2048

/** Mean noise power per bin, from a user-marked region or from the quietest 12 % of frames. */
export function noiseProfile(
  x: Float32Array,
  sr: number,
  region?: { start: number; end: number },
): Float64Array {
  const src = region ? x.subarray(Math.round(region.start * sr), Math.round(region.end * sr)) : x
  const s = spectrogram(src, sr, NR_SIZE, NR_SIZE / 4)
  const level = new Float64Array(s.frames)
  for (let f = 0; f < s.frames; f++) for (let b = 0; b < s.bins; b++) level[f]! += s.mag[f * s.bins + b]! ** 2
  // frames overlapping the file edge or digital silence are not representative noise
  const usable = [...level.keys()].filter((f) => f >= 2 && f < s.frames - 2 && level[f]! > 1e-9)
  const idx = (usable.length ? usable : [...level.keys()]).sort((a, b) => level[a]! - level[b]!)
  const use = region ? idx : idx.slice(0, Math.max(4, Math.floor(idx.length * 0.12)))
  const p = new Float64Array(s.bins)
  for (const f of use) for (let b = 0; b < s.bins; b++) p[b]! += s.mag[f * s.bins + b]! ** 2 / use.length
  return p
}

/** Wiener filter with decision-directed a-priori SNR (Ephraim & Malah 1984); `reduceDb` bounds the attenuation. */
export function reduceNoise(
  x: Float32Array,
  profile: Float64Array,
  reduceDb = 12,
  onProgress?: Progress,
): Float32Array {
  const floor = Math.pow(10, -reduceDb / 20)
  const bins = NR_SIZE / 2 + 1
  const prev = new Float64Array(bins)
  const g = new Float64Array(bins)
  return stftProcess(
    x,
    NR_SIZE,
    NR_SIZE / 4,
    (re, im) => {
      for (let b = 0; b < bins; b++) {
        const n = profile[b]! + 1e-12
        const post = (re[b]! ** 2 + im[b]! ** 2) / n
        const prio = 0.96 * (prev[b]! / n) + 0.04 * Math.max(0, post - 1.5)
        g[b] = Math.max(floor, prio / (1 + prio))
        prev[b] = g[b]! ** 2 * post * n
      }
      for (let b = 0; b < bins; b++) {
        const s = (g[Math.max(0, b - 1)]! + 2 * g[b]! + g[Math.min(bins - 1, b + 1)]!) / 4
        re[b]! *= s
        im[b]! *= s
      }
    },
    onProgress,
  )
}

export function analyzeHealth(x: Float32Array, sr: number): AudioHealth {
  const lv = [...frameLevels(x, sr)].filter((v) => v > -120)
  const hum = detectHum(x, sr)
  return {
    noiseFloorDb: lv.length ? percentile(lv, 0.05) : -120,
    signalDb: lv.length ? percentile(lv, 0.9) : -120,
    humHz: hum.hz,
    humDb: hum.db,
    clicks: clickRuns(x, sr, 0.5).length,
    dcOffset: dcOffset(x),
    clippedRuns: detectClipping(x).count,
    silence: detectSilence(x, sr),
  }
}

export function fadeEdges(x: Float32Array, sr: number, ms = 5): Float32Array {
  const y = x.slice()
  const n = Math.min(x.length >> 1, Math.round((sr * ms) / 1000))
  for (let i = 0; i < n; i++) {
    const g = clamp(i / n, 0, 1)
    y[i]! *= g
    y[y.length - 1 - i]! *= g
  }
  return y
}
