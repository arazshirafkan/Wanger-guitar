import { describe, expect, it } from 'vitest'
import { analyzePerformance, scoreOf } from '@/dsp/performance'
import { rng } from '@/dsp/util'
import { mix, noise, perform, SR } from '../signals'

const scale = [57, 60, 62, 64, 67, 69, 67, 64, 62, 60, 57, 60, 62, 64, 67, 69]
const beat = 0.5
const expected = scale.map((m, i) => ({ time: i * beat, duration: beat, midis: [m] }))
const play = (
  jitterMs: number,
  opts: { wrong?: number[]; skip?: number[]; latency?: number; drift?: number } = {},
) => {
  const r = rng(5)
  return mix(
    perform(
      scale.flatMap((m, i) =>
        opts.skip?.includes(i)
          ? []
          : [
              {
                t:
                  1 +
                  i * beat * (1 + (opts.drift ?? 0)) +
                  (opts.latency ?? 0) +
                  ((r() * 2 - 1) * jitterMs) / 1000,
                midis: [opts.wrong?.includes(i) ? m + 1 : m],
                dur: beat * 0.9,
              },
            ],
      ),
      10,
    ),
    noise(10, 0.001),
  )
}

describe('performance analysis against a score', () => {
  it('scores a tight take high and removes constant latency', () => {
    const r = analyzePerformance(play(3, { latency: 0.12 }), SR, { expected, startAt: 1, bpm: 120 })
    expect(r.metrics.timingError!.value).toBeLessThan(10)
    expect(Math.abs(r.latencyMs - 120)).toBeLessThan(12)
    expect(r.metrics.noteAccuracy!.value).toBe(100)
    expect(r.metrics.missed!.value).toBe(0)
    expect(r.metrics.extra!.value).toBe(0)
  })
  it('ranks sloppy timing below tight timing', () => {
    const a = analyzePerformance(play(5), SR, { expected, startAt: 1 })
    const b = analyzePerformance(play(70), SR, { expected, startAt: 1 })
    expect(b.metrics.timingError!.value).toBeGreaterThan(20)
    expect(b.metrics.timingError!.score!).toBeLessThan(a.metrics.timingError!.score!)
    expect(b.problems.some((p) => p.kind === 'timing')).toBe(true)
  })
  it('spots wrong and missing notes at the right place', () => {
    const r = analyzePerformance(play(3, { wrong: [5], skip: [9] }), SR, { expected, startAt: 1 })
    expect(r.notes[5]!.status).toBe('wrongPitch')
    expect(r.notes[9]!.status).toBe('missed')
    expect(r.notes.filter((n) => n.status === 'hit').length).toBe(14)
  })
  it('measures tempo drift', () => {
    const r = analyzePerformance(play(0, { drift: 0.02 }), SR, { expected, startAt: 1 })
    expect(r.metrics.tempoDrift!.value).toBeGreaterThan(1.2)
    expect(r.metrics.tempoDrift!.value).toBeLessThan(2.8)
  })
  it('checks chords by pitch-class content', () => {
    const G = [43, 47, 50, 55, 59, 67]
    const C = [48, 52, 55, 60, 64]
    const exp = [G, C, G, C].map((midis, i) => ({ time: i, duration: 1, midis }))
    const x = perform(
      [G, C, G, [42, 49, 54, 58]].map((midis, i) => ({ t: 1 + i, midis, dur: 0.9 })),
      6,
    )
    const r = analyzePerformance(x, SR, { expected: exp, startAt: 1 })
    expect(r.notes.map((n) => n.status)).toEqual(['hit', 'hit', 'hit', 'wrongPitch'])
  })
})

describe('free recordings', () => {
  it('estimates tempo and flags a pause', () => {
    const evs = Array.from({ length: 24 }, (_, i) => ({
      t: 0.5 + i * 0.5 + (i > 11 ? 2.5 : 0),
      midis: [scale[i % 16]!],
      dur: 0.42,
    }))
    const r = analyzePerformance(mix(perform(evs, 16), noise(16, 0.0005)), SR)
    expect(r.metrics.pauses!.value).toBe(1)
    expect(r.problems.some((p) => p.kind === 'pause')).toBe(true)
    expect(r.monophonic).toBe(true)
  })
  it('declines to judge silence', () => {
    const r = analyzePerformance(new Float32Array(SR * 3), SR)
    expect(r.usable).toBe(false)
    expect(Object.keys(r.metrics)).toHaveLength(0)
  })
})

it('score maps are linear and clamped', () => {
  expect(scoreOf('timingError', 0)).toBe(100)
  expect(scoreOf('timingError', 49)).toBe(50)
  expect(scoreOf('timingError', 500)).toBe(0)
})
