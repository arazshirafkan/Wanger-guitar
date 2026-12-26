import { Volume2 } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { Navigate, useNavigate, useParams } from 'react-router'
import type { MsgKey } from '@/i18n'
import { useFormat, useT } from '@/i18n'
import type { SkillId } from '@/lib/db'
import type { Question, QuizKind } from '@/lib/quiz'
import { makeQuestion } from '@/lib/quiz'
import { useSettings } from '@/lib/settings'
import { chordById, scaleById, TUNINGS } from '@/lib/theory'
import { useLibrary } from '@/store/library'
import { playNotes } from '@/ui/audio'
import { Fretboard } from '@/ui/Fretboard'
import { Button, cx, NeckProgress, Page } from '@/ui/kit'

const ROUNDS = 10
const TUNING = TUNINGS[0]!.notes
const SKILL: Record<QuizKind, SkillId> = { theory: 'theory', fretboard: 'fretboard', ear: 'theory' }

const isKind = (k: string | undefined): k is QuizKind => k === 'theory' || k === 'fretboard' || k === 'ear'
export default function QuizPage() {
  const { kind } = useParams()
  return isKind(kind) ? <Quiz key={kind} kind={kind} /> : <Navigate to="/learn" replace />
}

function Quiz({ kind }: { kind: QuizKind }) {
  const t = useT()
  const f = useFormat()
  const nav = useNavigate()
  const s = useSettings()
  const addEvidence = useLibrary((x) => x.addEvidence)
  const [started, setStarted] = useState(kind !== 'ear')
  const [q, setQ] = useState<Question>(() => makeQuestion(kind, s.level, TUNING))
  const [chosen, setChosen] = useState<number | null>(null)
  const [results, setResults] = useState<boolean[]>([])
  const finished = results.length >= ROUNDS && chosen === null
  const score = results.filter(Boolean).length * (100 / ROUNDS)

  const sound = useCallback(
    (x: Question) => x.play && playNotes(x.play.midis, { gap: x.play.together ? 0 : 0.6, inst: 'keys' }),
    [],
  )
  const option = (o: string) => {
    if (o.startsWith('int:')) return t(`interval.${o.slice(4)}` as MsgKey)
    if (o.startsWith('chord:')) return chordById(o.slice(6))[f.lang]
    return o
  }
  const vars = q.kind === 'scaleNote' ? { ...q.vars, scale: scaleById(String(q.vars.scale))[f.lang] } : q.vars

  const next = () => {
    setChosen(null)
    if (results.length >= ROUNDS) {
      void addEvidence([
        { skill: SKILL[kind], score, weight: 0.8, source: `quiz:${kind}`, provenance: 'quiz' },
      ])
      s.set({ quizBest: { ...s.quizBest, [kind]: Math.max(score, s.quizBest[kind] ?? 0) } })
      return
    }
    const n = makeQuestion(kind, s.level, TUNING)
    setQ(n)
    sound(n)
  }
  const answer = (i: number) => {
    if (chosen !== null) return
    setChosen(i)
    setResults((r) => [...r, i === q.answer])
  }
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const i = Number(e.key) - 1
      if (chosen === null && i >= 0 && i < q.options.length) answer(i)
    }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  })

  if (finished)
    return (
      <Page
        title={t('quiz.result', { n: score })}
        lead={score >= 80 ? t('quiz.good') : score >= 50 ? t('quiz.ok') : t('quiz.low')}
      >
        <NeckProgress total={ROUNDS} done={results} label={t(`quiz.${kind}`)} />
        <p className="my-4 text-sm text-muted">{t('quiz.saved')}</p>
        <div className="flex gap-2">
          <Button
            variant="primary"
            onClick={() => {
              setResults([])
              const n = makeQuestion(kind, s.level, TUNING)
              setQ(n)
              sound(n)
            }}
          >
            {t('quiz.again')}
          </Button>
          <Button onClick={() => void nav('/intelligence')}>{t('quiz.seeProfile')}</Button>
        </div>
      </Page>
    )
  return (
    <Page title={t(`quiz.${kind}`)} lead={t(`quiz.${kind}Lead`)}>
      <NeckProgress
        total={ROUNDS}
        done={Array.from({ length: ROUNDS }, (_, i) => results[i] ?? false)}
        label={t(`quiz.${kind}`)}
      />
      {!started ? (
        <Button
          className="mt-6"
          variant="primary"
          onClick={() => {
            setStarted(true)
            sound(q)
          }}
        >
          <Volume2 className="size-4" />
          {t('quiz.start')}
        </Button>
      ) : (
        <div className="mt-6">
          <p className="mb-4 text-lg font-medium" aria-live="polite">
            {t(`quiz.q.${q.kind}`, vars)}
          </p>
          {q.play && (
            <Button className="mb-4" onClick={() => sound(q)}>
              <Volume2 className="size-4" />
              {t('quiz.replay')}
            </Button>
          )}
          {q.position && (
            <div className="mb-4">
              <Fretboard
                tuning={TUNING}
                frets={12}
                label={t(`quiz.${kind}`)}
                marks={[{ ...q.position, label: chosen === null ? '?' : q.options[q.answer], tone: 'root' }]}
              />
            </div>
          )}
          <div className="grid gap-2 sm:grid-cols-2">
            {q.options.map((o, i) => (
              <button
                key={o}
                type="button"
                onClick={() => answer(i)}
                aria-disabled={chosen !== null}
                className={cx(
                  'flex min-h-12 items-center gap-3 rounded-md border px-4 text-start',
                  chosen === null
                    ? 'border-line bg-surface hover:border-muted'
                    : i === q.answer
                      ? 'border-accent bg-accent/15'
                      : i === chosen
                        ? 'border-rec bg-rec/10'
                        : 'border-line opacity-60',
                )}
              >
                <span className="num text-xs text-muted">{f.num(i + 1)}</span>
                <bdi>{option(o)}</bdi>
              </button>
            ))}
          </div>
          {chosen !== null && (
            <div className="mt-4 flex items-center gap-4" role="status">
              <span className={chosen === q.answer ? 'text-accent' : 'text-rec'}>
                {chosen === q.answer ? t('quiz.right') : t('quiz.wrong', { a: option(q.options[q.answer]!) })}
              </span>
              {/* eslint-disable-next-line jsx-a11y/no-autofocus -- moves keyboard users on after answering */}
              <Button variant="primary" onClick={next} autoFocus>
                {results.length >= ROUNDS ? t('quiz.finish') : t('quiz.next')}
              </Button>
            </div>
          )}
        </div>
      )}
    </Page>
  )
}
