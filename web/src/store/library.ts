import { create } from 'zustand'
import type { PerformanceReport } from '@/dsp/performance'
import { uid } from '@/engine/factory'
import type { Evidence, Goal, PracticeSession, Preset } from '@/lib/db'
import { db } from '@/lib/db'
import type { NewEvidence } from '@/lib/dna'
import { evidenceFrom, goalProgress, overallScore } from '@/lib/dna'
import { collectGarbage } from '@/lib/projects'
import { exerciseById } from '@/content/exercises'
import type { MixCheck, SongAnalysis } from '@/workers/ops'

interface Library {
  ready: boolean
  sessions: PracticeSession[]
  evidence: Evidence[]
  goals: Goal[]
  presets: Preset[]
  /** Most recent analyses, for the assistant. */
  lastReport: { title: string; bpm: number | null; report: PerformanceReport } | null
  lastMix: { projectId: string; mix: MixCheck } | null
  lastSong: SongAnalysis | null
  load: () => Promise<void>
  addSession: (s: Omit<PracticeSession, 'id' | 'at' | 'overall'>) => Promise<PracticeSession>
  /** Deletes the session, the skill evidence drawn from it and its recording. */
  removeSession: (id: string) => Promise<void>
  addEvidence: (e: NewEvidence[]) => Promise<void>
  addGoal: (g: Pick<Goal, 'skill' | 'target' | 'exerciseId'>) => Promise<void>
  removeGoal: (id: string) => Promise<void>
  savePreset: (p: Omit<Preset, 'id' | 'createdAt'>) => Promise<Preset>
  deletePreset: (id: string) => Promise<void>
}

export const useLibrary = create<Library>((set, get) => ({
  ready: false,
  sessions: [],
  evidence: [],
  goals: [],
  presets: [],
  lastReport: null,
  lastMix: null,
  lastSong: null,

  async load() {
    const d = await db()
    const [sessions, evidence, goals, presets] = await Promise.all([
      d.getAllFromIndex('sessions', 'at'),
      d.getAllFromIndex('evidence', 'at'),
      d.getAll('goals'),
      d.getAll('presets'),
    ])
    const last = sessions.findLast((s) => s.report)
    set({
      ready: true,
      sessions,
      evidence,
      goals,
      presets,
      lastReport: last ? { title: last.title, bpm: last.bpm, report: last.report! } : null,
    })
  },

  async addSession(s) {
    const full: PracticeSession = {
      ...s,
      id: uid(),
      at: Date.now(),
      overall: s.report ? overallScore(s.report) : null,
    }
    await (await db()).put('sessions', full)
    set((x) => ({
      sessions: [...x.sessions, full],
      ...(s.report ? { lastReport: { title: s.title, bpm: s.bpm, report: s.report } } : {}),
    }))
    if (s.report)
      await get().addEvidence(evidenceFrom(s.report, full.id, exerciseById(s.exerciseId), s.bpm ?? undefined))
    await settleGoals(get, set)
    return full
  },

  async removeSession(id) {
    const d = await db()
    await d.delete('sessions', id)
    for (const e of get().evidence) if (e.ref === id) await d.delete('evidence', e.id)
    await collectGarbage()
    set((x) => ({
      sessions: x.sessions.filter((s) => s.id !== id),
      evidence: x.evidence.filter((e) => e.ref !== id),
      lastReport: null,
    }))
  },

  async addEvidence(list) {
    if (!list.length) return
    const rows = list.map((e): Evidence => ({ ...e, id: uid(), at: Date.now() }))
    const tx = (await db()).transaction('evidence', 'readwrite')
    for (const r of rows) void tx.store.put(r)
    await tx.done
    set((x) => ({ evidence: [...x.evidence, ...rows] }))
    await settleGoals(get, set)
  },

  async addGoal(g) {
    const full: Goal = { ...g, id: uid(), createdAt: Date.now(), doneAt: null }
    await (await db()).put('goals', full)
    set((x) => ({ goals: [...x.goals, full] }))
  },
  async removeGoal(id) {
    await (await db()).delete('goals', id)
    set((x) => ({ goals: x.goals.filter((g) => g.id !== id) }))
  },

  async savePreset(p) {
    const full: Preset = { ...p, id: uid(), createdAt: Date.now() }
    await (await db()).put('presets', full)
    set((x) => ({ presets: [...x.presets, full] }))
    return full
  },
  async deletePreset(id) {
    await (await db()).delete('presets', id)
    set((x) => ({ presets: x.presets.filter((p) => p.id !== id) }))
  },
}))

async function settleGoals(get: () => Library, set: (p: Partial<Library>) => void): Promise<void> {
  const { goals, evidence, sessions } = get()
  const next = goals.map((g) =>
    !g.doneAt && goalProgress(g, { evidence, sessions }) >= 1 ? { ...g, doneAt: Date.now() } : g,
  )
  const changed = next.filter((g, i) => g !== goals[i])
  if (!changed.length) return
  const d = await db()
  for (const g of changed) await d.put('goals', g)
  set({ goals: next })
}
