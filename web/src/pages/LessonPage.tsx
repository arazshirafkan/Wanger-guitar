import { Check, Play } from 'lucide-react'
import { Link, useNavigate, useParams } from 'react-router'
import { exerciseById } from '@/content/exercises'
import { lessonById, LESSONS, PATHS } from '@/content/lessons'
import { useFormat, useT } from '@/i18n'
import { nextTempo } from '@/lib/dna'
import { useSettings } from '@/lib/settings'
import { chordById, scaleFlats, scaleById, TUNINGS } from '@/lib/theory'
import { useLibrary } from '@/store/library'
import { playNotes } from '@/ui/audio'
import { Fretboard, marksFor } from '@/ui/Fretboard'
import { Button, Empty, Page } from '@/ui/kit'

export default function LessonPage() {
  const { id } = useParams()
  const t = useT()
  const { lang } = useFormat()
  const nav = useNavigate()
  const s = useSettings()
  const sessions = useLibrary((x) => x.sessions)
  const l = lessonById(id)
  if (!l)
    return (
      <Page title={t('notFound.title')}>
        <Empty title={t('notFound.title')} body={t('notFound.lesson')} />
      </Page>
    )
  const txt = l[lang]
  const siblings = LESSONS.filter((x) => x.path === l.path)
  const next = siblings[siblings.indexOf(l) + 1]
  const done = !!s.lessons[l.id]
  const tuning = TUNINGS[0]!.notes
  const fb = l.fretboard
  const steps = fb ? (fb.scale ? scaleById(fb.scale).steps : chordById(fb.chord!).steps) : []
  return (
    <Page
      title={txt.title}
      lead={txt.goal}
      actions={
        <Link to="/learn" className="text-sm text-accent">
          {PATHS.find((p) => p.id === l.path)![lang][0]}
        </Link>
      }
    >
      <div className="grid gap-10 lg:grid-cols-[1.5fr_1fr]">
        <div className="max-w-[65ch]">
          {txt.body.map((b, i) => (
            <p key={i} className="mb-4 text-[16px]">
              {b}
            </p>
          ))}
          <h2 className="mt-7 mb-2 text-[17px]">{t('lesson.check')}</h2>
          <ul className="flex flex-col gap-1.5">
            {txt.check.map((c) => (
              <li key={c} className="flex gap-2.5">
                <Check className="mt-1.5 size-4 shrink-0 text-accent" />
                {c}
              </li>
            ))}
          </ul>
        </div>
        <aside>
          {l.exercises.length > 0 && (
            <>
              <h2 className="mb-2 text-[17px]">{t('lesson.exercises')}</h2>
              <ul className="mb-6 flex flex-col gap-2">
                {l.exercises.map((e) => {
                  const x = exerciseById(e)!
                  const tempo = nextTempo(x, sessions).bpm
                  return (
                    <li key={e}>
                      <Link
                        to={`/practice/${e}?bpm=${tempo}`}
                        className="panel flex items-center gap-3 p-3 hover:border-muted"
                      >
                        <Play className="size-4 text-accent" />
                        <span className="flex-1">{x[lang]}</span>
                        <span className="ltr num text-[13px] text-muted">{tempo} BPM</span>
                      </Link>
                    </li>
                  )
                })}
              </ul>
            </>
          )}
          <div className="flex flex-wrap gap-2">
            <Button
              variant={done ? 'plain' : 'primary'}
              onClick={() => {
                const lessons = { ...s.lessons }
                if (done) delete lessons[l.id]
                else lessons[l.id] = Date.now()
                s.set({ lessons })
                if (!done && next) void nav(`/learn/lesson/${next.id}`)
              }}
            >
              {done ? t('lesson.undo') : next ? t('lesson.doneNext') : t('lesson.done')}
            </Button>
          </div>
        </aside>
      </div>
      {fb && (
        <div className="mt-8">
          <Fretboard
            tuning={tuning}
            frets={12}
            marks={marksFor(fb.root, steps, tuning, 12, 'notes', scaleFlats(fb.root, steps))}
            label={txt.title}
            onPick={(a, b) => playNotes([tuning[a]! + b])}
            caption={t('lesson.neck')}
          />
        </div>
      )}
    </Page>
  )
}
