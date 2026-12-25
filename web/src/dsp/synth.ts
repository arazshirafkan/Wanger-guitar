import { Biquad } from './biquad'
import { midiToHz, rng } from './util'

/** Karplus–Strong string with pick-position comb and fractional-delay tuning. */
export function pluck(
  midi: number,
  seconds: number,
  sr: number,
  opts: { bright?: number; seed?: number; bass?: boolean } = {},
): Float32Array {
  const bright = opts.bright ?? 0.6
  const hz = midiToHz(midi)
  const n = Math.round(seconds * sr)
  const out = new Float32Array(n)
  const damp = 0.5 * (1 - bright) + 0.02
  // loop filter (1-d)+d z^-1 has phase delay ≈ d at low frequencies
  const total = sr / hz - damp
  const len = Math.floor(total - 0.1)
  const frac = total - len
  const ap = (1 - frac) / (1 + frac)
  const t60 = opts.bass ? 6 : 5 * Math.pow(2, -(midi - 40) / 24)
  const loss = Math.pow(10, -3 / (hz * t60))
  const rand = rng(opts.seed ?? midi * 131)
  const buf = new Float32Array(len)
  let lp = 0
  for (let i = 0; i < len; i++) {
    lp += (rand() * 2 - 1 - lp) * (0.25 + bright * 0.6)
    buf[i] = lp
  }
  const pick = Math.max(1, Math.round(len * 0.14))
  const exc = buf.map((v, i) => v - buf[(i - pick + len) % len]!)
  let m = 0
  for (const v of exc) m += v / len
  for (let i = 0; i < len; i++) buf[i] = exc[i]! - m
  let idx = 0
  let prev = 0
  let ax = 0
  let ay = 0
  let top = 0
  for (let i = 0; i < n; i++) {
    const v = buf[idx]!
    const f = ((1 - damp) * v + damp * prev) * loss
    prev = v
    const y = ap * f + ax - ap * ay
    ax = f
    ay = y
    buf[idx] = y
    idx = (idx + 1) % len
    out[i] = v
    if (i < sr * 0.05) top = Math.max(top, Math.abs(v))
  }
  const g = 0.7 / (top || 1)
  const rel = Math.min(n, Math.round(sr * 0.02))
  for (let i = 0; i < n; i++) out[i]! *= g * Math.min(1, (n - i) / rel)
  return out
}

/** Soft electric-piano-like tone: two-operator FM with exponential decay. */
export function keys(midi: number, seconds: number, sr: number): Float32Array {
  const hz = midiToHz(midi)
  const n = Math.round(seconds * sr)
  const out = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    const t = i / sr
    const mod = Math.sin(2 * Math.PI * hz * t) * 1.4 * Math.exp(-t * 4)
    const bell = Math.sin(2 * Math.PI * hz * 7 * t) * 0.12 * Math.exp(-t * 14)
    out[i] = 0.5 * Math.min(1, t * 400) * Math.exp(-t * 1.6) * Math.sin(2 * Math.PI * hz * t + mod + bell)
  }
  return out
}

/** General-MIDI-style drum subset. */
export function drum(note: number, sr: number): Float32Array {
  const r = rng(note * 77)
  const mk = (s: number, fn: (t: number) => number) => {
    const o = new Float32Array(Math.round(s * sr))
    for (let i = 0; i < o.length; i++) o[i] = fn(i / sr)
    return o
  }
  if (note <= 36)
    return mk(
      0.45,
      (t) => 0.95 * Math.sin(2 * Math.PI * (48 * t + 7.5 * (1 - Math.exp(-t * 32)))) * Math.exp(-t * 9),
    )
  if (note <= 40) {
    const hp = new Biquad().set('highpass', 1200, sr)
    return mk(
      0.28,
      (t) =>
        0.4 * Math.sin(2 * Math.PI * 190 * t) * Math.exp(-t * 28) +
        hp.tick(r() * 2 - 1) * 0.55 * Math.exp(-t * 19),
    )
  }
  const metal = [42, 44, 46, 49, 51, 57].includes(note)
  if (metal) {
    const decay = note === 42 || note === 44 ? 60 : note === 46 ? 11 : 4
    const hp = new Biquad().set('highpass', 7000, sr)
    return mk(Math.min(1.6, 5 / decay), (t) => hp.tick(r() * 2 - 1) * 0.4 * Math.exp(-t * decay))
  }
  const f = 70 + (note - 41) * 14
  return mk(
    0.5,
    (t) => 0.7 * Math.sin(2 * Math.PI * (f * t + 2 * (1 - Math.exp(-t * 24)))) * Math.exp(-t * 8),
  )
}

export function click(accent: boolean, sr: number): Float32Array {
  const n = Math.round(sr * 0.045)
  const f = accent ? 1760 : 1175
  const o = new Float32Array(n)
  for (let i = 0; i < n; i++)
    o[i] = (accent ? 0.7 : 0.45) * Math.sin((2 * Math.PI * f * i) / sr) * Math.exp((-i / sr) * 110)
  return o
}

export type InstrumentId = 'guitar' | 'bass' | 'keys' | 'drums'
const cache = new Map<string, Float32Array>()
export function instrumentNote(inst: InstrumentId, midi: number, sr: number): Float32Array {
  const key = `${inst}:${midi}:${sr}`
  let b = cache.get(key)
  if (!b) {
    b =
      inst === 'drums'
        ? drum(midi, sr)
        : inst === 'keys'
          ? keys(midi, 4, sr)
          : pluck(midi, 4, sr, inst === 'bass' ? { bright: 0.25, bass: true } : { bright: 0.6 })
    cache.set(key, b)
  }
  return b
}
