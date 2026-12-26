import type { DBSchema, IDBPDatabase } from 'idb'
import { deleteDB, openDB } from 'idb'
import type { EffectInstance, Project } from '@/engine/types'
import type { PerformanceReport } from '@/dsp/performance'
import type { SongAnalysis } from '@/workers/ops'
import { uid } from '@/engine/factory'

export interface AssetMeta {
  id: string
  name: string
  kind: 'recording' | 'import' | 'derived'
  status: 'recording' | 'ready'
  sampleRate: number
  channels: number
  length: number
  createdAt: number
  /** Timeline position the recording started at; used to rebuild interrupted takes. */
  recordedAt?: number
  projectId?: string
  trackId?: string
}

export interface Snapshot {
  id: string
  projectId: string
  at: number
  reason: 'auto' | 'manual' | 'restore'
  project: Project
}

export interface Preset {
  id: string
  name: string
  category: string
  target: 'guitar' | 'vocal'
  description?: string
  effects: Omit<EffectInstance, 'id'>[]
  builtin?: boolean
  createdAt: number
}

export type SkillId =
  | 'rhythm'
  | 'timing'
  | 'pitch'
  | 'technique'
  | 'chords'
  | 'fretboard'
  | 'theory'
  | 'speed'
  | 'consistency'
  | 'expression'

export interface Evidence {
  id: string
  skill: SkillId
  score: number
  weight: number
  at: number
  source: string
  ref?: string
  provenance: 'measured' | 'estimated' | 'quiz'
}

export interface PracticeSession {
  id: string
  exerciseId: string | null
  title: string
  at: number
  seconds: number
  bpm: number | null
  overall: number | null
  assetId?: string
  report?: PerformanceReport
  sourceProjectId?: string
}

export interface ExportRecord {
  id: string
  projectId: string
  name: string
  format: string
  at: number
  bytes: number
  seconds: number
  lufs: number | null
}

export interface Goal {
  id: string
  skill: SkillId | 'minutes' | 'bpm'
  exerciseId?: string
  target: number
  createdAt: number
  doneAt: number | null
}

/** A recording the player studies in Song Explorer. */
export interface Song {
  id: string
  title: string
  assetId: string
  createdAt: number
  analysis: SongAnalysis | null
  notes: string
}

interface Schema extends DBSchema {
  songs: { key: string; value: Song }
  projects: { key: string; value: Project; indexes: { updatedAt: number } }
  snapshots: { key: string; value: Snapshot; indexes: { projectId: string } }
  assets: { key: string; value: AssetMeta; indexes: { status: string } }
  chunks: { key: [string, number]; value: { asset: string; index: number; data: ArrayBuffer[] } }
  peaks: { key: string; value: { id: string; data: Float32Array } }
  presets: { key: string; value: Preset }
  sessions: { key: string; value: PracticeSession; indexes: { at: number } }
  evidence: { key: string; value: Evidence; indexes: { at: number } }
  exports: { key: string; value: ExportRecord; indexes: { at: number } }
  goals: { key: string; value: Goal }
  kv: { key: string; value: unknown }
}
export type StoreName =
  'projects' | 'snapshots' | 'assets' | 'presets' | 'sessions' | 'evidence' | 'exports' | 'goals' | 'songs'

const DB_NAME = 'wanger-guitar'
let handle: Promise<IDBPDatabase<Schema>> | null = null
export function db(): Promise<IDBPDatabase<Schema>> {
  handle ??= openDB<Schema>(DB_NAME, 1, {
    upgrade(d) {
      d.createObjectStore('projects', { keyPath: 'id' }).createIndex('updatedAt', 'updatedAt')
      d.createObjectStore('snapshots', { keyPath: 'id' }).createIndex('projectId', 'projectId')
      d.createObjectStore('assets', { keyPath: 'id' }).createIndex('status', 'status')
      d.createObjectStore('chunks', { keyPath: ['asset', 'index'] })
      d.createObjectStore('peaks', { keyPath: 'id' })
      d.createObjectStore('presets', { keyPath: 'id' })
      d.createObjectStore('sessions', { keyPath: 'id' }).createIndex('at', 'at')
      d.createObjectStore('evidence', { keyPath: 'id' }).createIndex('at', 'at')
      d.createObjectStore('exports', { keyPath: 'id' }).createIndex('at', 'at')
      d.createObjectStore('goals', { keyPath: 'id' })
      d.createObjectStore('songs', { keyPath: 'id' })
      d.createObjectStore('kv')
    },
  })
  return handle
}

export async function wipeAll(): Promise<void> {
  if (handle) (await handle).close()
  handle = null
  await deleteDB(DB_NAME)
}

const CHUNK = 48000 * 5
export const PEAK_BUCKET = 256

/** Interleaved [min, max] per bucket across channels. */
export function computePeaks(channels: Float32Array[]): Float32Array {
  const n = channels[0]?.length ?? 0
  const out = new Float32Array(Math.ceil(n / PEAK_BUCKET) * 2)
  for (let b = 0; b * PEAK_BUCKET < n; b++) {
    let lo = 0
    let hi = 0
    const to = Math.min(n, (b + 1) * PEAK_BUCKET)
    for (const c of channels)
      for (let i = b * PEAK_BUCKET; i < to; i++) {
        const v = c[i]!
        if (v < lo) lo = v
        else if (v > hi) hi = v
      }
    out[b * 2] = lo
    out[b * 2 + 1] = hi
  }
  return out
}

const pack = (c: Float32Array): ArrayBuffer => c.slice().buffer as ArrayBuffer

export async function saveAsset(
  channels: Float32Array[],
  meta: { id?: string; name: string; sampleRate: number; kind: AssetMeta['kind'] },
): Promise<AssetMeta> {
  const d = await db()
  const length = channels[0]!.length
  const a: AssetMeta = {
    id: uid(),
    status: 'ready',
    channels: channels.length,
    length,
    createdAt: Date.now(),
    ...meta,
  }
  const tx = d.transaction(['assets', 'chunks', 'peaks'], 'readwrite')
  for (let i = 0; i * CHUNK < length; i++)
    void tx
      .objectStore('chunks')
      .put({ asset: a.id, index: i, data: channels.map((c) => pack(c.subarray(i * CHUNK, (i + 1) * CHUNK))) })
  void tx.objectStore('peaks').put({ id: a.id, data: computePeaks(channels) })
  void tx.objectStore('assets').put(a)
  await tx.done
  return a
}

/** Streams a recording to disk while it happens, so a crash loses at most the last chunk. */
export class RecordingWriter {
  private index = 0
  private frames = 0
  private queue: Promise<unknown> = Promise.resolve()
  readonly meta: AssetMeta
  constructor(
    meta: Pick<AssetMeta, 'name' | 'sampleRate' | 'channels' | 'recordedAt' | 'projectId' | 'trackId'>,
  ) {
    this.meta = {
      id: uid(),
      kind: 'recording',
      status: 'recording',
      length: 0,
      createdAt: Date.now(),
      ...meta,
    }
    this.queue = db().then((d) => d.put('assets', this.meta))
  }
  get length(): number {
    return this.frames
  }
  append(channels: Float32Array[]): void {
    const rec = { asset: this.meta.id, index: this.index++, data: channels.map(pack) }
    this.frames += channels[0]!.length
    this.queue = this.queue.then(async () => (await db()).put('chunks', rec))
  }
  async finish(): Promise<AssetMeta> {
    await this.queue
    return finalizeRecording(this.meta.id)
  }
}

export async function finalizeRecording(id: string): Promise<AssetMeta> {
  const d = await db()
  const meta = await d.get('assets', id)
  if (!meta) throw new Error('Recording not found')
  const channels = await loadPcm(id)
  const done: AssetMeta = { ...meta, status: 'ready', length: channels[0]?.length ?? 0 }
  await d.put('peaks', { id, data: computePeaks(channels) })
  await d.put('assets', done)
  return done
}

export const interruptedRecordings = async (): Promise<AssetMeta[]> =>
  (await db()).getAllFromIndex('assets', 'status', 'recording')

export async function loadPcm(id: string): Promise<Float32Array[]> {
  const d = await db()
  const chunks = await d.getAll('chunks', IDBKeyRange.bound([id, 0], [id, Number.MAX_SAFE_INTEGER]))
  if (!chunks.length) {
    if (await d.get('assets', id)) return [new Float32Array(0)]
    throw new Error(`Audio data for ${id} is missing`)
  }
  const views = chunks.map((c) => c.data.map((b) => new Float32Array(b)))
  const total = views.reduce((s, v) => s + v[0]!.length, 0)
  return views[0]!.map((_, ch) => {
    const out = new Float32Array(total)
    let at = 0
    for (const v of views) {
      out.set(v[ch]!, at)
      at += v[ch]!.length
    }
    return out
  })
}

export async function deleteAsset(id: string): Promise<void> {
  const d = await db()
  const tx = d.transaction(['assets', 'chunks', 'peaks'], 'readwrite')
  void tx.objectStore('chunks').delete(IDBKeyRange.bound([id, 0], [id, Number.MAX_SAFE_INTEGER]))
  void tx.objectStore('peaks').delete(id)
  void tx.objectStore('assets').delete(id)
  await tx.done
}

export async function storageInfo(): Promise<{ used: number; quota: number }> {
  const e = await navigator.storage?.estimate?.()
  return { used: e?.usage ?? 0, quota: e?.quota ?? 0 }
}
