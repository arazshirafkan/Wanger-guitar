import { Check, Ear, Gauge, Grid3x3, Guitar, ListMusic, Waypoints } from 'lucide-react'
import { Link } from 'react-router'
import { LESSONS, PATHS } from '@/content/lessons'
import { useFormat, useT } from '@/i18n'
import { useSettings } from '@/lib/settings'
import { cx, NeckProgress, Page, Section } from '@/ui/kit'

const TOOLS = [
  ['/learn/scales', 'learn.tool.fretboard', 'learn.tool.fretboardBody', Waypoints],
  ['/learn/chords', 'learn.tool.chords', 'learn.tool.chordsBody', Grid3x3],
  ['/learn/tuner', 'learn.tool.tuner', 'learn.tool.tunerBody', Gauge],
  ['/learn/quiz/ear', 'learn.tool.ear', 'learn.tool.earBody', Ear],
  ['/learn/quiz/theory', 'learn.tool.theory', 'learn.tool.theoryBody', ListMusic],
  ['/learn/quiz/fretboard', 'learn.tool.notes', 'learn.tool.notesBody', Guitar],
] as const

export default function Learn() {
  const t = useT()
  const { lang, num } = useFormat()
  const s = useSettings()
  const paths = [...PATHS].sort(
    (a, b) => Number(b.instruments.includes(s.instrument)) - Number(a.instruments.includes(s.instrument)),
  )
  return (
    <Page title={t('learn.title')} lead={t('learn.lead')}>
      <Section title={t('learn.tools')}>
        <ul className="grid gap-px overflow-hidden rounded-lg border border-line bg-line sm:grid-cols-2 lg:grid-cols-3">
          {TOOLS.map(([to, k, b, Icon]) => (
            <li key={to} className="bg-surface">
              <Link to={to} className="flex h-full gap-3 p-4 hover:bg-raised">
                <Icon className="mt-0.5 size-5 shrink-0 text-accent" />
                <span>
                  <span className="font-medium">{t(k)}</span>
                  <span className="block text-[13px] text-muted">{t(b)}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </Section>
      <Section title={t('learn.paths')}>
        <div className="flex flex-col gap-8">
          {paths.map((p) => {
            const ls = LESSONS.filter((l) => l.path === p.id)
            const done = ls.map((l) => !!s.lessons[l.id])
            const n = done.filter(Boolean).length
            const best = s.quizBest[p.quiz]
            return (
              <article key={p.id} className="grid gap-4 border-t border-line pt-5 md:grid-cols-[240px_1fr]">
                <div>
                  <h3 className="text-lg">{p[lang][0]}</h3>
                  <p className="mt-1 mb-3 text-sm text-muted">{p[lang][1]}</p>
                  <NeckProgress total={ls.length} done={done} label={p[lang][0]} />
                  <p className="mt-1.5 text-[13px] text-muted">
                    {n === ls.length ? t('learn.milestone') : t('learn.lessonsDone', { a: n, b: ls.length })}
                  </p>
                </div>
                <ol className="divide-y divide-line">
                  {ls.map((l, i) => (
                    <li key={l.id}>
                      <Link
                        to={`/learn/lesson/${l.id}`}
                        className="flex items-center gap-3 py-2.5 hover:text-accent"
                      >
                        <span
                          className={cx(
                            'num flex size-6 shrink-0 items-center justify-center rounded-full border text-xs',
                            done[i] ? 'border-accent bg-accent text-accent-ink' : 'border-line text-muted',
                          )}
                        >
                          {done[i] ? <Check className="size-3.5" /> : num(i + 1)}
                        </span>
                        <span className="flex-1">
                          {l[lang].title}
                          <span className="block text-[13px] text-muted">{l[lang].goal}</span>
                        </span>
                        <span className="text-xs text-muted">{t(`level.${l.level}`)}</span>
                      </Link>
                    </li>
                  ))}
                  <li>
                    <Link
                      to={`/learn/quiz/${p.quiz}`}
                      className="flex items-center justify-between py-2.5 text-sm text-accent"
                    >
                      {t('learn.assessment')}
                      <span className="text-muted">
                        {best !== undefined ? t('learn.best', { n: best }) : t('learn.notTaken')}
                      </span>
                    </Link>
                  </li>
                </ol>
              </article>
            )
          })}
        </div>
      </Section>
    </Page>
  )
}
