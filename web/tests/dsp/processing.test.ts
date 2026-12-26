import { describe, expect, it } from 'vitest'
import { getFFT, hann } from '@/dsp/fft'
import { trackPitch } from '@/dsp/pitch'
import {
  analyzePitch,
  assignTargets,
  correctPolyphonic,
  defaultCorrection,
  MODE_PRESETS,
  renderCorrection,
  snapToScale,
} from '@/dsp/pitchcorrect'
import { chroma } from '@/dsp/harmony'
import { separateDsp, STEM_NAMES } from '@/dsp/stems'
import { pitchShift, timeStretch } from '@/dsp/stretch'
import { drum } from '@/dsp/synth'
import { median, midiToHz, rms, std } from '@/dsp/util'
import { cents, mix, noise, perform, sine, SR, voice } from '../signals'

const pitchOf = (x: Float32Array, a: number, b: number) =>
  trackPitch(x, SR)
    .filter((f) => f.hz && f.time > a && f.time < b)
    .map((f) => f.hz)

describe('time stretch / pitch shift', () => {
  it.each([0.5, 0.75, 1.25, 2])('rate %f changes duration, not pitch or level', (rate) => {
    const x = sine(330, 2)
    const [y] = timeStretch([x], rate)
    expect(y!.length).toBe(Math.round(x.length / rate))
    expect(Math.abs(cents(median(pitchOf(y!, 0.2, 2 / rate - 0.2)), 330))).toBeLessThan(3)
    expect(rms(y!, 9600, y!.length - 9600) / rms(x)).toBeGreaterThan(0.93)
    expect(rms(y!, 9600, y!.length - 9600) / rms(x)).toBeLessThan(1.07)
  })
  it('keeps attacks aligned to the scaled timeline', () => {
    const x = perform(
      [0.5, 1, 1.5].map((t) => ({ t, midis: [57], dur: 0.45 })),
      2.2,
    )
    const [y] = timeStretch([x], 0.5)
    const e = (t: number) =>
      rms(y!, Math.round((t - 0.05) * SR), Math.round(t * SR)) /
      rms(y!, Math.round((t + 0.02) * SR), Math.round((t + 0.1) * SR))
    for (const t of [2, 3]) expect(e(t)).toBeLessThan(0.5)
  })
  it('shifts by semitones and preserves length and stereo balance', () => {
    const [l, r] = pitchShift([sine(220, 1.5), sine(220, 1.5, SR, 0.25)], 3)
    expect(l!.length).toBe(SR * 1.5)
    expect(Math.abs(cents(median(pitchOf(l!, 0.3, 1.2)), 220 * 2 ** (3 / 12)))).toBeLessThan(3)
    expect(rms(r!, 9600, 60000) / rms(l!, 9600, 60000)).toBeCloseTo(0.5, 1)
  })
})

function centroid(x: Float32Array): number {
  const n = 8192
  const re = new Float64Array(n)
  const im = new Float64Array(n)
  const w = hann(n)
  for (let i = 0; i < n; i++) re[i] = x[20000 + i]! * w[i]!
  getFFT(n).forward(re, im)
  let a = 0
  let b = 0
  for (let k = 1; k < n / 2; k++) {
    const m = re[k]! ** 2 + im[k]! ** 2
    a += m * k * (SR / n)
    b += m
  }
  return a / b
}

describe('pitch correction (monophonic)', () => {
  const settings = (mode: keyof typeof MODE_PRESETS) => ({
    ...defaultCorrection(),
    mode,
    ...MODE_PRESETS[mode],
    root: 9,
    scaleId: 'minor',
  })
  it('snaps to the chosen scale', () => {
    expect(snapToScale(61.2, { root: 0, scaleId: 'major' })).toBe(62)
    expect(snapToScale(61.2, { root: 0, scaleId: 'chromatic' })).toBe(61)
  })
  it('strong mode lands a flat vocal note within 5 cents', () => {
    const x = voice(() => 56.65, 1.2)
    const a = analyzePitch(x, SR)
    expect(a.supported).toBe(true)
    const s = settings('strong')
    const y = renderCorrection(x, SR, a.frames, assignTargets(a.notes, s), s)
    expect(Math.abs(cents(median(pitchOf(y, 0.3, 1)), midiToHz(57)))).toBeLessThan(5)
    expect(y.length).toBe(x.length)
  })
  it('natural mode keeps vibrato, hard-tune flattens it', () => {
    const x = voice((t) => 57.3 + 0.35 * Math.sin(2 * Math.PI * 5.5 * t), 1.6)
    const a = analyzePitch(x, SR)
    const depth = (y: Float32Array) => std(pitchOf(y, 0.4, 1.3).map((h) => cents(h, 220)))
    const run = (m: 'natural' | 'hard') => {
      const s = settings(m)
      return renderCorrection(x, SR, a.frames, assignTargets(a.notes, s), s)
    }
    expect(depth(run('natural'))).toBeGreaterThan(depth(x) * 0.75)
    expect(depth(run('hard'))).toBeLessThan(depth(x) * 0.3)
  })
  it('formant mode keeps the spectral envelope on a large manual shift', () => {
    const x = voice(() => 50, 1.2)
    const a = analyzePitch(x, SR)
    const s = settings('manual')
    const notes = assignTargets(a.notes, s).map((n) => ({ ...n, target: n.midi + 5, manual: true }))
    const on = renderCorrection(x, SR, a.frames, notes, { ...s, formant: true })
    const off = renderCorrection(x, SR, a.frames, notes, { ...s, formant: false })
    expect(Math.abs(cents(median(pitchOf(on, 0.3, 1)), midiToHz(55)))).toBeLessThan(8)
    expect(Math.abs(cents(median(pitchOf(off, 0.3, 1)), midiToHz(55)))).toBeLessThan(8)
    const c0 = centroid(x)
    expect(Math.abs(centroid(on) / c0 - 1)).toBeLessThan(0.15)
    expect(centroid(off) / c0).toBeGreaterThan(1.2)
  })
  it('leaves silence and bypassed notes bit-exact', () => {
    const x = mix(
      new Float32Array(SR * 2),
      voice(() => 56.6, 0.8),
    )
    const a = analyzePitch(x, SR)
    const s = settings('strong')
    const y = renderCorrection(x, SR, a.frames, assignTargets(a.notes, s), s)
    for (let i = SR; i < SR * 2; i += 97) expect(y[i]).toBe(x[i])
    const z = renderCorrection(
      x,
      SR,
      a.frames,
      assignTargets(a.notes, s).map((n) => ({ ...n, bypass: true })),
      s,
    )
    expect(z).toEqual(x)
  })
  it('refuses strummed chords as monophonic input', () => {
    const x = perform(
      [0, 1, 2].map((t) => ({ t: t + 0.05, midis: [43, 47, 50, 55, 59, 67], dur: 0.9 })),
      3,
    )
    expect(analyzePitch(x, SR, 'monoGuitar').supported).toBe(false)
  })
  it('works on a single-note guitar line', () => {
    const x = perform(
      [57, 60, 64].map((m, i) => ({ t: 0.1 + i * 0.6, midis: [m + 0.3], dur: 0.55 })),
      2,
    )
    const a = analyzePitch(x, SR, 'monoGuitar')
    expect(a.supported).toBe(true)
    const s = settings('strong')
    const y = renderCorrection(x, SR, a.frames, assignTargets(a.notes, s), s)
    ;[57, 60, 64].forEach((m, i) =>
      expect(Math.abs(cents(median(pitchOf(y, 0.3 + i * 0.6, 0.6 + i * 0.6)), midiToHz(m)))).toBeLessThan(8),
    )
  })
})

describe('polyphonic tuning', () => {
  it('moves a detuned chord to concert pitch as a whole', () => {
    const x = perform([{ t: 0.05, midis: [43, 47, 50, 55, 59, 67].map((m) => m - 0.28), dur: 2.6 }], 2.8)
    const r = correctPolyphonic([x], SR, 1)
    expect(Math.abs(chroma(x, SR).tuningCents)).toBeGreaterThan(18)
    expect(Math.abs(chroma(r.channels[0]!, SR).tuningCents)).toBeLessThan(6)
  })
})

describe('DSP stem separation', () => {
  const bed = perform(
    [0, 1, 2].map((t) => ({ t: t + 0.05, midis: [52, 59, 64], dur: 0.95 })),
    3,
  )
  const beat = new Float32Array(SR * 3)
  for (let i = 0; i < 6; i++) {
    const d = drum(38, SR)
    for (let k = 0; k < d.length; k++)
      if (i * 24000 + 12000 + k < beat.length) beat[i * 24000 + 12000 + k]! += d[k]!
  }
  const low = sine(70, 3, SR, 0.3)
  // guitar hard-left, everything else centre
  const L = mix(bed, beat, low)
  const R = mix(beat, low)
  const s = separateDsp([L, R], SR)
  it('stems sum back to the original', () => {
    let err = 0
    for (let i = 8000; i < L.length - 8000; i += 13)
      err = Math.max(err, Math.abs(STEM_NAMES.reduce((a, n) => a + s[n][0]![i]!, 0) - L[i]!))
    expect(err).toBeLessThan(1e-4)
  })
  it('routes sources to the expected stem', () => {
    const e = (x: Float32Array) => rms(x) ** 2
    expect(e(s.bass[0]!) / e(low)).toBeGreaterThan(0.8)
    expect(e(s.other[0]!)).toBeGreaterThan(5 * e(s.other[1]!))
    const hit = (x: Float32Array) => rms(x, 12000, 14000)
    expect(hit(s.drums[1]!)).toBeGreaterThan(hit(s.vocals[1]!))
  })
})

describe('robustness', () => {
  it('handles very short input', () => {
    for (const n of [0, 1, 10, 400]) {
      const x = noise(n / SR, 0.1)
      expect(timeStretch([x], 1.3)[0]!.length).toBe(Math.round(n / 1.3))
      expect(() => analyzePitch(x, SR)).not.toThrow()
    }
  })
})
