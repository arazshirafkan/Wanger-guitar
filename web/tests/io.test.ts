import { describe, expect, it } from 'vitest'
import { crossCorrelationPeak } from '@/dsp/align'
import { peak } from '@/dsp/util'
import { translate } from '@/i18n'
import { chirp, findChirp } from '@/lib/latency'
import { decodeWav, encodeWav } from '@/lib/wav'
import { mix, noise, SR } from './signals'

describe('round-trip latency detection', () => {
  const ref = chirp(SR)
  const recorded = (delay: number, level: number, hiss: number) => {
    const x = new Float32Array(SR / 2)
    ref.forEach((v, i) => (x[delay + i] = v * level))
    // a wall reflection 9 ms later must not be mistaken for the direct sound
    ref.forEach((v, i) => (x[delay + 432 + i]! += v * level * 0.6))
    return mix(x, noise(0.5, hiss))
  }
  it.each([480, 2137, 9600])('finds a quiet chirp %i samples late within one sample', (d) => {
    expect(Math.abs(findChirp(recorded(d, 0.05, 0.02), ref, SR)! * SR - d)).toBeLessThanOrEqual(1)
  })
  it('refuses to guess when nothing was heard', () => {
    expect(findChirp(noise(0.5, 0.1), ref, SR)).toBeNull()
    expect(findChirp(new Float32Array(SR / 2), ref, SR)).toBeNull()
  })
  it('reports the lag of an exact copy', () => {
    const x = noise(0.2, 0.3)
    const y = new Float32Array(x.length + 500)
    y.set(x, 500)
    expect(crossCorrelationPeak(y, x).lag).toBe(500)
  })
})

describe('wav files', () => {
  const a = noise(0.1, 0.9)
  const b = noise(0.1, 0.5, SR, 9)
  it.each([
    [16, 2 / 32768],
    [24, 2 / 8388608],
    [32, 0],
  ] as const)('%i bit survives writing and reading', (depth, tolerance) => {
    const r = decodeWav(new Uint8Array(encodeWav([a, b], 44100, depth) as never).slice().buffer)
    expect(r.sampleRate).toBe(44100)
    expect(r.channels).toHaveLength(2)
    expect(r.channels[0]!.length).toBe(a.length)
    // 16-bit files carry dither, so allow one extra step
    expect(peak(r.channels[1]!.map((v, i) => v - b[i]!))).toBeLessThanOrEqual(tolerance * 1.5)
  })
  it('rejects something that is not a wav file', () => {
    expect(() => decodeWav(new Uint8Array(100).buffer)).toThrow()
  })
})

describe('plural forms', () => {
  it('picks one or many in English', () => {
    expect(translate('en', 'cleanup.resultClicks', { n: 1 })).toBe('1 click repaired.')
    expect(translate('en', 'cleanup.resultClicks', { n: 3 })).toBe('3 clicks repaired.')
  })
})
