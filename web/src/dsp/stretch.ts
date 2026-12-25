import { getFFT, hann } from './fft'
import { resampleRatio } from './resample'
import type { Progress } from './util'

/**
 * Phase-vocoder time stretch with identity phase locking (Laroche & Dolson 1999) and
 * phase reset on transients. `rate` > 1 plays faster (shorter output). All channels share
 * phase rotations from the mid signal so the stereo image is kept.
 */
export function timeStretch(channels: Float32Array[], rate: number, onProgress?: Progress): Float32Array[] {
  if (Math.abs(rate - 1) < 1e-4) return channels.map((c) => c.slice())
  const size = 4096
  const hs = size / 4
  const ha = hs * rate
  const len = channels[0]!.length
  const outLen = Math.round(len / rate)
  const bins = size / 2 + 1
  const fft = getFFT(size)
  const win = hann(size)
  const nch = channels.length
  const re = channels.map(() => new Float64Array(size))
  const im = channels.map(() => new Float64Array(size))
  const mr = new Float64Array(size)
  const mi = new Float64Array(size)
  const mag = new Float64Array(bins)
  const prevMag = new Float64Array(bins)
  const ph = new Float64Array(bins)
  const prevPh = new Float64Array(bins)
  const synth = new Float64Array(bins)
  const rot = new Float64Array(bins)
  const out = channels.map(() => new Float64Array(outLen + size * 2))
  const norm = new Float64Array(outLen + size * 2)
  const frames = Math.ceil(outLen / hs) + 2
  const TAU = Math.PI * 2
  // phase reference: mid, or side when the channels are predominantly out of phase
  let dot = 0
  if (nch > 1) for (let i = 0; i < len; i += 7) dot += channels[0]![i]! * channels[1]![i]!
  const sign = dot < 0 ? -1 : 1
  let prevStart = 0
  for (let f = 0; f < frames; f++) {
    const start = Math.round(f * ha) - size / 2
    mr.fill(0)
    mi.fill(0)
    for (let c = 0; c < nch; c++) {
      const x = channels[c]!
      const r = re[c]!
      const m = im[c]!
      for (let i = 0; i < size; i++) {
        const p = start + i
        r[i] = p >= 0 && p < len ? x[p]! * win[i]! : 0
      }
      m.fill(0)
      fft.forward(r, m)
      for (let b = 0; b < bins; b++) {
        const g = c === 0 ? 1 : sign
        mr[b]! += g * r[b]!
        mi[b]! += g * m[b]!
      }
    }
    let flux = 0
    let total = 1e-9
    for (let b = 0; b < bins; b++) {
      // energy sum over channels avoids losing side content; phase comes from mid
      let e = 0
      for (let c = 0; c < nch; c++) e += re[c]![b]! ** 2 + im[c]![b]! ** 2
      mag[b] = Math.sqrt(e)
      ph[b] = Math.atan2(mi[b]!, mr[b]!)
      flux += Math.max(0, mag[b]! - prevMag[b]!)
      total += mag[b]!
    }
    const actual = Math.max(1, start - prevStart)
    if (f === 0 || flux / total > 0.55) {
      synth.set(ph)
      rot.fill(0)
    } else {
      // propagate phases at peaks, lock the surrounding bins to them
      let regionStart = 0
      let prevPeak = -1
      const assign = (peak: number, from: number, to: number) => {
        const w = (TAU * peak) / size
        let d = ph[peak]! - prevPh[peak]! - w * actual
        d -= TAU * Math.round(d / TAU)
        const target = synth[peak]! + (w + d / actual) * hs
        const theta = target - ph[peak]!
        for (let b = from; b < to; b++) rot[b] = theta
      }
      for (let b = 2; b < bins - 2; b++) {
        const m = mag[b]!
        if (m > mag[b - 1]! && m > mag[b - 2]! && m >= mag[b + 1]! && m >= mag[b + 2]!) {
          if (prevPeak >= 0) {
            let valley = prevPeak
            for (let k = prevPeak; k < b; k++) if (mag[k]! < mag[valley]!) valley = k
            assign(prevPeak, regionStart, valley)
            regionStart = valley
          }
          prevPeak = b
        }
      }
      if (prevPeak >= 0) assign(prevPeak, regionStart, bins)
      else rot.fill(0)
      for (let b = 0; b < bins; b++) synth[b] = ph[b]! + rot[b]!
    }
    prevPh.set(ph)
    prevMag.set(mag)
    prevStart = start
    const at = f * hs
    for (let c = 0; c < nch; c++) {
      const r = re[c]!
      const m = im[c]!
      for (let b = 0; b < bins; b++) {
        const cr = Math.cos(rot[b]!)
        const ci = Math.sin(rot[b]!)
        const a = r[b]! * cr - m[b]! * ci
        const d = r[b]! * ci + m[b]! * cr
        r[b] = a
        m[b] = d
        if (b > 0 && b < size / 2) {
          r[size - b] = a
          m[size - b] = -d
        }
      }
      m[0] = 0
      m[size / 2] = 0
      fft.inverse(r, m)
      const o = out[c]!
      for (let i = 0; i < size; i++) o[at + i]! += r[i]! * win[i]!
    }
    for (let i = 0; i < size; i++) norm[at + i]! += win[i]! * win[i]!
    if (onProgress && f % 32 === 0) onProgress(f / frames)
  }
  return out.map((o) => {
    const y = new Float32Array(outLen)
    for (let i = 0; i < outLen; i++) {
      const p = i + size / 2
      y[i] = norm[p]! > 1e-4 ? o[p]! / norm[p]! : 0
    }
    return y
  })
}

/** Pitch shift without changing duration: stretch, then resample. Formants move with the pitch. */
export function pitchShift(
  channels: Float32Array[],
  semitones: number,
  onProgress?: Progress,
): Float32Array[] {
  if (Math.abs(semitones) < 1e-4) return channels.map((c) => c.slice())
  const r = Math.pow(2, semitones / 12)
  const n = channels[0]!.length
  return timeStretch(channels, 1 / r, onProgress).map((c) => resampleRatio(c, 1 / r, n))
}

export function stretchAndShift(
  channels: Float32Array[],
  rate: number,
  semitones: number,
  onProgress?: Progress,
): Float32Array[] {
  const r = Math.pow(2, semitones / 12)
  const n = Math.round(channels[0]!.length / rate)
  const s = timeStretch(channels, rate / r, onProgress)
  return Math.abs(r - 1) < 1e-5 ? s : s.map((c) => resampleRatio(c, 1 / r, n))
}
