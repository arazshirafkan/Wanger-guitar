import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  EXERCISES,
  exerciseBeats,
  exerciseById,
  expectedNotes,
  parseTab,
  tuningFor,
} from '@/content/exercises'
import { LESSONS, PATHS } from '@/content/lessons'
import { BUILTIN_PRESETS, GUITAR_CATEGORIES, VOCAL_CATEGORIES } from '@/content/presets'
import type { PerformanceReport } from '@/dsp/performance'
import { EFFECTS } from '@/engine/effects'
import type { AssistantContext } from '@/lib/assistant'
import {
  answerLocally,
  askModel,
  AssistantError,
  describeContext,
  findChords,
  guessKey,
} from '@/lib/assistant'
import type { Evidence, PracticeSession } from '@/lib/db'
import { dailyPlan, evidenceFrom, nextTempo, practiceStats, skillState } from '@/lib/dna'
import { makeQuestion } from '@/lib/quiz'
import { DEFAULTS } from '@/lib/settings'
import * as T from '@/lib/theory'
import { rng } from '@/dsp/util'

const STD = T.TUNINGS[0]!.notes
const DAY = 86_400_000

describe('theory', () => {
  it('builds diatonic chords', () => {
    expect(T.diatonicChords(7, 'major').map((c) => T.chordName(c))).toEqual([
      'G',
      'Am',
      'Bm',
      'C',
      'D',
      'Em',
      'F#dim',
    ])
    expect(T.diatonicChords(0, 'major', true).map((c) => T.chordName(c))).toEqual([
      'Cmaj7',
      'Dm7',
      'Em7',
      'Fmaj7',
      'G7',
      'Am7',
      'Bm7b5',
    ])
    expect(T.diatonicChords(9, 'minor').map((c) => c.roman)).toEqual([
      'i',
      'ii°',
      'III',
      'iv',
      'v',
      'VI',
      'VII',
    ])
  })
  it('every voicing contains exactly the chord tones with the root in the bass', () => {
    for (const c of T.CHORDS)
      for (let root = 0; root < 12; root++) {
        const v = T.findVoicings({ root, type: c.id }, STD)
        expect(v.length, T.chordName({ root, type: c.id })).toBeGreaterThan(0)
        for (const s of v) {
          const n = T.voicingNotes(s, STD)
          expect(n.every((m) => T.chordPcs({ root, type: c.id }).includes(T.mod12(m)))).toBe(true)
          expect(T.mod12(Math.min(...n))).toBe(root)
        }
      }
  })
  it('works in other tunings and identifies chords', () => {
    const g = T.TUNINGS.find((t) => t.id === 'openG')!.notes
    expect(T.findVoicings({ root: 7, type: 'maj' }, g).length).toBeGreaterThan(0)
    expect(T.identifyChord([43, 47, 50, 55])[0]).toEqual({ root: 7, type: 'maj' })
    expect(T.parseChord('F#m7')).toEqual({ root: 6, type: 'min7' })
    expect(T.parseChord('H7')).toBeNull()
    expect(T.noteName(64)).toBe('E4')
  })
})

describe('content', () => {
  it('every exercise parses, stays on the neck and fills whole bars', () => {
    expect(new Set(EXERCISES.map((e) => e.id)).size).toBe(EXERCISES.length)
    for (const e of EXERCISES) {
      const n = parseTab(e)
      expect(n.length, e.id).toBeGreaterThan(2)
      for (const x of n)
        for (const p of x.notes)
          expect(
            p.string >= 0 && p.string < tuningFor(e).length && p.fret >= 0 && p.fret <= 15,
            `${e.id} ${JSON.stringify(p)}`,
          ).toBe(true)
      expect(Math.abs(exerciseBeats(e) - Math.round(exerciseBeats(e))), e.id).toBeLessThan(1e-6)
      expect(e.target).toBeGreaterThan(e.bpm)
    }
    expect(expectedNotes(exerciseById('bends')!, 60)[1]!.midis).toEqual([64])
  })
  it('lessons are complete in both languages and link to real exercises', () => {
    for (const l of LESSONS) {
      for (const id of l.exercises) expect(exerciseById(id), `${l.id} → ${id}`).toBeDefined()
      expect(l.fa.body.length).toBe(l.en.body.length)
      expect(l.fa.check.length).toBe(l.en.check.length)
      expect(/[آ-ی]/.test(l.fa.title)).toBe(true)
    }
    for (const p of PATHS) expect(LESSONS.filter((l) => l.path === p.id).length).toBeGreaterThanOrEqual(3)
  })
  it('presets use existing effects and parameters inside their range', () => {
    for (const c of [...GUITAR_CATEGORIES, ...VOCAL_CATEGORIES])
      expect(
        BUILTIN_PRESETS.some((p) => p.category === c),
        c,
      ).toBe(true)
    for (const p of BUILTIN_PRESETS)
      for (const e of p.effects) {
        const d = EFFECTS.find((f) => f.type === e.type)!
        expect(Object.keys(e.params).sort(), p.name).toEqual(d.params.map((s) => s.id).sort())
        for (const s of d.params)
          expect(e.params[s.id]! >= s.min && e.params[s.id]! <= s.max, `${p.name} ${e.type}.${s.id}`).toBe(
            true,
          )
      }
  })
  it('quiz questions always contain one correct, unique option', () => {
    const r = rng(4)
    for (let i = 0; i < 600; i++) {
      const q = makeQuestion((['theory', 'fretboard', 'ear'] as const)[i % 3]!, 1 + (i % 3), STD, r)
      expect(new Set(q.options).size).toBe(q.options.length)
      expect(q.options[q.answer]).toBeDefined()
      expect(q.options.length).toBeGreaterThan(2)
    }
  })
})

const ev = (skill: Evidence['skill'], score: number, daysAgo: number, now: number): Evidence => ({
  id: `${skill}${score}${daysAgo}`,
  skill,
  score,
  weight: 1,
  at: now - daysAgo * DAY,
  source: 't',
  provenance: 'measured',
})
const ses = (exerciseId: string, bpm: number, overall: number, at: number): PracticeSession => ({
  id: `${at}`,
  exerciseId,
  title: '',
  at,
  seconds: 300,
  bpm,
  overall,
})

describe('Guitar DNA', () => {
  const now = Date.now()
  it('weights recent evidence more and reports the trend', () => {
    const s = skillState([ev('timing', 40, 60, now), ev('timing', 80, 1, now)], 'timing', now)
    expect(s.score!).toBeGreaterThan(70)
    expect(s.trend!).toBeCloseTo(40, 0)
    expect(skillState([], 'timing', now).score).toBeNull()
  })
  it('has the documented half-life', () => {
    const s = skillState([ev('timing', 0, 21, now), ev('timing', 90, 0, now)], 'timing', now)
    expect(s.score!).toBeCloseTo(60, 5)
  })
  it('adapts tempo from results', () => {
    const e = exerciseById('am-pentatonic')!
    expect(nextTempo(e, []).reason).toBe('start')
    expect(nextTempo(e, [ses(e.id, 80, 88, 1), ses(e.id, 80, 90, 2)])).toEqual({ bpm: 86, reason: 'up' })
    expect(nextTempo(e, [ses(e.id, 120, 50, 1)]).reason).toBe('down')
    expect(nextTempo(e, [ses(e.id, 140, 90, 1)]).reason).toBe('mastered')
    expect(nextTempo(e, [ses(e.id, 80, 72, 1)]).reason).toBe('hold')
  })
  it('plans around the weakest skill and respects time and instrument', () => {
    const evidence = [...Array(5)].flatMap((_, i) => [
      ev('chords', 35, i, now),
      ev('timing', 90, i, now),
      ev('rhythm', 90, i, now),
    ])
    const plan = dailyPlan({
      evidence,
      sessions: [],
      goals: [],
      level: 2,
      instrument: 'acoustic',
      minutes: 30,
    })
    expect(plan.some((p) => p.skill === 'chords' && p.reason === 'weak')).toBe(true)
    expect(plan.reduce((a, p) => a + p.minutes, 0)).toBeLessThanOrEqual(32)
    for (const p of plan)
      if (p.exerciseId) expect(exerciseById(p.exerciseId)!.instruments).toContain('acoustic')
    expect(new Set(plan.map((p) => p.exerciseId ?? p.quiz)).size).toBe(plan.length)
  })
  it('advises rest', () => {
    expect(practiceStats([{ ...ses('x', 1, 1, now), seconds: 4000 }], now).rest).toBe('break')
    expect(
      practiceStats(
        [...Array(8)].map((_, i) => ({ ...ses('x', 1, 1, now - i * DAY), seconds: i ? 2400 : 600 })),
        now,
      ),
    ).toMatchObject({ streak: 8, rest: 'dayOff' })
  })
  it('creates evidence only from metrics that exist', () => {
    const r = {
      usable: true,
      metrics: { timingError: { value: 10, unit: 'ms', score: 97, provenance: 'measured', confidence: 1 } },
    } as unknown as PerformanceReport
    const e = evidenceFrom(r, 'x', exerciseById('am-pentatonic'), 100)
    expect(e.find((q) => q.skill === 'timing')!.score).toBe(97)
    expect(e.find((q) => q.skill === 'pitch')).toBeUndefined()
    expect(evidenceFrom({ ...r, usable: false }, 'x')).toEqual([])
  })
})

describe('assistant', () => {
  const ctx: AssistantContext = { lang: 'en', page: 'home', profile: [] }
  afterEach(() => vi.unstubAllGlobals())
  it('reads chords from prose without tripping over articles', () => {
    expect(findChords('Explain Am F C G please').map((c) => T.chordName(c))).toEqual(['Am', 'F', 'C', 'G'])
    expect(findChords('A guitar question')).toEqual([])
    expect(guessKey(findChords('Am F C G'))).toMatchObject({ fit: 1 })
    expect(guessKey(findChords('G D Em C'))).toMatchObject({ root: 7, minor: false })
  })
  it('explains progressions, scales and tones in both languages', () => {
    expect(answerLocally('Explain G D Em C', ctx).text).toContain('G major')
    expect(answerLocally('what is A dorian', ctx).text).toContain('A B C D E F# G')
    expect(answerLocally('گام A دورین چیست؟', { ...ctx, lang: 'fa' }).text).toContain('F#')
    expect(answerLocally('suggest a tone for blues', ctx).actions[0]).toMatchObject({
      presetId: 'builtin:blues',
    })
  })
  it('asks for a measurement instead of guessing about a mix', () => {
    const a = answerLocally('Why does my recording sound muddy?', {
      ...ctx,
      project: { id: 'p', name: 'secret', bpm: 100, key: null, tracks: [] },
    })
    expect(a.actions[0]!.type).toBe('analyzeMix')
  })
  it('never contacts a model without consent or past the daily limit, and shares no names', async () => {
    const f = vi.fn()
    vi.stubGlobal('fetch', f)
    const h = [{ role: 'user' as const, content: 'hi' }]
    await expect(askModel(DEFAULTS.ai, h, ctx, 0)).rejects.toMatchObject({ code: 'consent' })
    await expect(
      askModel({ ...DEFAULTS.ai, consent: true, dailyLimit: 3 }, h, ctx, 3),
    ).rejects.toBeInstanceOf(AssistantError)
    expect(f).not.toHaveBeenCalled()
    expect(
      describeContext({
        ...ctx,
        project: {
          id: 'p',
          name: 'secret',
          bpm: 100,
          key: null,
          tracks: [{ name: 'private name', role: 'guitar', effects: [] }],
        },
      }),
    ).not.toMatch(/secret|private/)
  })
  it('uses a compatible endpoint when allowed', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ choices: [{ message: { content: 'ok' } }] }))),
    )
    expect(
      await askModel({ ...DEFAULTS.ai, consent: true }, [{ role: 'user', content: 'hi' }], ctx, 0),
    ).toMatchObject({ text: 'ok', basis: 'model' })
  })
})
