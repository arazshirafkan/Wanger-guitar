import { getFFT, hann } from './fft'
import type { Progress } from './util'
import { clamp } from './util'

export type StemName = 'vocals' | 'drums' | 'bass' | 'other'
export const STEM_NAMES: StemName[] = ['vocals', 'drums', 'bass', 'other']

/**
 * Model-free separation. Percussive energy is split off with median filtering (Fitzgerald 2010), low harmonic
 * content becomes "bass", and centre-panned harmonic mid-range becomes "vocals" (stereo input only).
 * Masks sum to one, so the four stems always add back up to the original.
 */
export function separateDsp(
  channels: Float32Array[],
  sr: number,
  onProgress?: Progress,
): Record<StemName, Float32Array[]> {
  const size = sr > 60000 ? 8192 : 4096
  const hop = size / 4
  const bins = size / 2 + 1
  const n = channels[0]!.length
  const stereo = channels.length > 1
  const fft = getFFT(size)
  const w = hann(size)
  const frames = Math.ceil(n / hop) + 3
  const nch = stereo ? 2 : 1
  const mk = () => Array.from({ length: nch }, () => new Float32Array(n))
  const out: Record<StemName, Float32Array[]> = { vocals: mk(), drums: mk(), bass: mk(), other: mk() }
  const TW = 17
  const FW = 17
  const half = TW >> 1
  // ring of spectra around the current frame keeps memory constant for long files
  const ring = Array.from({ length: TW }, () => ({
    f: -1,
    re: [new Float64Array(size), new Float64Array(size)],
    im: [new Float64Array(size), new Float64Array(size)],
    mag: new Float64Array(bins),
  }))
  const slot = (f: number) => ring[((f % TW) + TW) % TW]!
  const load = (f: number) => {
    const s = slot(f)
    s.f = f
    const start = f * hop - size / 2
    s.mag.fill(0)
    for (let c = 0; c < nch; c++) {
      const x = channels[c]!
      const re = s.re[c]!
      const im = s.im[c]!
      for (let i = 0; i < size; i++) {
        const p = start + i
        re[i] = p >= 0 && p < n ? x[p]! * w[i]! : 0
      }
      im.fill(0)
      fft.forward(re, im)
      for (let b = 0; b < bins; b++) s.mag[b]! += Math.hypot(re[b]!, im[b]!) / nch
    }
  }
  for (let f = -half; f < half; f++) load(f)
  const tb = new Float64Array(TW)
  const fb = new Float64Array(FW)
  const med = (a: Float64Array) => {
    for (let i = 1; i < a.length; i++) {
      const v = a[i]!
      let j = i - 1
      while (j >= 0 && a[j]! > v) {
        a[j + 1] = a[j]!
        j--
      }
      a[j + 1] = v
    }
    return a[a.length >> 1]!
  }
  const hz = sr / size
  const re = new Float64Array(size)
  const im = new Float64Array(size)
  const masks: Record<StemName, Float64Array> = {
    vocals: new Float64Array(bins),
    drums: new Float64Array(bins),
    bass: new Float64Array(bins),
    other: new Float64Array(bins),
  }
  const norm = 1.5 // Hann² at 75 % overlap
  for (let f = 0; f < frames; f++) {
    load(f + half)
    const s = slot(f)
    for (let b = 0; b < bins; b++) {
      for (let k = 0; k < TW; k++) tb[k] = ring[k]!.mag[b]!
      const h = med(tb) ** 2
      for (let k = 0; k < FW; k++) fb[k] = s.mag[clamp(b + k - (FW >> 1), 0, bins - 1)]!
      const p = med(fb) ** 2
      const perc = p / (h + p + 1e-15)
      const harm = 1 - perc
      const freq = b * hz
      const low = 1 / (1 + (freq / 170) ** 6)
      let centre = 0
      if (stereo) {
        const lr = s.re[0]![b]!
        const li = s.im[0]![b]!
        const rr = s.re[1]![b]!
        const ri = s.im[1]![b]!
        const e = lr * lr + li * li + rr * rr + ri * ri
        const sim = e > 1e-14 ? (2 * (lr * rr + li * ri)) / e : 0
        centre = clamp((sim - 0.8) / 0.18, 0, 1) * (freq > 8000 ? 0.5 : 1)
      }
      masks.drums[b] = perc
      masks.bass[b] = harm * low
      masks.vocals[b] = harm * (1 - low) * centre
      masks.other[b] = harm * (1 - low) * (1 - centre)
    }
    const start = f * hop - size / 2
    for (const name of STEM_NAMES) {
      const m = masks[name]
      for (let c = 0; c < nch; c++) {
        const sr0 = s.re[c]!
        const si0 = s.im[c]!
        for (let b = 0; b < bins; b++) {
          re[b] = sr0[b]! * m[b]!
          im[b] = si0[b]! * m[b]!
          if (b > 0 && b < size / 2) {
            re[size - b] = re[b]!
            im[size - b] = -im[b]!
          }
        }
        im[0] = im[size / 2] = 0
        fft.inverse(re, im)
        const o = out[name][c]!
        for (let i = Math.max(0, -start); i < size && start + i < n; i++)
          o[start + i]! += (re[i]! * w[i]!) / norm
      }
    }
    if (onProgress && f % 16 === 0) onProgress(f / frames)
  }
  return out
}
