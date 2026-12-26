import { ArrowRight, Mic, Music, Play } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { exerciseById } from '@/content/exercises'
import { LESSONS } from '@/content/lessons'
import type { Project } from '@/engine/types'
import { bpmText, useFormat, useT } from '@/i18n'
import { dailyPlan, practiceStats, skillProfile } from '@/lib/dna'
import { listProjects } from '@/lib/projects'
import { useSettings } from '@/lib/settings'
import { noteName, scaleFlats, scaleById, TUNINGS } from '@/lib/theory'
import { useLibrary } from '@/store/library'
import { playNotes } from '@/ui/audio'
import { Fretboard, marksFor } from '@/ui/Fretboard'
import { Button, cx, Empty, NeckProgress, Section } from '@/ui/kit'
import { Onboarding } from './Onboarding'
import { createProject } from './create'

const KEYS: [number, string][] = [
  [9, 'minorPentatonic'],
  [7, 'major'],
  [4, 'minorPentatonic'],
  [2, 'dorian'],
  [0, 'major'],
  [9, 'blues'],
  [4, 'minor'],
]

export default function Home() {
  const t = useT()
  const f = useFormat()
  const nav = useNavigate()
  const s = useSettings()
  const lib = useLibrary()
  const [projects, setProjects] = useState<Project[]>([])
  useEffect(() => {
    document.title = 'Wanger Guitar'
    void listProjects().then((p) => setProjects(p.slice(0, 4)))
  }, [])
  const plan = useMemo(
    () =>
      dailyPlan({
        evidence: lib.evidence,
        sessions: lib.sessions,
        goals: lib.goals,
        level: s.level,
        instrument: s.instrument,
        minutes: s.minutes,
      }),
    [lib.evidence, lib.sessions, lib.goals, s.level, s.instrument, s.minutes],
  )
  const stats = practiceStats(lib.sessions)
  const today = lib.sessions.filter((x) => new Date(x.at).toDateString() === new Date().toDateString())
  const done = plan.map((p) => today.some((x) => x.exerciseId === p.exerciseId && !!p.exerciseId))
  const next = plan.find((p, i) => p.exerciseId && !done[i])
  const [root, scaleId] = KEYS[new Date().getDay()]!
  const flats = scaleFlats(root, scaleById(scaleId).steps)
  const scale = scaleById(scaleId)
  const known = skillProfile(lib.evidence).filter((x) => x.score !== null)
  const lesson = LESSONS.find((l) => !s.lessons[l.id] && l.level <= s.level + 1)
  const tuning = TUNINGS[0]!.notes

  if (!s.onboarded) return <Onboarding />
  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-6 md:px-8 md:py-9">
      <section className="mb-9">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-[26px] md:text-[32px]">
              {s.name ? t('home.hello', { name: s.name }) : t('home.helloAnon')}
            </h1>
            <p className="mt-1 text-muted">
              {stats.todayMin >= 1
                ? t('home.todaySoFar', { n: Math.round(stats.todayMin) })
                : t('home.planReady', { n: s.minutes })}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="primary"
              onClick={() => void nav(next ? `/practice/${next.exerciseId}?bpm=${next.bpm}` : '/practice')}
            >
              <Play className="size-4" />
              {next ? t('home.continuePlan') : t('home.openPractice')}
            </Button>
            <Button onClick={() => void createProject('custom', t, true).then((id) => nav(`/studio/${id}`))}>
              <Mic className="size-4" />
              {t('home.recordIdea')}
            </Button>
          </div>
        </div>
        <Fretboard
          tuning={tuning}
          frets={15}
          label={t('home.scaleOfDay')}
          marks={marksFor(root, scale.steps, tuning, 15, 'notes', flats)}
          onPick={(st, fr) => playNotes([tuning[st]! + fr])}
          caption={
            <span className="flex flex-wrap items-center justify-between gap-2">
              <span>
                {t('home.scaleOfDay')}:{' '}
                <strong className="text-text">
                  {f.lang === 'fa' ? `${scale.fa} ` : ''}
                  <bdi className="ltr">{noteName(root + 48, flats).replace(/\d/, '')}</bdi>
                  {f.lang === 'en' ? ` ${scale.en}` : ''}
                </strong>
                . {t('home.tapNotes')}
              </span>
              <Link
                to={`/learn/scales?root=${root}&scale=${scaleId}`}
                className="inline-flex items-center gap-1 text-accent"
              >
                {t('home.exploreScale')} <ArrowRight className="size-3.5 rtl:rotate-180" />
              </Link>
            </span>
          }
        />
      </section>

      <div className="grid gap-x-10 lg:grid-cols-[1.25fr_1fr]">
        <div>
          <Section
            title={t('home.todayPlan')}
            aside={
              <Link to="/practice" className="text-accent">
                {t('home.seeAll')}
              </Link>
            }
          >
            <NeckProgress total={plan.length} done={done} label={t('home.todayPlan')} />
            <ol className="mt-2 divide-y divide-line">
              {plan.map((p, i) => {
                const e = exerciseById(p.exerciseId)
                return (
                  <li key={i}>
                    <Link
                      to={e ? `/practice/${e.id}?bpm=${p.bpm}` : `/learn/quiz/${p.quiz}`}
                      className="flex items-center justify-between gap-3 py-2.5 hover:text-accent"
                    >
                      <span className={cx(done[i] && 'text-muted line-through')}>
                        {e ? e[f.lang] : t(`quiz.${p.quiz!}`)}
                        <span className="block text-[13px] text-muted">{t(`plan.${p.reason}`)}</span>
                      </span>
                      <span className="num shrink-0 text-[13px] text-muted">
                        {p.bpm ? `${bpmText(p.bpm)} · ` : null}
                        {t('common.minutes', { n: p.minutes })}
                      </span>
                    </Link>
                  </li>
                )
              })}
            </ol>
          </Section>
          {lesson && (
            <Section title={t('home.nextLesson')}>
              <Link to={`/learn/lesson/${lesson.id}`} className="panel block p-4 hover:border-muted">
                <p className="font-medium">{lesson[f.lang].title}</p>
                <p className="text-sm text-muted">{lesson[f.lang].goal}</p>
              </Link>
            </Section>
          )}
        </div>
        <div>
          <Section
            title={t('home.recentProjects')}
            aside={
              <Link to="/projects" className="text-accent">
                {t('home.seeAll')}
              </Link>
            }
          >
            {projects.length ? (
              <ul className="divide-y divide-line">
                {projects.map((p) => (
                  <li key={p.id}>
                    <Link to={`/studio/${p.id}`} className="flex items-center gap-3 py-2.5 hover:text-accent">
                      <Music className="size-4 text-muted" />
                      <span className="min-w-0 flex-1 truncate">{p.name}</span>
                      <span className="text-[13px] text-muted">{f.date(p.updatedAt)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty title={t('home.noProjects')} body={t('home.noProjectsBody')}>
                <Button size="sm" onClick={() => void nav('/studio')}>
                  {t('home.openStudio')}
                </Button>
              </Empty>
            )}
          </Section>
          <Section title={t('home.week')}>
            <dl className="grid grid-cols-3 divide-x divide-line rounded-lg border border-line rtl:divide-x-reverse">
              {(
                [
                  [f.num(Math.round(stats.weekMin)), t('home.minutesWeek')],
                  [f.num(stats.streak), t('home.streak')],
                  [f.num(known.length), t('home.skillsMeasured')],
                ] as const
              ).map(([v, l]) => (
                <div key={l} className="flex flex-col-reverse px-3.5 py-3">
                  <dt className="text-xs text-muted">{l}</dt>
                  <dd className="num text-xl font-semibold">{v}</dd>
                </div>
              ))}
            </dl>
            {stats.rest !== 'none' && <p className="mt-3 text-sm text-warn">{t(`rest.${stats.rest}`)}</p>}
          </Section>
        </div>
      </div>
    </div>
  )
}
