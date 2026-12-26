import { mod12 } from '@/lib/theory'
import { frameLevels } from './cleanup'
import { chordTemplate, chroma } from './harmony'
import type { DetectedNote, PitchFrame } from './pitch'
import { monophonicity, segmentNotes, trackPitch } from './pitch'
import { detectOnsets, estimateTempo } from './rhythm'
import { clamp, gainToDb, hzToMidi, mean, median, std } from './util'

export interface ExpectedNote {
  /** Seconds from the first beat after the count-in. */
  time: number
  duration: number
  /** One pitch for melodies, several for chords, none for pure rhythm. */
  midis: number[]
}

/** How a figure was obtained; shown next to every number in the UI. */
export type Provenance = 'measured' | 'estimated'

export interface Metric {
  value: number
  unit: string
  /** 0..100, from the published linear mapping in `SCORE_MAPS`; null when not scoreable. */
  score: number | null
  provenance: Provenance
  confidence: number
}

export type MetricId =
  | 'timingError'
  | 'timingSpread'
  | 'timingBias'
  | 'noteAccuracy'
  | 'missed'
  | 'extra'
  | 'pitchError'
  | 'pitchStability'
  | 'tempo'
  | 'tempoDrift'
  | 'dynamics'
  | 'durationRatio'
  | 'pauses'
  | 'transitions'

/** value at which the score is 100 and value at which it is 0. */
export const SCORE_MAPS: Partial<Record<MetricId, [number, number]>> = {
  timingError: [8, 90],
  timingSpread: [8, 80],
  noteAccuracy: [100, 40],
  missed: [0, 50],
  extra: [0, 60],
  pitchError: [5, 45],
  pitchStability: [5, 45],
  tempoDrift: [0.5, 12],
  dynamics: [1.5, 9],
  transitions: [10, 160],
}
export const scoreOf = (id: MetricId, v: number): number | null => {
  const m = SCORE_MAPS[id]
  return m ? Math.round(clamp((v - m[1]) / (m[0] - m[1]), 0, 1) * 100) : null
}

export interface NoteResult {
  time: number
  midis: number[]
  status: 'hit' | 'wrongPitch' | 'missed' | 'unverified'
  /** ms, positive = late, after removing the constant latency offset; null when missed or slurred (no attack to time). */
  errorMs: number | null
  playedMidi: number | null
}

export interface Problem {
  start: number
  end: number
  kind: 'timing' | 'pitch' | 'missed' | 'pause' | 'dynamics'
  severity: number
}

export interface PerformanceReport {
  duration: number
  metrics: Partial<Record<MetricId, Metric>>
  notes: NoteResult[]
  onsets: number[]
  detected: DetectedNote[]
  problems: Problem[]
  /** Constant offset removed before timing was scored, ms. */
  latencyMs: number
  monophonic: boolean
  bpm: number | null
  usable: boolean
}

export interface AnalyzeOptions {
  expected?: ExpectedNote[]
  /** Recording time of expected t = 0. */
  startAt?: number
  bpm?: number
  /** Known input+output latency; when absent it is estimated from the take. */
  latencyMs?: number
}

const metric = (
  id: MetricId,
  value: number,
  unit: string,
  provenance: Provenance,
  confidence: number,
): Metric => ({
  value,
  unit,
  score: scoreOf(id, value),
  provenance,
  confidence: clamp(confidence, 0, 1),
})

export function analyzePerformance(
  x: Float32Array,
  sr: number,
  opts: AnalyzeOptions = {},
): PerformanceReport {
  const duration = x.length / sr
  const onsets = detectOnsets(x, sr, 0.55)
  const frames = trackPitch(x, sr, { minHz: 60, maxHz: 1400, hop: Math.round(sr * 0.008) })
  const detected = segmentNotes(frames, { onsets, minDuration: 0.05 })
  const mono = monophonicity(frames) > 0.55
  const r: PerformanceReport = {
    duration,
    metrics: {},
    notes: [],
    onsets,
    detected,
    problems: [],
    latencyMs: opts.latencyMs ?? 0,
    monophonic: mono,
    bpm: opts.bpm ?? null,
    usable: onsets.length >= 3,
  }
  if (!r.usable) return r
  if (opts.expected?.length) againstScore(x, sr, r, opts, frames)
  else freeForm(x, sr, r)
  common(x, sr, r)
  r.problems = mergeProblems(r.problems)
  return r
}

/**
 * Share of the pitched frames in a stretch that sound the wanted note, octaves included. Other strings ringing on
 * can own the median pitch of a correct note, so the median alone is not enough to call it wrong.
 */
function sounding(frames: PitchFrame[], midi: number, from: number, to: number): number {
  let on = 0
  let all = 0
  for (const f of frames) {
    if (f.time < from || f.time > to || !f.hz) continue
    all++
    const d = Math.abs(hzToMidi(f.hz) - midi)
    if (d < 0.6 || Math.abs(d - 12) < 0.4) on++
  }
  return all > 3 ? on / all : 0
}

/** A hammer-on, pull-off or slide changes the pitch without a new attack: find where the wanted note begins. */
function slurredInto(frames: PitchFrame[], midi: number, at: number, win: number): number | null {
  let run = 0
  let other = false
  for (const f of frames) {
    if (f.time < at - win - 0.05) continue
    if (f.time > at + win + 0.05) break
    if (f.hz && Math.abs(hzToMidi(f.hz) - midi) < 0.5) {
      // the same note still ringing from before is not a new one
      if (other && ++run >= SLUR_FRAMES) return f.time - 0.008 * (SLUR_FRAMES - 1)
    } else {
      run = 0
      if (f.hz) other = true
    }
  }
  return null
}
const SLUR_FRAMES = 5

function againstScore(
  x: Float32Array,
  sr: number,
  r: PerformanceReport,
  opts: AnalyzeOptions,
  frames: PitchFrame[],
): void {
  const exp = opts.expected!
  const t0 = opts.startAt ?? 0
  const times = exp.map((e) => t0 + e.time)
  const gaps = times.slice(1).map((t, i) => t - times[i]!)
  const ioi = gaps.length ? median(gaps) : 0.5
  // a constant offset is device latency plus anticipation: find the shift explaining most notes
  let shift = (opts.latencyMs ?? 0) / 1000
  if (opts.latencyMs === undefined) {
    let best = -Infinity
    for (let s = -0.08; s <= 0.32; s += 0.005) {
      let score = -Math.abs(s) * 0.5
      for (const t of times) {
        const d = nearest(r.onsets, t + s)
        score += Math.exp(-((d / 0.02) ** 2))
      }
      if (score > best) {
        best = score
        shift = s
      }
    }
  }
  const win = clamp(ioi * 0.45, 0.06, 0.25)
  const pairs = matchMonotonic(
    times.map((t) => t + shift),
    r.onsets,
    win,
  )
  const raw = pairs.flatMap((j, i) => (j >= 0 ? [r.onsets[j]! - times[i]!] : []))
  const base = opts.latencyMs === undefined && raw.length ? median(raw) : shift
  r.latencyMs = base * 1000
  const errors: number[] = []
  const changes: number[] = []
  let right = 0
  let checked = 0
  let missed = 0
  exp.forEach((e, i) => {
    const j = pairs[i]!
    const slur =
      j < 0 && e.midis.length === 1 ? slurredInto(frames, e.midis[0]!, times[i]! + base, win) : null
    if (slur !== null) {
      checked++
      right++
      r.notes.push({ time: slur, midis: e.midis, status: 'hit', errorMs: null, playedMidi: e.midis[0]! })
      return
    }
    if (j < 0) {
      missed++
      r.notes.push({
        time: times[i]! + base,
        midis: e.midis,
        status: 'missed',
        errorMs: null,
        playedMidi: null,
      })
      r.problems.push({
        start: times[i]! + base - 0.1,
        end: times[i]! + base + Math.max(0.2, e.duration),
        kind: 'missed',
        severity: 0.8,
      })
      return
    }
    const on = r.onsets[j]!
    const err = (on - times[i]! - base) * 1000
    errors.push(err)
    if (i > 0 && e.midis.length > 2 && e.midis.join() !== exp[i - 1]!.midis.join())
      changes.push(Math.max(0, err))
    if (Math.abs(err) > 45)
      r.problems.push({
        start: on - 0.15,
        end: on + 0.35,
        kind: 'timing',
        severity: clamp(Math.abs(err) / 150, 0, 1),
      })
    let status: NoteResult['status'] = 'unverified'
    let played: number | null = null
    if (e.midis.length === 1) {
      const n =
        r.detected.find((d) => d.start >= on - 0.04 && d.start <= on + 0.12) ??
        r.detected.find((d) => d.start <= on + 0.05 && d.end >= on + 0.05)
      if (n) {
        played = n.midi
        checked++
        // octave confusions are an estimator artefact on low strings, not a wrong fret
        const d = Math.abs(n.midi - e.midis[0]!)
        const end = on + clamp(e.duration, 0.12, 0.6)
        const ok = d < 0.6 || Math.abs(d - 12) < 0.4 || sounding(frames, e.midis[0]!, on + 0.03, end) > 0.35
        if (ok) right++
        else r.problems.push({ start: on - 0.1, end: on + 0.4, kind: 'pitch', severity: 0.7 })
        status = ok ? 'hit' : 'wrongPitch'
      }
    } else if (e.midis.length > 1) {
      const from = Math.round((on + 0.03) * sr)
      const seg = x.subarray(from, from + Math.round(Math.min(0.8, Math.max(0.25, e.duration)) * sr))
      if (seg.length > sr * 0.15) {
        const c = chroma(seg, sr)
        const v = new Array<number>(12).fill(0)
        for (let f = 0; f < c.frames; f++) for (let k = 0; k < 12; k++) v[k]! += c.data[f * 12 + k]!
        const pcs = [...new Set(e.midis.map(mod12))]
        const norm = Math.hypot(...v) || 1
        const fit = (q: number[]) => chordTemplate(q).reduce((a, w, k) => a + (w * v[k]!) / norm, 0)
        let rival = 0
        for (let root = 0; root < 12; root++)
          for (const third of [3, 4]) rival = Math.max(rival, fit([root, root + third, root + 7]))
        const own = fit(pcs)
        checked++
        const ok = own > 0.75 && own > rival - 0.06
        if (ok) right++
        else r.problems.push({ start: on - 0.1, end: on + 0.5, kind: 'pitch', severity: 0.6 })
        status = ok ? 'hit' : 'wrongPitch'
      }
    }
    r.notes.push({ time: on, midis: e.midis, status, errorMs: err, playedMidi: played })
  })
  const n = errors.length
  const conf = clamp(n / 12, 0.2, 1)
  const m = r.metrics
  if (n) {
    m.timingError = metric('timingError', mean(errors.map(Math.abs)), 'ms', 'measured', conf)
    m.timingSpread = metric('timingSpread', std(errors), 'ms', 'measured', conf)
    m.timingBias = metric(
      'timingBias',
      opts.latencyMs === undefined ? 0 : mean(errors),
      'ms',
      'measured',
      opts.latencyMs === undefined ? 0 : conf,
    )
  }
  m.missed = metric('missed', (100 * missed) / exp.length, '%', 'estimated', 0.8)
  const first = times[0]! + base - win
  const last = times[times.length - 1]! + base + win
  const used = new Set(pairs)
  const extra = r.onsets.filter((t, j) => t >= first && t <= last && !used.has(j)).length
  m.extra = metric('extra', (100 * extra) / exp.length, '%', 'estimated', 0.6)
  if (checked)
    m.noteAccuracy = metric(
      'noteAccuracy',
      (100 * right) / checked,
      '%',
      'estimated',
      clamp(checked / exp.length, 0, 1) * 0.9,
    )
  if (changes.length)
    m.transitions = metric('transitions', mean(changes), 'ms', 'measured', clamp(changes.length / 8, 0.2, 1))
  if (n >= 6) {
    // drift = slope of the timing error over the take, expressed as % of tempo
    const ts = r.notes.filter((q) => q.errorMs !== null)
    m.tempoDrift = metric(
      'tempoDrift',
      Math.abs(
        slope(
          ts.map((q) => q.time),
          ts.map((q) => q.errorMs! / 1000),
        ),
      ) * 100,
      '%',
      'measured',
      conf,
    )
  }
  const lens = r.notes.flatMap((q, i) => {
    if (q.errorMs === null || exp[i]!.midis.length !== 1) return []
    const d = r.detected.find((k) => Math.abs(k.start - q.time) < 0.08)
    return d ? [(d.end - d.start) / exp[i]!.duration] : []
  })
  if (lens.length > 3) m.durationRatio = metric('durationRatio', mean(lens) * 100, '%', 'estimated', 0.6)
  if (opts.bpm) m.tempo = metric('tempo', opts.bpm, 'BPM', 'measured', 1)
}

function freeForm(x: Float32Array, sr: number, r: PerformanceReport): void {
  const tempo = estimateTempo(x, sr)
  if (tempo.bpm && tempo.confidence > 0.12) {
    r.bpm = tempo.bpm
    r.metrics.tempo = metric('tempo', tempo.bpm, 'BPM', 'estimated', tempo.confidence)
    // distance of each onset from the nearest sixteenth between tracked beats
    const err: { t: number; ms: number }[] = []
    for (const t of r.onsets) {
      const i = tempo.beats.findIndex((b) => b > t)
      if (i <= 0) continue
      const a = tempo.beats[i - 1]!
      const len = tempo.beats[i]! - a
      const g = len / 4
      const d = (t - a) / g
      err.push({ t, ms: (d - Math.round(d)) * g * 1000 })
    }
    if (err.length > 5) {
      const bias = median(err.map((e) => e.ms))
      const centred = err.map((e) => ({ t: e.t, ms: e.ms - bias }))
      r.metrics.timingSpread = metric(
        'timingSpread',
        std(centred.map((e) => e.ms)),
        'ms',
        'estimated',
        tempo.confidence,
      )
      r.metrics.timingError = metric(
        'timingError',
        mean(centred.map((e) => Math.abs(e.ms))),
        'ms',
        'estimated',
        tempo.confidence,
      )
      for (const e of centred)
        if (Math.abs(e.ms) > 40)
          r.problems.push({
            start: e.t - 0.2,
            end: e.t + 0.3,
            kind: 'timing',
            severity: clamp(Math.abs(e.ms) / 90, 0, 1),
          })
    }
    if (tempo.beats.length > 10) {
      const per = tempo.beats.slice(1).map((b, i) => 60 / (b - tempo.beats[i]!))
      const k = Math.floor(per.length / 3)
      const drift = (Math.abs(median(per.slice(-k)) - median(per.slice(0, k))) / tempo.bpm) * 100
      r.metrics.tempoDrift = metric('tempoDrift', drift, '%', 'estimated', tempo.confidence)
    }
  }
  const on = [0, ...r.onsets]
  const typical = median(r.onsets.slice(1).map((t, i) => t - r.onsets[i]!))
  const lv = frameLevels(x, sr)
  const top = Math.max(...lv)
  let pauses = 0
  for (let i = 1; i < on.length - 1; i++) {
    const gap = on[i + 1]! - on[i]!
    if (gap < Math.max(1, typical * 3)) continue
    const seg = lv.subarray(Math.floor(on[i]! / 0.02), Math.floor(on[i + 1]! / 0.02))
    const quiet = seg.filter((v) => v < top - 35).length * 0.02
    if (quiet > 0.5) {
      pauses++
      r.problems.push({ start: on[i]!, end: on[i + 1]!, kind: 'pause', severity: clamp(quiet / 2, 0.3, 1) })
    }
  }
  r.metrics.pauses = metric('pauses', pauses, '', 'estimated', 0.7)
}

function common(x: Float32Array, sr: number, r: PerformanceReport): void {
  if (r.monophonic && r.detected.length > 2) {
    const off = median(r.detected.map((n) => n.cents))
    r.metrics.pitchError = metric(
      'pitchError',
      mean(r.detected.map((n) => Math.abs(n.cents - off))),
      'cents',
      'measured',
      clamp(r.detected.length / 10, 0.2, 1),
    )
    for (const n of r.detected)
      if (Math.abs(n.cents - off) > 28 && n.end - n.start > 0.15)
        r.problems.push({
          start: n.start,
          end: n.end,
          kind: 'pitch',
          severity: clamp(Math.abs(n.cents - off) / 50, 0, 1),
        })
    const fr = trackPitch(x, sr, { minHz: 60, maxHz: 1400, hop: Math.round(sr * 0.01) })
    const wob = r.detected
      .filter((n) => n.end - n.start > 0.25)
      .map((n) => {
        const seg = fr
          .filter((f) => f.hz && f.time > n.start + 0.06 && f.time < n.end - 0.03)
          .map((f) => 1200 * Math.log2(f.hz))
        return std(seg)
      })
    if (wob.length > 1)
      r.metrics.pitchStability = metric(
        'pitchStability',
        median(wob),
        'cents',
        'measured',
        clamp(wob.length / 6, 0.2, 1),
      )
  }
  const peaks = r.onsets.map((t) => {
    let e = 0
    const a = Math.round(t * sr)
    const b = Math.min(x.length, a + Math.round(sr * 0.06))
    for (let i = a; i < b; i++) e += x[i]! * x[i]!
    return gainToDb(Math.sqrt(e / Math.max(1, b - a)))
  })
  const m = median(peaks)
  r.metrics.dynamics = metric(
    'dynamics',
    std(peaks.filter((p) => p > m - 30)),
    'dB',
    'measured',
    clamp(peaks.length / 12, 0.2, 1),
  )
  peaks.forEach((p, i) => {
    if (Math.abs(p - m) > 9 && p > m - 30)
      r.problems.push({
        start: r.onsets[i]! - 0.1,
        end: r.onsets[i]! + 0.3,
        kind: 'dynamics',
        severity: clamp(Math.abs(p - m) / 20, 0, 1),
      })
  })
}

function nearest(sorted: number[], t: number): number {
  let d = Infinity
  for (const s of sorted) d = Math.min(d, Math.abs(s - t))
  return d
}

/** Order-preserving assignment of played onsets to expected times that maximises matches, then closeness. */
function matchMonotonic(expected: number[], played: number[], win: number): number[] {
  const n = expected.length
  const m = played.length
  const dp = Array.from({ length: n + 1 }, () => new Float64Array(m + 1))
  for (let i = 1; i <= n; i++)
    for (let j = 1; j <= m; j++) {
      const d = Math.abs(expected[i - 1]! - played[j - 1]!)
      const take = d <= win ? dp[i - 1]![j - 1]! + 2 - d / win : -1
      dp[i]![j] = Math.max(dp[i - 1]![j]!, dp[i]![j - 1]!, take)
    }
  const out = new Array<number>(n).fill(-1)
  let i = n
  let j = m
  while (i > 0 && j > 0) {
    if (dp[i]![j] === dp[i - 1]![j]) i--
    else if (dp[i]![j] === dp[i]![j - 1]) j--
    else out[--i] = --j
  }
  return out
}

function slope(x: number[], y: number[]): number {
  const mx = mean(x)
  const my = mean(y)
  let n = 0
  let d = 0
  for (let i = 0; i < x.length; i++) {
    n += (x[i]! - mx) * (y[i]! - my)
    d += (x[i]! - mx) ** 2
  }
  return d ? n / d : 0
}

function mergeProblems(p: Problem[]): Problem[] {
  const s = p.map((q) => ({ ...q, start: Math.max(0, q.start) })).sort((a, b) => a.start - b.start)
  const out: Problem[] = []
  for (const q of s) {
    const last = out.findLast((o) => o.kind === q.kind)
    if (last && q.start - last.end < 0.4) {
      last.end = Math.max(last.end, q.end)
      last.severity = Math.max(last.severity, q.severity)
    } else out.push(q)
  }
  return out
    .sort((a, b) => b.severity * (b.end - b.start + 0.5) - a.severity * (a.end - a.start + 0.5))
    .slice(0, 12)
}
