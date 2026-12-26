import { Biquad } from './biquad'
import { getFFT, nextPow2 } from './fft'
import { hzToMidi, median } from './util'

export interface PitchFrame {
  time: number
  /** Hz; 0 when unvoiced. */
  hz: number
  /** 0..1, 1 - normalised aperiodicity. */
  confidence: number
  rms: number
}

export interface PitchOptions {
  minHz?: number
  maxHz?: number
  hop?: number
  threshold?: number
}

/** YIN estimator (de Cheveigné & Kawahara 2002) with FFT-based difference function. */
export class Yin {
  readonly window: number
  private readonly maxLag: number
  private readonly minLag: number
  private readonly d: Float64Array
  private readonly n: number
  private readonly ar: Float64Array
  private readonly ai: Float64Array
  private readonly br: Float64Array
  private readonly bi: Float64Array

  constructor(
    private readonly sampleRate: number,
    minHz = 60,
    maxHz = 1400,
    private readonly threshold = 0.15,
  ) {
    this.maxLag = Math.ceil(sampleRate / minHz) + 2
    this.minLag = Math.max(2, Math.floor(sampleRate / maxHz))
    this.window = this.maxLag * 2
    this.d = new Float64Array(this.maxLag + 1)
    this.n = nextPow2(this.window + this.maxLag)
    this.ar = new Float64Array(this.n)
    this.ai = new Float64Array(this.n)
    this.br = new Float64Array(this.n)
    this.bi = new Float64Array(this.n)
  }

  /** Analyse `window` samples starting at `start`. */
  detect(x: Float32Array, start = 0): { hz: number; confidence: number } {
    const { d, maxLag, minLag, n, ar, ai, br, bi } = this
    const W = this.window - maxLag
    ar.fill(0)
    ai.fill(0)
    br.fill(0)
    bi.fill(0)
    for (let i = 0; i < this.window; i++) {
      const v = x[start + i] ?? 0
      br[i] = v
      if (i < W) ar[i] = v
    }
    const fft = getFFT(n)
    fft.forward(ar, ai)
    fft.forward(br, bi)
    for (let i = 0; i < n; i++) {
      const re = ar[i]! * br[i]! + ai[i]! * bi[i]!
      const im = ar[i]! * bi[i]! - ai[i]! * br[i]!
      ar[i] = re
      ai[i] = im
    }
    fft.inverse(ar, ai)
    let e0 = 0
    for (let i = 0; i < W; i++) e0 += (x[start + i] ?? 0) ** 2
    if (e0 / W < 1e-9) return { hz: 0, confidence: 0 }
    let eLag = e0
    let cum = 0
    d[0] = 1
    for (let lag = 1; lag <= maxLag; lag++) {
      eLag += (x[start + lag + W - 1] ?? 0) ** 2 - (x[start + lag - 1] ?? 0) ** 2
      const diff = Math.max(0, e0 + eLag - 2 * ar[lag]!)
      cum += diff
      d[lag] = cum > 0 ? (diff * lag) / cum : 1
    }
    let best = -1
    for (let lag = minLag; lag < maxLag; lag++) {
      if (d[lag]! < this.threshold) {
        while (lag + 1 < maxLag && d[lag + 1]! < d[lag]!) lag++
        best = lag
        break
      }
    }
    if (best < 0) {
      let m = Infinity
      for (let lag = minLag; lag < maxLag; lag++)
        if (d[lag]! < m) {
          m = d[lag]!
          best = lag
        }
      // noise lowers every multiple of the period about equally: prefer the shortest of the near-equal dips
      for (let lag = minLag + 1; lag < best; lag++)
        if (d[lag]! <= m * 1.25 + 0.02 && d[lag]! <= d[lag - 1]! && d[lag]! <= d[lag + 1]!) {
          best = lag
          break
        }
    }
    const a = d[best - 1]!
    const b = d[best]!
    const c = d[best + 1]!
    const den = a - 2 * b + c
    const shift = den > 0 ? (0.5 * (a - c)) / den : 0
    return {
      hz: this.sampleRate / (best + Math.max(-1, Math.min(1, shift))),
      confidence: Math.max(0, Math.min(1, 1 - b)),
    }
  }
}

/** Frame-wise pitch track with voicing decision and octave-jump clean-up. */
export function trackPitch(x: Float32Array, sampleRate: number, opts: PitchOptions = {}): PitchFrame[] {
  const hop = opts.hop ?? Math.round(sampleRate * 0.005)
  const yin = new Yin(sampleRate, opts.minHz ?? 70, opts.maxHz ?? 1200, opts.threshold ?? 0.15)
  const frames: PitchFrame[] = []
  // hiss above the fundamentals only disturbs the estimate
  const y = x.slice()
  for (const q of [0.5412, 1.3066]) new Biquad().set('lowpass', 2500, sampleRate, q).process(y)
  let loudest = 0
  for (let c = 0; c < x.length; c += hop) {
    const start = c - (yin.window >> 1)
    let e = 0
    const from = Math.max(0, c - hop)
    const to = Math.min(x.length, c + hop)
    for (let i = from; i < to; i++) e += x[i]! * x[i]!
    const level = Math.sqrt(e / Math.max(1, to - from))
    loudest = Math.max(loudest, level)
    const r = level < 1e-4 ? { hz: 0, confidence: 0 } : yin.detect(y, start)
    frames.push({ time: c / sampleRate, hz: r.hz, confidence: r.confidence, rms: level })
  }
  const gate = Math.max(3e-4, loudest * 0.01)
  for (const f of frames) if (f.confidence < 0.72 || f.rms < gate) f.hz = 0
  // isolated octave errors: compare to the local median
  const src = frames.map((f) => f.hz)
  for (let i = 0; i < frames.length; i++) {
    if (!src[i]) continue
    const near: number[] = []
    for (let j = Math.max(0, i - 6); j <= Math.min(src.length - 1, i + 6); j++) if (src[j]) near.push(src[j]!)
    if (near.length < 5) continue
    const m = median(near)
    const ratio = src[i]! / m
    if (Math.abs(ratio - 2) < 0.08) frames[i]!.hz /= 2
    else if (Math.abs(ratio - 0.5) < 0.03) frames[i]!.hz *= 2
  }
  return frames
}

export interface DetectedNote {
  start: number
  end: number
  /** Median pitch as a fractional MIDI number. */
  midi: number
  cents: number
  rms: number
}

/** Group a pitch track into notes. A note ends on silence, a sustained pitch change or an onset. */
export function segmentNotes(
  frames: PitchFrame[],
  opts: { minDuration?: number; onsets?: number[]; changeSemitones?: number } = {},
): DetectedNote[] {
  const minDur = opts.minDuration ?? 0.06
  const change = opts.changeSemitones ?? 0.7
  const onsets = opts.onsets ?? []
  const notes: DetectedNote[] = []
  let cur: PitchFrame[] = []
  let away = 0
  let gap = 0
  let oi = 0
  const flush = (drop = 0) => {
    const used = drop ? cur.slice(0, -drop) : cur
    if (used.length > 1) {
      const start = used[0]!.time
      const end = used[used.length - 1]!.time
      if (end - start >= minDur) {
        // the attack is noisy; ignore the first fifth when estimating pitch
        const body = used.slice(Math.floor(used.length * 0.2))
        const midi = median(body.map((f) => hzToMidi(f.hz)))
        const nearest = Math.round(midi)
        let e = 0
        for (const f of used) e += f.rms * f.rms
        notes.push({ start, end, midi, cents: (midi - nearest) * 100, rms: Math.sqrt(e / used.length) })
      }
    }
    cur = drop ? cur.slice(-drop) : []
    away = 0
  }
  for (const f of frames) {
    let hit = false
    while (oi < onsets.length && onsets[oi]! <= f.time) {
      hit = true
      oi++
    }
    if (hit && cur.length && f.time - cur[0]!.time > 0.05) flush()
    if (!f.hz) {
      if (++gap > 3) flush()
      continue
    }
    gap = 0
    if (cur.length >= 4) {
      const m = median(cur.slice(-24, away ? -away : undefined).map((c) => hzToMidi(c.hz)))
      if (Math.abs(hzToMidi(f.hz) - m) > change) away++
      else away = 0
    }
    cur.push(f)
    if (away >= 6) flush(away)
  }
  flush()
  return notes
}

/**
 * Fraction of loud frames that a single harmonic series explains.
 * Monophonic lines score high; strummed chords score low. Used to refuse per-note correction on chords.
 */
export function monophonicity(frames: PitchFrame[]): number {
  const top = Math.max(...frames.map((f) => f.rms), 0)
  const loud = frames.filter((f) => f.rms > top * 0.1)
  if (!loud.length) return 0
  return loud.filter((f) => f.confidence > 0.85).length / loud.length
}
