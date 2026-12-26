import { Play, Target, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router'
import type { Level } from '@/content/exercises'
import { EXERCISES, exerciseById } from '@/content/exercises'
import { bpmText, useFormat, useT } from '@/i18n'
import type { Goal, SkillId } from '@/lib/db'
import type { PlanItem } from '@/lib/dna'
import { dailyPlan, goalProgress, nextTempo, practiceStats, SKILLS, workingLevel } from '@/lib/dna'
import { useSettings } from '@/lib/settings'
import { useLibrary } from '@/store/library'
import {
  Button,
  cx,
  Dialog,
  Empty,
  Field,
  IconButton,
  NeckProgress,
  Notice,
  Page,
  Progress,
  Section,
  Segmented,
  Select,
  Source,
} from '@/ui/kit'

function PlanRow({ p, done }: { p: PlanItem; done: boolean }) {
  const t = useT()
  const { lang } = useFormat()
  const e = exerciseById(p.exerciseId)
  return (
    <li className="flex items-center gap-3 py-3">
      <span className={cx('size-2.5 shrink-0 rounded-full', done ? 'bg-accent' : 'border border-muted')} />
      <div className="min-w-0 flex-1">
        <p className={cx(done && 'text-muted')}>{e ? e[lang] : t(`quiz.${p.quiz!}`)}</p>
        <p className="text-[13px] text-muted">
          {t(`plan.${p.reason}`)}
          {p.skill && ` · ${t(`skill.${p.skill}`)}`}
        </p>
      </div>
      <span className="num hidden text-[13px] text-muted sm:block">
        {p.bpm && `${bpmText(p.bpm)} · `}
        {t('common.minutes', { n: p.minutes })}
      </span>
      <Link
        to={e ? `/practice/${e.id}?bpm=${p.bpm}` : `/learn/quiz/${p.quiz}`}
        className="inline-flex h-8 items-center gap-1.5 rounded-md border border-line bg-raised px-2.5 text-[13px] font-medium hover:border-muted"
      >
        <Play className="size-3.5" />
        {t('common.start')}
      </Link>
    </li>
  )
}

export default function Practice() {
  const t = useT()
  const f = useFormat()
  const s = useSettings()
  const lib = useLibrary()
  const [view, setView] = useState<'day' | 'week'>('day')
  const [goalOpen, setGoalOpen] = useState(false)
  const [skill, setSkill] = useState<SkillId | ''>('')
  const [level, setLevel] = useState<Level | 0>(0)
  // Intelligence links here with ?skill= to open the matching exercises
  useEffect(() => {
    const q = new URLSearchParams(location.search).get('skill')
    if (q && (SKILLS as string[]).includes(q)) {
      setSkill(q as SkillId)
      document.getElementById('exercises')?.scrollIntoView()
    }
  }, [])
  const input = useMemo(
    () => ({
      evidence: lib.evidence,
      sessions: lib.sessions,
      goals: lib.goals,
      level: s.level,
      instrument: s.instrument,
      minutes: s.minutes,
    }),
    [lib.evidence, lib.sessions, lib.goals, s.level, s.instrument, s.minutes],
  )
  const plan = useMemo(() => dailyPlan(input), [input])
  const week = useMemo(
    () => (view === 'week' ? Array.from({ length: 7 }, (_, day) => dailyPlan({ ...input, day })) : []),
    [view, input],
  )
  const stats = practiceStats(lib.sessions)
  const today = new Set(
    lib.sessions
      .filter((x) => new Date(x.at).toDateString() === new Date().toDateString())
      .map((x) => x.exerciseId),
  )
  const done = plan.map((p) => !!p.exerciseId && today.has(p.exerciseId))
  const list = EXERCISES.filter(
    (e) =>
      e.instruments.includes(s.instrument) &&
      (!skill || e.skills.includes(skill)) &&
      (!level || e.level === level),
  )
  return (
    <Page
      title={t('practice.title')}
      lead={t('practice.lead')}
      actions={
        <Segmented
          label={t('practice.minutes')}
          value={s.minutes}
          onChange={(minutes) => s.set({ minutes })}
          options={[10, 20, 30, 45, 60].map((m) => [m, t('common.minutes', { n: m })] as const)}
        />
      }
    >
      {stats.rest !== 'none' && (
        <div className="mb-5">
          <Notice tone="warn">{t(`rest.${stats.rest}`)}</Notice>
        </div>
      )}
      <Section
        title={view === 'day' ? t('practice.today') : t('practice.week')}
        aside={
          <Segmented
            label={t('practice.view')}
            value={view}
            onChange={setView}
            options={[
              ['day', t('practice.today')],
              ['week', t('practice.week')],
            ]}
          />
        }
      >
        {view === 'day' ? (
          <>
            <NeckProgress total={plan.length} done={done} label={t('practice.today')} />
            <ol className="mt-1 divide-y divide-line">
              {plan.map((p, i) => (
                <PlanRow key={i} p={p} done={done[i]!} />
              ))}
            </ol>
          </>
        ) : (
          <div className="grid gap-px overflow-hidden rounded-lg border border-line bg-line sm:grid-cols-2 lg:grid-cols-4">
            {week.map((d, i) => (
              <div key={i} className="bg-surface p-3">
                <p className="mb-2 text-sm font-medium">{f.day(Date.now() + i * 86400000)}</p>
                <ul className="space-y-1.5 text-[13px]">
                  {d.map((p, j) => (
                    <li key={j} className="flex justify-between gap-2">
                      <span>{exerciseById(p.exerciseId)?.[f.lang] ?? t(`quiz.${p.quiz!}`)}</span>
                      <span className="num shrink-0 text-muted">{f.num(p.minutes)}′</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
            <p className="bg-surface p-3 text-[13px] text-muted">{t('practice.weekNote')}</p>
          </div>
        )}
        <p className="mt-3 flex items-center gap-2 text-[13px] text-muted">
          <Source kind="rules" /> {t('practice.how', { n: workingLevel(input) })}
        </p>
      </Section>

      <Section
        title={t('goals.title')}
        aside={
          <Button size="sm" onClick={() => setGoalOpen(true)}>
            <Target className="size-4" />
            {t('goals.add')}
          </Button>
        }
      >
        {lib.goals.length ? (
          <ul className="divide-y divide-line">
            {lib.goals.map((g) => (
              <GoalRow key={g.id} g={g} progress={goalProgress(g, lib)} />
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted">{t('goals.empty')}</p>
        )}
        <GoalDialog open={goalOpen} onClose={() => setGoalOpen(false)} />
      </Section>

      <section id="exercises" className="mb-8 scroll-mt-4">
        <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
          <h2 className="text-[17px]">{t('practice.library')}</h2>
          <div className="flex flex-wrap gap-2">
            <Field label={t('practice.skill')}>
              <Select
                value={skill}
                onChange={setSkill}
                options={[
                  ['', t('common.all')] as const,
                  ...SKILLS.map((k) => [k, t(`skill.${k}`)] as const),
                ]}
              />
            </Field>
            <Field label={t('profile.level')}>
              <Select
                value={level}
                onChange={setLevel}
                options={[
                  [0, t('common.all')] as const,
                  ...([1, 2, 3, 4] as const).map((l) => [l, t(`level.${l}`)] as const),
                ]}
              />
            </Field>
          </div>
        </div>
        {list.length ? (
          <ul className="grid gap-x-8 md:grid-cols-2">
            {list.map((e) => {
              const n = nextTempo(e, lib.sessions)
              const best = Math.max(
                -1,
                ...lib.sessions.filter((x) => x.exerciseId === e.id).map((x) => x.overall ?? -1),
              )
              return (
                <li key={e.id} className="border-b border-line">
                  <Link
                    to={`/practice/${e.id}?bpm=${n.bpm}`}
                    className="flex items-center justify-between gap-3 py-2.5 hover:text-accent"
                  >
                    <span>
                      {e[f.lang]}
                      <span className="block text-[13px] text-muted">
                        {t(`level.${e.level}`)} ·{' '}
                        {e.skills.map((k) => t(`skill.${k}`)).join(f.lang === 'fa' ? '، ' : ', ')}
                      </span>
                    </span>
                    <span className="shrink-0 text-end text-[13px] text-muted">
                      <span className="ltr num block">
                        {n.bpm} → {e.target} BPM
                      </span>
                      {best >= 0 ? t('practice.best', { n: best }) : t('practice.notTried')}
                    </span>
                  </Link>
                </li>
              )
            })}
          </ul>
        ) : (
          <Empty title={t('practice.noMatch')} body={t('practice.noMatchBody')} />
        )}
      </section>
      <History />
    </Page>
  )
}

function History() {
  const t = useT()
  const f = useFormat()
  const sessions = useLibrary((x) => x.sessions)
  const list = [...sessions].reverse().slice(0, 12)
  return (
    <Section title={t('practice.history')}>
      {list.length ? (
        <ul className="divide-y divide-line">
          {list.map((x) => (
            <li key={x.id} className="flex items-center justify-between gap-3 py-2 text-sm">
              <span>
                {exerciseById(x.exerciseId)?.[f.lang] ?? x.title}
                <span className="block text-[13px] text-muted">{f.date(x.at)}</span>
              </span>
              <span className="flex items-center gap-4 text-[13px] text-muted">
                {x.bpm && <bdi className="ltr num">{x.bpm} BPM</bdi>}
                {x.overall !== null && (
                  <strong className="num text-base text-text">{f.num(x.overall)}</strong>
                )}
                {x.report && (
                  <Link to={`/intelligence?session=${x.id}`} className="text-accent">
                    {t('practice.openReport')}
                  </Link>
                )}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <Empty title={t('practice.noHistory')} body={t('practice.noHistoryBody')} />
      )}
    </Section>
  )
}

function useGoalLabel() {
  const t = useT()
  const { lang } = useFormat()
  return (g: Goal) =>
    g.skill === 'minutes'
      ? t('goals.minutesLabel', { n: g.target })
      : g.skill === 'bpm'
        ? t('goals.bpmLabel', { e: exerciseById(g.exerciseId)?.[lang] ?? '', n: g.target })
        : t('goals.skillLabel', { s: t(`skill.${g.skill}`), n: g.target })
}
function GoalRow({ g, progress }: { g: Goal; progress: number }) {
  const t = useT()
  const label = useGoalLabel()(g)
  const remove = useLibrary((x) => x.removeGoal)
  return (
    <li className="flex items-center gap-4 py-2.5">
      <div className="flex-1">
        <p className="mb-1.5 text-sm">
          {label} {g.doneAt && <span className="text-accent">{t('goals.done')}</span>}
        </p>
        <Progress value={g.doneAt ? 1 : progress} label={label} />
      </div>
      <IconButton label={t('goals.remove')} onClick={() => void remove(g.id)}>
        <Trash2 />
      </IconButton>
    </li>
  )
}
function GoalDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useT()
  const { lang } = useFormat()
  const add = useLibrary((x) => x.addGoal)
  const [kind, setKind] = useState<'minutes' | 'bpm' | 'skill'>('minutes')
  const [skill, setSkill] = useState<SkillId>('timing')
  const [exercise, setExercise] = useState(EXERCISES[1]!.id)
  const [target, setTarget] = useState(90)
  const max = { minutes: 900, bpm: 260, skill: 100 }[kind]
  return (
    <Dialog open={open} onClose={onClose} title={t('goals.add')}>
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          void add(
            kind === 'skill'
              ? { skill, target }
              : kind === 'bpm'
                ? { skill: 'bpm', exerciseId: exercise, target }
                : { skill: 'minutes', target },
          ).then(onClose)
        }}
      >
        <Segmented
          label={t('goals.kind')}
          value={kind}
          onChange={(k) => {
            setKind(k)
            setTarget({ minutes: 90, bpm: exerciseById(exercise)!.target, skill: 80 }[k])
          }}
          options={[
            ['minutes', t('goals.minutes')],
            ['bpm', t('goals.bpm')],
            ['skill', t('goals.skill')],
          ]}
        />
        {kind === 'skill' && (
          <Field label={t('practice.skill')}>
            <Select
              value={skill}
              onChange={setSkill}
              options={SKILLS.map((k) => [k, t(`skill.${k}`)] as const)}
            />
          </Field>
        )}
        {kind === 'bpm' && (
          <Field label={t('goals.exercise')}>
            <Select
              value={exercise}
              onChange={(id) => {
                setExercise(id)
                setTarget(exerciseById(id)!.target)
              }}
              options={EXERCISES.map((e) => [e.id, e[lang]] as const)}
            />
          </Field>
        )}
        <Field label={t('goals.target')}>
          <input
            type="number"
            required
            className="field w-28"
            min={1}
            max={max}
            value={target}
            onChange={(e) => setTarget(Number(e.target.value))}
          />
        </Field>
        <Button type="submit" variant="primary" className="self-end">
          {t('common.save')}
        </Button>
      </form>
    </Dialog>
  )
}
