import { create } from 'zustand'
import type { ClipboardItem, SnapMode, TimeRange } from '@/engine/edits'
import * as E from '@/engine/edits'
import { makeRegion } from '@/engine/factory'
import { host } from '@/engine/host'
import { projectEnd } from '@/engine/mixer'
import type { Project, Region } from '@/engine/types'
import type { AssetMeta } from '@/lib/db'
import { db, finalizeRecording, interruptedRecordings } from '@/lib/db'
import { loadProject, saveProject } from '@/lib/projects'
import { useSettings } from '@/lib/settings'
import type { JobResult } from '@/workers/client'
import { runJob } from '@/workers/client'
import type { OpName, Ops } from '@/workers/ops'

const HISTORY = 100
export type BottomPanel = 'mixer' | 'effects' | 'vocal' | 'pitch' | 'midi' | 'cleanup' | 'takes' | null
export type SaveState = 'saved' | 'dirty' | 'saving' | 'error'

export interface Job {
  id: number
  label: string
  progress: number
  cancel: () => void
}

interface Studio {
  project: Project | null
  past: Project[]
  future: Project[]
  selected: Set<string>
  range: TimeRange | null
  trackId: string | null
  clipboard: ClipboardItem[]
  /** Pixels per second. */
  zoom: number
  snap: SnapMode
  panel: BottomPanel
  playing: boolean
  recording: boolean
  countIn: boolean
  save: SaveState
  /** Another tab owns this project. */
  locked: boolean
  missing: string[]
  jobs: Job[]
  automation: Record<string, string>

  open: (id: string) => Promise<'ok' | 'missing'>
  close: () => Promise<void>
  set: (
    p: Partial<
      Pick<Studio, 'selected' | 'range' | 'trackId' | 'zoom' | 'snap' | 'panel' | 'countIn' | 'automation'>
    >,
  ) => void
  update: (fn: (p: Project) => Project, coalesce?: string) => void
  undo: () => void
  redo: () => void
  saveNow: (reason?: 'auto' | 'manual') => Promise<void>
  play: (from?: number) => Promise<void>
  stop: () => void
  seek: (t: number) => void
  record: (names: { take: string }) => Promise<void>
  cut: () => void
  copy: () => void
  paste: () => void
  remove: () => void
  duplicate: () => void
  split: () => void
  insertAsset: (a: AssetMeta, at: number, trackId: string, extra?: Partial<Region>) => string
  job: <K extends OpName>(label: string, op: K, args: Parameters<Ops[K]>[0]) => Promise<JobResult<K>>
}

/** Playhead in seconds. Kept outside React state: it changes 30 times a second. */
export const playhead = { time: 0 }
const listeners = new Set<() => void>()
export const onPlayhead = (fn: () => void): (() => void) => {
  listeners.add(fn)
  return () => listeners.delete(fn)
}
const movePlayhead = (t: number) => {
  playhead.time = t
  for (const f of listeners) f()
}

let saveTimer: ReturnType<typeof setTimeout> | undefined
let lastEdit = { key: '', at: 0 }
let release: (() => void) | null = null
let jobId = 0
let pushQueued = false

export const useStudio = create<Studio>((set, get) => {
  const queuePush = () => {
    if (pushQueued) return
    pushQueued = true
    requestAnimationFrame(() => {
      pushQueued = false
      const p = get().project
      if (!p) return
      host.setProject(p)
      if (host.ctx) void host.loadAssets(p).then((missing) => missing.length && set({ missing }))
    })
  }
  const commit = (p: Project) => {
    set({ project: p, save: 'dirty' })
    queuePush()
    clearTimeout(saveTimer)
    saveTimer = setTimeout(() => void get().saveNow(), 1000)
  }
  const edit = (fn: (p: Project) => Project, extra: Partial<Studio> = {}) => {
    get().update(fn)
    set(extra)
  }

  return {
    project: null,
    past: [],
    future: [],
    selected: new Set(),
    range: null,
    trackId: null,
    clipboard: [],
    zoom: 60,
    snap: 'beat',
    panel: null,
    playing: false,
    recording: false,
    countIn: true,
    save: 'saved',
    locked: false,
    missing: [],
    jobs: [],
    automation: {},

    async open(id) {
      if (get().project && get().project!.id !== id) await get().close()
      const p = await loadProject(id)
      if (!p) return 'missing'
      release?.()
      release = null
      const locked = !(await lockProject(id))
      const first = p.tracks.find((t) => t.kind !== 'bus')
      set({
        project: p,
        past: [],
        future: [],
        selected: new Set(),
        range: null,
        trackId: first?.id ?? null,
        playing: false,
        recording: false,
        save: 'saved',
        locked,
        missing: [],
        automation: {},
      })
      movePlayhead(0)
      if (host.ctx) host.releaseAssets(p)
      queuePush()
      const d = await db()
      const { projectAssetIds } = await import('@/engine/mixer')
      const missing: string[] = []
      for (const a of projectAssetIds(p)) if (!(await d.get('assets', a))) missing.push(a)
      set({ missing })
      return 'ok'
    },

    async close() {
      get().stop()
      for (const j of get().jobs) j.cancel()
      await get().saveNow()
      host.setMonitor(null)
      host.closeInput()
      host.releaseAssets(null)
      release?.()
      release = null
      set({ project: null, past: [], future: [] })
    },

    set: (p) => set(p),

    update(fn, coalesce) {
      const cur = get().project
      if (!cur || get().locked) return
      const next = fn(cur)
      if (next === cur) return
      const now = Date.now()
      // a drag or a held key becomes one undo step
      const merge =
        !!coalesce && lastEdit.key === coalesce && (coalesce.startsWith('drag:') || now - lastEdit.at < 900)
      lastEdit = { key: coalesce ?? '', at: now }
      if (!merge) set((s) => ({ past: [...s.past.slice(-HISTORY + 1), cur] }))
      set({ future: [] })
      commit(next)
    },
    undo() {
      const { past, project, future } = get()
      const prev = past[past.length - 1]
      if (!prev || !project) return
      lastEdit = { key: '', at: 0 }
      set({ past: past.slice(0, -1), future: [project, ...future] })
      commit(prev)
    },
    redo() {
      const { past, project, future } = get()
      const next = future[0]
      if (!next || !project) return
      lastEdit = { key: '', at: 0 }
      set({ past: [...past, project], future: future.slice(1) })
      commit(next)
    },

    async saveNow(reason = 'auto') {
      clearTimeout(saveTimer)
      const p = get().project
      if (!p || get().locked || (get().save === 'saved' && reason === 'auto')) return
      set({ save: 'saving' })
      try {
        await saveProject(p, reason)
        // edits made while writing stay dirty and are picked up by their own timer
        set((s) => ({ save: s.project === p ? 'saved' : 'dirty' }))
      } catch {
        set({ save: 'error' })
      }
    },

    async play(from) {
      const p = get().project
      if (!p) return
      const s = useSettings.getState()
      await host.start(p.sampleRate, s.outputId || undefined)
      host.setProject(p)
      set({ missing: await host.loadAssets(p) })
      let at = from ?? playhead.time
      if (p.loop.enabled && (at < p.loop.start || at >= p.loop.end)) at = p.loop.start
      if (!p.loop.enabled && !p.metronome && at >= projectEnd(p) - 0.01) at = 0
      host.play(at)
      set({ playing: true })
    },
    stop() {
      host.stop()
      set({ playing: false })
    },
    seek(t) {
      const v = Math.max(0, t)
      movePlayhead(v)
      host.seek(v)
    },

    async record({ take }) {
      const st = get()
      if (st.recording) {
        const r = await host.stopRecording()
        st.stop()
        set({ recording: false })
        const p = get().project
        const tid = pendingTrack
        pendingTrack = null
        if (!r || !p || !tid) return
        // the last reported position trails the audio; continue exactly where this take ends
        if (!p.loop.enabled) get().seek(r.at + r.asset.length / r.asset.sampleRate)
        await placeRecording(r.asset, r.at, tid, take)
        return
      }
      const p = st.project
      const track =
        p?.tracks.find((t) => t.armed && t.kind === 'audio') ??
        p?.tracks.find((t) => t.id === st.trackId && t.kind === 'audio')
      if (!p || !track || st.locked) throw new Error('no-track')
      const s = useSettings.getState()
      await host.start(p.sampleRate, s.outputId || undefined)
      host.setProject(p)
      await host.loadAssets(p)
      if (!host.input) await host.openInput({ deviceId: s.inputId || undefined, mode: s.inputMode })
      const from = playhead.time
      const n = track.regions.length + track.takes.length + 1
      host.startRecording({
        name: `${track.name} ${take} ${n}`,
        from,
        mode: s.inputMode,
        projectId: p.id,
        trackId: track.id,
      })
      pendingTrack = track.id
      const bar = (60 / p.bpm) * p.timeSignature[0] * (4 / p.timeSignature[1])
      // the engine counts in with clicks at negative positions, so it only applies from the start of the timeline
      host.play(st.countIn && from < 0.001 ? -bar : from)
      set({ recording: true, playing: true })
    },

    cut() {
      get().copy()
      get().remove()
    },
    copy() {
      const { project, selected, range } = get()
      if (project) set({ clipboard: E.copyItems(project, selected, range) })
    },
    paste() {
      const { project, clipboard, trackId } = get()
      if (!project || !clipboard.length) return
      const r = E.pasteItems(project, clipboard, playhead.time, trackId ?? undefined)
      edit(() => r.project, { selected: r.ids, range: null })
    },
    remove() {
      const { selected, range } = get()
      if (range) edit((p) => E.silenceRange(p, range), { range: null })
      else if (selected.size) edit((p) => E.deleteRegions(p, selected), { selected: new Set() })
    },
    duplicate() {
      const { project, selected } = get()
      if (!project || !selected.size) return
      const r = E.duplicateRegions(project, selected)
      edit(() => r.project, { selected: r.ids })
    },
    split() {
      const { selected } = get()
      edit((p) => E.splitAt(p, playhead.time, selected.size ? selected : undefined))
    },

    insertAsset(a, at, trackId, extra) {
      const r = makeRegion({
        start: at,
        duration: a.length / a.sampleRate,
        assetId: a.id,
        name: a.name,
        ...extra,
      })
      edit((p) => E.mapTrack(p, trackId, (t) => ({ ...t, regions: [...t.regions, r] })), {
        selected: new Set([r.id]),
        trackId,
        range: null,
      })
      return r.id
    },

    async job<K extends OpName>(label: string, op: K, args: Parameters<Ops[K]>[0]): Promise<JobResult<K>> {
      const id = ++jobId
      const ac = new AbortController()
      set((s) => ({ jobs: [...s.jobs, { id, label, progress: 0, cancel: () => ac.abort() }] }))
      try {
        return await runJob(op, args, {
          signal: ac.signal,
          onProgress: (progress) =>
            set((s) => ({ jobs: s.jobs.map((j) => (j.id === id ? { ...j, progress } : j)) })),
        })
      } finally {
        set((s) => ({ jobs: s.jobs.filter((j) => j.id !== id) }))
      }
    },
  }
})

let pendingTrack: string | null = null

/** Shift by the measured round trip so the take lines up with what the player heard. */
async function placeRecording(asset: AssetMeta, at: number, trackId: string, take: string): Promise<void> {
  const latency = (useSettings.getState().latencyMs ?? 0) / 1000
  const total = asset.length / asset.sampleRate
  const start = at - latency
  const offset = Math.max(0, -start)
  if (total - offset < 0.02) return
  const r = makeRegion({
    start: Math.max(0, start),
    offset,
    duration: total - offset,
    assetId: asset.id,
    name: asset.name || take,
  })
  useStudio.getState().update((p) => E.mapTrack(p, trackId, (t) => E.addRecording(t, r)))
  useStudio.getState().set({ selected: new Set([r.id]) })
}

/** Bring back takes that were being recorded when the page died. */
export async function recoverRecordings(projectId: string): Promise<number> {
  let n = 0
  for (const a of await interruptedRecordings()) {
    if (a.projectId !== projectId || (pendingTrack && host.recording)) continue
    const done = await finalizeRecording(a.id)
    const p = useStudio.getState().project
    const track = p?.tracks.find((t) => t.id === a.trackId) ?? p?.tracks.find((t) => t.kind === 'audio')
    if (!track || !done.length) continue
    await placeRecording(done, a.recordedAt ?? 0, track.id, done.name)
    n++
  }
  return n
}

async function lockProject(id: string): Promise<boolean> {
  if (!navigator.locks) return true
  return new Promise((resolve) => {
    void navigator.locks.request(`wanger:${id}`, { ifAvailable: true }, (lock) => {
      if (!lock) {
        resolve(false)
        return undefined
      }
      resolve(true)
      return new Promise<void>((r) => (release = r))
    })
  })
}

host.onMeters((m) => {
  const s = useStudio.getState()
  if (s.project && s.playing) movePlayhead(m.position)
  // stop by itself at the end of the material unless recording, looping or running the click
  if (
    s.playing &&
    !s.recording &&
    s.project &&
    !s.project.loop.enabled &&
    !s.project.metronome &&
    m.position > projectEnd(s.project) + 2
  ) {
    s.stop()
    s.seek(0)
  }
})
if (typeof document !== 'undefined')
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') void useStudio.getState().saveNow()
  })
