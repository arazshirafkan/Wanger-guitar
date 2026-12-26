import { Volume2 } from 'lucide-react'
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useFormat, useT } from '@/i18n'
import {
  chordName,
  diatonicChords,
  INTERVALS,
  mod12,
  NOTE_NAMES,
  noteName,
  pcName,
  scaleFlats,
  SCALES,
  scaleById,
} from '@/lib/theory'
import { playNotes } from '@/ui/audio'
import type { Mark } from '@/ui/Fretboard'
import { Fretboard, marksFor } from '@/ui/Fretboard'
import { Button, Field, Page, Section, Segmented, Select } from '@/ui/kit'
import { TuningPicker, useTuning } from '@/ui/useTuning'

export default function FretboardPage() {
  const t = useT()
  const { lang } = useFormat()
  const tuning = useTuning()
  const [q, setQ] = useSearchParams()
  const root = mod12(Number(q.get('root') ?? 9) || 0)
  const scale = scaleById(q.get('scale') ?? 'minorPentatonic')
  const [labels, setLabels] = useState<'notes' | 'intervals'>('notes')
  const [pos, setPos] = useState(-1)
  const [picked, setPicked] = useState<{ string: number; fret: number } | null>(null)
  const [compare, setCompare] = useState('')
  const flats = scaleFlats(root, scale.steps)
  const set = (k: string, v: string | number) =>
    setQ(
      (p) =>
        new URLSearchParams({
          ...Object.fromEntries(p),
          root: String(root),
          scale: scale.id,
          [k]: String(v),
        }),
      { replace: true },
    )
  const frets = 17
  // positions start wherever a scale tone sits on the lowest string
  const starts = Array.from({ length: 13 }, (_, f) => f).filter((f) =>
    scale.steps.includes(mod12(tuning[0]! + f - root)),
  )
  const range: [number, number] | undefined =
    pos >= 0 && starts[pos] !== undefined ? [starts[pos], starts[pos] + 4] : undefined
  let marks: Mark[] = marksFor(root, scale.steps, tuning, frets, labels, flats, range)
  if (compare) {
    const other = scaleById(compare).steps
    const extra = other.filter((x) => !scale.steps.includes(x))
    marks = marks.map((m) =>
      other.includes(mod12(tuning[m.string]! + m.fret - root)) ? m : { ...m, tone: 'dim' as const },
    )
    marks.push(
      ...marksFor(root, extra, tuning, frets, labels, flats, range).map((m) => ({
        ...m,
        tone: 'miss' as const,
      })),
    )
  }
  const midi = picked ? tuning[picked.string]! + picked.fret : null
  const chords = diatonicChords(root, scale.id)
  const base = 48 + root
  return (
    <Page title={t('fretboard.title')} lead={t('fretboard.lead')}>
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <Field label={t('fretboard.root')}>
          <Select
            value={root}
            onChange={(v) => set('root', v)}
            options={NOTE_NAMES.map((n, i) => [i, n] as const)}
          />
        </Field>
        <Field label={t('fretboard.scale')}>
          <Select
            value={scale.id}
            onChange={(v) => set('scale', v)}
            options={SCALES.map((s) => [s.id, s[lang]] as const)}
          />
        </Field>
        <Field label={t('fretboard.compare')}>
          <Select
            value={compare}
            onChange={setCompare}
            options={[
              ['', t('common.none')] as const,
              ...SCALES.filter((s) => s.id !== scale.id).map((s) => [s.id, s[lang]] as const),
            ]}
          />
        </Field>
        <TuningPicker />
      </div>
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <Segmented
          label={t('fretboard.labels')}
          value={labels}
          onChange={setLabels}
          options={[
            ['notes', t('fretboard.notes')],
            ['intervals', t('fretboard.intervals')],
          ]}
        />
        <Segmented
          label={t('fretboard.position')}
          value={pos}
          onChange={setPos}
          options={[
            [-1, t('fretboard.wholeNeck')] as const,
            ...starts.map((_, i) => [i, String(i + 1)] as const),
          ]}
        />
        <Button
          size="sm"
          onClick={() =>
            playNotes(
              [...scale.steps, 12].map((s) => base + s),
              { gap: 0.32, dur: 0.6 },
            )
          }
        >
          <Volume2 className="size-4" />
          {t('fretboard.hear')}
        </Button>
      </div>
      <Fretboard
        tuning={tuning}
        marks={marks}
        frets={frets}
        flats={flats}
        highlight={range}
        label={`${pcName(root, flats)} ${scale[lang]}`}
        onPick={(string, fret) => {
          setPicked({ string, fret })
          playNotes([tuning[string]! + fret])
        }}
        caption={compare ? t('fretboard.compareHint') : t('fretboard.hint')}
      />
      <div className="mt-7 grid gap-8 md:grid-cols-2">
        <Section title={t('fretboard.thisScale')}>
          <table className="w-full text-sm" dir="ltr">
            <tbody>
              <tr className="border-b border-line">
                {scale.steps.map((s) => (
                  <td key={s} className="py-1.5 text-center font-semibold">
                    {pcName(root + s, flats)}
                  </td>
                ))}
              </tr>
              <tr>
                {scale.steps.map((s) => (
                  <td key={s} className="py-1.5 text-center text-muted">
                    {INTERVALS[s]}
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
          {midi !== null && (
            <p className="mt-4 text-sm">
              {t('fretboard.selected')}: <bdi className="ltr font-semibold">{noteName(midi, flats)}</bdi>,{' '}
              <bdi className="ltr">{INTERVALS[mod12(midi - root)]}</bdi> {t('fretboard.above')}{' '}
              <bdi className="ltr">{pcName(root, flats)}</bdi>.{' '}
              {scale.steps.includes(mod12(midi - root)) ? t('fretboard.inScale') : t('fretboard.outScale')}
            </p>
          )}
        </Section>
        {chords.length > 0 && (
          <Section title={t('fretboard.chordsIn')}>
            <ul className="flex flex-wrap gap-2" dir="ltr">
              {chords.map((c) => (
                <li key={c.roman}>
                  <Link
                    to={`/learn/chords?root=${c.root}&type=${c.type}`}
                    className="flex min-w-14 flex-col items-center rounded-md border border-line bg-surface px-3 py-1.5 hover:border-accent"
                  >
                    <span className="font-semibold">{chordName(c, flats)}</span>
                    <span className="text-xs text-muted">{c.roman}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </Section>
        )}
      </div>
    </Page>
  )
}
