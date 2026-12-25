import { Biquad } from './biquad'
import { resampleRatio } from './resample'
import { gainToDb, peak } from './util'

/** Two-stage K-weighting from ITU-R BS.1770, re-derived per sample rate. */
function kWeight(x: Float32Array, sr: number): Float32Array {
  const y = x.slice()
  const design = (f0: number, Q: number, shelf: boolean) => {
    const K = Math.tan((Math.PI * f0) / sr)
    const bq = new Biquad()
    const a0 = 1 + K / Q + K * K
    if (shelf) {
      const Vh = Math.pow(10, 3.999843853973347 / 20)
      const Vb = Math.pow(Vh, 0.4996667741545416)
      bq.b0 = (Vh + (Vb * K) / Q + K * K) / a0
      bq.b1 = (2 * (K * K - Vh)) / a0
      bq.b2 = (Vh - (Vb * K) / Q + K * K) / a0
    } else {
      bq.b0 = 1
      bq.b1 = -2
      bq.b2 = 1
    }
    bq.a1 = (2 * (K * K - 1)) / a0
    bq.a2 = (1 - K / Q + K * K) / a0
    return bq
  }
  design(1681.974450955533, 0.7071752369554196, true).process(y)
  design(38.13547087602444, 0.5003270373238773, false).process(y)
  return y
}

export interface Loudness {
  /** Integrated loudness, LUFS; -Infinity for silence. */
  integrated: number
  /** Max short-term (3 s) loudness. */
  shortTermMax: number
  /** Loudness range (LU), EBU Tech 3342. */
  range: number
  truePeakDb: number
  samplePeakDb: number
}

export function measureLoudness(channels: Float32Array[], sr: number): Loudness {
  const n = channels[0]?.length ?? 0
  const hop = Math.round(sr * 0.1)
  const steps = Math.floor(n / hop)
  const pow = new Float64Array(steps)
  // mono is measured as dual-mono, i.e. as it will be heard on two speakers
  const dual = channels.length === 1 ? 2 : 1
  for (const c of channels) {
    const w = kWeight(c, sr)
    for (let s = 0; s < steps; s++) {
      let e = 0
      for (let i = s * hop; i < (s + 1) * hop; i++) e += w[i]! * w[i]!
      pow[s]! += (e / hop) * dual
    }
  }
  const blocks = (len: number) => {
    const out: number[] = []
    for (let s = 0; s + len <= steps; s++) {
      let e = 0
      for (let i = 0; i < len; i++) e += pow[s + i]!
      out.push(e / len)
    }
    return out
  }
  const lufs = (p: number) => (p > 0 ? -0.691 + 10 * Math.log10(p) : -Infinity)
  const avg = (a: number[]) => a.reduce((s, v) => s + v, 0) / (a.length || 1)
  const gated = (b: number[], rel: number) => {
    const abs = b.filter((p) => lufs(p) > -70)
    if (!abs.length) return []
    const g = lufs(avg(abs)) + rel
    return abs.filter((p) => lufs(p) > g)
  }
  let m = blocks(4)
  if (!m.length && steps) m = [avg([...pow])]
  const g = gated(m, -10)
  const st = blocks(30)
  const stg = gated(st, -20)
    .map(lufs)
    .sort((a, b) => a - b)
  const pct = (q: number) => stg[Math.round(q * (stg.length - 1))] ?? 0
  let tp = 0
  let sp = 0
  for (const c of channels) {
    sp = Math.max(sp, peak(c))
    tp = Math.max(tp, truePeak(c))
  }
  return {
    integrated: g.length ? lufs(avg(g)) : -Infinity,
    shortTermMax: st.length
      ? lufs(st.reduce((a, b) => Math.max(a, b), 0))
      : g.length
        ? lufs(avg(g))
        : -Infinity,
    range: stg.length > 1 ? pct(0.95) - pct(0.1) : 0,
    truePeakDb: gainToDb(tp),
    samplePeakDb: gainToDb(sp),
  }
}

/** 4× oversampled peak. Only neighbourhoods of high samples are oversampled to keep it fast. */
export function truePeak(x: Float32Array): number {
  const sp = peak(x)
  if (sp === 0) return 0
  const thr = sp * 0.7
  let tp = sp
  const block = 512
  const pad = 32
  for (let s = 0; s < x.length; s += block) {
    let hot = false
    for (let i = s; i < Math.min(x.length, s + block); i++)
      if (Math.abs(x[i]!) >= thr) {
        hot = true
        break
      }
    if (!hot) continue
    const seg = new Float32Array(block + pad * 2)
    for (let i = 0; i < seg.length; i++) seg[i] = x[s - pad + i] ?? 0
    const up = resampleRatio(seg, 4)
    for (let i = pad * 4; i < (pad + block) * 4; i++) tp = Math.max(tp, Math.abs(up[i]!))
  }
  return tp
}
