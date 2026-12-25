import { describe, expect, it } from 'vitest'
import { alignRecordings } from '@/dsp/align'
import {
  analyzeHealth,
  declick,
  detectClipping,
  noiseProfile,
  reduceNoise,
  removeDc,
  removeHum,
} from '@/dsp/cleanup'
import { getFFT } from '@/dsp/fft'
import { chroma, detectChords, detectSections, estimateKey } from '@/dsp/harmony'
import { measureLoudness } from '@/dsp/loudness'
import { segmentNotes, trackPitch } from '@/dsp/pitch'
import { resample } from '@/dsp/resample'
import { detectOnsets, estimateTempo } from '@/dsp/rhythm'
import { drum, pluck } from '@/dsp/synth'
import { mean, median, midiToHz, rms } from '@/dsp/util'
import { cents, mix, noise, perform, sine, SR } from '../signals'

describe('fft', () => {
  it('round-trips', () => {
    const f = getFFT(1024)
    const re = Float64Array.from(noise(1024 / SR, 1))
    const im = new Float64Array(1024)
    const src = re.slice()
    f.forward(re, im)
    f.inverse(re, im)
    for (let i = 0; i < 1024; i++) expect(Math.abs(re[i]! - src[i]!)).toBeLessThan(1e-12)
  })
})

describe('resample', () => {
  it.each([
    [44100, 48000],
    [48000, 44100],
    [96000, 48000],
  ])('%i -> %i keeps a sine clean', (a, b) => {
    const y = resample(sine(1000, 0.5, a), a, b)
    const ref = sine(1000, 0.5, b)
    let err = 0
    for (let i = 2000; i < ref.length - 2000; i++) err = Math.max(err, Math.abs(y[i]! - ref[i]!))
    expect(err).toBeLessThan(1e-3)
  })
  it('removes content above the new Nyquist', () => {
    const y = resample(sine(30000, 0.3, 96000), 96000, 48000)
    expect(rms(y, 1000, y.length - 1000)).toBeLessThan(1e-3)
  })
})

describe('pitch detection', () => {
  for (const sr of [44100, 48000, 96000])
    it(`tracks guitar range sines within 1 cent at ${sr} Hz`, () => {
      for (const m of [40, 45, 52, 64, 76, 83]) {
        const hz = midiToHz(m)
        const fr = trackPitch(sine(hz, 0.4, sr), sr).filter((f) => f.hz && f.time > 0.1 && f.time < 0.3)
        expect(fr.length).toBeGreaterThan(20)
        expect(Math.abs(cents(median(fr.map((f) => f.hz)), hz))).toBeLessThan(1)
      }
    })
  it('tracks plucked strings within 6 cents', () => {
    for (const m of [40, 47, 55, 64, 72]) {
      const fr = trackPitch(pluck(m, 1, SR), SR).filter((f) => f.hz && f.time > 0.1)
      expect(Math.abs(cents(median(fr.map((f) => f.hz)), midiToHz(m)))).toBeLessThan(6)
    }
  })
  it('stays usable at 20 dB SNR and reports silence/noise as unvoiced', () => {
    const hz = 196
    const x = mix(sine(hz, 1), noise(1, 0.06))
    const fr = trackPitch(x, SR).filter((f) => f.hz)
    expect(Math.abs(cents(median(fr.map((f) => f.hz)), hz))).toBeLessThan(5)
    expect(trackPitch(new Float32Array(SR), SR).every((f) => f.hz === 0)).toBe(true)
    expect(mean(trackPitch(noise(1, 0.3), SR).map((f) => (f.hz ? 1 : 0)))).toBeLessThan(0.05)
  })
  it('segments a melody into the right notes', () => {
    const line = [64, 66, 67, 67, 71]
    const x = perform(
      line.map((m, i) => ({ t: 0.2 + i * 0.5, midis: [m], dur: 0.45 })),
      3,
    )
    const notes = segmentNotes(trackPitch(x, SR), { onsets: detectOnsets(x, SR) })
    expect(notes.map((n) => Math.round(n.midi))).toEqual(line)
  })
})

describe('rhythm', () => {
  it('finds onsets within 10 ms', () => {
    const times = [0.3, 0.8, 1.3, 1.55, 1.8, 2.3]
    const x = perform(
      times.map((t, i) => ({ t, midis: [52 + i], dur: 0.4 })),
      3,
    )
    const o = detectOnsets(mix(x, noise(3, 0.002)), SR)
    expect(o.length).toBe(times.length)
    o.forEach((t, i) => expect(Math.abs(t - times[i]!)).toBeLessThan(0.01))
  })
  it.each([72, 95, 120, 148])('estimates %i BPM', (bpm) => {
    const b = 60 / bpm
    const x = new Float32Array(SR * 16)
    for (let i = 0; (i * b) / 2 < 15.5; i++) {
      const d = drum(i % 4 === 0 ? 36 : i % 4 === 2 ? 38 : 42, SR)
      const at = Math.round(((i * b) / 2) * SR)
      for (let k = 0; k < d.length && at + k < x.length; k++) x[at + k]! += d[k]!
    }
    const t = estimateTempo(x, SR)
    // eighth-note hats make the metrical level ambiguous: accept an octave, but require the true tempo to be offered
    const octave = Math.round(Math.log2(t.bpm / bpm))
    expect(Math.abs(octave)).toBeLessThanOrEqual(1)
    expect(Math.abs(t.bpm / 2 ** octave - bpm)).toBeLessThan(0.5)
    expect(t.candidates.some((c) => Math.abs(c - bpm) < 0.5)).toBe(true)
  })
})

const strum = (seq: number[][], each = 2) =>
  perform(
    seq.map((midis, i) => ({ t: i * each + 0.05, midis, dur: each - 0.08 })),
    seq.length * each,
  )
const G = [43, 47, 50, 55, 59, 67]
const D = [50, 57, 62, 66]
const Em = [40, 47, 52, 55, 59, 64]
const C = [48, 52, 55, 60, 64]

describe('harmony', () => {
  it('recognises a G–D–Em–C progression and its key', () => {
    const c = chroma(strum([G, D, Em, C, G, D, Em, C]), SR)
    const chords = detectChords(c)
    const at = (t: number) => chords.find((s) => s.start <= t && s.end > t)
    ;[7, 2, 4, 0].forEach((root, i) => expect(at(i * 2 + 1)?.root).toBe(root))
    expect(at(5)?.type.startsWith('min')).toBe(true)
    const k = estimateKey(c)
    expect([k.root, k.mode]).toEqual([7, 'major'])
  })
  it('measures a detuned guitar', () => {
    const x = perform([{ t: 0.1, midis: G.map((m) => m + 0.25), dur: 2 }], 2.2)
    expect(chroma(x, SR).tuningCents).toBeGreaterThan(17)
    expect(chroma(x, SR).tuningCents).toBeLessThan(33)
  })
  it('finds the boundary between contrasting sections', () => {
    const a = [G, C, G, C, G, C, G, C, G, C]
    const b = [
      [42, 49, 54, 58],
      [44, 51, 56, 60],
    ]
    const x = strum([...a, ...b, ...b, ...b, ...b, ...b], 1.6)
    const s = detectSections(chroma(x, SR))
    expect(s.length).toBe(2)
    expect(Math.abs(s[1]!.start - 16)).toBeLessThan(2)
    expect(s[0]!.label).not.toBe(s[1]!.label)
  })
})

describe('loudness', () => {
  it('matches the BS.1770 reference: 997 Hz 0 dBFS sine in one channel reads -3.01 LUFS', () => {
    const l = measureLoudness([sine(997, 5, SR, 1), new Float32Array(SR * 5)], SR)
    expect(Math.abs(l.integrated + 3.01)).toBeLessThan(0.1)
  })
  it('gives the same reading at 44.1, 48 and 96 kHz', () => {
    for (const sr of [44100, 48000, 96000]) {
      const s = sine(997, 5, sr, 0.1)
      expect(Math.abs(measureLoudness([s, s], sr).integrated + 20)).toBeLessThan(0.1)
    }
  })
  it('sees inter-sample peaks', () => {
    // fs/4 sine sampled at 45° peaks 3 dB above its samples
    const x = Float32Array.from(
      { length: SR },
      (_, i) => 0.7071 * Math.sin((Math.PI / 2) * i + Math.PI / 4) * 0.9,
    )
    const l = measureLoudness([x], SR)
    expect(l.truePeakDb - l.samplePeakDb).toBeGreaterThan(2.5)
  })
  it('reports silence as -Infinity', () =>
    expect(measureLoudness([new Float32Array(SR)], SR).integrated).toBe(-Infinity))
})

describe('cleanup', () => {
  const tone = perform([{ t: 1, midis: [52, 59, 64], dur: 1.5 }], 4)
  it('noise reduction lowers noise while preserving the note', () => {
    const n = noise(4, 0.01)
    const x = mix(tone, n)
    const y = reduceNoise(x, noiseProfile(x, SR), 18)
    const quiet = (a: Float32Array) => rms(a, 3 * SR, 3.8 * SR)
    expect(20 * Math.log10(quiet(y) / quiet(x))).toBeLessThan(-12)
    const loud = (a: Float32Array) => rms(a, 1.05 * SR, 1.5 * SR)
    expect(Math.abs(20 * Math.log10(loud(y) / loud(tone)))).toBeLessThan(0.5)
  })
  it('detects and removes mains hum', () => {
    const hum = mix(sine(50, 4, SR, 0.02), sine(100, 4, SR, 0.015), sine(150, 4, SR, 0.01))
    const x = mix(tone, hum, noise(4, 0.0005))
    const h = analyzeHealth(x, SR)
    expect(h.humHz).toBe(50)
    const y = removeHum(x, SR, 50)
    expect(20 * Math.log10(rms(y, 3 * SR, 3.8 * SR) / rms(x, 3 * SR, 3.8 * SR))).toBeLessThan(-25)
    expect(analyzeHealth(mix(tone, noise(4, 0.0005)), SR).humHz).toBe(0)
  })
  it('repairs clicks without touching clean audio', () => {
    const x = tone.slice()
    const at = [60000, 72000, 90000]
    for (const p of at) {
      x[p] = 0.9
      x[p + 1] = -0.8
    }
    const r = declick(x, SR)
    expect(r.repaired).toBe(3)
    for (const p of at)
      for (let i = p - 5; i < p + 6; i++) expect(Math.abs(r.audio[i]! - tone[i]!)).toBeLessThan(0.03)
    expect(declick(tone, SR).repaired).toBe(0)
  })
  it('finds clipping, DC and silence', () => {
    const loud = sine(220, 1, SR, 1.6).map((v) => Math.max(-1, Math.min(1, v)))
    expect(detectClipping(loud).count).toBeGreaterThan(400)
    expect(detectClipping(sine(220, 1, SR, 0.9)).count).toBe(0)
    const dc = sine(220, 1).map((v) => v + 0.1)
    expect(Math.abs(mean(removeDc(dc)))).toBeLessThan(1e-6)
    const s = analyzeHealth(tone, SR).silence
    expect(s[0]!.end).toBeCloseTo(1, 1)
  })
})

describe('alignment', () => {
  it('recovers the offset between two takes', () => {
    const evs = [0.5, 1, 1.4, 2.2, 2.6, 3.7, 4.1, 5.2].map((t, i) => ({ t, midis: [50 + i], dur: 0.35 }))
    const a = perform(evs, 7)
    const b = perform(
      evs.map((e) => ({ ...e, t: e.t - 0.317, midis: [e.midis[0]! + 12] })),
      7,
    )
    const r = alignRecordings(a, b, SR)
    expect(Math.abs(r.offset - 0.317)).toBeLessThan(0.01)
    expect(r.confidence).toBeGreaterThan(0.5)
  })
  it('has low confidence on unrelated material', () => {
    expect(alignRecordings(noise(5, 0.2), noise(5, 0.2, SR, 9), SR).confidence).toBeLessThan(0.4)
  })
})
