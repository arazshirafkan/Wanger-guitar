export type FilterType =
  'lowpass' | 'highpass' | 'bandpass' | 'notch' | 'peak' | 'lowshelf' | 'highshelf' | 'allpass'

/** RBJ cookbook biquad, transposed direct form II. */
export class Biquad {
  b0 = 1
  b1 = 0
  b2 = 0
  a1 = 0
  a2 = 0
  private z1 = 0
  private z2 = 0

  set(type: FilterType, freq: number, sampleRate: number, q = Math.SQRT1_2, gainDb = 0): this {
    const w = (2 * Math.PI * Math.min(freq, sampleRate * 0.49)) / sampleRate
    const c = Math.cos(w)
    const s = Math.sin(w)
    const alpha = s / (2 * q)
    const A = Math.pow(10, gainDb / 40)
    let b0 = 1
    let b1 = 0
    let b2 = 0
    let a0 = 1
    let a1 = 0
    let a2 = 0
    switch (type) {
      case 'lowpass':
        b1 = 1 - c
        b0 = b2 = b1 / 2
        a0 = 1 + alpha
        a1 = -2 * c
        a2 = 1 - alpha
        break
      case 'highpass':
        b1 = -(1 + c)
        b0 = b2 = -b1 / 2
        a0 = 1 + alpha
        a1 = -2 * c
        a2 = 1 - alpha
        break
      case 'bandpass':
        b0 = alpha
        b2 = -alpha
        a0 = 1 + alpha
        a1 = -2 * c
        a2 = 1 - alpha
        break
      case 'notch':
        b0 = b2 = 1
        b1 = a1 = -2 * c
        a0 = 1 + alpha
        a2 = 1 - alpha
        break
      case 'allpass':
        b0 = a2 = 1 - alpha
        b1 = a1 = -2 * c
        b2 = a0 = 1 + alpha
        break
      case 'peak':
        b0 = 1 + alpha * A
        b1 = a1 = -2 * c
        b2 = 1 - alpha * A
        a0 = 1 + alpha / A
        a2 = 1 - alpha / A
        break
      case 'lowshelf':
      case 'highshelf': {
        const k = 2 * Math.sqrt(A) * alpha
        const d = type === 'lowshelf' ? 1 : -1
        b0 = A * (A + 1 - d * (A - 1) * c + k)
        b1 = d * 2 * A * (A - 1 - d * (A + 1) * c)
        b2 = A * (A + 1 - d * (A - 1) * c - k)
        a0 = A + 1 + d * (A - 1) * c + k
        a1 = -d * 2 * (A - 1 + d * (A + 1) * c)
        a2 = A + 1 + d * (A - 1) * c - k
      }
    }
    this.b0 = b0 / a0
    this.b1 = b1 / a0
    this.b2 = b2 / a0
    this.a1 = a1 / a0
    this.a2 = a2 / a0
    return this
  }

  tick(input: number): number {
    // an inaudible offset (−360 dB) keeps the state out of the denormal range, where CPUs are up to 100× slower
    const x = input + 1e-18
    const y = this.b0 * x + this.z1
    this.z1 = this.b1 * x - this.a1 * y + this.z2
    this.z2 = this.b2 * x - this.a2 * y
    return y
  }

  process(buf: Float32Array, n = buf.length): void {
    for (let i = 0; i < n; i++) buf[i] = this.tick(buf[i]!)
  }

  reset(): void {
    this.z1 = this.z2 = 0
  }
}
