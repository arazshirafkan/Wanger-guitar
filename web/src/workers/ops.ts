import type { Alignment } from '@/dsp/align'
import { alignRecordings } from '@/dsp/align'
import type { AudioHealth } from '@/dsp/cleanup'
import { analyzeHealth, declick, noiseProfile, reduceNoise, removeDc, removeHum } from '@/dsp/cleanup'
import type { ChordSpan, KeyEstimate, Section } from '@/dsp/harmony'
import { chroma, detectChords, detectSections, estimateKey } from '@/dsp/harmony'
import { spectrogram } from '@/dsp/fft'
import type { Loudness } from '@/dsp/loudness'
import { measureLoudness } from '@/dsp/loudness'
import type { AnalyzeOptions, PerformanceReport } from '@/dsp/performance'
import { analyzePerformance } from '@/dsp/performance'
import type {
  CorrectionSettings,
  EditableNote,
  PitchAnalysis,
  PolyReport,
  SourceKind,
} from '@/dsp/pitchcorrect'
import { analyzePitch, correctPolyphonic, renderCorrection } from '@/dsp/pitchcorrect'
import { resample } from '@/dsp/resample'
import type { TempoEstimate } from '@/dsp/rhythm'
import { detectOnsets, estimateTempo } from '@/dsp/rhythm'
import type { StemName } from '@/dsp/stems'
import { separateDsp, STEM_NAMES } from '@/dsp/stems'
import { stretchAndShift } from '@/dsp/stretch'
import type { Progress } from '@/dsp/util'
import { dbToGain, gainToDb, peak, rms, toMono } from '@/dsp/util'
import { projectAssetIds, renderMix } from '@/engine/mixer'
import type { PcmAsset, Project } from '@/engine/types'
import type { AssetMeta } from '@/lib/db'
import { db, loadPcm, saveAsset } from '@/lib/db'

/** A stretch of stored audio. */
export interface Clip {
  assetId: string
  offset?: number
  duration?: number
}

export interface SongAnalysis {
  duration: number
  tempo: TempoEstimate
  key: KeyEstimate
  chords: ChordSpan[]
  sections: Section[]
  tuningCents: number
  difficult: { start: number; end: number; density: number }[]
}

export interface MixCheck {
  loudness: Loudness
  /** Share of energy per band in dB relative to total. */
  bands: { id: 'sub' | 'bass' | 'lowmid' | 'mid' | 'presence' | 'air'; db: number }[]
  /** -1..1 */
  correlation: number
  balance: number
  health: AudioHealth
  tempo: TempoEstimate
  crestDb: number
}

export interface CleanupOptions {
  dc?: boolean
  hum?: 0 | 50 | 60 | 'auto'
  declick?: number
  noise?: { db: number; region?: { start: number; end: number } }
}

async function read(c: Clip): Promise<{ ch: Float32Array[]; meta: AssetMeta }> {
  const meta = await (await db()).get('assets', c.assetId)
  if (!meta) throw new Error('Audio not found')
  const all = await loadPcm(c.assetId)
  const a = Math.round((c.offset ?? 0) * meta.sampleRate)
  const b = c.duration === undefined ? all[0]!.length : a + Math.round(c.duration * meta.sampleRate)
  return { ch: a === 0 && b >= all[0]!.length ? all : all.map((x) => x.slice(a, b)), meta }
}

const derived = (ch: Float32Array[], m: AssetMeta, suffix: string) =>
  saveAsset(ch, { name: `${m.name} ${suffix}`, sampleRate: m.sampleRate, kind: 'derived' })
/** Chroma and tempo need nothing above 11 kHz; analysing at 22.05 kHz is much faster on long songs. */
const forAnalysis = (ch: Float32Array[], sr: number) => resample(toMono(ch), sr, 22050)

export async function loadProjectAudio(p: Project): Promise<Map<string, PcmAsset>> {
  const out = new Map<string, PcmAsset>()
  const d = await db()
  for (const id of projectAssetIds(p)) {
    const m = await d.get('assets', id)
    if (m) out.set(id, { channels: (await loadPcm(id)).map((c) => resample(c, m.sampleRate, p.sampleRate)) })
  }
  return out
}

export const ops = {
  async render(
    a: { project: Project; start?: number; end?: number; tail?: number; normalizeLufs?: number },
    progress: Progress,
  ): Promise<{ channels: Float32Array[]; loudness: Loudness; gainDb: number }> {
    const audio = await loadProjectAudio(a.project)
    const channels: Float32Array[] = renderMix(a.project, audio, a.project.sampleRate, {
      start: a.start,
      end: a.end,
      tail: a.tail,
      onProgress: (p) => progress(p * 0.9),
    })
    let loudness = measureLoudness(channels, a.project.sampleRate)
    let gainDb = 0
    if (a.normalizeLufs !== undefined && Number.isFinite(loudness.integrated)) {
      // never push true peaks past -1 dBTP: the target may be missed on dynamic material, and that is reported
      gainDb = Math.min(a.normalizeLufs - loudness.integrated, -1 - loudness.truePeakDb)
      const g = dbToGain(gainDb)
      for (const c of channels) for (let i = 0; i < c.length; i++) c[i]! *= g
      loudness = measureLoudness(channels, a.project.sampleRate)
    }
    return { channels, loudness, gainDb }
  },

  async bounce(
    a: { project: Project; name: string; start?: number; end?: number },
    progress: Progress,
  ): Promise<AssetMeta> {
    const r = await ops.render(a, progress)
    return saveAsset(r.channels, { name: a.name, sampleRate: a.project.sampleRate, kind: 'derived' })
  },

  async performance(a: { clip: Clip; opts: AnalyzeOptions }): Promise<PerformanceReport> {
    const { ch, meta } = await read(a.clip)
    return analyzePerformance(toMono(ch), meta.sampleRate, a.opts)
  },

  async pitch(a: { clip: Clip; kind: SourceKind }): Promise<PitchAnalysis> {
    const { ch, meta } = await read(a.clip)
    return analyzePitch(toMono(ch), meta.sampleRate, a.kind)
  },

  async correct(
    a: { clip: Clip; analysis: PitchAnalysis; notes: EditableNote[]; settings: CorrectionSettings },
    progress: Progress,
  ): Promise<AssetMeta> {
    const { ch, meta } = await read(a.clip)
    const out = ch.map((c, i) =>
      renderCorrection(c, meta.sampleRate, a.analysis.frames, a.notes, a.settings, (p) =>
        progress((i + p) / ch.length),
      ),
    )
    return derived(out, meta, '(tuned)')
  },

  async correctPoly(
    a: { clip: Clip; strength: number },
    progress: Progress,
  ): Promise<{ asset: AssetMeta; report: PolyReport }> {
    const { ch, meta } = await read(a.clip)
    const r = correctPolyphonic(ch, meta.sampleRate, a.strength, progress)
    return { asset: await derived(r.channels, meta, '(tuned)'), report: r.report }
  },

  async health(a: { clip: Clip }): Promise<AudioHealth> {
    const { ch, meta } = await read(a.clip)
    return analyzeHealth(toMono(ch), meta.sampleRate)
  },

  async cleanup(
    a: { clip: Clip; opts: CleanupOptions },
    progress: Progress,
  ): Promise<{ asset: AssetMeta; repairedClicks: number; hum: number }> {
    const { ch, meta } = await read(a.clip)
    const sr = meta.sampleRate
    let repaired = 0
    const hum = a.opts.hum === 'auto' ? analyzeHealth(toMono(ch), sr).humHz : (a.opts.hum ?? 0)
    const out = ch.map((c, i) => {
      let y = c
      if (a.opts.dc) y = removeDc(y)
      if (a.opts.declick) {
        const r = declick(y, sr, a.opts.declick)
        y = r.audio
        repaired += r.repaired
      }
      if (hum) y = removeHum(y, sr, hum)
      if (a.opts.noise)
        y = reduceNoise(y, noiseProfile(y, sr, a.opts.noise.region), a.opts.noise.db, (p) =>
          progress((i + p) / ch.length),
        )
      return y
    })
    return { asset: await derived(out, meta, '(clean)'), repairedClicks: repaired, hum }
  },

  async stretch(a: { clip: Clip; rate: number; semitones: number }, progress: Progress): Promise<AssetMeta> {
    const { ch, meta } = await read(a.clip)
    return derived(
      stretchAndShift(ch, a.rate, a.semitones, progress),
      meta,
      `(${Math.round(a.rate * 100)}% ${a.semitones >= 0 ? '+' : ''}${a.semitones})`,
    )
  },

  /** Gain that brings the clip to a peak level or an integrated loudness. */
  async normalizeGain(a: { clip: Clip; mode: 'peak' | 'lufs'; target: number }): Promise<number | null> {
    const { ch, meta } = await read(a.clip)
    if (a.mode === 'peak') {
      const p = Math.max(...ch.map(peak))
      return p > 0 ? a.target - gainToDb(p) : null
    }
    const l = measureLoudness(ch, meta.sampleRate)
    return Number.isFinite(l.integrated) ? Math.min(a.target - l.integrated, -1 - l.truePeakDb) : null
  },

  async stems(a: { clip: Clip }, progress: Progress): Promise<Record<StemName, AssetMeta>> {
    const { ch, meta } = await read(a.clip)
    const s = separateDsp(ch, meta.sampleRate, (p) => progress(p * 0.95))
    const out = {} as Record<StemName, AssetMeta>
    for (const n of STEM_NAMES) out[n] = await derived(s[n], meta, `– ${n}`)
    return out
  },

  async align(a: { reference: Clip; other: Clip }): Promise<Alignment> {
    const r = await read(a.reference)
    const o = await read(a.other)
    return alignRecordings(forAnalysis(r.ch, r.meta.sampleRate), forAnalysis(o.ch, o.meta.sampleRate), 22050)
  },

  async song(a: { clip: Clip }, progress: Progress): Promise<SongAnalysis> {
    const { ch, meta } = await read(a.clip)
    const x = forAnalysis(ch, meta.sampleRate)
    progress(0.2)
    const tempo = estimateTempo(x, 22050)
    progress(0.5)
    const c = chroma(x, 22050)
    progress(0.8)
    const chords = detectChords(c)
    const sections = detectSections(c)
    return {
      duration: x.length / 22050,
      tempo,
      key: estimateKey(c),
      chords,
      sections,
      tuningCents: c.tuningCents,
      difficult: densePassages(x, chords),
    }
  },

  async mixCheck(a: { clip: Clip }, progress: Progress): Promise<MixCheck> {
    const { ch, meta } = await read(a.clip)
    const sr = meta.sampleRate
    const mono = toMono(ch)
    const loudness = measureLoudness(ch, sr)
    progress(0.4)
    const [l, r] = [ch[0]!, ch[1] ?? ch[0]!]
    let lr = 0
    let ll = 0
    let rr = 0
    for (let i = 0; i < l.length; i++) {
      lr += l[i]! * r[i]!
      ll += l[i]! ** 2
      rr += r[i]! ** 2
    }
    const health = analyzeHealth(mono, sr)
    progress(0.7)
    return {
      loudness,
      bands: bandBalance(mono, sr),
      correlation: ll && rr ? lr / Math.sqrt(ll * rr) : 1,
      balance: ll + rr ? (rr - ll) / (rr + ll) : 0,
      health,
      tempo: estimateTempo(resample(mono, sr, 22050), 22050),
      crestDb: gainToDb(peak(mono)) - gainToDb(rms(mono)),
    }
  },
}

export type Ops = typeof ops
export type OpName = keyof Ops

/** Four-second windows with the most onsets and chord changes: a proxy for how busy the hands are. */
function densePassages(x: Float32Array, chords: ChordSpan[]): SongAnalysis['difficult'] {
  const win = 4
  const total = x.length / 22050
  if (total < 12) return []
  const on = detectOnsets(x, 22050, 0.5)
  const all: SongAnalysis['difficult'] = []
  for (let t = 0; t + win <= total; t += 2) {
    const n = on.filter((o) => o >= t && o < t + win).length
    const c = chords.filter((s) => s.start >= t && s.start < t + win).length
    all.push({ start: t, end: t + win, density: n / win + c * 0.5 })
  }
  const avg = all.reduce((s, a) => s + a.density, 0) / all.length
  const out: SongAnalysis['difficult'] = []
  for (const w of all.sort((a, b) => b.density - a.density)) {
    if (w.density < avg * 1.25 || out.length >= 4) break
    if (!out.some((o) => o.start < w.end && w.start < o.end)) out.push(w)
  }
  return out.sort((a, b) => a.start - b.start)
}

function bandBalance(x: Float32Array, sr: number): MixCheck['bands'] {
  const edges = [
    ['sub', 20, 60],
    ['bass', 60, 200],
    ['lowmid', 200, 500],
    ['mid', 500, 2000],
    ['presence', 2000, 6000],
    ['air', 6000, 18000],
  ] as const
  const s = spectrogram(x, sr, 4096, 8192)
  const e = edges.map(() => 0)
  for (let f = 0; f < s.frames; f++)
    for (let b = 1; b < s.bins; b++) {
      const hz = (b * sr) / 4096
      const k = edges.findIndex(([, lo, hi]) => hz >= lo && hz < hi)
      if (k >= 0) e[k]! += s.mag[f * s.bins + b]! ** 2
    }
  const total = e.reduce((a, b) => a + b, 0) || 1
  return edges.map(([id], i) => ({ id, db: Math.max(-90, 10 * Math.log10(e[i]! / total + 1e-9)) }))
}
