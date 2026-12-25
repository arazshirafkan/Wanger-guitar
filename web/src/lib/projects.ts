import type { Zippable } from 'fflate'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { uid } from '@/engine/factory'
import { projectAssetIds } from '@/engine/mixer'
import { EFFECTS, sanitizeParams } from '@/engine/effects'
import type { AutomationLane, EffectInstance, MidiNote, Project, Region, Track } from '@/engine/types'
import { PROJECT_FORMAT_VERSION } from '@/engine/types'
import type { AssetMeta, Snapshot } from './db'
import { db, deleteAsset, loadPcm, saveAsset } from './db'

export class ProjectFormatError extends Error {}

type Raw = Record<string, unknown>
const obj = (v: unknown): Raw => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Raw) : {})
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const num = (v: unknown, d: number, lo = -Infinity, hi = Infinity): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d
const str = (v: unknown, d: string, max = 200): string => (typeof v === 'string' ? v.slice(0, max) : d)
const pick = <T extends string>(v: unknown, all: readonly T[], d: T): T =>
  all.includes(v as T) ? (v as T) : d

/** One entry per format bump; each takes the previous version's shape to the next. */
const MIGRATIONS: Record<number, (p: Raw) => Raw> = {
  // v1 had a single `reverbSend` number per track and no buses
  1: (p) => ({
    ...p,
    tracks: arr(p.tracks).map((t) => ({ output: 'master', sends: [], takes: [], ...obj(t) })),
    formatVersion: 2,
  }),
}

const effect = (v: unknown): EffectInstance[] => {
  const e = obj(v)
  const type = str(e.type, '')
  return EFFECTS.some((d) => d.type === type)
    ? [{ id: str(e.id, uid()), type, bypass: e.bypass === true, params: sanitizeParams(type, obj(e.params)) }]
    : []
}
const region = (v: unknown): Region => {
  const r = obj(v)
  const duration = num(r.duration, 0, 0)
  const out: Region = {
    id: str(r.id, uid()),
    name: str(r.name, ''),
    start: num(r.start, 0, 0),
    duration,
    offset: num(r.offset, 0, 0),
    gainDb: num(r.gainDb, 0, -60, 36),
    fadeIn: num(r.fadeIn, 0, 0, duration),
    fadeOut: num(r.fadeOut, 0, 0, duration),
    reverse: r.reverse === true,
    muted: r.muted === true,
  }
  if (typeof r.assetId === 'string') out.assetId = r.assetId
  if (Array.isArray(r.notes))
    out.notes = r.notes.map((n): MidiNote => {
      const q = obj(n)
      return {
        time: num(q.time, 0, 0),
        duration: num(q.duration, 0.1, 0.01),
        midi: Math.round(num(q.midi, 60, 0, 127)),
        velocity: num(q.velocity, 0.8, 0, 1),
      }
    })
  if (r.processing) {
    const q = obj(r.processing)
    if (typeof q.sourceAssetId === 'string')
      out.processing = {
        sourceAssetId: q.sourceAssetId,
        sourceOffset: num(q.sourceOffset, 0, 0),
        sourceDuration: num(q.sourceDuration, duration, 0),
        steps: arr(q.steps).map((s) => str(s, '')),
      }
  }
  return out
}
const lane = (v: unknown): AutomationLane => {
  const a = obj(v)
  return {
    target: str(a.target, 'volume'),
    enabled: a.enabled !== false,
    points: arr(a.points)
      .map((p) => ({ time: num(obj(p).time, 0, 0), value: num(obj(p).value, 0) }))
      .sort((x, y) => x.time - y.time),
  }
}
const track = (v: unknown): Track => {
  const t = obj(v)
  const kind = pick(t.kind, ['audio', 'instrument', 'bus'] as const, 'audio')
  const out: Track = {
    id: str(t.id, uid()),
    name: str(t.name, ''),
    kind,
    role: pick(t.role, ['guitar', 'vocal', 'reference', 'bass', 'drums', 'keys', 'other'] as const, 'other'),
    color: Math.round(num(t.color, 0, 0, 7)),
    volumeDb: num(t.volumeDb, 0, -90, 12),
    pan: num(t.pan, 0, -1, 1),
    mute: t.mute === true,
    solo: t.solo === true,
    armed: false,
    output: str(t.output, 'master'),
    sends: arr(t.sends).map((s) => ({ bus: str(obj(s).bus, ''), gainDb: num(obj(s).gainDb, -12, -60, 12) })),
    effects: arr(t.effects).flatMap(effect),
    automation: arr(t.automation).map(lane),
    regions: arr(t.regions).map(region),
    takes: arr(t.takes).map(region),
  }
  if (kind === 'instrument')
    out.instrument = pick(t.instrument, ['guitar', 'bass', 'keys', 'drums'] as const, 'guitar')
  if (typeof t.groupId === 'string') out.groupId = t.groupId
  return out
}

/** Upgrade any older project and coerce every field, so damaged or hostile files cannot crash the editor. */
export function parseProject(input: unknown): Project {
  let p = obj(input)
  let v = num(p.formatVersion, NaN)
  if (!Number.isInteger(v) || v < 1) throw new ProjectFormatError('not-a-project')
  if (v > PROJECT_FORMAT_VERSION) throw new ProjectFormatError('newer-version')
  while (v < PROJECT_FORMAT_VERSION) {
    p = MIGRATIONS[v]!(p)
    v++
  }
  const ts = arr(p.timeSignature)
  const loop = obj(p.loop)
  const ex = obj(p.exportConfig)
  const key = p.key ? obj(p.key) : null
  const now = Date.now()
  return {
    formatVersion: PROJECT_FORMAT_VERSION,
    id: str(p.id, uid()),
    name: str(p.name, 'Untitled'),
    template: str(p.template, 'custom'),
    createdAt: num(p.createdAt, now),
    updatedAt: num(p.updatedAt, now),
    sampleRate: pickNum(p.sampleRate, [44100, 48000, 88200, 96000], 48000),
    bpm: num(p.bpm, 120, 20, 400),
    timeSignature: [Math.round(num(ts[0], 4, 1, 16)), pickNum(ts[1], [2, 4, 8, 16], 4)],
    key: key ? { root: Math.round(num(key.root, 0, 0, 11)), scaleId: str(key.scaleId, 'major') } : null,
    tracks: arr(p.tracks).map(track),
    masterDb: num(p.masterDb, 0, -90, 12),
    masterEffects: arr(p.masterEffects).flatMap(effect),
    markers: arr(p.markers).map((m) => {
      const q = obj(m)
      return {
        id: str(q.id, uid()),
        time: num(q.time, 0, 0),
        name: str(q.name, ''),
        ...(typeof q.end === 'number' ? { end: q.end } : {}),
      }
    }),
    loop: { enabled: loop.enabled === true, start: num(loop.start, 0, 0), end: num(loop.end, 8, 0) },
    metronome: p.metronome === true,
    exportConfig: {
      profile: str(ex.profile, 'wav'),
      format: str(ex.format, 'wav24'),
      normalize: ex.normalize === true,
      targetLufs: num(ex.targetLufs, -14, -30, -6),
    },
    notes: str(p.notes, '', 20000),
  }
}
const pickNum = (v: unknown, all: number[], d: number): number =>
  all.includes(v as number) ? (v as number) : d

export const listProjects = async (): Promise<Project[]> =>
  (await (await db()).getAllFromIndex('projects', 'updatedAt')).reverse()

export async function loadProject(id: string): Promise<Project | null> {
  const raw = await (await db()).get('projects', id)
  return raw ? parseProject(raw) : null
}

const KEEP_SNAPSHOTS = 20
const SNAPSHOT_GAP = 60_000

export async function saveProject(p: Project, reason: Snapshot['reason'] = 'auto'): Promise<Project> {
  const d = await db()
  const saved = { ...p, updatedAt: Date.now() }
  await d.put('projects', saved)
  const snaps = (await d.getAllFromIndex('snapshots', 'projectId', p.id)).sort((a, b) => b.at - a.at)
  if (reason !== 'auto' || !snaps.length || Date.now() - snaps[0]!.at > SNAPSHOT_GAP) {
    await d.put('snapshots', { id: uid(), projectId: p.id, at: Date.now(), reason, project: saved })
    for (const s of snaps.slice(KEEP_SNAPSHOTS - 1)) await d.delete('snapshots', s.id)
  }
  return saved
}

export const listSnapshots = async (projectId: string): Promise<Snapshot[]> =>
  (await (await db()).getAllFromIndex('snapshots', 'projectId', projectId)).sort((a, b) => b.at - a.at)

export async function duplicateProject(p: Project, name: string): Promise<Project> {
  const now = Date.now()
  return saveProject({ ...structuredClone(p), id: uid(), name, createdAt: now }, 'manual')
}

/** Asset ids still needed by any project, snapshot or practice session. */
async function referencedAssets(): Promise<Set<string>> {
  const d = await db()
  const used = new Set<string>()
  for (const p of await d.getAll('projects')) for (const a of projectAssetIds(p)) used.add(a)
  for (const s of await d.getAll('snapshots')) for (const a of projectAssetIds(s.project)) used.add(a)
  for (const s of await d.getAll('sessions')) if (s.assetId) used.add(s.assetId)
  for (const s of await d.getAll('songs')) used.add(s.assetId)
  return used
}

export async function deleteProject(id: string): Promise<void> {
  const d = await db()
  await d.delete('projects', id)
  for (const s of await d.getAllFromIndex('snapshots', 'projectId', id)) await d.delete('snapshots', s.id)
  await collectGarbage()
}

/** Remove audio nothing refers to any more. Recent files are skipped: a project may be about to use them. */
export async function collectGarbage(minAgeMs = 0): Promise<number> {
  const d = await db()
  const used = await referencedAssets()
  let n = 0
  for (const a of await d.getAll('assets')) {
    if (used.has(a.id) || a.status === 'recording' || Date.now() - a.createdAt < minAgeMs) continue
    await deleteAsset(a.id)
    n++
  }
  return n
}

/** `.wanger` backup: a ZIP with project.json, assets.json and one raw float32 file per audio channel. */
export async function exportBundle(p: Project): Promise<Uint8Array> {
  const d = await db()
  const files: Zippable = { 'project.json': strToU8(JSON.stringify(p, null, 1)) }
  const metas: AssetMeta[] = []
  for (const id of projectAssetIds(p)) {
    const m = await d.get('assets', id)
    if (!m) continue
    metas.push(m)
    ;(await loadPcm(id)).forEach(
      (c, i) => (files[`audio/${id}.${i}.f32`] = [new Uint8Array(c.buffer), { level: 1 }]),
    )
  }
  files['assets.json'] = strToU8(JSON.stringify(metas))
  return zipSync(files)
}

const MAX_UNZIPPED = 4e9
export async function importBundle(data: Uint8Array): Promise<Project> {
  let total = 0
  let files: Record<string, Uint8Array>
  try {
    files = unzipSync(data, {
      filter: (f) => {
        total += f.originalSize
        if (total > MAX_UNZIPPED) throw new ProjectFormatError('too-large')
        return (
          f.name === 'project.json' || f.name === 'assets.json' || /^audio\/[\w-]+\.\d\.f32$/.test(f.name)
        )
      },
    })
  } catch (e) {
    throw e instanceof ProjectFormatError ? e : new ProjectFormatError('not-a-project')
  }
  if (!files['project.json']) throw new ProjectFormatError('not-a-project')
  let p: Project
  let metas: Raw[]
  try {
    p = parseProject(JSON.parse(strFromU8(files['project.json'])))
    metas = arr(JSON.parse(strFromU8(files['assets.json'] ?? strToU8('[]')))).map(obj)
  } catch (e) {
    throw e instanceof ProjectFormatError ? e : new ProjectFormatError('not-a-project')
  }
  // fresh ids: importing twice must not overwrite an existing project or its audio
  const map = new Map<string, string>()
  for (const m of metas) {
    const id = str(m.id, '')
    const chans: Float32Array[] = []
    for (let c = 0; c < 2; c++) {
      const f = files[`audio/${id}.${c}.f32`]
      if (f && f.byteLength % 4 === 0) chans.push(new Float32Array(f.slice().buffer))
    }
    if (!chans.length || chans.some((c) => c.length !== chans[0]!.length)) continue
    const a = await saveAsset(chans, {
      name: str(m.name, 'audio'),
      sampleRate: num(m.sampleRate, p.sampleRate, 8000, 192000),
      kind: pick(m.kind, ['recording', 'import', 'derived'] as const, 'import'),
    })
    map.set(id, a.id)
  }
  const fix = (r: Region): Region => {
    const out = { ...r }
    if (r.assetId) out.assetId = map.get(r.assetId) ?? r.assetId
    if (r.processing)
      out.processing = {
        ...r.processing,
        sourceAssetId: map.get(r.processing.sourceAssetId) ?? r.processing.sourceAssetId,
      }
    return out
  }
  p = {
    ...p,
    id: uid(),
    tracks: p.tracks.map((t) => ({ ...t, regions: t.regions.map(fix), takes: t.takes.map(fix) })),
  }
  return saveProject(p, 'restore')
}
