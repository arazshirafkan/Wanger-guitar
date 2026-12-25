import type { ChordDef } from './theory'
import {
  chordById,
  CHORDS,
  chordName,
  diatonicChords,
  INTERVAL_IDS,
  mod12,
  pcName,
  prefersFlats,
  SCALES,
} from './theory'

export type QuizKind = 'theory' | 'fretboard' | 'ear'
export interface Question {
  kind:
    'interval' | 'chordTones' | 'degree' | 'scaleNote' | 'fretNote' | 'findNote' | 'earInterval' | 'earChord'
  /** Values substituted into the translated prompt `quiz.q.<kind>`. */
  vars: Record<string, string | number>
  options: string[]
  answer: number
  /** Notes to sound; `together` for chords. */
  play?: { midis: number[]; together: boolean }
  /** Dot shown on the mini fretboard. */
  position?: { string: number; fret: number }
}

const pick = <T>(a: readonly T[], r: () => number): T => a[Math.floor(r() * a.length)]!
function withOptions(
  right: string,
  wrong: string[],
  r: () => number,
  n = 4,
): { options: string[]; answer: number } {
  const w = [...new Set(wrong)].filter((x) => x !== right)
  for (let i = w.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1))
    ;[w[i], w[j]] = [w[j]!, w[i]!]
  }
  const o = w.slice(0, n - 1)
  const answer = Math.floor(r() * (o.length + 1))
  o.splice(answer, 0, right)
  return { options: o, answer }
}

const spell = (root: number, c: ChordDef) =>
  c.steps.map((s) => pcName(root + s, prefersFlats(root, c.steps.includes(3)))).join(' ')

export function makeQuestion(
  kind: QuizKind,
  level: number,
  tuning: number[],
  r: () => number = Math.random,
): Question {
  const root = Math.floor(r() * 12)
  if (kind === 'fretboard') {
    const string = Math.floor(r() * tuning.length)
    const fret = Math.floor(r() * (level > 1 ? 13 : 6))
    const m = tuning[string]! + fret
    const right = pcName(m)
    return {
      kind: 'fretNote',
      vars: { string: tuning.length - string, fret },
      position: { string, fret },
      ...withOptions(
        right,
        [1, 2, 3, 5, 7, 10, 11].map((d) => pcName(m + d)),
        r,
      ),
    }
  }
  if (kind === 'ear') {
    const base = 52 + Math.floor(r() * 12)
    if (level > 1 && r() < 0.45) {
      const types = level > 2 ? ['maj', 'min', '7', 'maj7', 'dim', 'sus4'] : ['maj', 'min', 'dim']
      const c = chordById(pick(types, r))
      return {
        kind: 'earChord',
        vars: {},
        play: { midis: c.steps.map((s) => base + s), together: true },
        ...withOptions(
          `chord:${c.id}`,
          types.map((t) => `chord:${t}`),
          r,
        ),
      }
    }
    const set = level > 1 ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] : [2, 3, 4, 5, 7, 12]
    const i = pick(set, r)
    return {
      kind: 'earInterval',
      vars: {},
      play: { midis: [base, base + i], together: false },
      ...withOptions(
        `int:${INTERVAL_IDS[i]!}`,
        set.map((s) => `int:${INTERVAL_IDS[s]!}`),
        r,
      ),
    }
  }
  const k = pick(['interval', 'chordTones', 'degree', 'scaleNote'] as const, r)
  if (k === 'interval') {
    const i = 1 + Math.floor(r() * 11)
    return {
      kind: k,
      vars: { a: pcName(root), b: pcName(root + i) },
      ...withOptions(
        `int:${INTERVAL_IDS[i]!}`,
        INTERVAL_IDS.slice(1, 12).map((x) => `int:${x}`),
        r,
      ),
    }
  }
  if (k === 'chordTones') {
    const c = pick(CHORDS.slice(0, level > 1 ? 11 : 3), r)
    const wrong = CHORDS.filter((d) => d.id !== c.id && d.steps.length === c.steps.length).map((d) =>
      spell(root, d),
    )
    return {
      kind: k,
      vars: { chord: chordName({ root, type: c.id }) },
      ...withOptions(spell(root, c), wrong, r),
    }
  }
  if (k === 'degree') {
    const d = diatonicChords(root, 'major')
    const f = prefersFlats(root)
    const i = 1 + Math.floor(r() * 6)
    return {
      kind: k,
      vars: { roman: d[i]!.roman, key: pcName(root, f) },
      ...withOptions(
        chordName(d[i]!, f),
        d.map((x) => chordName(x, f)),
        r,
      ),
    }
  }
  const s = pick(SCALES.slice(0, level > 1 ? 7 : 2), r)
  const pcs = s.steps.map((x) => mod12(root + x))
  const out = [...Array(12).keys()].filter((p) => !pcs.includes(p))
  return {
    kind: k,
    vars: { key: pcName(root), scale: s.id },
    ...withOptions(
      pcName(pick(out, r)),
      pcs.map((p) => pcName(p)),
      r,
    ),
  }
}
