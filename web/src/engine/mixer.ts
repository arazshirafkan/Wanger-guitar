import { click, instrumentNote } from '@/dsp/synth'
import { clamp, dbToGain } from '@/dsp/util'
import { valueAt } from './automation'
import type { EffectProcessor } from './effects'
import { effectDef, sanitizeParams } from './effects'
import type { EffectInstance, PcmAsset, Project, Region, Track } from './types'

export const BLOCK = 128

/** Fixed delay used to line up signal paths whose effects add latency. */
class PathDelay {
  private readonly l: Float32Array
  private readonly r: Float32Array
  private w = 0
  constructor(readonly samples: number) {
    this.l = new Float32Array(samples)
    this.r = new Float32Array(samples)
  }
  addInto(
    L: Float32Array,
    R: Float32Array,
    inL: Float32Array,
    inR: Float32Array,
    g: number,
    n: number,
  ): void {
    for (let i = 0; i < n; i++) {
      const dl = this.l[this.w]!
      const dr = this.r[this.w]!
      this.l[this.w] = inL[i]! * g
      this.r[this.w] = inR[i]! * g
      this.w = (this.w + 1) % this.samples
      L[i]! += dl
      R[i]! += dr
    }
  }
}

interface FxNode {
  id: string
  type: string
  proc: EffectProcessor
  params: Record<string, number>
  applied: Record<string, number> | null
  bypass: boolean
  latency: number
}

class Strip {
  L = new Float32Array(BLOCK)
  R = new Float32Array(BLOCK)
  fx: FxNode[] = []
  gl = -1
  gr = -1
  peakL = 0
  peakR = 0
  /** Samples of delay at the output of this strip relative to the timeline. */
  arrival = 0
  inputLatency = 0

  constructor(private readonly sr: number) {}

  setEffects(list: EffectInstance[]): void {
    const old = new Map(this.fx.map((f) => [f.id, f]))
    this.fx = list.flatMap((e) => {
      const def = effectDef(e.type)
      if (!def) return []
      const prev = old.get(e.id)
      const params = sanitizeParams(e.type, e.params)
      if (prev && prev.type === e.type) {
        prev.params = params
        prev.bypass = e.bypass
        return [prev]
      }
      return [
        {
          id: e.id,
          type: e.type,
          proc: def.create(this.sr),
          params,
          applied: null,
          bypass: e.bypass,
          latency: def.latency?.(this.sr) ?? 0,
        },
      ]
    })
  }

  get latency(): number {
    return this.fx.reduce((s, f) => s + (f.bypass ? 0 : f.latency), 0)
  }

  runEffects(n: number, override?: (fx: FxNode) => Record<string, number>): void {
    for (const f of this.fx) {
      if (f.bypass) continue
      const q = override ? override(f) : f.params
      if (f.applied !== q && !same(f.applied, q)) {
        f.proc.update(q)
        f.applied = q
      }
      f.proc.process(this.L, this.R, n)
    }
  }

  applyGain(l: number, r: number, n: number): void {
    if (this.gl < 0) {
      this.gl = l
      this.gr = r
    }
    const sl = (l - this.gl) / n
    const s2 = (r - this.gr) / n
    let pl = this.peakL
    let pr = this.peakR
    for (let i = 0; i < n; i++) {
      this.gl += sl
      this.gr += s2
      const a = (this.L[i]! *= this.gl)
      const b = (this.R[i]! *= this.gr)
      if (a > pl || -a > pl) pl = Math.abs(a)
      if (b > pr || -b > pr) pr = Math.abs(b)
    }
    this.gl = l
    this.gr = r
    this.peakL = pl
    this.peakR = pr
  }
}

function same(a: Record<string, number> | null, b: Record<string, number>): boolean {
  if (!a) return false
  for (const k in b) if (a[k] !== b[k]) return false
  return true
}

/** Balance control: unity at centre, constant for the louder side. */
export function panGains(pan: number): [number, number] {
  return [pan > 0 ? Math.cos((pan * Math.PI) / 2) : 1, pan < 0 ? Math.cos((-pan * Math.PI) / 2) : 1]
}

export interface MeterFrame {
  position: number
  playing: boolean
  tracks: Record<string, [number, number]>
  master: [number, number]
  reduction: Record<string, number>
}

/**
 * The single mixing implementation. The AudioWorklet runs it for playback and a worker runs it for export,
 * so what is heard and what is rendered come from the same code.
 */
export class MixEngine {
  private project: Project | null = null
  private readonly assets = new Map<string, PcmAsset>()
  private readonly strips = new Map<string, Strip>()
  private readonly master: Strip
  private order: Track[] = []
  private readonly delays = new Map<string, PathDelay>()
  private totalLatency = 0
  private readonly clickHi: Float32Array
  private readonly clickLo: Float32Array
  /** Playhead in samples; negative during a count-in. */
  position = 0
  playing = false
  /** Ignored for exports. */
  live = true
  /** Track that receives the hardware input for monitoring. */
  monitorTrack: string | null = null
  onLoop: (() => void) | null = null

  constructor(readonly sampleRate: number) {
    this.master = new Strip(sampleRate)
    this.clickHi = click(true, sampleRate)
    this.clickLo = click(false, sampleRate)
  }

  setAsset(id: string, pcm: PcmAsset): void {
    this.assets.set(id, pcm)
  }
  hasAsset(id: string): boolean {
    return this.assets.has(id)
  }
  dropAssetsExcept(ids: Set<string>): void {
    for (const k of this.assets.keys()) if (!ids.has(k)) this.assets.delete(k)
  }

  /** Latency from timeline to output introduced by effects. */
  get latency(): number {
    return this.totalLatency
  }

  setProject(p: Project): void {
    this.project = p
    const ids = new Set(p.tracks.map((t) => t.id))
    for (const k of this.strips.keys()) if (!ids.has(k)) this.strips.delete(k)
    for (const t of p.tracks) {
      let s = this.strips.get(t.id)
      if (!s) this.strips.set(t.id, (s = new Strip(this.sampleRate)))
      s.setEffects(t.effects)
    }
    this.master.setEffects(p.masterEffects)
    this.order = sortTracks(p.tracks)
    this.computeLatency()
  }

  private computeLatency(): void {
    const p = this.project!
    const byId = new Map(p.tracks.map((t) => [t.id, t]))
    const into = new Map<string, number>()
    const reach = (dest: string, v: number) => into.set(dest, Math.max(into.get(dest) ?? 0, v))
    for (const t of this.order) {
      const s = this.strips.get(t.id)!
      s.inputLatency = t.kind === 'bus' ? (into.get(t.id) ?? 0) : 0
      s.arrival = s.inputLatency + s.latency
      for (const d of routes(t, byId)) reach(d.dest, s.arrival)
    }
    this.master.inputLatency = into.get('master') ?? 0
    this.totalLatency = this.master.inputLatency + this.master.latency
    const live = new Set<string>()
    for (const t of this.order) {
      const s = this.strips.get(t.id)!
      for (const d of routes(t, byId)) {
        const need = (into.get(d.dest) ?? 0) - s.arrival
        const key = `${t.id}>${d.dest}:${d.kind}`
        if (need > 0) {
          live.add(key)
          if (this.delays.get(key)?.samples !== need) this.delays.set(key, new PathDelay(need))
        }
      }
    }
    for (const k of this.delays.keys()) if (!live.has(k)) this.delays.delete(k)
  }

  /** Render up to any number of frames; `input` is live audio for the monitored track. */
  process(outL: Float32Array, outR: Float32Array, n: number, input?: [Float32Array, Float32Array]): void {
    let done = 0
    while (done < n) {
      let len = Math.min(BLOCK, n - done)
      const p = this.project
      if (this.playing && p?.loop.enabled && this.live) {
        const end = Math.round(p.loop.end * this.sampleRate)
        const start = Math.round(p.loop.start * this.sampleRate)
        if (end > start && this.position < end && this.position + len > end) len = end - this.position
      }
      this.block(outL, outR, done, len, input)
      done += len
      if (this.playing) {
        this.position += len
        if (p?.loop.enabled && this.live) {
          const end = Math.round(p.loop.end * this.sampleRate)
          const start = Math.round(p.loop.start * this.sampleRate)
          if (end > start && this.position === end) {
            this.position = start
            this.onLoop?.()
          }
        }
      }
    }
  }

  private block(
    outL: Float32Array,
    outR: Float32Array,
    at: number,
    n: number,
    input?: [Float32Array, Float32Array],
  ): void {
    const p = this.project
    const m = this.master
    m.L.fill(0, 0, n)
    m.R.fill(0, 0, n)
    if (p) {
      const byId = new Map(p.tracks.map((t) => [t.id, t]))
      const audible = audibleTracks(p.tracks)
      const now = this.position / this.sampleRate
      for (const t of this.order) {
        const s = this.strips.get(t.id)!
        // buses already hold this block's input; they are cleared after use
        if (t.kind !== 'bus') {
          s.L.fill(0, 0, n)
          s.R.fill(0, 0, n)
        }
        if (t.kind !== 'bus' && this.playing) this.readRegions(t, s, n)
        if (input && this.monitorTrack === t.id)
          for (let i = 0; i < n; i++) {
            s.L[i]! += input[0][at + i]!
            s.R[i]! += input[1][at + i]!
          }
        // automation follows the audio, which is late by the latency accumulated so far
        const time = now - s.arrival / this.sampleRate
        const lanes = t.automation.filter((a) => a.enabled && a.points.length)
        const lane = (target: string) => lanes.find((a) => a.target === target)
        s.runEffects(
          n,
          lanes.some((a) => a.target.startsWith('fx:'))
            ? (f) => {
                let q = f.params
                for (const spec of effectDef(f.type)!.params) {
                  const a = lane(`fx:${f.id}:${spec.id}`)
                  if (a) q = { ...q, [spec.id]: clamp(valueAt(a.points, time), spec.min, spec.max) }
                }
                return q
              }
            : undefined,
        )
        const vol = lane('volume')
        const pan = lane('pan')
        const g = audible.has(t.id) ? dbToGain(vol ? valueAt(vol.points, time) : t.volumeDb) : 0
        const [gl, gr] = panGains(clamp(pan ? valueAt(pan.points, time) : t.pan, -1, 1))
        s.applyGain(g * gl, g * gr, n)
        for (const d of routes(t, byId)) {
          const dest = d.dest === 'master' ? m : this.strips.get(d.dest)!
          const delay = this.delays.get(`${t.id}>${d.dest}:${d.kind}`)
          if (delay) delay.addInto(dest.L, dest.R, s.L, s.R, d.gain, n)
          else
            for (let i = 0; i < n; i++) {
              dest.L[i]! += s.L[i]! * d.gain
              dest.R[i]! += s.R[i]! * d.gain
            }
        }
        if (t.kind === 'bus') {
          s.L.fill(0, 0, n)
          s.R.fill(0, 0, n)
        }
      }
      m.runEffects(n)
      const g = dbToGain(p.masterDb)
      m.applyGain(g, g, n)
      if (this.playing && this.live && (p.metronome || this.position < 0)) this.metronome(p, m, n)
    }
    for (let i = 0; i < n; i++) {
      outL[at + i] = m.L[i]!
      outR[at + i] = m.R[i]!
    }
  }

  private readRegions(t: Track, s: Strip, n: number): void {
    const sr = this.sampleRate
    for (const r of t.regions) {
      if (r.muted) continue
      const start = Math.round(r.start * sr)
      const len = Math.round(r.duration * sr)
      const tail = r.notes ? sr * 0.08 : 0
      if (start >= this.position + n || start + len + tail <= this.position) continue
      if (r.notes) this.readNotes(t, r, s, n, start, len)
      else this.readAudio(r, s, n, start, len)
    }
  }

  private readAudio(r: Region, s: Strip, n: number, start: number, len: number): void {
    const a = r.assetId ? this.assets.get(r.assetId) : undefined
    if (!a) return
    const cl = a.channels[0]!
    const cr = a.channels[1] ?? cl
    const off = Math.round(r.offset * this.sampleRate)
    const fi = Math.round(r.fadeIn * this.sampleRate)
    const fo = Math.round(r.fadeOut * this.sampleRate)
    const g = dbToGain(r.gainDb)
    const from = Math.max(0, start - this.position)
    const to = Math.min(n, start + len - this.position)
    for (let i = from; i < to; i++) {
      const k = this.position + i - start
      const p = r.reverse ? off + len - 1 - k : off + k
      if (p < 0 || p >= cl.length) continue
      let e = g
      if (k < fi) e *= Math.sin((Math.PI / 2) * (k / fi))
      if (len - k < fo) e *= Math.sin((Math.PI / 2) * ((len - k) / fo))
      s.L[i]! += cl[p]! * e
      s.R[i]! += cr[p]! * e
    }
  }

  private readNotes(t: Track, r: Region, s: Strip, n: number, start: number, len: number): void {
    const sr = this.sampleRate
    const inst = t.instrument ?? 'guitar'
    const rel = Math.round(sr * 0.06)
    const g = dbToGain(r.gainDb)
    for (const note of r.notes!) {
      const on = Math.round(note.time * sr)
      if (on >= len) continue
      const a = start + on
      const hold =
        inst === 'drums' ? Infinity : Math.round(Math.min(note.duration, r.duration - note.time) * sr)
      const b = this.position - a
      if (b + n <= 0 || b > hold + rel || b > sr * 4) continue
      const buf = instrumentNote(inst, note.midi, sr)
      const v = g * 0.6 * note.velocity
      for (let i = Math.max(0, -b); i < n; i++) {
        const k = b + i
        if (k >= buf.length || k >= hold + rel) break
        const y = buf[k]! * v * (k > hold ? 1 - (k - hold) / rel : 1)
        s.L[i]! += y
        s.R[i]! += y
      }
    }
  }

  private metronome(p: Project, m: Strip, n: number): void {
    const beat = (60 / p.bpm) * this.sampleRate * (4 / p.timeSignature[1])
    const first = Math.floor((this.position - this.clickHi.length) / beat)
    for (let b = first; b * beat < this.position + n; b++) {
      const at = Math.round(b * beat)
      const buf =
        ((b % p.timeSignature[0]) + p.timeSignature[0]) % p.timeSignature[0] === 0
          ? this.clickHi
          : this.clickLo
      for (let i = Math.max(0, at - this.position); i < n; i++) {
        const k = this.position + i - at
        if (k >= buf.length) break
        m.L[i]! += buf[k]! * 0.6
        m.R[i]! += buf[k]! * 0.6
      }
    }
  }

  /** Peaks since the previous call. */
  meters(): MeterFrame {
    const tracks: MeterFrame['tracks'] = {}
    const reduction: MeterFrame['reduction'] = {}
    const take = (s: Strip): [number, number] => {
      const v: [number, number] = [s.peakL, s.peakR]
      s.peakL = s.peakR = 0
      for (const f of s.fx) if (!f.bypass && f.proc.reduction) reduction[f.id] = f.proc.reduction()
      return v
    }
    for (const [id, s] of this.strips) tracks[id] = take(s)
    return {
      position: this.position / this.sampleRate,
      playing: this.playing,
      tracks,
      master: take(this.master),
      reduction,
    }
  }
}

function routes(t: Track, byId: Map<string, Track>): { dest: string; gain: number; kind: string }[] {
  const ok = (id: string) => id === 'master' || (byId.get(id)?.kind === 'bus' && id !== t.id)
  const out = [{ dest: ok(t.output) ? t.output : 'master', gain: 1, kind: 'out' }]
  if (t.kind !== 'bus')
    for (const s of t.sends)
      if (byId.get(s.bus)?.kind === 'bus') out.push({ dest: s.bus, gain: dbToGain(s.gainDb), kind: 'send' })
  return out
}

/** Sources first, then buses so that each bus runs after everything feeding it. Cycles fall back to master order. */
function sortTracks(tracks: Track[]): Track[] {
  const buses = tracks.filter((t) => t.kind === 'bus')
  const depth = (t: Track, seen: string[] = []): number => {
    const next = buses.find((b) => b.id === t.output)
    return !next || seen.includes(next.id) ? 0 : 1 + depth(next, [...seen, t.id])
  }
  return [...tracks.filter((t) => t.kind !== 'bus'), ...buses.sort((a, b) => depth(b) - depth(a))]
}

/** True when sending `trackId` to `busId` would create a feedback loop. */
export function wouldLoop(tracks: Track[], trackId: string, busId: string): boolean {
  let cur: string | undefined = busId
  const seen = new Set<string>()
  while (cur && cur !== 'master' && !seen.has(cur)) {
    if (cur === trackId) return true
    seen.add(cur)
    cur = tracks.find((t) => t.id === cur)?.output
  }
  return false
}

export function audibleTracks(tracks: Track[]): Set<string> {
  const solo = tracks.filter((t) => t.solo)
  const out = new Set<string>()
  for (const t of tracks) {
    if (t.mute) continue
    if (!solo.length || t.solo) out.add(t.id)
    else if (
      t.kind === 'bus'
        ? solo.some((s) => s.output === t.id || s.sends.some((q) => q.bus === t.id))
        : solo.some((s) => s.kind === 'bus' && s.id === t.output)
    )
      out.add(t.id)
  }
  return out
}

export const regionEnd = (r: Region): number => r.start + r.duration
export const projectEnd = (p: Project): number =>
  Math.max(0, ...p.tracks.flatMap((t) => t.regions.filter((r) => !r.muted).map(regionEnd)))
export const projectAssetIds = (p: Project): Set<string> =>
  new Set(
    p.tracks
      .flatMap((t) => [...t.regions, ...t.takes])
      .flatMap((r) => [
        ...(r.assetId ? [r.assetId] : []),
        ...(r.processing ? [r.processing.sourceAssetId] : []),
      ]),
  )

export interface RenderOptions {
  start?: number
  end?: number
  /** Extra seconds for reverb and delay tails. */
  tail?: number
  onProgress?: (p: number) => void
  cancelled?: () => boolean
}

/** Offline mixdown with effect latency removed. */
export function renderMix(
  project: Project,
  assets: Map<string, PcmAsset>,
  sampleRate: number,
  o: RenderOptions = {},
): [Float32Array, Float32Array] {
  const e = new MixEngine(sampleRate)
  e.live = false
  for (const [id, a] of assets) e.setAsset(id, a)
  e.setProject(project)
  const start = Math.round((o.start ?? 0) * sampleRate)
  const end = Math.round(((o.end ?? projectEnd(project)) + (o.tail ?? 0)) * sampleRate)
  const n = Math.max(0, end - start)
  const L = new Float32Array(n)
  const R = new Float32Array(n)
  e.position = start
  e.playing = true
  const skip = e.latency
  const bl = new Float32Array(BLOCK)
  const br = new Float32Array(BLOCK)
  for (let i = 0; i < n + skip; i += BLOCK) {
    e.process(bl, br, BLOCK)
    const at = i - skip
    for (let k = Math.max(0, -at); k < BLOCK && at + k < n; k++) {
      L[at + k] = bl[k]!
      R[at + k] = br[k]!
    }
    if (i % (BLOCK * 512) === 0) {
      if (o.cancelled?.()) throw new DOMException('Render cancelled', 'AbortError')
      o.onProgress?.(i / (n + skip))
    }
  }
  return [L, R]
}
