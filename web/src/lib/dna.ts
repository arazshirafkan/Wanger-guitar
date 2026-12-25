import type { MetricId, PerformanceReport } from '@/dsp/performance'
import { clamp, mean } from '@/dsp/util'
import type { Exercise } from '@/content/exercises'
import { EXERCISES, exerciseById } from '@/content/exercises'
import type { Evidence, Goal, PracticeSession, SkillId } from './db'

export const SKILLS: SkillId[] = [
  'rhythm',
  'timing',
  'pitch',
  'technique',
  'chords',
  'fretboard',
  'theory',
  'speed',
  'consistency',
  'expression',
]
const DAY = 86_400_000
/** Evidence loses half its influence every three weeks, so the profile follows current ability. */
export const HALF_LIFE_DAYS = 21

export interface SkillState {
  skill: SkillId
  /** null until there is any evidence. */
  score: number | null
  /** 0..1; grows with the amount of recent evidence. */
  confidence: number
  /** Points gained in the last 14 days against everything before; null without both sides. */
  trend: number | null
  count: number
}

const weighted = (list: Evidence[], now: number) => {
  let s = 0
  let w = 0
  for (const e of list) {
    const k = e.weight * Math.pow(0.5, (now - e.at) / DAY / HALF_LIFE_DAYS)
    s += k * e.score
    w += k
  }
  return { score: w > 0 ? s / w : null, w }
}

export function skillState(all: Evidence[], skill: SkillId, now = Date.now()): SkillState {
  const list = all.filter((e) => e.skill === skill && e.at <= now)
  const { score, w } = weighted(list, now)
  const recent = weighted(
    list.filter((e) => e.at > now - 14 * DAY),
    now,
  ).score
  const before = weighted(
    list.filter((e) => e.at <= now - 14 * DAY),
    now,
  ).score
  return {
    skill,
    score,
    confidence: 1 - Math.exp(-w / 3),
    trend: recent !== null && before !== null ? recent - before : null,
    count: list.length,
  }
}

export const skillProfile = (all: Evidence[], now = Date.now()): SkillState[] =>
  SKILLS.map((s) => skillState(all, s, now))

const OVERALL: [MetricId, number][] = [
  ['timingError', 0.35],
  ['noteAccuracy', 0.35],
  ['missed', 0.15],
  ['extra', 0.05],
  ['dynamics', 0.1],
]
/** Weighted mean of whichever component scores exist; null when nothing could be scored. */
export function overallScore(r: PerformanceReport): number | null {
  let s = 0
  let w = 0
  for (const [id, k] of OVERALL) {
    const v = r.metrics[id]?.score
    if (v === null || v === undefined) continue
    s += v * k
    w += k
  }
  return r.usable && w > 0.3 ? Math.round(s / w) : null
}

export type NewEvidence = Omit<Evidence, 'id' | 'at'>

/** Turn one analysed take into skill evidence. Each rule uses only metrics that speak to that skill. */
export function evidenceFrom(
  r: PerformanceReport,
  ref: string,
  exercise?: Exercise,
  bpm?: number,
): NewEvidence[] {
  const out: NewEvidence[] = []
  const sc = (id: MetricId) => r.metrics[id]?.score ?? null
  const add = (skill: SkillId, scores: (number | null)[], from: MetricId[], source: string) => {
    const v = scores.filter((s): s is number => s !== null)
    if (!v.length) return
    const ms = from.flatMap((id) => (r.metrics[id] ? [r.metrics[id]] : []))
    const measured = ms.every((m) => m.provenance === 'measured')
    out.push({
      skill,
      score: mean(v),
      weight: clamp(mean(ms.map((m) => m.confidence)), 0.1, 1) * (measured ? 1 : 0.7),
      source,
      ref,
      provenance: measured ? 'measured' : 'estimated',
    })
  }
  if (!r.usable) return out
  add('timing', [sc('timingError')], ['timingError'], 'take')
  add('rhythm', [sc('timingSpread')], ['timingSpread'], 'take')
  add('pitch', [sc('pitchError')], ['pitchError'], 'take')
  add('consistency', [sc('dynamics'), sc('tempoDrift')], ['dynamics', 'tempoDrift'], 'take')
  const overall = overallScore(r)
  if (exercise && overall !== null) {
    const base: MetricId[] = ['timingError', 'noteAccuracy']
    if (exercise.skills.includes('technique')) add('technique', [overall], base, 'exercise')
    if (exercise.skills.includes('fretboard'))
      add('fretboard', [sc('noteAccuracy')], ['noteAccuracy'], 'exercise')
    if (exercise.skills.includes('chords'))
      add('chords', [sc('noteAccuracy'), sc('transitions')], ['noteAccuracy', 'transitions'], 'exercise')
    if (exercise.skills.includes('expression'))
      add('expression', [overall, sc('pitchError')], ['pitchError'], 'exercise')
    // tempo only counts as speed when the take was clean
    if (bpm && overall >= 75)
      add('speed', [clamp((100 * bpm) / exercise.target, 0, 100)], ['timingError'], 'exercise')
  }
  return out
}

/** Next tempo for an exercise from its latest takes: progress after two clean takes, step back when it falls apart. */
export function nextTempo(
  e: Exercise,
  sessions: PracticeSession[],
): { bpm: number; reason: 'start' | 'up' | 'hold' | 'down' | 'mastered' } {
  const s = sessions
    .filter((x) => x.exerciseId === e.id && x.overall !== null && x.bpm)
    .sort((a, b) => b.at - a.at)
  const last = s[0]
  if (!last) return { bpm: e.bpm, reason: 'start' }
  const bpm = last.bpm!
  if (last.overall! >= 85 && bpm >= e.target) return { bpm, reason: 'mastered' }
  if (last.overall! >= 85 && s[1] && s[1].overall! >= 80 && s[1].bpm! >= bpm - 1)
    return { bpm: Math.min(e.target, Math.round(bpm * 1.06 + 1)), reason: 'up' }
  if (last.overall! >= 95) return { bpm: Math.min(e.target, Math.round(bpm * 1.06 + 1)), reason: 'up' }
  if (last.overall! < 65) return { bpm: Math.max(40, Math.round(bpm * 0.92)), reason: 'down' }
  return { bpm, reason: 'hold' }
}

export type PlanReason = 'warmup' | 'weak' | 'unmeasured' | 'tempo' | 'goal' | 'review' | 'quiz'
export interface PlanItem {
  kind: 'exercise' | 'quiz'
  exerciseId?: string
  quiz?: 'theory' | 'fretboard' | 'ear'
  minutes: number
  bpm?: number
  reason: PlanReason
  skill?: SkillId
}
export interface PlanInput {
  evidence: Evidence[]
  sessions: PracticeSession[]
  goals: Goal[]
  level: 1 | 2 | 3 | 4
  instrument: 'acoustic' | 'electric' | 'classical' | 'bass'
  minutes: number
  /** Offset in days, used by the weekly view. */
  day?: number
}

/** Highest level the player's own results support, capped one above the self-declared level. */
export function workingLevel(i: Pick<PlanInput, 'sessions' | 'level'>): number {
  let l: number = i.level
  for (const lv of [1, 2, 3, 4]) {
    const good = i.sessions.filter((s) => (s.overall ?? 0) >= 85 && exerciseById(s.exerciseId)?.level === lv)
    if (new Set(good.map((s) => s.exerciseId)).size >= 3) l = Math.max(l, lv + 1)
  }
  return Math.min(4, l, i.level + 1)
}

export function dailyPlan(i: PlanInput): PlanItem[] {
  const day = i.day ?? 0
  const level = workingLevel(i)
  const pool = EXERCISES.filter((e) => e.instruments.includes(i.instrument) && e.level <= level)
  const profile = skillProfile(i.evidence)
  const items: PlanItem[] = []
  const used = new Set<string>()
  const take = (e: Exercise | undefined, minutes: number, reason: PlanReason, skill?: SkillId) => {
    if (!e || used.has(e.id)) return false
    used.add(e.id)
    items.push({
      kind: 'exercise',
      exerciseId: e.id,
      minutes,
      bpm: nextTempo(e, i.sessions).bpm,
      reason,
      skill,
    })
    return true
  }
  const warm = pool.filter((e) => e.level === 1)
  take(
    warm[(day + new Date().getDate()) % Math.max(1, warm.length)],
    Math.max(2, Math.round(i.minutes * 0.15)),
    'warmup',
  )
  for (const g of i.goals)
    if (!g.doneAt && g.exerciseId) take(exerciseById(g.exerciseId), Math.round(i.minutes * 0.25), 'goal')

  // known weak skills first, then skills nothing is known about yet
  const known = profile
    .filter((s) => s.score !== null && s.confidence > 0.2)
    .sort((a, b) => a.score! - b.score!)
  const unknown = profile.filter((s) => s.score === null || s.confidence <= 0.2)
  const queue = [...known.filter((s) => s.score! < 80), ...unknown, ...known.filter((s) => s.score! >= 80)]
  const rotated = queue.map((_, k) => queue[(k + day * 2) % queue.length]!)
  let quiz = false
  for (const s of rotated) {
    const spent = items.reduce((a, x) => a + x.minutes, 0)
    if (spent >= i.minutes - 1) break
    const block = Math.min(Math.max(3, Math.round(i.minutes * 0.22)), i.minutes - spent)
    const reason: PlanReason =
      s.score === null || s.confidence <= 0.2 ? 'unmeasured' : s.score < 80 ? 'weak' : 'review'
    if ((s.skill === 'theory' || s.skill === 'fretboard') && !quiz) {
      quiz = true
      items.push({ kind: 'quiz', quiz: s.skill, minutes: Math.min(block, 5), reason, skill: s.skill })
      continue
    }
    const c = pool.filter((e) => e.skills.includes(s.skill) && !used.has(e.id))
    // prefer exercises already in progress but not mastered, then the closest level
    const rank = (e: Exercise) => {
      const n = nextTempo(e, i.sessions)
      return (n.reason === 'mastered' ? 5 : n.reason === 'start' ? 1 : 0) + Math.abs(e.level - level) * 0.6
    }
    c.sort((a, b) => rank(a) - rank(b))
    take(
      c[0],
      block,
      nextTempo(c[0] ?? EXERCISES[0]!, i.sessions).reason === 'up' ? 'tempo' : reason,
      s.skill,
    )
  }
  return items
}

export type RestAdvice = 'none' | 'break' | 'dayOff'
const dayKey = (t: number) => new Date(t).toDateString()

export function practiceStats(
  sessions: PracticeSession[],
  now = Date.now(),
): { todayMin: number; weekMin: number; streak: number; rest: RestAdvice } {
  const min = (f: (s: PracticeSession) => boolean) =>
    sessions.filter(f).reduce((a, s) => a + s.seconds, 0) / 60
  const days = new Set(sessions.map((s) => dayKey(s.at)))
  let streak = 0
  for (let t = days.has(dayKey(now)) ? now : now - DAY; days.has(dayKey(t)); t -= DAY) streak++
  const todayMin = min((s) => dayKey(s.at) === dayKey(now))
  return {
    todayMin,
    weekMin: min((s) => s.at > now - 7 * DAY),
    streak,
    rest:
      todayMin >= 60 ? 'break' : streak >= 7 && min((s) => s.at > now - 7 * DAY) > 240 ? 'dayOff' : 'none',
  }
}

export function goalProgress(g: Goal, i: Pick<PlanInput, 'evidence' | 'sessions'>, now = Date.now()): number {
  if (g.skill === 'minutes') return clamp(practiceStats(i.sessions, now).weekMin / g.target, 0, 1)
  if (g.skill === 'bpm')
    return clamp(
      Math.max(
        0,
        ...i.sessions
          .filter((s) => s.exerciseId === g.exerciseId && (s.overall ?? 0) >= 80)
          .map((s) => s.bpm ?? 0),
      ) / g.target,
      0,
      1,
    )
  return clamp((skillState(i.evidence, g.skill, now).score ?? 0) / g.target, 0, 1)
}
