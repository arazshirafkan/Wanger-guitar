import { spectrogram } from './fft'
import { clamp, mean, median } from './util'

export interface OnsetEnvelope {
  env: Float32Array
  rate: number
}

/** Log-compressed, half-wave rectified spectral flux. */
export function onsetEnvelope(x: Float32Array, sampleRate: number): OnsetEnvelope {
  const size = sampleRate > 60000 ? 2048 : 1024
  const hop = Math.round(sampleRate / 200)
  const s = spectrogram(x, sampleRate, size, hop)
  const env = new Float32Array(s.frames)
  let top = 1e-9
  for (let i = 0; i < s.mag.length; i++) if (s.mag[i]! > top) top = s.mag[i]!
  const k = 1000 / top
  let prev = new Float32Array(s.bins)
  let cur = new Float32Array(s.bins)
  for (let f = 0; f < s.frames; f++) {
    let sum = 0
    for (let b = 1; b < s.bins; b++) {
      cur[b] = Math.log1p(k * s.mag[f * s.bins + b]!)
      const d = cur[b]! - prev[b]!
      if (d > 0) sum += d
    }
    env[f] = f === 0 ? 0 : sum / s.bins
    ;[prev, cur] = [cur, prev]
  }
  return { env, rate: sampleRate / hop }
}

/** Onset times in seconds, by adaptive peak picking then refinement to the steepest energy rise. */
export function detectOnsets(x: Float32Array, sampleRate: number, sensitivity = 0.5): number[] {
  const { env, rate } = onsetEnvelope(x, sampleRate)
  let maxEnv = 0
  for (const v of env) maxEnv = Math.max(maxEnv, v)
  if (maxEnv < 0.02) return []
  const floor = maxEnv * (0.22 - 0.16 * sensitivity)
  const r = Math.round(rate * 0.1)
  const out: number[] = []
  let last = -1
  for (let i = 1; i < env.length - 1; i++) {
    const v = env[i]!
    let isMax = true
    for (let j = Math.max(0, i - 6); j <= Math.min(env.length - 1, i + 6); j++)
      if (env[j]! > v || (env[j] === v && j < i)) {
        isMax = false
        break
      }
    if (!isMax) continue
    const local = env.subarray(Math.max(0, i - r), Math.min(env.length, i + r))
    if (v < floor + median(local) * 1.6) continue
    const t = refineOnset(x, sampleRate, i / rate)
    if (last >= 0 && t - last < 0.045) continue
    out.push(t)
    last = t
  }
  return out
}

function refineOnset(x: Float32Array, sr: number, t: number): number {
  const step = Math.max(1, Math.round(sr * 0.001))
  const from = Math.max(0, Math.round((t - 0.022) * sr))
  const to = Math.min(x.length - step, Math.round((t + 0.022) * sr))
  const e: number[] = []
  for (let p = from; p < to; p += step) {
    let s = 0
    for (let i = 0; i < step * 3; i++) s += (x[p + i] ?? 0) ** 2
    e.push(Math.log(s + 1e-9))
  }
  let best = 0
  let bestRise = -Infinity
  for (let i = 3; i < e.length; i++) {
    const rise = e[i]! - e[i - 3]!
    if (rise > bestRise) {
      bestRise = rise
      best = i
    }
  }
  return bestRise > 0.7 ? (from + best * step) / sr : t
}

export interface TempoEstimate {
  bpm: number
  /** 0..1 relative strength of the periodicity. */
  confidence: number
  candidates: number[]
  beats: number[]
}

export function estimateTempo(x: Float32Array, sampleRate: number, minBpm = 55, maxBpm = 200): TempoEstimate {
  const { env, rate } = onsetEnvelope(x, sampleRate)
  const none = { bpm: 0, confidence: 0, candidates: [], beats: [] }
  if (env.length < rate * 3) return none
  const m = mean(env)
  const e = Float32Array.from(env, (v) => v - m)
  const maxLag = Math.min(env.length - 1, Math.ceil((60 / minBpm) * rate * 4))
  const ac = new Float64Array(maxLag + 2)
  for (let lag = 0; lag <= maxLag; lag++) {
    let s = 0
    for (let i = 0; i + lag < e.length; i++) s += e[i]! * e[i + lag]!
    ac[lag] = s / (e.length - lag)
  }
  if (ac[0]! <= 1e-9) return none
  const at = (lag: number) => {
    const k = Math.floor(lag)
    return k + 1 > maxLag ? 0 : ac[k]! + (ac[k + 1]! - ac[k]!) * (lag - k)
  }
  const scored: { bpm: number; score: number }[] = []
  for (let bpm = minBpm; bpm <= maxBpm; bpm += 0.25) {
    const lag = (60 / bpm) * rate
    // reinforcement at half, double and quadruple the beat, log-normal preference around 115 BPM
    const comb = at(lag) + 0.5 * at(lag / 2) + 0.5 * at(lag * 2) + 0.25 * at(lag * 4)
    const prior = Math.exp(-0.5 * (Math.log2(bpm / 115) / 0.6) ** 2)
    scored.push({ bpm, score: comb * prior })
  }
  const peaks = scored
    .filter(
      (s, i) =>
        s.score > (scored[i - 1]?.score ?? -1) && s.score >= (scored[i + 1]?.score ?? -1) && s.score > 0,
    )
    .sort((a, b) => b.score - a.score)
  if (!peaks.length) return none
  const top = peaks[0]!
  const beats = trackBeats(e, rate, top.bpm)
  let bpm = top.bpm
  if (beats.length > 7) {
    // least-squares slope over beat index is finer than the lag resolution
    const n = beats.length
    const mi = (n - 1) / 2
    const mt = mean(beats)
    let num = 0
    let den = 0
    beats.forEach((t, i) => {
      num += (i - mi) * (t - mt)
      den += (i - mi) ** 2
    })
    const fit = 60 / (num / den)
    if (Math.abs(fit / bpm - 1) < 0.04) bpm = fit
  }
  return {
    bpm,
    confidence: clamp(at((60 / top.bpm) * rate) / ac[0]!, 0, 1),
    // half and double time are always offered: the octave is a musical choice the signal cannot settle
    candidates: [bpm, bpm * 2, bpm / 2, ...peaks.slice(1, 3).map((p) => p.bpm)]
      .filter((b) => b >= minBpm * 0.8 && b <= maxBpm * 1.2)
      .map((b) => Math.round(b * 10) / 10),
    beats,
  }
}

/** Ellis (2007) dynamic-programming beat tracker. */
function trackBeats(env: Float32Array, rate: number, bpm: number): number[] {
  const period = (60 / bpm) * rate
  const n = env.length
  const score = new Float64Array(n)
  const back = new Int32Array(n).fill(-1)
  const lo = Math.round(period / 2)
  const hi = Math.round(period * 2)
  let sd = 0
  for (const v of env) sd += v * v
  sd = Math.sqrt(sd / n) || 1
  for (let i = 0; i < n; i++) {
    let best = 0
    let arg = -1
    for (let lag = lo; lag <= hi && lag <= i; lag++) {
      const s = score[i - lag]! - 100 * Math.log(lag / period) ** 2
      if (s > best) {
        best = s
        arg = i - lag
      }
    }
    score[i] = env[i]! / sd + best
    back[i] = arg
  }
  let end = n - 1
  for (let i = Math.max(0, n - hi); i < n; i++) if (score[i]! > score[end]!) end = i
  const beats: number[] = []
  for (let i = end; i >= 0; i = back[i]!) beats.push(i / rate)
  return beats.reverse()
}
