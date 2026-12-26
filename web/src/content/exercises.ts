import type { ExpectedNote } from '@/dsp/performance'
import type { SkillId } from '@/lib/db'
import { findVoicings, parseChord, TUNINGS } from '@/lib/theory'

export type Level = 1 | 2 | 3 | 4
export type Instrument = 'acoustic' | 'electric' | 'classical' | 'bass'

export interface Exercise {
  id: string
  en: string
  fa: string
  level: Level
  skills: SkillId[]
  instruments: Instrument[]
  /**
   * Compact tab. Tokens are separated by spaces, one per `unit` beats: `string.fret` (1 = highest string),
   * joined with + when played together; `@G` is a chord; `-` rest; `=` holds the previous note.
   * A trailing letter names the technique: h p b s v m (hammer, pull, bend, slide, vibrato, mute).
   */
  tab: string
  unit: number
  repeat: number
  bpm: number
  /** Tempo at which the exercise counts as mastered. */
  target: number
}

export interface TabNote {
  beat: number
  beats: number
  notes: { string: number; fret: number }[]
  technique?: string
  chord?: string
}

const ex = (
  id: string,
  en: string,
  fa: string,
  level: Level,
  skills: SkillId[],
  unit: number,
  bpm: number,
  target: number,
  repeat: number,
  tab: string,
  instruments: Instrument[] = ['acoustic', 'electric', 'classical'],
): Exercise => ({ id, en, fa, level, skills, instruments, tab, unit, repeat, bpm, target })

export const EXERCISES: Exercise[] = [
  ex(
    'open-strings',
    'Open string pulse',
    'ضرب سیم‌های باز',
    1,
    ['rhythm', 'timing'],
    1,
    60,
    90,
    2,
    '6.0 6.0 5.0 5.0 4.0 4.0 3.0 3.0 2.0 2.0 1.0 1.0 2.0 2.0 3.0 3.0',
  ),
  ex(
    'quarter-pulse',
    'Steady quarters on one note',
    'سیاه‌های یکنواخت روی یک نت',
    1,
    ['timing', 'consistency'],
    1,
    70,
    120,
    4,
    '5.3 5.3 5.3 5.3',
  ),
  ex(
    'eighth-rests',
    'Eighths with rests',
    'چنگ با سکوت',
    2,
    ['rhythm', 'timing'],
    0.5,
    70,
    110,
    4,
    '5.3 5.3 - 5.3 5.3 - 5.3 5.3',
  ),
  ex(
    'syncopation',
    'Off-beat accents',
    'تأکید روی ضدضرب',
    3,
    ['rhythm'],
    0.5,
    72,
    116,
    4,
    '5.3 - - 5.3 - 5.3 5.3 -',
  ),
  ex(
    'chromatic-1234',
    'Chromatic 1-2-3-4',
    'کروماتیک ۱-۲-۳-۴',
    1,
    ['technique', 'speed'],
    0.5,
    60,
    140,
    1,
    '6.1 6.2 6.3 6.4 5.1 5.2 5.3 5.4 4.1 4.2 4.3 4.4 3.1 3.2 3.3 3.4 2.1 2.2 2.3 2.4 1.1 1.2 1.3 1.4 1.4 1.3 1.2 1.1 2.4 2.3 2.2 2.1',
  ),
  ex(
    'c-major-open',
    'C major in open position',
    'گام دو ماژور در پوزیشن باز',
    1,
    ['fretboard', 'pitch'],
    0.5,
    60,
    120,
    1,
    '5.3 4.0 4.2 4.3 3.0 3.2 2.0 2.1 2.1 2.0 3.2 3.0 4.3 4.2 4.0 5.3',
  ),
  ex(
    'am-pentatonic',
    'A minor pentatonic, first box',
    'پنتاتونیک لا مینور، باکس اول',
    2,
    ['fretboard', 'speed'],
    0.5,
    66,
    140,
    1,
    '6.5 6.8 5.5 5.7 4.5 4.7 3.5 3.7 2.5 2.8 1.5 1.8 1.8 1.5 2.8 2.5 3.7 3.5 4.7 4.5 5.7 5.5 6.8 6.5',
  ),
  ex(
    'a-dorian',
    'A Dorian across the strings',
    'لا دورین روی همهٔ سیم‌ها',
    3,
    ['fretboard', 'speed'],
    0.5,
    66,
    132,
    1,
    '6.5 6.7 6.8 5.5 5.7 5.9 4.5 4.7 4.9 3.5 3.7 3.9 2.7 2.8 2.10 1.7 1.8 1.10 1.8 1.7 2.10 2.8 2.7 3.9',
  ),
  ex(
    'alternate-16',
    'Alternate picking bursts',
    'پیکینگ متناوب انفجاری',
    3,
    ['technique', 'speed'],
    0.25,
    66,
    130,
    4,
    '3.5 3.7 3.5 3.7 3.5 3.7 3.5 3.7 3.5 = = = 3.7 = = =',
    ['electric', 'acoustic'],
  ),
  ex(
    'string-skip',
    'String skipping in A minor',
    'پرش سیم در لا مینور',
    3,
    ['technique'],
    0.5,
    60,
    120,
    2,
    '6.5 4.7 5.7 3.5 4.5 2.5 3.7 1.5 1.8 3.5 2.8 4.7 3.7 5.5 4.5 6.8',
  ),
  ex(
    'hammer-ons',
    'Hammer-ons on every string',
    'همر آن روی همهٔ سیم‌ها',
    2,
    ['technique'],
    0.5,
    60,
    110,
    1,
    '6.5 6.8h 5.5 5.7h 4.5 4.7h 3.5 3.7h 2.5 2.8h 1.5 1.8h 1.5 1.8h 2.5 2.8h',
  ),
  ex(
    'pull-offs',
    'Pull-offs descending',
    'پول آف پایین‌رونده',
    2,
    ['technique'],
    0.5,
    60,
    110,
    1,
    '1.8 1.5p 2.8 2.5p 3.7 3.5p 4.7 4.5p 5.7 5.5p 6.8 6.5p 5.7 5.5p 4.7 4.5p',
  ),
  ex(
    'legato-run',
    'Three-note legato run',
    'لگاتوی سه‌نتی',
    4,
    ['technique', 'speed'],
    1 / 3,
    60,
    112,
    1,
    '6.5 6.7h 6.8h 5.5 5.7h 5.8h 4.5 4.7h 4.9h 3.5 3.7h 3.9h 2.6 2.8h 2.10h 1.7 1.8h 1.10h',
    ['electric'],
  ),
  ex(
    'slides',
    'Position slides',
    'اسلاید بین پوزیشن‌ها',
    2,
    ['technique', 'expression'],
    1,
    66,
    104,
    2,
    '3.5 3.7s 3.9s 3.7s 2.5 2.8s 2.10s 2.8s',
  ),
  ex(
    'bends',
    'Whole-step bends to pitch',
    'بند یک‌پرده‌ای دقیق',
    3,
    ['expression', 'pitch'],
    2,
    60,
    84,
    2,
    '3.9 3.7b 2.10 2.8b',
    ['electric', 'acoustic'],
  ),
  ex(
    'vibrato',
    'Slow vibrato on held notes',
    'ویبراتوی آرام روی نت کشیده',
    3,
    ['expression', 'pitch'],
    4,
    60,
    80,
    1,
    '3.7v 2.8v 2.5v 3.5v',
    ['electric', 'acoustic', 'classical'],
  ),
  ex(
    'palm-mute',
    'Palm-muted eighths',
    'چنگ‌های پالم میوت',
    2,
    ['technique', 'consistency'],
    0.5,
    80,
    160,
    2,
    '6.0m 6.0m 6.0m 6.0m 6.3+5.5 = 6.0m 6.0m 6.0m 6.0m 6.5+5.7 = 6.3+5.5 = 6.0m 6.0m',
    ['electric'],
  ),
  ex(
    'power-riff',
    'Power-chord riff',
    'ریف پاورکورد',
    2,
    ['chords', 'rhythm'],
    0.5,
    84,
    140,
    2,
    '5.7+4.9 5.7+4.9 - 6.8+5.10 = 6.5+5.7 6.5+5.7 -',
    ['electric'],
  ),
  ex(
    'gallop',
    'Metal gallop',
    'گالوپ متال',
    4,
    ['rhythm', 'speed'],
    0.25,
    80,
    150,
    4,
    '6.0m = 6.0m 6.0m 6.0m = 6.0m 6.0m 6.3+5.5 = = = 6.5+5.7 = = =',
    ['electric'],
  ),
  ex('em-am', 'Em to Am changes', 'تعویض Em و Am', 1, ['chords'], 2, 60, 110, 2, '@Em @Em @Am @Am', [
    'acoustic',
    'electric',
    'classical',
  ]),
  ex(
    'g-c-d',
    'G–C–D changes',
    'تعویض G–C–D',
    1,
    ['chords', 'rhythm'],
    1,
    60,
    116,
    2,
    '@G @G @C @C @D @D @G @G',
  ),
  ex(
    'pop-loop',
    'G–D–Em–C, four strums each',
    'G–D–Em–C با چهار استرام',
    2,
    ['chords', 'rhythm'],
    1,
    66,
    120,
    1,
    '@G @G @G @G @D @D @D @D @Em @Em @Em @Em @C @C @C @C',
  ),
  ex(
    'f-barre',
    'F barre in and out',
    'باره F رفت و برگشت',
    2,
    ['chords', 'technique'],
    2,
    56,
    100,
    2,
    '@C @F @C @F',
  ),
  ex(
    'barre-move',
    'Moving E-shape barres',
    'جابه‌جایی باره با فرم E',
    3,
    ['chords', 'fretboard'],
    1,
    60,
    112,
    2,
    '6.3+5.5+4.5+3.4+2.3+1.3 = 6.5+5.7+4.7+3.6+2.5+1.5 = 6.8+5.10+4.10+3.9+2.8+1.8 = 6.5+5.7+4.7+3.6+2.5+1.5 =',
  ),
  ex(
    'pima',
    'p-i-m-a arpeggio on Am',
    'آرپژ p-i-m-a روی Am',
    2,
    ['technique', 'consistency'],
    0.5,
    60,
    116,
    2,
    '5.0 3.2 2.1 1.0 2.1 3.2 5.0 3.2 6.0 3.1 2.0 1.0 2.0 3.1 6.0 3.1',
    ['classical', 'acoustic'],
  ),
  ex(
    'travis',
    'Alternating-bass fingerpicking on C',
    'فینگراستایل با باس متناوب روی C',
    3,
    ['technique', 'rhythm'],
    0.5,
    60,
    110,
    2,
    '5.3+1.0 2.1 4.2 3.0 5.3 2.1 4.2 1.0',
    ['acoustic', 'classical'],
  ),
  ex(
    'classical-study',
    'Classical study in E minor',
    'اتود کلاسیک در می مینور',
    3,
    ['technique', 'expression'],
    1 / 3,
    60,
    100,
    1,
    '6.0+1.0 2.0 3.0 1.3 2.0 3.0 1.2 2.0 3.0 1.0 2.0 3.0 5.0+1.0 2.1 3.2 1.3 2.1 3.2 5.2+1.2 2.0 3.2 1.2 2.0 3.2',
    ['classical'],
  ),
  ex(
    'arpeggio-major',
    'C major arpeggio shape',
    'فرم آرپژ دو ماژور',
    2,
    ['fretboard'],
    0.5,
    60,
    120,
    2,
    '5.3 4.2 3.0 2.1 1.0 1.3 1.0 2.1 3.0 4.2 5.3 4.2 3.0 2.1 1.0 =',
  ),
  ex(
    'sweep-3',
    'Three-string sweep',
    'سوییپ سه‌سیمی',
    4,
    ['technique', 'speed'],
    1 / 3,
    56,
    108,
    4,
    '3.5 2.5 1.5 1.8 1.5 2.5',
    ['electric'],
  ),
  ex(
    'sweep-5',
    'Five-string A minor sweep',
    'سوییپ پنج‌سیمی لا مینور',
    4,
    ['technique', 'speed'],
    0.25,
    50,
    100,
    2,
    '5.12 4.10 3.9 2.10 1.8 1.12 1.8 2.10 3.9 4.10 5.12 = 5.12 = = =',
    ['electric'],
  ),
  ex(
    'funk-16',
    'Sixteenth-note funk stabs',
    'ضربه‌های فانک دولاچنگ',
    4,
    ['rhythm', 'chords'],
    0.25,
    76,
    112,
    4,
    '4.7+3.7+2.8 - - 4.7+3.7+2.8 - - 4.7+3.7+2.8 - - 4.7+3.7+2.8 - - 4.7+3.7+2.8 - - -',
    ['electric'],
  ),
  ex(
    'bass-root-fifth',
    'Root–fifth bass line',
    'خط بیس پایه و پنجم',
    1,
    ['rhythm', 'consistency'],
    1,
    70,
    120,
    2,
    '3.3 3.3 2.5 2.5 4.3 4.3 3.5 3.5',
    ['bass'],
  ),
]

export const exerciseById = (id: string | null | undefined): Exercise | undefined =>
  EXERCISES.find((e) => e.id === id)

const STD = TUNINGS[0]!.notes
const BASS = TUNINGS.find((t) => t.id === 'bass4')!.notes
export const tuningFor = (e: Exercise): number[] => (e.instruments[0] === 'bass' ? BASS : STD)

export function parseTab(e: Exercise): TabNote[] {
  const strings = tuningFor(e).length
  const out: TabNote[] = []
  let beat = 0
  for (let r = 0; r < e.repeat; r++)
    for (const tok of e.tab.split(/\s+/)) {
      if (tok === '=') {
        const last = out[out.length - 1]
        if (last) last.beats += e.unit
      } else if (tok.startsWith('@')) {
        const v = findVoicings(parseChord(tok.slice(1))!, STD)[0]!
        out.push({
          beat,
          beats: e.unit,
          chord: tok.slice(1),
          notes: v.flatMap((f, i) => (f >= 0 ? [{ string: i, fret: f }] : [])),
        })
      } else if (tok !== '-') {
        const tech = /[a-z]$/.exec(tok)?.[0]
        const notes = tok
          .replace(/[a-z]$/, '')
          .split('+')
          .map((n) => {
            const [s, f] = n.split('.')
            return { string: strings - Number(s), fret: Number(f) }
          })
        out.push({ beat, beats: e.unit, notes, ...(tech ? { technique: tech } : {}) })
      }
      beat += e.unit
    }
  return out
}

export const exerciseBeats = (e: Exercise): number => e.tab.split(/\s+/).length * e.unit * e.repeat

/** Bent notes are expected at their destination pitch, a whole step up. */
export function expectedNotes(e: Exercise, bpm: number): ExpectedNote[] {
  const tuning = tuningFor(e)
  const beat = 60 / bpm
  return parseTab(e).map((n) => ({
    time: n.beat * beat,
    duration: n.beats * beat,
    midis: n.notes.map((p) => tuning[p.string]! + p.fret + (n.technique === 'b' ? 2 : 0)),
  }))
}
