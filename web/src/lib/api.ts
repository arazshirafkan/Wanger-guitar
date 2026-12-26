import { create } from 'zustand'
import type { Evidence, Goal, PracticeSession, Preset } from './db'
import { db, loadPcm, saveAsset } from './db'
import { projectAssetIds } from '@/engine/mixer'
import type { Project } from '@/engine/types'
import { parseProject, saveProject } from './projects'
import { useSettings } from './settings'
import { decodeWav, encodeWav } from './wav'

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code)
  }
}

export interface ServerInfo {
  version: string
  registration: boolean
  stems: string | null
  transcode: boolean
  ai: boolean
  mail: boolean
  operator: string
  contact: string
  maxUploadBytes: number
}
export interface Me {
  id: string
  email: string
  name: string
  storageUsed: number
  storageQuota: number
  verified: boolean
  admin: boolean
}
export interface SharedPreset {
  id: string
  name: string
  description: string
  category: string
  target: 'guitar' | 'vocal'
  effects: Preset['effects']
  author: string
  installs: number
  mine: boolean
  createdAt: number
}
export interface ReportedPreset extends Pick<
  SharedPreset,
  'id' | 'name' | 'description' | 'target' | 'effects' | 'author'
> {
  hidden: boolean
  reports: Record<string, number>
}
export interface RemoteProject {
  id: string
  name: string
  revision: number
  updatedAt: number
  role: 'owner' | 'editor' | 'viewer'
  owner: string
}
export interface Member {
  userId: string
  email: string
  name: string
  role: 'owner' | 'editor' | 'viewer'
}
export interface RemoteJob {
  id: string
  status: 'queued' | 'running' | 'done' | 'failed' | 'cancelled'
  progress: number
  error: string | null
  results: string[]
}

const BASE = `${import.meta.env.VITE_API_URL ?? ''}/api`

export async function api<T>(
  path: string,
  o: { method?: string; json?: unknown; body?: BodyInit; signal?: AbortSignal; raw?: boolean } = {},
): Promise<T> {
  let r: Response
  try {
    r = await fetch(BASE + path, {
      method: o.method ?? 'GET',
      credentials: 'include',
      // a custom header cannot be sent by a cross-site form, which is what the server checks against CSRF
      headers: { 'X-Wanger': '1', ...(o.json !== undefined ? { 'Content-Type': 'application/json' } : {}) },
      body: o.json !== undefined ? JSON.stringify(o.json) : o.body,
      signal: o.signal,
    })
  } catch (e) {
    if (o.signal?.aborted) throw e
    throw new ApiError(0, 'network')
  }
  if (!r.ok) {
    const j = (await r.json().catch(() => null)) as { detail?: unknown } | null
    if (r.status === 401) useServer.setState({ me: null })
    throw new ApiError(
      r.status,
      typeof j?.detail === 'string' ? j.detail : r.status === 422 ? 'invalid' : 'server',
    )
  }
  if (o.raw) return (await r.arrayBuffer()) as T
  return (r.status === 204 ? undefined : await r.json()) as T
}

interface Server {
  /** undefined while unknown, null when no server answers. The app is complete without one. */
  info: ServerInfo | null | undefined
  me: Me | null
  probe: () => Promise<void>
  login: (email: string, password: string) => Promise<void>
  register: (email: string, password: string, name: string) => Promise<void>
  logout: () => Promise<void>
  refresh: () => Promise<void>
}
export const useServer = create<Server>((set, get) => ({
  info: undefined,
  me: null,
  async probe() {
    if (get().info !== undefined) return
    try {
      const info = await api<ServerInfo>('/meta')
      // a static host may answer every path with its index page
      if (typeof info?.version !== 'string') throw new ApiError(0, 'network')
      set({ info })
      await get().refresh()
    } catch {
      set({ info: null })
    }
  },
  async refresh() {
    set({ me: await api<Me | null>('/auth/me').catch(() => null) })
  },
  async login(email, password) {
    set({ me: await api<Me>('/auth/login', { method: 'POST', json: { email, password } }) })
  },
  async register(email, password, name) {
    set({
      me: await api<Me>('/auth/register', {
        method: 'POST',
        json: { email, password, name, lang: useSettings.getState().lang },
      }),
    })
  },
  async logout() {
    await api('/auth/logout', { method: 'POST' })
    set({ me: null })
  },
}))

// ---- projects ----

const revisions = {
  get: async (id: string) => ((await (await db()).get('kv', `rev:${id}`)) as number | undefined) ?? 0,
  set: async (id: string, n: number) => void (await (await db()).put('kv', n, `rev:${id}`)),
}

export async function uploadAsset(id: string, signal?: AbortSignal): Promise<void> {
  const have = await api<{ exists: boolean }>(`/assets/${id}/status`, { signal })
  if (have.exists) return
  const m = await (await db()).get('assets', id)
  if (!m) return
  const wav = encodeWav(await loadPcm(id), m.sampleRate, 32)
  await api(`/assets/${id}?name=${encodeURIComponent(m.name)}`, {
    method: 'PUT',
    body: new Blob([wav], { type: 'audio/wav' }),
    signal,
  })
}

/** Upload audio first, then the document, so the server never holds a project whose recordings are missing. */
export async function pushProject(
  p: Project,
  onProgress: (v: number) => void,
  force = false,
): Promise<number> {
  const ids = [...projectAssetIds(p)]
  for (const [i, a] of ids.entries()) {
    await uploadAsset(a)
    onProgress((i + 1) / (ids.length + 1))
  }
  const base = await revisions.get(p.id)
  const current = force
    ? ((await api<{ revision: number }>(`/projects/${p.id}`).catch(() => null))?.revision ?? 0)
    : base
  const r = await api<{ revision: number }>(`/projects/${p.id}`, {
    method: 'PUT',
    json: { name: p.name, baseRevision: current, document: p },
  })
  await revisions.set(p.id, r.revision)
  onProgress(1)
  return r.revision
}

export async function pullProject(id: string, onProgress: (v: number) => void): Promise<Project> {
  const r = await api<{ revision: number; document: unknown }>(`/projects/${id}`)
  const p = parseProject(r.document)
  const d = await db()
  const ids = [...projectAssetIds(p)]
  for (const [i, a] of ids.entries()) {
    if (!(await d.get('assets', a))) {
      const buf = await api<ArrayBuffer>(`/assets/${a}`, { raw: true })
      const w = decodeWav(buf)
      await saveAsset(w.channels, {
        id: a,
        name: p.tracks.flatMap((t) => t.regions).find((x) => x.assetId === a)?.name ?? 'audio',
        sampleRate: w.sampleRate,
        kind: 'import',
      })
    }
    onProgress((i + 1) / (ids.length + 1))
  }
  await revisions.set(p.id, r.revision)
  const saved = await saveProject(p, 'restore')
  onProgress(1)
  return saved
}

// ---- practice data ----

interface SyncBody {
  sessions: PracticeSession[]
  evidence: Evidence[]
  goals: Goal[]
  presets: Preset[]
}
/** Two-way merge by id. Rows are immutable apart from goals, so nothing is overwritten. */
export async function syncPractice(): Promise<number> {
  const d = await db()
  const [sessions, evidence, goals, presets] = await Promise.all([
    d.getAll('sessions'),
    d.getAll('evidence'),
    d.getAll('goals'),
    d.getAll('presets'),
  ])
  const r = await api<SyncBody>('/practice/sync', {
    method: 'POST',
    json: { sessions, evidence, goals, presets },
  })
  let n = 0
  const have = {
    sessions: new Set(sessions.map((x) => x.id)),
    evidence: new Set(evidence.map((x) => x.id)),
    presets: new Set(presets.map((x) => x.id)),
  }
  for (const x of r.sessions)
    if (!have.sessions.has(x.id)) {
      await d.put('sessions', x)
      n++
    }
  for (const x of r.evidence)
    if (!have.evidence.has(x.id)) {
      await d.put('evidence', x)
      n++
    }
  for (const x of r.presets)
    if (!have.presets.has(x.id)) {
      await d.put('presets', x)
      n++
    }
  for (const x of r.goals) await d.put('goals', x)
  return n
}

// ---- jobs ----

export async function runRemoteJob(
  start: { kind: 'stems' | 'transcode'; assetId: string },
  onProgress: (v: number) => void,
  signal?: AbortSignal,
): Promise<Record<string, ArrayBuffer>> {
  let j = await api<RemoteJob>('/jobs', { method: 'POST', json: start, signal })
  try {
    while (j.status === 'queued' || j.status === 'running') {
      await new Promise((r) => setTimeout(r, 1000))
      signal?.throwIfAborted()
      j = await api<RemoteJob>(`/jobs/${j.id}`, { signal })
      onProgress(j.progress)
    }
  } catch (e) {
    if (signal?.aborted) void api(`/jobs/${j.id}`, { method: 'DELETE' }).catch(() => undefined)
    throw e
  }
  if (j.status !== 'done') throw new ApiError(500, j.error ?? 'job')
  const out: Record<string, ArrayBuffer> = {}
  for (const n of j.results)
    out[n] = await api<ArrayBuffer>(`/jobs/${j.id}/results/${n}`, { raw: true, signal })
  return out
}
