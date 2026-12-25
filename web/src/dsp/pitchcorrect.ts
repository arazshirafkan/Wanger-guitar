import { mod12, scaleById } from '@/lib/theory'
import { chroma, detectChords } from './harmony'
import type { DetectedNote, PitchFrame } from './pitch'
import { monophonicity, segmentNotes, trackPitch } from './pitch'
import { detectOnsets } from './rhythm'
import { pitchShift } from './stretch'
import type { Progress } from './util'
import { clamp, hzToMidi } from './util'

export type CorrectionMode = 'natural' | 'transparent' | 'strong' | 'hard' | 'manual'
export type SourceKind = 'vocal' | 'monoGuitar' | 'polyGuitar'

export interface CorrectionSettings {
  mode: CorrectionMode
  root: number
  scaleId: string
  /** Pitch classes used when scaleId is "custom". */
  customPcs?: number[]
  /** 0..1 how much of the pitch error is removed. */
  strength: number
  /** Time constant of the correction in ms; 0 is instantaneous. */
  speedMs: number
  /** 0..1 how much slow drift inside a note is left alone. */
  humanize: number
  /** 0..1 how much vibrato is kept. */
  vibrato: number
  formant: boolean
}

export const MODE_PRESETS: Record<
  CorrectionMode,
  Pick<CorrectionSettings, 'strength' | 'speedMs' | 'humanize' | 'vibrato'>
> = {
  natural: { strength: 0.75, speedMs: 80, humanize: 0.5, vibrato: 1 },
  transparent: { strength: 0.9, speedMs: 40, humanize: 0.3, vibrato: 1 },
  strong: { strength: 1, speedMs: 15, humanize: 0, vibrato: 0.6 },
  hard: { strength: 1, speedMs: 0, humanize: 0, vibrato: 0 },
  manual: { strength: 1, speedMs: 20, humanize: 0.3, vibrato: 1 },
}

export const defaultCorrection = (): CorrectionSettings => ({
  mode: 'natural',
  root: 0,
  scaleId: 'chromatic',
  formant: true,
  ...MODE_PRESETS.natural,
})

export interface EditableNote extends DetectedNote {
  id: number
  /** Destination pitch (MIDI, fractional allowed). */
  target: number
  /** True once the user has moved the note; automatic re-snapping then leaves it alone. */
  manual: boolean
  bypass: boolean
}

export interface PitchAnalysis {
  frames: PitchFrame[]
  notes: DetectedNote[]
  monophonicity: number
  /** False when the material does not look like a single melodic line. */
  supported: boolean
}

export function analyzePitch(x: Float32Array, sr: number, kind: SourceKind = 'vocal'): PitchAnalysis {
  const frames = trackPitch(x, sr, kind === 'vocal' ? { minHz: 70, maxHz: 1100 } : { minHz: 60, maxHz: 1400 })
  const onsets = kind === 'monoGuitar' ? detectOnsets(x, sr, 0.4) : []
  const notes = segmentNotes(frames, { onsets })
  const m = monophonicity(frames)
  return { frames, notes, monophonicity: m, supported: m >= 0.55 && notes.length > 0 }
}

export function snapToScale(
  midi: number,
  s: Pick<CorrectionSettings, 'root' | 'scaleId' | 'customPcs'>,
): number {
  const pcs =
    s.scaleId === 'custom' ? (s.customPcs ?? []) : scaleById(s.scaleId).steps.map((x) => mod12(x + s.root))
  if (!pcs.length) return midi
  let best = Math.round(midi)
  let dist = Infinity
  for (let n = Math.floor(midi) - 6; n <= Math.ceil(midi) + 6; n++) {
    if (!pcs.includes(mod12(n))) continue
    const d = Math.abs(n - midi)
    if (d < dist) {
      dist = d
      best = n
    }
  }
  return best
}

export function assignTargets(
  notes: DetectedNote[],
  s: CorrectionSettings,
  previous: EditableNote[] = [],
): EditableNote[] {
  return notes.map((n, id) => {
    const old = previous[id]
    if (old && old.manual && Math.abs(old.start - n.start) < 1e-6) return { ...old, id }
    return {
      ...n,
      id,
      target: s.mode === 'manual' ? n.midi : snapToScale(n.midi, s),
      manual: false,
      bypass: old?.bypass ?? false,
    }
  })
}

/** Per-frame shift in semitones. Zero outside notes. */
export function correctionCurve(
  frames: PitchFrame[],
  notes: EditableNote[],
  s: CorrectionSettings,
): Float32Array {
  const curve = new Float32Array(frames.length)
  if (frames.length < 2) return curve
  const dt = frames[1]!.time - frames[0]!.time
  const alpha = s.speedMs <= 0 ? 1 : 1 - Math.exp(-dt / (s.speedMs / 1000))
  const half = Math.max(1, Math.round(0.11 / dt))
  for (const n of notes) {
    if (n.bypass) continue
    const a = Math.max(0, Math.round(n.start / dt))
    const b = Math.min(frames.length - 1, Math.round(n.end / dt))
    const c: number[] = []
    let last = n.midi
    for (let i = a; i <= b; i++) {
      const f = frames[i]!
      if (f.hz) last = clamp(hzToMidi(f.hz), n.midi - 1.5, n.midi + 1.5)
      c.push(last)
    }
    let state = s.speedMs <= 0 ? null : 0
    for (let i = 0; i < c.length; i++) {
      // symmetric window: a one-sided window would mistake vibrato for drift at note edges
      const r = Math.min(half, i, c.length - 1 - i)
      let slow = 0
      for (let j = i - r; j <= i + r; j++) slow += c[j]!
      slow /= 2 * r + 1
      const drift = slow - n.midi
      const vib = c[i]! - slow
      const wanted = (n.target - n.midi - drift * (1 - s.humanize) - vib * (1 - s.vibrato)) * s.strength
      state = state === null ? wanted : state + (wanted - state) * alpha
      curve[a + i] = state
    }
  }
  return curve
}

function cubic(x: Float32Array, p: number): number {
  const i = Math.floor(p)
  const f = p - i
  const a = x[i - 1] ?? 0
  const b = x[i] ?? 0
  const c = x[i + 1] ?? 0
  const d = x[i + 2] ?? 0
  return b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a)))
}

/**
 * TD-PSOLA. Unvoiced and unshifted stretches pass through sample-exact; voiced stretches are rebuilt
 * from two-period grains placed at the corrected period.
 */
export function psola(
  x: Float32Array,
  sr: number,
  frames: PitchFrame[],
  shift: Float32Array,
  formant: boolean,
  onProgress?: Progress,
): Float32Array {
  const out = x.slice()
  if (frames.length < 2) return out
  const hop = (frames[1]!.time - frames[0]!.time) * sr
  // contiguous voiced runs that contain an audible shift
  const runs: [number, number][] = []
  for (let i = 0; i < frames.length;) {
    if (!frames[i]!.hz) {
      i++
      continue
    }
    let j = i
    let used = false
    while (j < frames.length && frames[j]!.hz) {
      if (Math.abs(shift[j]!) > 0.005) used = true
      j++
    }
    if (used && j - i >= 4) runs.push([i, j - 1])
    i = j
  }
  runs.forEach(([fa, fb], ri) => {
    const a = Math.max(0, Math.round((fa - 0.5) * hop))
    const b = Math.min(x.length, Math.round((fb + 0.5) * hop))
    const at = (arr: (i: number) => number, p: number) => {
      const q = clamp(p / hop, fa, fb)
      const i = Math.min(fb - 1, Math.floor(q))
      const f = q - i
      return arr(i) * (1 - f) + arr(i + 1) * f
    }
    const period = (p: number) => sr / at((i) => frames[i]!.hz, p)
    const ratio = (p: number) => Math.pow(2, at((i) => shift[i]!, p) / 12)
    // analysis marks: follow the period, re-synchronised by waveform correlation with the previous cycle
    const marks: number[] = []
    let p = a
    const p0 = period(a)
    for (let i = a; i < a + p0 && i < b; i++) if (Math.abs(x[i]!) > Math.abs(x[Math.round(p)]!)) p = i
    while (p < b) {
      marks.push(p)
      const T = period(p)
      const w = Math.min(Math.round(T * 0.5), 400)
      const guess = p + T
      const reach = Math.max(1, Math.round(T * 0.08))
      let best = 0
      let bestC = -Infinity
      const scores: number[] = []
      for (let d = -reach; d <= reach; d++) {
        let c = 0
        for (let k = -w; k <= w; k += 2) c += cubic(x, p + k) * cubic(x, guess + d + k)
        scores.push(c)
        if (c > bestC) {
          bestC = c
          best = d
        }
      }
      const i = best + reach
      let frac = 0
      if (i > 0 && i < scores.length - 1) {
        const den = scores[i - 1]! - 2 * scores[i]! + scores[i + 1]!
        if (den < 0) frac = clamp((0.5 * (scores[i - 1]! - scores[i + 1]!)) / den, -0.5, 0.5)
      }
      // full correlation offset would track pitch noise; a damped pull keeps marks locked
      p = guess + (best + frac) * 0.6
    }
    if (marks.length < 4) return
    const n = b - a
    const acc = new Float64Array(n)
    const win = new Float64Array(n)
    let t = marks[0]!
    let m = 0
    while (t < b) {
      while (m + 1 < marks.length && Math.abs(marks[m + 1]! - t) <= Math.abs(marks[m]! - t)) m++
      const mark = marks[m]!
      const T = period(mark)
      const r = ratio(t)
      const scale = formant ? 1 : r
      const reach = T / scale
      const from = Math.max(a, Math.ceil(t - reach))
      const to = Math.min(b - 1, Math.floor(t + reach))
      for (let i = from; i <= to; i++) {
        const u = (i - t) / reach
        const w = 0.5 + 0.5 * Math.cos(Math.PI * u)
        acc[i - a]! += w * cubic(x, mark + (i - t) * scale)
        win[i - a]! += w
      }
      t += T / r
    }
    const fade = Math.min(Math.round(sr * 0.006), n >> 2)
    for (let i = 0; i < n; i++) {
      const wet = win[i]! > 0.05 ? acc[i]! / win[i]! : x[a + i]!
      const g = Math.min(1, i / fade, (n - 1 - i) / fade)
      out[a + i] = x[a + i]! * (1 - g) + wet * g
    }
    onProgress?.((ri + 1) / runs.length)
  })
  return out
}

export function renderCorrection(
  x: Float32Array,
  sr: number,
  frames: PitchFrame[],
  notes: EditableNote[],
  s: CorrectionSettings,
  onProgress?: Progress,
): Float32Array {
  return psola(x, sr, frames, correctionCurve(frames, notes, s), s.formant, onProgress)
}

export interface PolyReport {
  /** Applied shift per chord span. */
  spans: { start: number; end: number; cents: number }[]
}

/**
 * Chord-aware tuning for polyphonic guitar: measures how far each chord as a whole sits from A440 and
 * shifts the whole chord. Individual strings inside a chord are NOT corrected.
 */
export function correctPolyphonic(
  channels: Float32Array[],
  sr: number,
  strength: number,
  onProgress?: Progress,
): { channels: Float32Array[]; report: PolyReport } {
  const mono = channels[0]!
  const c = chroma(mono, sr)
  const spans = detectChords(c)
    .filter((s) => s.end - s.start > 0.6)
    .map((s) => {
      const seg = mono.subarray(Math.round(s.start * sr), Math.round(s.end * sr))
      return { start: s.start, end: s.end, cents: -chroma(seg, sr).tuningCents * strength }
    })
  const all = spans.length ? spans : [{ start: 0, end: mono.length / sr, cents: -c.tuningCents * strength }]
  const lo = Math.min(...all.map((s) => s.cents))
  const hi = Math.max(...all.map((s) => s.cents))
  if (hi - lo < 8) {
    const cents =
      all.reduce((q, s) => q + s.cents * (s.end - s.start), 0) / all.reduce((q, s) => q + s.end - s.start, 0)
    return {
      channels: pitchShift(channels, cents / 100, onProgress),
      report: { spans: [{ start: 0, end: mono.length / sr, cents }] },
    }
  }
  // extend spans to cover everything, render each and crossfade at the seams
  const out = channels.map((ch) => new Float32Array(ch.length))
  const fade = Math.round(sr * 0.02)
  all.forEach((s, i) => {
    const from = i === 0 ? 0 : Math.round(s.start * sr)
    const to = i === all.length - 1 ? mono.length : Math.round(all[i + 1]!.start * sr)
    const a = Math.max(0, from - fade)
    const b = Math.min(mono.length, to + fade)
    const seg = pitchShift(
      channels.map((ch) => ch.slice(a, b)),
      s.cents / 100,
    )
    seg.forEach((y, k) => {
      for (let j = 0; j < y.length; j++) {
        const p = a + j
        const gi = i === 0 ? 1 : clamp((p - (from - fade)) / (2 * fade), 0, 1)
        const go = i === all.length - 1 ? 1 : clamp((to + fade - p) / (2 * fade), 0, 1)
        out[k]![p]! += y[j]! * Math.min(gi, go)
      }
    })
    onProgress?.((i + 1) / all.length)
  })
  return { channels: out, report: { spans: all } }
}
