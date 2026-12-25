import { Link } from 'react-router'
import { clock, useT } from '@/i18n'
import { chordName, pcName, prefersFlats, romanNumeral } from '@/lib/theory'
import type { SongAnalysis } from '@/workers/ops'
import { cx, Section, Source } from './kit'

export function SongFacts({ a }: { a: SongAnalysis }) {
  const t = useT()
  const flats = prefersFlats(a.key.root, a.key.mode === 'minor')
  const facts: [string, React.ReactNode, number | null][] = [
    [
      t('song.key'),
      <Link key="k" className="text-accent" to={`/learn/scales?root=${a.key.root}&scale=${a.key.mode}`}>
        <bdi>{pcName(a.key.root, flats)}</bdi> {t(`song.${a.key.mode}`)}
      </Link>,
      a.key.confidence,
    ],
    [
      t('studio.tempo'),
      a.tempo.bpm ? (
        <bdi key="t" className="ltr num">
          {a.tempo.bpm.toFixed(0)} BPM
        </bdi>
      ) : (
        t('song.unclear')
      ),
      a.tempo.bpm ? a.tempo.confidence : null,
    ],
    [
      t('song.tuning'),
      <bdi key="c" className="ltr num">
        {Math.round(a.tuningCents) > 0 ? '+' : ''}
        {Math.round(a.tuningCents) || 0} cents
      </bdi>,
      null,
    ],
  ]
  const otherTempos = [...new Set(a.tempo.candidates.map(Math.round))].filter(
    (b) => b !== Math.round(a.tempo.bpm),
  )
  return (
    <div>
      <dl className="flex flex-wrap gap-x-10 gap-y-3">
        {facts.map(([k, v, c]) => (
          <div key={k}>
            <dt className="text-[13px] text-muted">{k}</dt>
            <dd className="text-lg font-semibold">{v}</dd>
            {c !== null && (
              <dd className="text-xs text-muted">{t('song.confidence', { n: Math.round(c * 100) })}</dd>
            )}
          </div>
        ))}
        <div className="self-end">
          <Source kind="estimated" />
        </div>
      </dl>
      {otherTempos.length > 0 && (
        <p className="mt-2 text-[13px] text-muted">
          {t('song.tempoAlt')} <bdi className="ltr num">{otherTempos.join(' / ')} BPM</bdi>
        </p>
      )}
      {a.key.confidence < 0.4 && a.key.alternatives[0] && (
        <p className="mt-1 text-[13px] text-muted">
          {t('song.keyAlt')} <bdi>{pcName(a.key.alternatives[0].root, flats)}</bdi>{' '}
          {t(`song.${a.key.alternatives[0].mode}`)}
        </p>
      )}
    </div>
  )
}

export function ChordLane({
  a,
  position,
  onSeek,
}: {
  a: SongAnalysis
  position: number
  onSeek: (t: number) => void
}) {
  const t = useT()
  const flats = prefersFlats(a.key.root, a.key.mode === 'minor')
  if (!a.chords.length) return <p className="text-sm text-muted">{t('song.noChords')}</p>
  return (
    <ol dir="ltr" className="flex max-h-56 flex-wrap gap-1 overflow-y-auto" aria-label={t('song.chords')}>
      {a.chords.map((c, i) => {
        const on = position >= c.start && position < c.end
        return (
          <li key={i}>
            <button
              type="button"
              aria-current={on || undefined}
              onClick={() => onSeek(c.start)}
              className={cx(
                'rounded-md border px-2.5 py-1 text-start',
                on ? 'border-accent bg-accent text-accent-ink' : 'border-line bg-surface hover:border-muted',
              )}
              style={{ minWidth: Math.min(150, 40 + (c.end - c.start) * 12) }}
            >
              <span className="block text-sm font-semibold">{chordName(c, flats)}</span>
              <span className={cx('num block text-[11px]', !on && 'text-muted')}>
                {romanNumeral(c, a.key.root)} · {clock(c.start)}
              </span>
            </button>
          </li>
        )
      })}
    </ol>
  )
}

export function SectionList({
  a,
  onPick,
  action,
}: {
  a: SongAnalysis
  onPick: (s: { start: number; end: number }) => void
  action: string
}) {
  const t = useT()
  const row = (label: React.ReactNode, s: { start: number; end: number }, i: number) => (
    <li key={i} className="flex items-center gap-3 py-2 text-sm">
      <span className="flex-1">{label}</span>
      <bdi className="ltr num text-[13px] text-muted">
        {clock(s.start)}–{clock(s.end)}
      </bdi>
      <button type="button" className="text-accent" onClick={() => onPick(s)}>
        {action}
      </button>
    </li>
  )
  return (
    <div className="grid gap-x-10 md:grid-cols-2">
      <Section title={t('song.sections')} aside={t('song.sectionsHint')}>
        {a.sections.length > 1 ? (
          <ul className="divide-y divide-line">
            {a.sections.map((s, i) => row(<strong>{t('song.part', { l: s.label })}</strong>, s, i))}
          </ul>
        ) : (
          <p className="text-sm text-muted">{t('song.noSections')}</p>
        )}
      </Section>
      <Section title={t('song.difficult')} aside={t('song.difficultHint')}>
        {a.difficult.length ? (
          <ul className="divide-y divide-line">
            {a.difficult.map((s, i) => row(t('song.density', { n: s.density }), s, i))}
          </ul>
        ) : (
          <p className="text-sm text-muted">{t('song.noDifficult')}</p>
        )}
      </Section>
    </div>
  )
}
