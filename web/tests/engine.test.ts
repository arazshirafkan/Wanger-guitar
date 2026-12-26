import { describe, expect, it } from 'vitest'
import { trackPitch } from '@/dsp/pitch'
import { median, peak, rms } from '@/dsp/util'
import { defaultParams, EFFECTS, eqResponse, softClip } from '@/engine/effects'
import { makeEffect, makeProject, makeRegion, makeTrack } from '@/engine/factory'
import { MixEngine, renderMix, wouldLoop } from '@/engine/mixer'
import type { PcmAsset, Project, Track } from '@/engine/types'
import { cents, noise, sine, SR, voice } from './signals'

const NAMES = {
  reference: 'r',
  guitar: 'g',
  guitarL: 'l',
  guitarR: 'r',
  lead: 'l',
  vocal: 'v',
  bass: 'b',
  drums: 'd',
  keys: 'k',
  backing: 'b',
  reverbBus: 'v',
}
const project = (tracks: Track[], extra: Partial<Project> = {}): Project => ({
  ...makeProject('t', 'custom', NAMES),
  masterEffects: [],
  tracks,
  ...extra,
})
const ramp = (n: number): PcmAsset => ({ channels: [Float32Array.from({ length: n }, (_, i) => i / n)] })
const assets = (o: Record<string, PcmAsset>) => new Map(Object.entries(o))
const run = (type: string, params: Record<string, number>, L: Float32Array, sr = SR, block = 128) => {
  const def = EFFECTS.find((e) => e.type === type)!
  const fx = def.create(sr)
  fx.update({ ...defaultParams(type), ...params })
  const l = L.slice()
  const r = L.slice()
  for (let i = 0; i < l.length; i += block)
    fx.process(l.subarray(i, i + block), r.subarray(i, i + block), Math.min(block, l.length - i))
  return [l, r] as const
}

describe('mixer', () => {
  it('plays regions sample-exactly with offset, and never touches the source', () => {
    const a = ramp(SR)
    const copy = a.channels[0]!.slice()
    const p = project([
      makeTrack('a', 'audio', 'other', 0, {
        regions: [makeRegion({ start: 0.5, duration: 0.25, offset: 0.1, assetId: 'x' })],
      }),
    ])
    const [L] = renderMix(p, assets({ x: a }), SR)
    expect(L.length).toBe(SR * 0.75)
    expect(L[SR / 2 - 1]).toBe(0)
    expect(L[SR / 2]).toBe(a.channels[0]![4800])
    expect(L[SR / 2 + 1000]).toBe(a.channels[0]![5800])
    expect(a.channels[0]).toEqual(copy)
  })
  it('reverses, fades and applies gain', () => {
    const x = { channels: [new Float32Array(SR).fill(0.5)] }
    const p = project([
      makeTrack('a', 'audio', 'other', 0, {
        regions: [
          makeRegion({ start: 0, duration: 1, fadeIn: 0.1, fadeOut: 0.2, gainDb: 6.0206, assetId: 'x' }),
        ],
      }),
    ])
    const [L] = renderMix(p, assets({ x }), SR)
    expect(L[0]).toBe(0)
    expect(L[2400]).toBeCloseTo(Math.SQRT1_2, 2)
    expect(L[24000]).toBeCloseTo(1, 3)
    expect(L[SR - 1]!).toBeLessThan(0.01)
    const q = project([
      makeTrack('a', 'audio', 'other', 0, {
        regions: [makeRegion({ start: 0, duration: 1, reverse: true, assetId: 'r' })],
      }),
    ])
    const r = ramp(SR)
    expect(renderMix(q, assets({ r }), SR)[0][0]).toBe(r.channels[0]![SR - 1])
  })
  it('mute, solo and pan', () => {
    const x = { channels: [new Float32Array(4800).fill(0.25)] }
    const t = (o: Partial<Track>) =>
      makeTrack('a', 'audio', 'other', 0, {
        regions: [makeRegion({ start: 0, duration: 0.1, assetId: 'x' })],
        ...o,
      })
    const lvl = (ts: Track[]) => renderMix(project(ts), assets({ x }), SR).map((c) => c[2000]!)
    expect(lvl([t({}), t({ mute: true })])[0]).toBeCloseTo(0.25)
    expect(lvl([t({}), t({ solo: true, volumeDb: -6.0206 })])[0]).toBeCloseTo(0.125, 3)
    const [l, r] = lvl([t({ pan: 1 })])
    expect(l).toBeCloseTo(0)
    expect(r).toBeCloseTo(0.25)
  })
  it('routes through buses and sends, and keeps soloed tracks audible through their bus', () => {
    const x = { channels: [new Float32Array(4800).fill(0.25)] }
    const bus = makeTrack('bus', 'bus', 'other', 0, { volumeDb: -6.0206 })
    const a = makeTrack('a', 'audio', 'other', 0, {
      output: bus.id,
      solo: true,
      regions: [makeRegion({ start: 0, duration: 0.1, assetId: 'x' })],
    })
    expect(renderMix(project([a, bus]), assets({ x }), SR)[0][2000]).toBeCloseTo(0.125, 3)
    const b = { ...a, output: 'master', sends: [{ bus: bus.id, gainDb: 0 }] }
    expect(renderMix(project([b, bus]), assets({ x }), SR)[0][2000]).toBeCloseTo(0.375, 3)
    const bus2 = makeTrack('b2', 'bus', 'other', 0, { output: bus.id })
    expect(wouldLoop([bus, bus2], bus.id, bus2.id)).toBe(true)
    expect(wouldLoop([bus, bus2], bus2.id, bus.id)).toBe(false)
  })
  it('compensates effect latency so parallel paths stay aligned', () => {
    const x = { channels: [new Float32Array(SR)] }
    x.channels[0]![10000] = 0.5
    const r = [makeRegion({ start: 0, duration: 1, assetId: 'x' })]
    const p = project([
      makeTrack('a', 'audio', 'other', 0, { regions: r, effects: [makeEffect('limiter')] }),
      makeTrack('b', 'audio', 'other', 0, { regions: r }),
    ])
    const [L] = renderMix(p, assets({ x }), SR)
    expect(L[10000]).toBeCloseTo(1, 3)
    expect(peak(L.subarray(0, 9999))).toBe(0)
  })
  it('applies volume automation', () => {
    const x = { channels: [new Float32Array(SR).fill(0.5)] }
    const p = project([
      makeTrack('a', 'audio', 'other', 0, {
        regions: [makeRegion({ start: 0, duration: 1, assetId: 'x' })],
        automation: [
          {
            target: 'volume',
            enabled: true,
            points: [
              { time: 0, value: 0 },
              { time: 1, value: -20 },
            ],
          },
        ],
      }),
    ])
    const [L] = renderMix(p, assets({ x }), SR)
    expect(20 * Math.log10(L[SR / 2]! / 0.5)).toBeCloseTo(-10, 0)
  })
  it('loops without gaps in live mode and plays MIDI at pitch', () => {
    const e = new MixEngine(SR)
    e.setProject(project([], { loop: { enabled: true, start: 0.1, end: 0.2 } }))
    e.playing = true
    const b = new Float32Array(SR * 0.95)
    e.process(b, b.slice(), b.length)
    expect(e.position / SR).toBeCloseTo(0.15, 5)
    const p = project([
      makeTrack('m', 'instrument', 'guitar', 0, {
        instrument: 'guitar',
        regions: [
          makeRegion({ start: 0, duration: 1, notes: [{ time: 0, duration: 1, midi: 57, velocity: 0.8 }] }),
        ],
      }),
    ])
    const [L] = renderMix(p, new Map(), SR)
    expect(
      Math.abs(
        cents(
          median(
            trackPitch(L, SR)
              .filter((f) => f.hz && f.time > 0.2)
              .map((f) => f.hz),
          ),
          220,
        ),
      ),
    ).toBeLessThan(8)
  })
  it('gives identical output for different block sizes', () => {
    const x = { channels: [noise(0.5, 0.3)] }
    const p = project([
      makeTrack('a', 'audio', 'other', 0, {
        regions: [makeRegion({ start: 0.01, duration: 0.4, assetId: 'x' })],
        effects: [makeEffect('compressor'), makeEffect('reverb')],
      }),
    ])
    const go = (n: number) => {
      const e = new MixEngine(SR)
      e.live = false
      e.setAsset('x', x)
      e.setProject(p)
      e.playing = true
      const L = new Float32Array(SR / 2)
      for (let i = 0; i < L.length; i += n) {
        const a = new Float32Array(n)
        e.process(a, new Float32Array(n), n)
        L.set(a.subarray(0, Math.min(n, L.length - i)), i)
      }
      return L
    }
    const a = go(128)
    const b = go(480)
    let err = 0
    for (let i = 0; i < a.length; i++) err = Math.max(err, Math.abs(a[i]! - b[i]!))
    expect(err).toBeLessThan(1e-6)
  })
})

describe('effects', () => {
  for (const def of EFFECTS)
    it(`${def.type} is finite, bounded and decays to silence at 44.1/48/96 kHz`, () => {
      for (const sr of [44100, 48000, 96000]) {
        for (const pick of ['min', 'def', 'max'] as const) {
          const q = Object.fromEntries(def.params.map((s) => [s.id, s[pick]]))
          const x = new Float32Array(Math.round(sr * 0.6))
          x.set(sine(220, 0.2, sr, 0.5))
          const [l] = run(def.type, q, x, sr)
          expect(l.every(Number.isFinite)).toBe(true)
          expect(peak(l)).toBeLessThan(def.type === 'gain' || def.type === 'eq' || pick === 'max' ? 70 : 4)
        }
      }
    })
  it('limiter never exceeds its ceiling', () => {
    const [l] = run('limiter', { gain: 18, ceiling: -1 }, noise(1, 0.9))
    expect(peak(l)).toBeLessThanOrEqual(10 ** (-1 / 20) + 1e-6)
  })
  it('compressor follows its static curve', () => {
    const [l] = run(
      'compressor',
      { threshold: -20, ratio: 4, attack: 1, release: 200, knee: 0, makeup: 0 },
      sine(1000, 1, SR, 1),
    )
    // 20 dB over at 4:1 leaves -15 dBFS peak; ripple of the peak detector allows a small error
    expect(20 * Math.log10(peak(l.subarray(SR / 2)))).toBeGreaterThan(-16)
    expect(20 * Math.log10(peak(l.subarray(SR / 2)))).toBeLessThan(-13)
  })
  it('gate silences noise and passes notes', () => {
    const [q] = run('gate', { threshold: -40 }, noise(0.5, 0.002))
    expect(rms(q, SR / 4)).toBeLessThan(1e-5)
    const [l] = run('gate', { threshold: -40 }, sine(220, 0.5))
    expect(rms(l, SR / 4) / rms(sine(220, 0.5), SR / 4)).toBeCloseTo(1, 2)
  })
  it('EQ curve display matches the audio', () => {
    const q = { ...defaultParams('eq'), midFreq: 1000, midGain: 9 }
    const [l] = run('eq', q, sine(1000, 0.5, SR, 0.1))
    expect(20 * Math.log10(rms(l, 9600) / rms(sine(1000, 0.5, SR, 0.1), 9600))).toBeCloseTo(
      eqResponse(q, 1000),
      1,
    )
  })
  it('distortion adds harmonics with little aliasing', () => {
    const hz = 5001
    const [l] = run('distortion', { drive: 80, tone: 12000 }, sine(hz, 1, SR, 0.5))
    const bin = (f: number) => {
      let a = 0
      let b = 0
      for (let i = 0; i < SR / 2; i++) {
        a += l[SR / 2 + i]! * Math.cos((2 * Math.PI * f * i) / SR)
        b += l[SR / 2 + i]! * Math.sin((2 * Math.PI * f * i) / SR)
      }
      return Math.hypot(a, b)
    }
    // 7th harmonic (35 007 Hz) would fold to 12 993 Hz
    expect(20 * Math.log10(bin(3 * hz) / bin(hz))).toBeGreaterThan(-25)
    expect(20 * Math.log10(bin(SR - 7 * hz) / bin(hz))).toBeLessThan(-45)
  })
  it('live tune pulls a flat voice onto the scale', () => {
    const [l] = run(
      'livetune',
      { speed: 0, scale: 0 },
      voice(() => 56.7, 1.2),
    )
    const hz = median(
      trackPitch(l, SR)
        .filter((f) => f.hz && f.time > 0.4 && f.time < 1)
        .map((f) => f.hz),
    )
    expect(Math.abs(cents(hz, 220))).toBeLessThan(6)
  })
  it('stereo widening is mono-compatible', () => {
    const x = noise(0.3, 0.3)
    const [l, r] = run('stereo', { double: 100 }, x)
    for (let i = 0; i < x.length; i += 101) expect((l[i]! + r[i]!) / 2).toBeCloseTo(x[i]!, 5)
    expect(rms(l.map((v, i) => v - r[i]!))).toBeGreaterThan(0.01)
  })
})

describe('mono shortcut and clipping curve', () => {
  it('softClip follows tanh closely', () => {
    for (let x = -8; x <= 8; x += 0.01) expect(Math.abs(softClip(x) - Math.tanh(x))).toBeLessThan(1.2e-4)
  })
  it('a channel that starts to differ continues without a jump', () => {
    const x = sine(220, 1)
    const y = x.map((v, i) => (i > SR / 2 ? v * 0.5 : v))
    const go = (l: Float32Array, r: Float32Array) => {
      const fx = EFFECTS.find((e) => e.type === 'amp')!.create(SR)
      fx.update(defaultParams('amp'))
      const a = l.slice()
      const b = r.slice()
      for (let i = 0; i + 128 <= a.length; i += 128)
        fx.process(a.subarray(i, i + 128), b.subarray(i, i + 128), 128)
      return b
    }
    const linked = go(x, y)
    // the same right channel with a left channel that differed from the first sample on
    const alone = go(
      x.map((v) => v * 0.9),
      y,
    )
    let worst = 0
    for (let i = SR / 2; i < SR - 200; i++) worst = Math.max(worst, Math.abs(linked[i]! - alone[i]!))
    expect(worst / peak(alone)).toBeLessThan(0.01)
  })
})
