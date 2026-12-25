import type { FilterType } from '@/dsp/biquad'
import { Biquad } from '@/dsp/biquad'
import { Yin } from '@/dsp/pitch'
import { clamp, dbToGain, hzToMidi, midiToHz } from '@/dsp/util'
import { mod12, SCALES } from '@/lib/theory'

export interface ParamSpec {
  id: string
  min: number
  max: number
  def: number
  unit?: '' | 'dB' | 'Hz' | 'ms' | '%' | ':1' | 's' | 'cents'
  /** Logarithmic control taper. */
  log?: boolean
  step?: number
  /** Enumerated parameter: value is an index into this list. */
  options?: readonly string[]
}

export interface EffectProcessor {
  /** Called when a parameter changes and once before the first block. */
  update(p: Record<string, number>): void
  /** In-place stereo processing. */
  process(L: Float32Array, R: Float32Array, n: number): void
  /** Current gain reduction in dB for meters, where it applies. */
  reduction?(): number
}

export interface EffectDef {
  type: string
  group: 'dynamics' | 'eq' | 'drive' | 'amp' | 'modulation' | 'space' | 'pitch' | 'utility'
  params: ParamSpec[]
  create(sampleRate: number): EffectProcessor
  /** Added delay in samples, compensated by the mixer. */
  latency?(sampleRate: number): number
}

const p = (
  id: string,
  min: number,
  max: number,
  def: number,
  unit: ParamSpec['unit'] = '',
  extra: Partial<ParamSpec> = {},
): ParamSpec => ({ id, min, max, def, unit, ...extra })
const mixParam = p('mix', 0, 100, 100, '%')

class Delay {
  private readonly buf: Float32Array
  private readonly mask: number
  private w = 0
  constructor(size: number) {
    let n = 1
    while (n < size + 4) n <<= 1
    this.buf = new Float32Array(n)
    this.mask = n - 1
  }
  write(v: number): void {
    this.buf[this.w] = v
    this.w = (this.w + 1) & this.mask
  }
  /** Read `d` samples back (d ≥ 1), linear interpolation. */
  read(d: number): number {
    const i = Math.floor(d)
    const f = d - i
    const a = this.buf[(this.w - i) & this.mask]!
    const b = this.buf[(this.w - i - 1) & this.mask]!
    return a + (b - a) * f
  }
}

/** 4× oversampling around a memoryless waveshaper, with 8th-order Butterworth filters on both sides. */
class Oversampler {
  // eight biquad sections (four up, four down) in flat arrays: this is the hottest loop of the engine
  private readonly c = new Float64Array(12)
  private readonly z = new Float64Array(16)
  constructor(sr: number) {
    ;[0.5098, 0.6013, 0.9, 2.5629].forEach((q, i) => {
      const f = new Biquad().set('lowpass', sr * 0.44, sr * 4, q)
      this.c.set([f.b0, f.a1, f.a2], i * 3)
    })
  }
  /** Four cascaded low-pass sections; b1 = 2·b0 and b2 = b0 for this filter type. */
  private filter(input: number, z: Float64Array, o: number): number {
    const c = this.c
    let v = input + 1e-18
    for (let i = 0, s = o; i < 12; i += 3, s += 2) {
      const w = c[i]! * v
      const y = w + z[s]!
      z[s] = 2 * w - c[i + 1]! * y + z[s + 1]!
      z[s + 1] = w - c[i + 2]! * y
      v = y
    }
    return v
  }
  run(x: number, shape: (v: number) => number): number {
    const z = this.z
    const y = this.filter(shape(this.filter(x * 4, z, 0)), z, 8)
    this.filter(shape(this.filter(0, z, 0)), z, 8)
    this.filter(shape(this.filter(0, z, 0)), z, 8)
    this.filter(shape(this.filter(0, z, 0)), z, 8)
    return y
  }
}

class Stereo<T> {
  readonly l: T
  readonly r: T
  constructor(mk: () => T) {
    this.l = mk()
    this.r = mk()
  }
}

/** Rational approximation of tanh, within 0.0001 everywhere; several times faster than Math.tanh. */
export function softClip(x: number): number {
  if (x > 4.97) return 1
  if (x < -4.97) return -1
  const q = x * x
  return (x * (135135 + q * (17325 + q * (378 + q)))) / (135135 + q * (62370 + q * (3150 + q * 28)))
}

const HISTORY = 8192
/**
 * Two independent channels. A mono signal, the usual case for guitar, is computed once and copied. When the channels
 * start to differ, the idle side first runs through the recent input so its filters hold the same state.
 */
function perChannel(
  sr: number,
  mk: (sr: number) => { update(p: Record<string, number>): void; tick(x: number): number },
): EffectProcessor {
  const s = new Stereo(() => mk(sr))
  const past = new Float32Array(HISTORY)
  let w = 0
  let linked = true
  let same = 0
  return {
    update(q) {
      s.l.update(q)
      s.r.update(q)
    },
    process(L, R, n) {
      let equal = true
      for (let i = 0; i < n && equal; i++) equal = L[i] === R[i]
      same = equal ? same + n : 0
      if (linked && !equal) {
        linked = false
        for (let i = 0; i < HISTORY; i++) s.r.tick(past[(w + i) % HISTORY]!)
      } else if (!linked && same > HISTORY) linked = true
      if (linked) {
        for (let i = 0; i < n; i++) {
          past[w] = L[i]!
          w = (w + 1) % HISTORY
          R[i] = L[i] = s.l.tick(L[i]!)
        }
        return
      }
      for (let i = 0; i < n; i++) {
        past[w] = L[i]!
        w = (w + 1) % HISTORY
        L[i] = s.l.tick(L[i]!)
        R[i] = s.r.tick(R[i]!)
      }
    },
  }
}

const coef = (ms: number, sr: number) => (ms <= 0 ? 1 : 1 - Math.exp(-1 / ((ms / 1000) * sr)))

type Shape = (x: number, drive: number, bias: number) => number
/** Drive pedal: tightening high-pass, oversampled shaper, tilt tone and level. */
function drive(shape: Shape, lowCut: number, maxGainDb: number) {
  return (sr: number) =>
    perChannel(sr, () => {
      const hp = new Biquad()
      const tone = new Biquad()
      const dc = new Biquad().set('highpass', 20, sr)
      const os = new Oversampler(sr)
      let g = 1
      let level = 1
      let mix = 1
      let bias = 0
      const fn = (v: number) => shape(v, g, bias)
      return {
        update(q) {
          g = dbToGain((q.drive! / 100) * maxGainDb)
          bias = (q.bias ?? 0) / 100
          level = dbToGain(q.level!)
          mix = q.mix! / 100
          hp.set('highpass', lowCut, sr)
          tone.set('lowpass', q.tone!, sr, 0.6)
        },
        tick(x) {
          const w = tone.tick(dc.tick(os.run(hp.tick(x), fn))) * level
          return x * (1 - mix) + w * mix
        },
      }
    })
}

const driveParams = (def: number, tone: number, level: number): ParamSpec[] => [
  p('drive', 0, 100, def, '%'),
  p('tone', 600, 12000, tone, 'Hz', { log: true }),
  p('level', -30, 12, level, 'dB'),
  mixParam,
]

/** Modulated-delay family: chorus and flanger. */
function modDelay(baseMs: number, spanMs: number, voices: number) {
  return (sr: number): EffectProcessor => {
    const d = new Stereo(() => new Delay(Math.ceil(((baseMs + spanMs) * 2 * sr) / 1000)))
    let rate = 1
    let depth = 0.5
    let fb = 0
    let mix = 0.5
    let ph = 0
    let fl = 0
    let fr = 0
    return {
      update(q) {
        rate = q.rate!
        depth = q.depth! / 100
        fb = (q.feedback ?? 0) / 100
        mix = q.mix! / 100
      },
      process(L, R, n) {
        for (let i = 0; i < n; i++) {
          ph += rate / sr
          if (ph >= 1) ph -= 1
          let wl = 0
          let wr = 0
          d.l.write(L[i]! + fl * fb)
          d.r.write(R[i]! + fr * fb)
          for (let v = 0; v < voices; v++) {
            const a = 2 * Math.PI * (ph + v / voices)
            wl += d.l.read(1 + ((baseMs + spanMs * depth * (0.5 + 0.5 * Math.sin(a))) * sr) / 1000)
            wr += d.r.read(
              1 + ((baseMs + spanMs * depth * (0.5 + 0.5 * Math.sin(a + Math.PI / 2))) * sr) / 1000,
            )
          }
          fl = wl /= voices
          fr = wr /= voices
          L[i] = L[i]! * (1 - mix * 0.5) + wl * mix * 0.7
          R[i] = R[i]! * (1 - mix * 0.5) + wr * mix * 0.7
        }
      },
    }
  }
}

/** Preamp → tone stack → power-amp voicings for the amp simulator. */
export const AMP_MODELS = ['Clean', 'Tweed', 'British', 'High gain'] as const
const AMPS = [
  { pre: 22, asym: 0.05, hard: 0.7, lowCut: 40, mid: 420 },
  { pre: 38, asym: 0.25, hard: 0.9, lowCut: 70, mid: 550 },
  { pre: 48, asym: 0.18, hard: 1.2, lowCut: 110, mid: 750 },
  { pre: 66, asym: 0.12, hard: 1.8, lowCut: 160, mid: 650 },
]

/** Cabinets are short synthetic impulse responses: measured-style resonances, no third-party IR data. */
export const CAB_MODELS = ['1x12 open', '2x12 combo', '4x12 closed', '1x15 bass'] as const
const CABS = [
  { low: 95, res: 130, resDb: 3, presence: 2700, presDb: 5, high: 5200, comb: 0.31 },
  { low: 85, res: 115, resDb: 4, presence: 2900, presDb: 6, high: 5400, comb: 0.42 },
  { low: 72, res: 105, resDb: 6, presence: 2500, presDb: 7, high: 4700, comb: 0.55 },
  { low: 42, res: 70, resDb: 5, presence: 1500, presDb: 3, high: 3400, comb: 0.6 },
]

function compressor(sr: number): EffectProcessor {
  let thr = -18
  let ratio = 4
  let knee = 6
  let atk = 0.01
  let rel = 0.001
  let makeup = 1
  let mix = 1
  let env = 0
  return {
    update(q) {
      thr = q.threshold!
      ratio = q.ratio!
      knee = q.knee ?? 6
      atk = coef(q.attack!, sr)
      rel = coef(q.release!, sr)
      makeup = dbToGain(q.makeup!)
      mix = q.mix! / 100
    },
    process(L, R, n) {
      for (let i = 0; i < n; i++) {
        const lv = 20 * Math.log10(Math.max(Math.abs(L[i]!), Math.abs(R[i]!)) + 1e-9)
        const o = lv - thr
        const red =
          2 * o < -knee
            ? 0
            : 2 * o > knee
              ? o * (1 - 1 / ratio)
              : ((1 - 1 / ratio) * (o + knee / 2) ** 2) / (2 * knee || 1)
        env += (red - env) * (red > env ? atk : rel)
        const g = dbToGain(-env) * makeup * mix + (1 - mix)
        L[i]! *= g
        R[i]! *= g
      }
    },
    reduction: () => env,
  }
}

const LIMIT_LOOKAHEAD_MS = 2
function limiter(sr: number): EffectProcessor {
  const look = Math.round((LIMIT_LOOKAHEAD_MS * sr) / 1000)
  const d = new Stereo(() => new Delay(look + 2))
  // sliding-window minimum of the required gain guarantees the ceiling is never exceeded
  const q = new Float32Array(look + 1).fill(1)
  const box = new Float32Array(look).fill(1)
  let sum = look
  let qi = 0
  let bi = 0
  let ceil = 1
  let gain = 1
  let rel = 0.001
  let hold = 1
  return {
    update(v) {
      ceil = dbToGain(v.ceiling!)
      gain = dbToGain(v.gain!)
      rel = coef(v.release!, sr)
    },
    process(L, R, n) {
      for (let i = 0; i < n; i++) {
        const l = L[i]! * gain
        const r = R[i]! * gain
        const pk = Math.max(Math.abs(l), Math.abs(r))
        q[qi] = pk > ceil ? ceil / pk : 1
        qi = (qi + 1) % q.length
        let m = 1
        for (let k = 0; k < q.length; k++) if (q[k]! < m) m = q[k]!
        hold = m < hold ? m : hold + (m - hold) * rel
        sum += hold - box[bi]!
        box[bi] = hold
        bi = (bi + 1) % look
        d.l.write(l)
        d.r.write(r)
        const g = sum / look
        L[i] = clamp(d.l.read(look + 1) * g, -ceil, ceil)
        R[i] = clamp(d.r.read(look + 1) * g, -ceil, ceil)
      }
    },
    reduction: () => -20 * Math.log10(Math.max(1e-6, hold)),
  }
}

/** Eight-line feedback delay network with Householder mixing and per-line damping. */
function reverb(sr: number): EffectProcessor {
  const base = [0.0297, 0.0371, 0.0411, 0.0437, 0.0533, 0.0599, 0.0677, 0.0731]
  const lines = base.map(() => new Delay(Math.ceil(0.0731 * 1.7 * sr) + 8))
  const pre = new Delay(Math.ceil(0.2 * sr) + 4)
  const diff = [0.0047, 0.0036, 0.0127, 0.0093].map((t) => ({
    d: new Delay(Math.ceil(t * sr) + 4),
    n: Math.round(t * sr),
  }))
  const lp = new Float64Array(8)
  const v = new Float64Array(8)
  const g = new Float64Array(8)
  const len = new Float64Array(8)
  const lowcut = new Biquad()
  let damp = 0.3
  let preD = 1
  let mix = 0.3
  let ph = 0
  return {
    update(q) {
      const size = 0.5 + (q.size! / 100) * 1.1
      base.forEach((b, i) => {
        len[i] = b * size * sr
        g[i] = Math.pow(10, (-3 * b * size) / q.decay!)
      })
      damp = 1 - Math.exp((-2 * Math.PI * q.damping!) / sr)
      preD = Math.max(1, (q.predelay! / 1000) * sr)
      mix = q.mix! / 100
      lowcut.set('highpass', q.lowcut!, sr)
    },
    process(L, R, n) {
      for (let i = 0; i < n; i++) {
        pre.write(lowcut.tick((L[i]! + R[i]!) * 0.5))
        let x = pre.read(preD)
        for (const a of diff) {
          const z = a.d.read(a.n)
          const y = z - 0.62 * x
          a.d.write(x + 0.62 * y)
          x = y
        }
        ph += 0.7 / sr
        if (ph > 1) ph -= 1
        const wob = Math.sin(2 * Math.PI * ph) * 6
        let sum = 0
        for (let k = 0; k < 8; k++) {
          const s = lines[k]!.read(len[k]! + 8 + (k & 1 ? wob : -wob))
          lp[k]! += (s - lp[k]!) * damp
          v[k] = lp[k]! * g[k]!
          sum += v[k]!
        }
        sum *= 0.25
        for (let k = 0; k < 8; k++) lines[k]!.write(v[k]! - sum + (k & 2 ? -x : x) * 0.35)
        const wl = v[0]! - v[2]! + v[4]! - v[6]!
        const wr = v[1]! - v[3]! + v[5]! - v[7]!
        L[i] = L[i]! * (1 - mix * 0.6) + wl * mix * 1.6
        R[i] = R[i]! * (1 - mix * 0.6) + wr * mix * 1.6
      }
    },
  }
}

const LIVETUNE_SCALES = SCALES.filter((s) =>
  ['chromatic', 'major', 'minor', 'minorPentatonic', 'majorPentatonic', 'harmonicMinor'].includes(s.id),
)

/**
 * Real-time monophonic pitch correction: YIN on a rolling window and a period-synchronous crossfading
 * delay-line shifter. Meant for monitoring; offline correction uses PSOLA instead.
 */
function liveTune(sr: number): EffectProcessor {
  const yin = new Yin(sr, 80, 1000)
  const win = new Float32Array(yin.window)
  const ring = new Float32Array(yin.window)
  let rp = 0
  let since = 0
  const hop = 256
  const d = new Stereo(() => new Delay(8192))
  const maxP = sr / 80
  const base = Math.ceil(maxP) + 8
  let period = 0
  let ratio = 1
  let target = 1
  let speed = 1
  let amount = 1
  let pcs: number[] = []
  let delay = base
  let old = base
  let fade = 0
  let fadeLen = 1
  return {
    update(q) {
      const s = LIVETUNE_SCALES[Math.round(q.scale!)] ?? LIVETUNE_SCALES[0]!
      pcs = s.steps.map((x) => mod12(x + Math.round(q.key!)))
      speed = coef(q.speed!, sr)
      amount = q.amount! / 100
    },
    process(L, R, n) {
      for (let i = 0; i < n; i++) {
        ring[rp] = (L[i]! + R[i]!) * 0.5
        rp = (rp + 1) % ring.length
        if (++since >= hop) {
          since = 0
          win.set(ring.subarray(rp))
          win.set(ring.subarray(0, rp), ring.length - rp)
          const r = yin.detect(win)
          if (r.confidence > 0.8) {
            const m = hzToMidi(r.hz)
            let best = m
            let dist = 99
            for (let k = Math.floor(m) - 3; k <= Math.ceil(m) + 3; k++)
              if (pcs.includes(mod12(k)) && Math.abs(k - m) < dist) {
                dist = Math.abs(k - m)
                best = k
              }
            period = sr / r.hz
            target = Math.pow(midiToHz(best) / r.hz, amount)
          } else {
            period = 0
            target = 1
          }
        }
        ratio += (target - ratio) * speed
        d.l.write(L[i]!)
        d.r.write(R[i]!)
        delay += 1 - ratio
        old += 1 - ratio
        const P = period || maxP / 2
        if (fade <= 0 && (delay < base - P || delay > base + P)) {
          old = delay
          delay += delay < base ? P : -P
          fadeLen = Math.max(32, Math.min(P, 400))
          fade = fadeLen
        }
        let a = 0
        if (fade > 0) a = fade-- / fadeLen
        const dn = Math.max(1, delay)
        const od = Math.max(1, old)
        L[i] = d.l.read(dn) * (1 - a) + (a ? d.l.read(od) * a : 0)
        R[i] = d.r.read(dn) * (1 - a) + (a ? d.r.read(od) * a : 0)
      }
    },
  }
}

const EQ_BANDS: { id: string; type: FilterType; freq: [number, number, number]; q: number }[] = [
  { id: 'low', type: 'lowshelf', freq: [40, 400, 110], q: 0.7 },
  { id: 'lowmid', type: 'peak', freq: [100, 1500, 350], q: 1 },
  { id: 'mid', type: 'peak', freq: [400, 5000, 1200], q: 1 },
  { id: 'highmid', type: 'peak', freq: [1500, 9000, 3500], q: 1 },
  { id: 'high', type: 'highshelf', freq: [3000, 16000, 8000], q: 0.7 },
]

export const EFFECTS: EffectDef[] = [
  {
    type: 'gain',
    group: 'utility',
    params: [p('gain', -36, 36, 0, 'dB')],
    create: () => {
      let g = 1
      return {
        update: (q) => void (g = dbToGain(q.gain!)),
        process(L, R, n) {
          for (let i = 0; i < n; i++) {
            L[i]! *= g
            R[i]! *= g
          }
        },
      }
    },
  },
  {
    type: 'gate',
    group: 'dynamics',
    params: [
      p('threshold', -90, -10, -55, 'dB'),
      p('attack', 0.1, 50, 1, 'ms', { log: true }),
      p('hold', 0, 500, 60, 'ms'),
      p('release', 5, 1000, 120, 'ms', { log: true }),
      p('range', -90, 0, -60, 'dB'),
    ],
    create: (sr) => {
      let thr = 0
      let atk = 1
      let rel = 1
      let hold = 0
      let floor = 0
      let env = 0
      let g = 0
      let h = 0
      const er = coef(12, sr)
      return {
        update(q) {
          thr = dbToGain(q.threshold!)
          atk = coef(q.attack!, sr)
          rel = coef(q.release!, sr)
          hold = (q.hold! / 1000) * sr
          floor = dbToGain(q.range!)
        },
        process(L, R, n) {
          for (let i = 0; i < n; i++) {
            const a = Math.max(Math.abs(L[i]!), Math.abs(R[i]!))
            env = a > env ? a : env + (a - env) * er
            if (env > thr) h = hold
            else if (env < thr * 0.7 && h > 0) h--
            const t = env > thr || h > 0 ? 1 : floor
            g += (t - g) * (t > g ? atk : rel)
            L[i]! *= g
            R[i]! *= g
          }
        },
        reduction: () => -20 * Math.log10(Math.max(1e-5, g)),
      }
    },
  },
  {
    type: 'compressor',
    group: 'dynamics',
    params: [
      p('threshold', -60, 0, -20, 'dB'),
      p('ratio', 1, 20, 3, ':1', { log: true }),
      p('attack', 0.1, 200, 12, 'ms', { log: true }),
      p('release', 10, 1500, 150, 'ms', { log: true }),
      p('knee', 0, 24, 6, 'dB'),
      p('makeup', -6, 24, 3, 'dB'),
      mixParam,
    ],
    create: compressor,
  },
  {
    type: 'eq',
    group: 'eq',
    params: [
      p('hp', 20, 500, 20, 'Hz', { log: true }),
      ...EQ_BANDS.flatMap((b) => [
        p(`${b.id}Freq`, ...b.freq, 'Hz', { log: true }),
        p(`${b.id}Gain`, -18, 18, 0, 'dB'),
      ]),
      p('lp', 2000, 20000, 20000, 'Hz', { log: true }),
    ],
    create: (sr) => {
      const mk = () => [new Biquad(), ...EQ_BANDS.map(() => new Biquad()), new Biquad()]
      const s = new Stereo(mk)
      let active: number[] = []
      return {
        update(q) {
          active = []
          for (const c of [s.l, s.r]) {
            c[0]!.set('highpass', q.hp!, sr)
            EQ_BANDS.forEach((b, i) => c[i + 1]!.set(b.type, q[`${b.id}Freq`]!, sr, b.q, q[`${b.id}Gain`]!))
            c[c.length - 1]!.set('lowpass', q.lp!, sr)
          }
          if (q.hp! > 20.5) active.push(0)
          EQ_BANDS.forEach((b, i) => Math.abs(q[`${b.id}Gain`]!) > 0.01 && active.push(i + 1))
          if (q.lp! < 19900) active.push(EQ_BANDS.length + 1)
        },
        process(L, R, n) {
          for (const i of active) {
            s.l[i]!.process(L, n)
            s.r[i]!.process(R, n)
          }
        },
      }
    },
  },
  {
    type: 'overdrive',
    group: 'drive',
    params: driveParams(45, 4500, -6),
    // soft asymmetric saturation with the clean low end cut before clipping
    create: drive((x, g) => (x > 0 ? softClip(x * g) : 0.85 * softClip(x * g * 1.15)), 320, 36),
  },
  {
    type: 'distortion',
    group: 'drive',
    params: driveParams(60, 4200, -10),
    create: drive((x, g) => clamp(1.4 * Math.atan(x * g), -1, 1), 180, 52),
  },
  {
    type: 'fuzz',
    group: 'drive',
    params: [...driveParams(75, 3000, -12), p('bias', 0, 60, 20, '%')],
    create: drive(
      (x, g, bias) => {
        const v = x * g + bias
        return clamp(v, -0.9, 0.7) - clamp(bias, -0.9, 0.7)
      },
      60,
      60,
    ),
  },
  {
    type: 'amp',
    group: 'amp',
    params: [
      p('model', 0, AMP_MODELS.length - 1, 1, '', { step: 1, options: AMP_MODELS }),
      p('gain', 0, 100, 45, '%'),
      p('bass', -12, 12, 0, 'dB'),
      p('mid', -12, 12, 0, 'dB'),
      p('treble', -12, 12, 0, 'dB'),
      p('presence', -9, 9, 0, 'dB'),
      p('master', -30, 6, -8, 'dB'),
    ],
    create: (sr) =>
      perChannel(sr, () => {
        const cut = new Biquad()
        const bright = new Biquad()
        const inter = new Biquad().set('highpass', 90, sr)
        const smooth = new Biquad().set('lowpass', 7500, sr)
        const bass = new Biquad()
        const mid = new Biquad()
        const treb = new Biquad()
        const pres = new Biquad()
        const os1 = new Oversampler(sr)
        const os2 = new Oversampler(sr)
        let g1 = 1
        let g2 = 1
        let out = 1
        let hard = 1
        let asym = 0
        let sag = 0
        let off = 0
        const sagC = coef(60, sr)
        const s1 = (v: number) => softClip(v * g1 + asym) - off
        const s2 = (v: number) => softClip(v * hard)
        return {
          update(q) {
            const m = AMPS[Math.round(q.model!)] ?? AMPS[0]!
            const db = (q.gain! / 100) * m.pre
            g1 = dbToGain(db * 0.6)
            g2 = dbToGain(db * 0.4)
            hard = m.hard
            asym = m.asym
            off = softClip(asym)
            out = dbToGain(q.master!)
            cut.set('highpass', m.lowCut, sr)
            bright.set('highshelf', 2200, sr, 0.7, 4)
            bass.set('lowshelf', 120, sr, 0.7, q.bass!)
            mid.set('peak', m.mid, sr, 0.8, q.mid!)
            treb.set('highshelf', 3000, sr, 0.7, q.treble!)
            pres.set('peak', 4200, sr, 0.9, q.presence!)
          },
          tick(x) {
            let v = os1.run(bright.tick(cut.tick(x)), s1)
            v = treb.tick(mid.tick(bass.tick(smooth.tick(inter.tick(v)))))
            // supply sag: loud playing lowers headroom a little
            sag += (Math.abs(v) - sag) * sagC
            v = os2.run(v * g2 * (1 - Math.min(0.3, sag * 0.25)), s2)
            return pres.tick(v) * out
          },
        }
      }),
  },
  {
    type: 'cabinet',
    group: 'amp',
    params: [
      p('model', 0, CAB_MODELS.length - 1, 1, '', { step: 1, options: CAB_MODELS }),
      p('mic', 0, 100, 35, '%'),
      p('air', 0, 100, 20, '%'),
      mixParam,
    ],
    create: (sr) =>
      perChannel(sr, () => {
        const f = Array.from({ length: 6 }, () => new Biquad())
        const d = new Delay(Math.ceil(sr * 0.02))
        let comb = 0
        let combD = 10
        let airD = 100
        let air = 0
        let mix = 1
        return {
          update(q) {
            const m = CABS[Math.round(q.model!)] ?? CABS[0]!
            const off = q.mic! / 100
            f[0]!.set('highpass', m.low, sr, 0.9)
            f[1]!.set('peak', m.res, sr, 1.4, m.resDb)
            f[2]!.set('peak', 420, sr, 1, -2.5)
            f[3]!.set('peak', m.presence, sr, 1.1, m.presDb * (1 - off * 0.8))
            f[4]!.set('lowpass', m.high * (1 - off * 0.35), sr, 0.9)
            f[5]!.set('lowpass', m.high * (1.25 - off * 0.35), sr, 0.65)
            comb = 0.18 * off
            combD = (m.comb / 1000) * sr + 1
            airD = 0.0062 * sr
            air = (q.air! / 100) * 0.35
            mix = q.mix! / 100
          },
          tick(x) {
            let v = x
            for (const b of f) v = b.tick(v)
            d.write(v)
            v = v + d.read(combD) * comb + d.read(airD) * air
            return x * (1 - mix) + v * mix
          },
        }
      }),
  },
  {
    type: 'chorus',
    group: 'modulation',
    params: [
      p('rate', 0.05, 8, 0.8, 'Hz', { log: true }),
      p('depth', 0, 100, 45, '%'),
      p('mix', 0, 100, 50, '%'),
    ],
    create: modDelay(9, 9, 2),
  },
  {
    type: 'flanger',
    group: 'modulation',
    params: [
      p('rate', 0.02, 5, 0.25, 'Hz', { log: true }),
      p('depth', 0, 100, 70, '%'),
      p('feedback', -90, 90, 55, '%'),
      p('mix', 0, 100, 60, '%'),
    ],
    create: modDelay(0.4, 5, 1),
  },
  {
    type: 'phaser',
    group: 'modulation',
    params: [
      p('rate', 0.02, 8, 0.4, 'Hz', { log: true }),
      p('depth', 0, 100, 75, '%'),
      p('feedback', 0, 90, 35, '%'),
      p('mix', 0, 100, 50, '%'),
    ],
    create: (sr) => {
      const z = new Stereo(() => new Float64Array(6))
      const last = new Stereo(() => ({ v: 0 }))
      let q = { rate: 0.4, depth: 0.7, fb: 0.3, mix: 0.5 }
      let ph = 0
      const run = (x: number, s: Float64Array, l: { v: number }, a: number) => {
        let v = x + l.v * q.fb
        for (let k = 0; k < 6; k++) {
          const y = -a * v + s[k]!
          s[k] = v + a * y
          v = y
        }
        l.v = v
        return x * (1 - q.mix) + v * q.mix
      }
      return {
        update: (v) =>
          void (q = { rate: v.rate!, depth: v.depth! / 100, fb: v.feedback! / 100, mix: v.mix! / 100 }),
        process(L, R, n) {
          for (let i = 0; i < n; i++) {
            ph += q.rate / sr
            if (ph >= 1) ph -= 1
            const f = (o: number) => {
              const hz = 350 * Math.pow(9, q.depth * (0.5 + 0.5 * Math.sin(2 * Math.PI * (ph + o))))
              const t = Math.tan((Math.PI * hz) / sr)
              return (1 - t) / (1 + t)
            }
            L[i] = run(L[i]!, z.l, last.l, f(0))
            R[i] = run(R[i]!, z.r, last.r, f(0.15))
          }
        },
      }
    },
  },
  {
    type: 'tremolo',
    group: 'modulation',
    params: [
      p('rate', 0.2, 16, 5, 'Hz', { log: true }),
      p('depth', 0, 100, 60, '%'),
      p('shape', 0, 100, 20, '%'),
      p('spread', 0, 100, 0, '%'),
    ],
    create: (sr) => {
      let q = { rate: 5, depth: 0.5, k: 1, spread: 0 }
      let ph = 0
      return {
        update: (v) =>
          void (q = {
            rate: v.rate!,
            depth: v.depth! / 100,
            k: 1 + (v.shape! / 100) * 9,
            spread: v.spread! / 200,
          }),
        process(L, R, n) {
          const g = (o: number) =>
            1 - q.depth * (0.5 + (0.5 * softClip(q.k * Math.sin(2 * Math.PI * (ph + o)))) / softClip(q.k))
          for (let i = 0; i < n; i++) {
            ph += q.rate / sr
            if (ph >= 1) ph -= 1
            L[i]! *= g(0)
            R[i]! *= g(q.spread)
          }
        },
      }
    },
  },
  {
    type: 'delay',
    group: 'space',
    params: [
      p('time', 20, 1500, 380, 'ms', { log: true }),
      p('feedback', 0, 95, 35, '%'),
      p('tone', 500, 12000, 4000, 'Hz', { log: true }),
      p('pingpong', 0, 1, 0, '', { step: 1, options: ['Off', 'On'] }),
      p('mix', 0, 100, 25, '%'),
    ],
    create: (sr) => {
      const d = new Stereo(() => new Delay(Math.ceil(1.6 * sr)))
      const lp = new Stereo(() => new Biquad())
      const hp = new Stereo(() => new Biquad().set('highpass', 90, sr))
      let q = { t: 1000, fb: 0.3, pp: false, mix: 0.3 }
      let t = 0
      return {
        update(v) {
          q = { t: (v.time! / 1000) * sr, fb: v.feedback! / 100, pp: v.pingpong! > 0.5, mix: v.mix! / 100 }
          if (!t) t = q.t
          lp.l.set('lowpass', v.tone!, sr)
          lp.r.set('lowpass', v.tone!, sr)
        },
        process(L, R, n) {
          for (let i = 0; i < n; i++) {
            t += (q.t - t) * 0.0004
            const a = hp.l.tick(lp.l.tick(d.l.read(t)))
            const b = hp.r.tick(lp.r.tick(d.r.read(t)))
            if (q.pp) {
              d.l.write((L[i]! + R[i]!) * 0.5 + b * q.fb)
              d.r.write(a * (q.fb || 1))
            } else {
              d.l.write(L[i]! + a * q.fb)
              d.r.write(R[i]! + b * q.fb)
            }
            L[i]! += a * q.mix
            R[i]! += b * q.mix
          }
        },
      }
    },
  },
  {
    type: 'reverb',
    group: 'space',
    params: [
      p('size', 0, 100, 50, '%'),
      p('decay', 0.2, 12, 1.8, 's', { log: true }),
      p('predelay', 0, 180, 15, 'ms'),
      p('damping', 800, 14000, 5000, 'Hz', { log: true }),
      p('lowcut', 20, 600, 150, 'Hz', { log: true }),
      p('mix', 0, 100, 22, '%'),
    ],
    create: reverb,
  },
  {
    type: 'stereo',
    group: 'utility',
    params: [p('width', 0, 200, 100, '%'), p('double', 0, 100, 0, '%')],
    create: (sr) => {
      const d = new Delay(Math.ceil(sr * 0.03))
      const hp = new Biquad().set('highpass', 180, sr)
      let w = 1
      let dbl = 0
      return {
        update(q) {
          w = q.width! / 100
          dbl = q.double! / 100
        },
        process(L, R, n) {
          for (let i = 0; i < n; i++) {
            const m = (L[i]! + R[i]!) * 0.5
            // decorrelated side made from a delayed mid cancels in mono, so mono playback is unaffected
            d.write(hp.tick(m))
            const s = (L[i]! - R[i]!) * 0.5 * w + d.read(0.013 * sr) * dbl * 0.7
            L[i] = m + s
            R[i] = m - s
          }
        },
      }
    },
  },
  {
    type: 'deesser',
    group: 'dynamics',
    params: [
      p('freq', 3000, 11000, 6200, 'Hz', { log: true }),
      p('threshold', -60, 0, -32, 'dB'),
      p('amount', 0, 24, 9, 'dB'),
    ],
    create: (sr) => {
      const det = new Biquad()
      const split = new Stereo(() => [new Biquad(), new Biquad()] as const)
      const atk = coef(1, sr)
      const rel = coef(60, sr)
      let thr = -30
      let amt = 9
      let env = 0
      let red = 0
      return {
        update(q) {
          det.set('bandpass', q.freq!, sr, 0.9)
          for (const s of [split.l, split.r]) for (const b of s) b.set('lowpass', q.freq! * 0.7, sr)
          thr = q.threshold!
          amt = q.amount!
        },
        process(L, R, n) {
          for (let i = 0; i < n; i++) {
            const a = Math.abs(det.tick((L[i]! + R[i]!) * 0.5))
            env += (a - env) * (a > env ? atk : rel)
            red = clamp((20 * Math.log10(env + 1e-9) - thr) * 0.8, 0, amt)
            const g = red > 0.01 ? 1 - dbToGain(-red) : 0
            // subtract attenuated highs rather than re-summing a crossover: transparent when idle
            L[i]! -= (L[i]! - split.l[0].tick(L[i]!)) * g
            R[i]! -= (R[i]! - split.r[0].tick(R[i]!)) * g
          }
        },
        reduction: () => red,
      }
    },
  },
  {
    type: 'livetune',
    group: 'pitch',
    params: [
      p('key', 0, 11, 0, '', {
        step: 1,
        options: ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'],
      }),
      p('scale', 0, LIVETUNE_SCALES.length - 1, 0, '', {
        step: 1,
        options: LIVETUNE_SCALES.map((s) => s.en),
      }),
      p('speed', 0, 200, 20, 'ms'),
      p('amount', 0, 100, 100, '%'),
    ],
    create: liveTune,
    latency: (sr) => Math.ceil(sr / 80) + 8,
  },
  {
    type: 'limiter',
    group: 'dynamics',
    params: [
      p('gain', 0, 24, 0, 'dB'),
      p('ceiling', -12, 0, -1, 'dB'),
      p('release', 10, 500, 80, 'ms', { log: true }),
    ],
    create: limiter,
    latency: (sr) => Math.round((LIMIT_LOOKAHEAD_MS * sr) / 1000),
  },
]

export const effectDef = (type: string): EffectDef | undefined => EFFECTS.find((e) => e.type === type)
export const defaultParams = (type: string): Record<string, number> =>
  Object.fromEntries(effectDef(type)?.params.map((q) => [q.id, q.def]) ?? [])

/** Fill gaps and clamp, so presets from older versions or other users can never push a processor out of range. */
export function sanitizeParams(type: string, raw: Record<string, unknown>): Record<string, number> {
  const out: Record<string, number> = {}
  for (const s of effectDef(type)?.params ?? []) {
    const v = raw[s.id]
    out[s.id] = typeof v === 'number' && Number.isFinite(v) ? clamp(v, s.min, s.max) : s.def
  }
  return out
}

/** Magnitude response of the EQ in dB at `hz`, for the curve display. */
export function eqResponse(q: Record<string, number>, hz: number, sr = 48000): number {
  const w = (2 * Math.PI * hz) / sr
  let db = 0
  const add = (type: FilterType, f: number, Q: number, g: number) => {
    const b = new Biquad().set(type, f, sr, Q, g)
    const c = Math.cos(w)
    const c2 = Math.cos(2 * w)
    const s = Math.sin(w)
    const s2 = Math.sin(2 * w)
    const num = (b.b0 + b.b1 * c + b.b2 * c2) ** 2 + (b.b1 * s + b.b2 * s2) ** 2
    const den = (1 + b.a1 * c + b.a2 * c2) ** 2 + (b.a1 * s + b.a2 * s2) ** 2
    db += 10 * Math.log10(num / den + 1e-12)
  }
  if (q.hp! > 20.5) add('highpass', q.hp!, Math.SQRT1_2, 0)
  for (const b of EQ_BANDS) add(b.type, q[`${b.id}Freq`]!, b.q, q[`${b.id}Gain`]!)
  if (q.lp! < 19900) add('lowpass', q.lp!, Math.SQRT1_2, 0)
  return db
}
