import { Plus, Send, Volume2, X } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { makeRegion, makeTrack } from '@/engine/factory'
import { useFormat, useT } from '@/i18n'
import type { Chord } from '@/lib/theory'
import {
  chordById,
  chordName,
  chordPcs,
  CHORDS,
  diatonicChords,
  findVoicings,
  identifyChord,
  INTERVALS,
  matchingScales,
  mod12,
  NOTE_NAMES,
  pcName,
  prefersFlats,
  PROGRESSIONS,
  romanNumeral,
  scaleById,
  voicingNotes,
} from '@/lib/theory'
import { playNotes } from '@/ui/audio'
import { ChordDiagram, Fretboard } from '@/ui/Fretboard'
import { Button, Empty, Field, IconButton, Page, Section, Select } from '@/ui/kit'
import { TuningPicker, useTuning } from '@/ui/useTuning'
import { createProject } from './create'

export default function ChordsPage() {
  const t = useT()
  const { lang } = useFormat()
  const nav = useNavigate()
  const tuning = useTuning()
  const [q, setQ] = useSearchParams()
  const root = mod12(Number(q.get('root') ?? 0) || 0)
  const def = chordById(q.get('type') ?? 'maj')
  const flats = prefersFlats(root, def.steps.includes(3))
  const chord: Chord = { root, type: def.id }
  const voicings = findVoicings(chord, tuning)
  const [prog, setProg] = useState<Chord[]>([])
  const [shape, setShape] = useState<(number | null)[]>([])
  const set = (p: Partial<Record<'root' | 'type', string | number>>) =>
    setQ({ root: String(p.root ?? root), type: String(p.type ?? def.id) }, { replace: true })
  const picked = shape.flatMap((f, s) =>
    f !== null && f !== undefined && tuning[s] !== undefined ? [{ string: s, fret: f }] : [],
  )
  const found = identifyChord(picked.map((p) => tuning[p.string]! + p.fret))
  const strum = (c: Chord) => {
    const v = findVoicings(c, tuning)[0]
    if (v) playNotes(voicingNotes(v, tuning), { gap: 0.03 })
  }
  const key = prog[0]
  const keyRoot = key?.root ?? root

  const sendToStudio = async () => {
    const id = await createProject('custom', t, false, (p) => {
      const bar = (60 / p.bpm) * 4
      const mk = (oct: number) =>
        prog.map((c, i) => ({
          c,
          i,
          notes: oct ? [48 + c.root > 55 ? 36 + c.root : 48 + c.root] : chordPcs(c).map((x) => 60 + x),
        }))
      const track = (name: string, inst: 'keys' | 'bass', oct: number, color: number) =>
        makeTrack(name, 'instrument', inst, color, {
          instrument: inst,
          regions: [
            makeRegion({
              start: 0,
              duration: bar * prog.length,
              name,
              notes: mk(oct).flatMap(({ i, notes }) =>
                oct
                  ? [0, 1, 2, 3].map((b) => ({
                      time: i * bar + b * (bar / 4),
                      duration: bar / 4 - 0.02,
                      midi: notes[0]! - 12,
                      velocity: b ? 0.6 : 0.85,
                    }))
                  : notes.map((midi) => ({ time: i * bar, duration: bar - 0.05, midi, velocity: 0.6 })),
              ),
            }),
          ],
        })
      return {
        ...p,
        name: prog.map((c) => chordName(c)).join(' '),
        loop: { enabled: true, start: 0, end: bar * prog.length },
        tracks: [
          track(t('track.keys'), 'keys', 0, 3),
          track(t('track.bass'), 'bass', 1, 1),
          makeTrack(t('track.guitar'), 'audio', 'guitar', 0),
        ],
      }
    })
    void nav(`/studio/${id}`)
  }

  return (
    <Page title={t('chords.title')} lead={t('chords.lead')}>
      <div className="mb-5 flex flex-wrap items-end gap-3">
        <Field label={t('fretboard.root')}>
          <Select
            value={root}
            onChange={(v) => set({ root: v })}
            options={NOTE_NAMES.map((n, i) => [i, n] as const)}
          />
        </Field>
        <Field label={t('chords.type')}>
          <Select
            value={def.id}
            onChange={(v) => set({ type: v })}
            options={CHORDS.map((c) => [c.id, `${c[lang]}${c.symbol ? ` (${c.symbol})` : ''}`] as const)}
          />
        </Field>
        <TuningPicker />
      </div>
      <Section
        title={chordName(chord, flats)}
        aside={
          <span className="ltr">
            {def.steps.map((s) => `${pcName(root + s, flats)} (${INTERVALS[s]})`).join('  ')}
          </span>
        }
      >
        {voicings.length ? (
          <div className="flex flex-wrap gap-2">
            {voicings.map((v) => (
              <ChordDiagram
                key={v.join()}
                voicing={v}
                name={chordName(chord, flats)}
                onPlay={() => playNotes(voicingNotes(v, tuning), { gap: 0.03 })}
              />
            ))}
          </div>
        ) : (
          <Empty title={t('chords.noShape')} body={t('chords.noShapeBody')} />
        )}
        <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
          <Button size="sm" onClick={() => setProg((p) => [...p, chord].slice(0, 16))}>
            <Plus className="size-4" />
            {t('chords.addToProgression')}
          </Button>
          <span className="text-muted">{t('chords.fitsScales')}:</span>
          {matchingScales(chordPcs(chord))
            .filter((m) => scaleById(m.id).steps.length >= 5)
            .slice(0, 4)
            .map((m) => (
              <Link
                key={`${m.root}${m.id}`}
                to={`/learn/scales?root=${m.root}&scale=${m.id}`}
                className="text-accent underline-offset-2 hover:underline"
              >
                <bdi>{pcName(m.root, flats)}</bdi> {scaleById(m.id)[lang]}
              </Link>
            ))}
        </div>
      </Section>

      <Section title={t('chords.progression')} aside={t('chords.progressionHint')}>
        <div className="mb-3 flex flex-wrap gap-2">
          {PROGRESSIONS.map((p) => (
            <Button
              key={p.id}
              size="sm"
              onClick={() => setProg(p.degrees.map((d) => diatonicChords(root, p.scale)[d]!))}
            >
              {p[lang]}
            </Button>
          ))}
        </div>
        {prog.length ? (
          <>
            <ol className="flex flex-wrap gap-2" dir="ltr">
              {prog.map((c, i) => (
                <li key={i} className="flex items-center gap-1 rounded-md border border-line bg-surface ps-3">
                  <button type="button" className="py-1.5 text-center" onClick={() => strum(c)}>
                    <span className="block font-semibold">{chordName(c, prefersFlats(keyRoot))}</span>
                    <span className="block text-xs text-muted">{romanNumeral(c, keyRoot)}</span>
                  </button>
                  <IconButton
                    label={t('common.remove')}
                    onClick={() => setProg((p) => p.filter((_, j) => j !== i))}
                  >
                    <X />
                  </IconButton>
                </li>
              ))}
            </ol>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button
                size="sm"
                onClick={() =>
                  playNotes(
                    prog.flatMap((c) => voicingNotes(findVoicings(c, tuning)[0] ?? [], tuning).slice(-4)),
                    { gap: 0.16, dur: 0.9 },
                  )
                }
              >
                <Volume2 className="size-4" />
                {t('chords.play')}
              </Button>
              <Button size="sm" variant="primary" onClick={() => void sendToStudio()}>
                <Send className="size-4 rtl:-scale-x-100" />
                {t('chords.toStudio')}
              </Button>
            </div>
          </>
        ) : (
          <p className="text-sm text-muted">{t('chords.emptyProgression')}</p>
        )}
      </Section>

      <Section title={t('chords.identify')} aside={t('chords.identifyHint')}>
        <Fretboard
          tuning={tuning}
          frets={12}
          marks={picked.map((p) => ({ ...p, tone: 'note' }))}
          label={t('chords.identify')}
          onPick={(s, f) => {
            setShape((x) => tuning.map((_, i) => (i === s ? (x[i] === f ? null : f) : (x[i] ?? null))))
            playNotes([tuning[s]! + f])
          }}
        />
        <p className="mt-3 flex flex-wrap items-center gap-3 text-sm" aria-live="polite">
          {picked.length < 2 ? (
            t('chords.pickNotes')
          ) : found.length ? (
            <strong className="ltr text-lg">{found.map((c) => chordName(c)).join(' / ')}</strong>
          ) : (
            t('chords.unknown')
          )}
          {picked.length > 0 && (
            <Button size="sm" variant="ghost" onClick={() => setShape([])}>
              {t('common.clear')}
            </Button>
          )}
        </p>
      </Section>
    </Page>
  )
}
