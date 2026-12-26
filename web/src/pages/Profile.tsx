import { Link } from 'react-router'
import type { Instrument, Level } from '@/content/exercises'
import { LESSONS } from '@/content/lessons'
import { useFormat, useT } from '@/i18n'
import { practiceStats, skillProfile } from '@/lib/dna'
import { useSettings } from '@/lib/settings'
import { useLibrary } from '@/store/library'
import { Account } from '@/ui/Account'
import { Field, NeckProgress, Page, Section, Segmented } from '@/ui/kit'

export default function Profile() {
  const t = useT()
  const f = useFormat()
  const s = useSettings()
  const { sessions, evidence } = useLibrary()
  const st = practiceStats(sessions)
  const total = sessions.reduce((a, x) => a + x.seconds, 0) / 3600
  const strong = skillProfile(evidence)
    .filter((x) => x.score !== null)
    .sort((a, b) => b.score! - a.score!)[0]
  const days = Array.from({ length: 84 }, (_, i) => {
    const d = new Date(Date.now() - (83 - i) * 86400000)
    const min = sessions
      .filter((x) => new Date(x.at).toDateString() === d.toDateString())
      .reduce((a, x) => a + x.seconds / 60, 0)
    return { d, min }
  })
  return (
    <Page title={s.name || t('profile.title')} lead={t('profile.lead')}>
      <div className="grid gap-x-12 lg:grid-cols-2">
        <div>
          <Section title={t('profile.you')}>
            <div className="flex flex-col gap-4">
              <Field label={t('onboard.name')}>
                <input
                  className="field max-w-xs"
                  value={s.name}
                  maxLength={40}
                  onChange={(e) => s.set({ name: e.target.value })}
                />
              </Field>
              <div>
                <p className="mb-1.5 text-[13px] text-muted">{t('profile.instrument')}</p>
                <Segmented<Instrument>
                  label={t('profile.instrument')}
                  value={s.instrument}
                  onChange={(instrument) => s.set({ instrument })}
                  options={(['electric', 'acoustic', 'classical', 'bass'] as const).map(
                    (i) => [i, t(`instrument.${i}`)] as const,
                  )}
                />
              </div>
              <div>
                <p className="mb-1.5 text-[13px] text-muted">{t('profile.level')}</p>
                <Segmented<Level>
                  label={t('profile.level')}
                  value={s.level}
                  onChange={(level) => s.set({ level })}
                  options={([1, 2, 3, 4] as const).map((l) => [l, t(`level.${l}`)] as const)}
                />
              </div>
            </div>
          </Section>
          <Section title={t('account.title')}>
            <Account />
          </Section>
        </div>
        <div>
          <Section
            title={t('profile.progress')}
            aside={
              <Link to="/intelligence" className="text-accent">
                {t('nav.intelligence')}
              </Link>
            }
          >
            <p className="mb-2 text-sm">
              {t('profile.summary', { h: total, d: st.streak, n: sessions.length })}
            </p>
            {strong && (
              <p className="mb-4 text-sm">
                {t('profile.strongest', { s: t(`skill.${strong.skill}`), n: Math.round(strong.score!) })}
              </p>
            )}
            <p className="mb-1.5 text-[13px] text-muted">{t('profile.lessons')}</p>
            <NeckProgress
              total={LESSONS.length}
              done={LESSONS.map((l) => !!s.lessons[l.id])}
              label={t('profile.lessons')}
            />
          </Section>
          <Section title={t('profile.calendar')}>
            <div
              className="grid grid-flow-col grid-rows-7 gap-1"
              dir="ltr"
              role="img"
              aria-label={t('profile.calendarLabel', { n: days.filter((x) => x.min > 0).length })}
            >
              {days.map(({ d, min }) => (
                <span
                  key={d.toDateString()}
                  title={`${f.day(d.getTime())}: ${f.num(Math.round(min))}′`}
                  className="aspect-square rounded-[3px] bg-line/40"
                  style={
                    min
                      ? { background: 'var(--accent)', opacity: 0.35 + Math.min(0.65, min / 45) }
                      : undefined
                  }
                />
              ))}
            </div>
          </Section>
        </div>
      </div>
    </Page>
  )
}
