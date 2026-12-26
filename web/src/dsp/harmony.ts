import type { Chord } from '@/lib/theory'
import { CHORDS, mod12 } from '@/lib/theory'
import { spectrogram } from './fft'
import { clamp, hzToMidi, mean, median, std } from './util'

export interface Chroma {
  /** frames × 12 */
  data: Float32Array
  bass: Float32Array
  frames: number
  rate: number
  energy: Float32Array
  /** Deviation of the recording from A = 440 Hz, in cents (-50..50). */
  tuningCents: number
}

/** Peak-based chroma: only spectral peaks contribute, after global tuning compensation. */
export function chroma(x: Float32Array, sampleRate: number): Chroma {
  const size = sampleRate > 60000 ? 16384 : 8192
  const hop = Math.round(sampleRate / 10)
  const s = spectrogram(x, sampleRate, size, hop)
  const hz = sampleRate / size
  const lo = Math.max(2, Math.floor(65 / hz))
  const hi = Math.min(s.bins - 2, Math.ceil(2100 / hz))
  const peaks: { f: number; midi: number; mag: number }[][] = []
  const energy = new Float32Array(s.frames)
  let cx = 0
  let cy = 0
  for (let f = 0; f < s.frames; f++) {
    const row = s.mag.subarray(f * s.bins, (f + 1) * s.bins)
    let top = 0
    for (let b = lo; b < hi; b++) {
      top = Math.max(top, row[b]!)
      energy[f]! += row[b]! ** 2
    }
    const list: { f: number; midi: number; mag: number }[] = []
    for (let b = lo; b < hi; b++) {
      const m = row[b]!
      if (m < top * 0.03 || m < row[b - 1]! || m <= row[b + 1]!) continue
      const a = Math.log(row[b - 1]! + 1e-12)
      const c = Math.log(row[b + 1]! + 1e-12)
      const p = Math.log(m + 1e-12)
      const shift = (0.5 * (a - c)) / (a - 2 * p + c || -1)
      const freq = (b + shift) * hz
      const midi = hzToMidi(freq)
      list.push({ f: freq, midi, mag: m })
      if (freq > 150) {
        const ang = 2 * Math.PI * (midi - Math.round(midi))
        cx += m * Math.cos(ang)
        cy += m * Math.sin(ang)
      }
    }
    peaks.push(list)
  }
  const tuning = Math.atan2(cy, cx) / (2 * Math.PI)
  const data = new Float32Array(s.frames * 12)
  const bass = new Float32Array(s.frames * 12)
  peaks.forEach((list, f) => {
    for (const p of list) {
      const midi = p.midi - tuning
      const n = Math.round(midi)
      const w =
        Math.cos(Math.PI * clamp(midi - n, -0.5, 0.5)) ** 2 * Math.sqrt(p.mag) * (p.f > 1000 ? 1000 / p.f : 1)
      data[f * 12 + mod12(n)]! += w
      if (p.f < 180) bass[f * 12 + mod12(n)]! += w
    }
  })
  return { data, bass, frames: s.frames, rate: sampleRate / hop, energy, tuningCents: tuning * 100 }
}

const MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88]
const MINOR = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17]

function corr(a: number[], b: number[]): number {
  const ma = mean(a)
  const mb = mean(b)
  const sa = std(a)
  const sb = std(b)
  if (!sa || !sb) return 0
  let s = 0
  for (let i = 0; i < a.length; i++) s += (a[i]! - ma) * (b[i]! - mb)
  return s / (a.length * sa * sb)
}

export interface KeyEstimate {
  root: number
  mode: 'major' | 'minor'
  /** Correlation with the key profile, 0..1. */
  strength: number
  /** Margin over the runner-up mapped to 0..1. */
  confidence: number
  alternatives: { root: number; mode: 'major' | 'minor'; strength: number }[]
}

/** Krumhansl–Kessler profile matching on the time-averaged chroma. */
export function estimateKey(c: Chroma): KeyEstimate {
  const avg = new Array<number>(12).fill(0)
  for (let f = 0; f < c.frames; f++) {
    let sum = 1e-9
    for (let k = 0; k < 12; k++) sum += c.data[f * 12 + k]!
    if (sum < 1e-6) continue
    for (let k = 0; k < 12; k++) avg[k]! += c.data[f * 12 + k]! / sum
  }
  const all: KeyEstimate['alternatives'] = []
  for (let root = 0; root < 12; root++) {
    const rot = avg.map((_, i) => avg[(i + root) % 12]!)
    all.push(
      { root, mode: 'major', strength: corr(rot, MAJOR) },
      { root, mode: 'minor', strength: corr(rot, MINOR) },
    )
  }
  all.sort((a, b) => b.strength - a.strength)
  const [a, b] = all as [KeyEstimate['alternatives'][0], KeyEstimate['alternatives'][0]]
  return {
    root: a.root,
    mode: a.mode,
    strength: clamp(a.strength, 0, 1),
    confidence: clamp((a.strength - b.strength) / 0.15, 0, 1) * clamp(a.strength / 0.7, 0, 1),
    alternatives: all.slice(1, 4),
  }
}

/** Unit chroma template of a chord including the 3rd and 5th partials every string produces. */
export function chordTemplate(pcs: number[]): number[] {
  const t = new Array<number>(12).fill(0)
  for (const p of pcs) {
    t[mod12(p)]! += 1
    t[mod12(p + 7)]! += 0.35
    t[mod12(p + 4)]! += 0.15
  }
  const n = Math.hypot(...t)
  return t.map((v) => v / n)
}

export interface ChordSpan extends Chord {
  start: number
  end: number
  confidence: number
}

/** Template matching smoothed with a Viterbi pass that penalises chord changes. */
export function detectChords(c: Chroma, types = ['maj', 'min', '7', 'maj7', 'min7', '5']): ChordSpan[] {
  const defs = CHORDS.filter((d) => types.includes(d.id))
  const states: { root: number; type: string; tpl: number[] }[] = []
  for (const d of defs)
    for (let root = 0; root < 12; root++) {
      states.push({ root, type: d.id, tpl: chordTemplate(d.steps.map((s) => root + s)) })
    }
  const N = states.length
  const bias: Record<string, number> = { maj: 0, min: 0, '7': -0.045, maj7: -0.045, min7: -0.045, '5': -0.03 }
  const maxE = Math.max(...c.energy, 1e-12)
  let score = new Float64Array(N)
  const back: Int16Array[] = []
  const obs = new Float32Array(c.frames * N)
  const silent: boolean[] = []
  for (let f = 0; f < c.frames; f++) {
    // three-frame smoothing removes pick transients
    const v = new Array<number>(12).fill(0)
    for (let g = Math.max(0, f - 1); g <= Math.min(c.frames - 1, f + 1); g++)
      for (let k = 0; k < 12; k++) v[k]! += c.data[g * 12 + k]!
    const norm = Math.hypot(...v) || 1
    silent.push(c.energy[f]! < maxE * 1e-5)
    let bTop = 0
    for (let k = 0; k < 12; k++) bTop = Math.max(bTop, c.bass[f * 12 + k]!)
    const next = new Float64Array(N)
    const bp = new Int16Array(N)
    let bestPrev = 0
    for (let i = 1; i < N; i++) if (score[i]! > score[bestPrev]!) bestPrev = i
    for (let i = 0; i < N; i++) {
      const s = states[i]!
      let dot = 0
      for (let k = 0; k < 12; k++) dot += (v[k]! / norm) * s.tpl[k]!
      if (bTop > 0) dot += 0.06 * (c.bass[f * 12 + s.root]! / bTop)
      dot += bias[s.type] ?? 0
      obs[f * N + i] = dot
      const jump = score[bestPrev]! - 0.35
      if (score[i]! >= jump) {
        next[i] = score[i]! + dot
        bp[i] = i
      } else {
        next[i] = jump + dot
        bp[i] = bestPrev
      }
    }
    score = next
    back.push(bp)
  }
  let st = 0
  for (let i = 1; i < N; i++) if (score[i]! > score[st]!) st = i
  const path = new Int16Array(c.frames)
  for (let f = c.frames - 1; f >= 0; f--) {
    path[f] = st
    st = back[f]![st]!
  }
  const out: ChordSpan[] = []
  let from = 0
  for (let f = 1; f <= c.frames; f++) {
    if (f < c.frames && path[f] === path[from] && silent[f] === silent[from]) continue
    if (!silent[from]) {
      const conf: number[] = []
      for (let g = from; g < f; g++) conf.push(obs[g * N + path[from]!]!)
      const s = states[path[from]!]!
      out.push({
        root: s.root,
        type: s.type,
        start: from / c.rate,
        end: f / c.rate,
        confidence: clamp((median(conf) - 0.5) * 2, 0, 1),
      })
    }
    from = f
  }
  return out.filter((s) => s.end - s.start >= 0.2)
}

export interface Section {
  start: number
  end: number
  /** Sections sharing a letter sound alike. */
  label: string
}

/** Foote novelty segmentation on a self-similarity matrix of 1 s chroma + energy features. */
export function detectSections(c: Chroma): Section[] {
  const per = Math.round(c.rate)
  const n = Math.floor(c.frames / per)
  const total = c.frames / c.rate
  if (n < 16) return [{ start: 0, end: total, label: 'A' }]
  const feats: number[][] = []
  const maxE = Math.max(...c.energy, 1e-12)
  for (let i = 0; i < n; i++) {
    const v = new Array<number>(13).fill(0)
    for (let f = i * per; f < (i + 1) * per; f++) {
      for (let k = 0; k < 12; k++) v[k]! += c.data[f * 12 + k]!
      v[12]! += c.energy[f]!
    }
    const nrm = Math.hypot(...v.slice(0, 12)) || 1
    const lvl = clamp(1 + Math.log10(v[12]! / per / maxE + 1e-6) / 4, 0, 1)
    feats.push([...v.slice(0, 12).map((q) => q / nrm), lvl * 1.2])
  }
  const sim = (a: number[], b: number[]) => {
    let d = 0
    for (let k = 0; k < 13; k++) d += (a[k]! - b[k]!) ** 2
    return Math.exp(-d * 2)
  }
  const K = Math.min(8, n >> 2)
  const nov = new Array<number>(n).fill(0)
  for (let i = K; i < n - K; i++) {
    let s = 0
    for (let a = 0; a < K; a++)
      for (let b = 0; b < K; b++) {
        const A = feats[i - 1 - a]!
        const B = feats[i + b]!
        s += sim(A, feats[i - 1 - b]!) + sim(feats[i + a]!, B) - 2 * sim(A, B)
      }
    nov[i] = s / (K * K)
  }
  const thr = mean(nov) + 0.8 * std(nov)
  const cuts = [0]
  for (let i = 1; i < n - 1; i++)
    if (nov[i]! > thr && nov[i]! >= nov[i - 1]! && nov[i]! > nov[i + 1]! && i - cuts[cuts.length - 1]! >= 6)
      cuts.push(i)
  cuts.push(n)
  const centers: number[][] = []
  const out: Section[] = []
  for (let i = 0; i + 1 < cuts.length; i++) {
    const a = cuts[i]!
    const b = cuts[i + 1]!
    const cen = new Array<number>(13).fill(0)
    for (let k = a; k < b; k++) feats[k]!.forEach((q, j) => (cen[j]! += q / (b - a)))
    let id = centers.findIndex((o) => sim(o, cen) > 0.86)
    if (id < 0) id = centers.push(cen) - 1
    out.push({ start: a, end: b === n ? total : b, label: String.fromCharCode(65 + (id % 26)) })
  }
  return out
}
