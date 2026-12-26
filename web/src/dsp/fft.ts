/** In-place radix-2 complex FFT with precomputed tables. */
export class FFT {
  readonly size: number
  private readonly cos: Float64Array
  private readonly sin: Float64Array
  private readonly rev: Uint32Array

  constructor(size: number) {
    if (size < 2 || (size & (size - 1)) !== 0) throw new Error(`FFT size must be a power of two, got ${size}`)
    this.size = size
    this.cos = new Float64Array(size / 2)
    this.sin = new Float64Array(size / 2)
    for (let i = 0; i < size / 2; i++) {
      this.cos[i] = Math.cos((2 * Math.PI * i) / size)
      this.sin[i] = Math.sin((2 * Math.PI * i) / size)
    }
    this.rev = new Uint32Array(size)
    const bits = Math.log2(size)
    for (let i = 0; i < size; i++) {
      let r = 0
      for (let b = 0; b < bits; b++) if (i & (1 << b)) r |= 1 << (bits - 1 - b)
      this.rev[i] = r
    }
  }

  forward(re: Float64Array, im: Float64Array): void {
    this.run(re, im, 1)
  }

  /** Inverse transform, scaled by 1/N. */
  inverse(re: Float64Array, im: Float64Array): void {
    this.run(re, im, -1)
    const s = 1 / this.size
    for (let i = 0; i < this.size; i++) {
      re[i]! *= s
      im[i]! *= s
    }
  }

  private run(re: Float64Array, im: Float64Array, dir: 1 | -1): void {
    const n = this.size
    const { rev, cos, sin } = this
    for (let i = 0; i < n; i++) {
      const j = rev[i]!
      if (j > i) {
        const tr = re[i]!
        re[i] = re[j]!
        re[j] = tr
        const ti = im[i]!
        im[i] = im[j]!
        im[j] = ti
      }
    }
    for (let len = 2; len <= n; len <<= 1) {
      const half = len >> 1
      const step = n / len
      for (let i = 0; i < n; i += len) {
        for (let j = 0, k = 0; j < half; j++, k += step) {
          const wr = cos[k]!
          const wi = -dir * sin[k]!
          const a = i + j
          const b = a + half
          const xr = re[b]! * wr - im[b]! * wi
          const xi = re[b]! * wi + im[b]! * wr
          re[b] = re[a]! - xr
          im[b] = im[a]! - xi
          re[a]! += xr
          im[a]! += xi
        }
      }
    }
  }
}

const ffts = new Map<number, FFT>()
export function getFFT(size: number): FFT {
  let f = ffts.get(size)
  if (!f) ffts.set(size, (f = new FFT(size)))
  return f
}

const windows = new Map<number, Float64Array>()
/** Periodic Hann window. */
export function hann(size: number): Float64Array {
  let w = windows.get(size)
  if (!w) {
    w = new Float64Array(size)
    for (let i = 0; i < size; i++) w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size)
    windows.set(size, w)
  }
  return w
}

export function nextPow2(n: number): number {
  let p = 1
  while (p < n) p <<= 1
  return p
}

export interface Spectrogram {
  /** Row-major magnitudes: frames × bins. */
  mag: Float32Array
  frames: number
  bins: number
  size: number
  hop: number
  sampleRate: number
}

/** Magnitude spectrogram; frame i is centred on sample i*hop. */
export function spectrogram(x: Float32Array, sampleRate: number, size: number, hop: number): Spectrogram {
  const fft = getFFT(size)
  const w = hann(size)
  const bins = size / 2 + 1
  const frames = Math.max(1, Math.floor(x.length / hop) + 1)
  const mag = new Float32Array(frames * bins)
  const re = new Float64Array(size)
  const im = new Float64Array(size)
  for (let f = 0; f < frames; f++) {
    const start = f * hop - size / 2
    for (let i = 0; i < size; i++) {
      const p = start + i
      re[i] = p >= 0 && p < x.length ? x[p]! * w[i]! : 0
    }
    im.fill(0)
    fft.forward(re, im)
    const row = f * bins
    for (let b = 0; b < bins; b++) mag[row + b] = Math.hypot(re[b]!, im[b]!)
  }
  return { mag, frames, bins, size, hop, sampleRate }
}

/** STFT resynthesis helper: applies `fn` to every frame's spectrum and overlap-adds the result. */
export function stftProcess(
  x: Float32Array,
  size: number,
  hop: number,
  fn: (re: Float64Array, im: Float64Array, frame: number) => void,
  onProgress?: (p: number) => void,
): Float32Array {
  const fft = getFFT(size)
  const w = hann(size)
  const out = new Float64Array(x.length + size)
  const norm = new Float64Array(x.length + size)
  const re = new Float64Array(size)
  const im = new Float64Array(size)
  const frames = Math.ceil((x.length + size) / hop)
  for (let f = 0; f < frames; f++) {
    const start = f * hop - size / 2
    for (let i = 0; i < size; i++) {
      const p = start + i
      re[i] = p >= 0 && p < x.length ? x[p]! * w[i]! : 0
    }
    im.fill(0)
    fft.forward(re, im)
    fn(re, im, f)
    // enforce conjugate symmetry so the inverse is purely real
    for (let b = 1; b < size / 2; b++) {
      re[size - b] = re[b]!
      im[size - b] = -im[b]!
    }
    im[0] = 0
    im[size / 2] = 0
    fft.inverse(re, im)
    for (let i = 0; i < size; i++) {
      const p = start + i
      if (p < 0 || p >= out.length) continue
      out[p]! += re[i]! * w[i]!
      norm[p]! += w[i]! * w[i]!
    }
    if (onProgress && f % 64 === 0) onProgress(f / frames)
  }
  const y = new Float32Array(x.length)
  for (let i = 0; i < y.length; i++) y[i] = norm[i]! > 1e-6 ? out[i]! / norm[i]! : 0
  return y
}
