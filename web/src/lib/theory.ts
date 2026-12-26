/** Music theory primitives shared by lessons, fretboard, analysis and the assistant. */
export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const
export const FLAT_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'] as const
export const mod12 = (n: number): number => ((n % 12) + 12) % 12

export const pcName = (pc: number, flats = false): string => (flats ? FLAT_NAMES : NOTE_NAMES)[mod12(pc)]!
export const noteName = (midi: number, flats = false): string =>
  `${pcName(midi, flats)}${Math.floor(midi / 12) - 1}`

export function parseNote(s: string): number | null {
  const m = /^([A-Ga-g])([#b♯♭]?)(-?\d+)?$/.exec(s.trim())
  if (!m) return null
  const base = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 }[m[1]!.toLowerCase()]!
  const acc = m[2] === '#' || m[2] === '♯' ? 1 : m[2] ? -1 : 0
  return m[3] === undefined ? mod12(base + acc) : base + acc + 12 * (Number(m[3]) + 1)
}

/** Keys conventionally spelled with flats. */
export const prefersFlats = (root: number, minor = false): boolean =>
  (minor ? [0, 2, 3, 5, 7, 10] : [1, 3, 5, 8, 10]).includes(mod12(root))

/** Spelling for a scale on the neck. The blues scale names its passing tone b5, so it reads flat in the common guitar keys. */
export const scaleFlats = (root: number, steps: readonly number[]): boolean =>
  prefersFlats(root, steps.includes(3)) ||
  (steps.includes(3) &&
    steps.includes(5) &&
    steps.includes(6) &&
    steps.includes(7) &&
    ![4, 11].includes(mod12(root)))

export const INTERVALS = ['1', 'b2', '2', 'b3', '3', '4', 'b5', '5', 'b6', '6', 'b7', '7'] as const
export const INTERVAL_IDS = [
  'P1',
  'm2',
  'M2',
  'm3',
  'M3',
  'P4',
  'TT',
  'P5',
  'm6',
  'M6',
  'm7',
  'M7',
  'P8',
] as const

export interface ScaleDef {
  id: string
  en: string
  fa: string
  steps: number[]
  group: 'major' | 'minor' | 'mode' | 'pentatonic' | 'other'
}
export const SCALES: ScaleDef[] = [
  { id: 'major', en: 'Major (Ionian)', fa: 'ماژور (یونین)', steps: [0, 2, 4, 5, 7, 9, 11], group: 'major' },
  {
    id: 'minor',
    en: 'Natural minor (Aeolian)',
    fa: 'مینور طبیعی (ائولین)',
    steps: [0, 2, 3, 5, 7, 8, 10],
    group: 'minor',
  },
  {
    id: 'harmonicMinor',
    en: 'Harmonic minor',
    fa: 'مینور هارمونیک',
    steps: [0, 2, 3, 5, 7, 8, 11],
    group: 'minor',
  },
  {
    id: 'melodicMinor',
    en: 'Melodic minor',
    fa: 'مینور ملودیک',
    steps: [0, 2, 3, 5, 7, 9, 11],
    group: 'minor',
  },
  {
    id: 'minorPentatonic',
    en: 'Minor pentatonic',
    fa: 'پنتاتونیک مینور',
    steps: [0, 3, 5, 7, 10],
    group: 'pentatonic',
  },
  {
    id: 'majorPentatonic',
    en: 'Major pentatonic',
    fa: 'پنتاتونیک ماژور',
    steps: [0, 2, 4, 7, 9],
    group: 'pentatonic',
  },
  { id: 'blues', en: 'Blues', fa: 'بلوز', steps: [0, 3, 5, 6, 7, 10], group: 'pentatonic' },
  { id: 'dorian', en: 'Dorian', fa: 'دورین', steps: [0, 2, 3, 5, 7, 9, 10], group: 'mode' },
  { id: 'phrygian', en: 'Phrygian', fa: 'فریژین', steps: [0, 1, 3, 5, 7, 8, 10], group: 'mode' },
  { id: 'lydian', en: 'Lydian', fa: 'لیدین', steps: [0, 2, 4, 6, 7, 9, 11], group: 'mode' },
  { id: 'mixolydian', en: 'Mixolydian', fa: 'میکسولیدین', steps: [0, 2, 4, 5, 7, 9, 10], group: 'mode' },
  { id: 'locrian', en: 'Locrian', fa: 'لوکرین', steps: [0, 1, 3, 5, 6, 8, 10], group: 'mode' },
  {
    id: 'phrygianDominant',
    en: 'Phrygian dominant',
    fa: 'فریژین دومینانت',
    steps: [0, 1, 4, 5, 7, 8, 10],
    group: 'other',
  },
  { id: 'wholeTone', en: 'Whole tone', fa: 'تمام‌پرده', steps: [0, 2, 4, 6, 8, 10], group: 'other' },
  {
    id: 'chromatic',
    en: 'Chromatic',
    fa: 'کروماتیک',
    steps: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
    group: 'other',
  },
]
export const scaleById = (id: string): ScaleDef => SCALES.find((s) => s.id === id) ?? SCALES[0]!

export interface ChordDef {
  id: string
  symbol: string
  en: string
  fa: string
  steps: number[]
}
export const CHORDS: ChordDef[] = [
  { id: 'maj', symbol: '', en: 'Major', fa: 'ماژور', steps: [0, 4, 7] },
  { id: 'min', symbol: 'm', en: 'Minor', fa: 'مینور', steps: [0, 3, 7] },
  { id: '7', symbol: '7', en: 'Dominant 7th', fa: 'هفتم دومینانت', steps: [0, 4, 7, 10] },
  { id: 'maj7', symbol: 'maj7', en: 'Major 7th', fa: 'ماژور هفتم', steps: [0, 4, 7, 11] },
  { id: 'min7', symbol: 'm7', en: 'Minor 7th', fa: 'مینور هفتم', steps: [0, 3, 7, 10] },
  { id: '5', symbol: '5', en: 'Power chord', fa: 'پاورکورد', steps: [0, 7] },
  { id: 'sus2', symbol: 'sus2', en: 'Suspended 2nd', fa: 'ساس ۲', steps: [0, 2, 7] },
  { id: 'sus4', symbol: 'sus4', en: 'Suspended 4th', fa: 'ساس ۴', steps: [0, 5, 7] },
  { id: 'dim', symbol: 'dim', en: 'Diminished', fa: 'کاسته', steps: [0, 3, 6] },
  { id: 'aug', symbol: 'aug', en: 'Augmented', fa: 'افزوده', steps: [0, 4, 8] },
  { id: 'm7b5', symbol: 'm7b5', en: 'Half-diminished', fa: 'نیم‌کاسته', steps: [0, 3, 6, 10] },
  { id: 'dim7', symbol: 'dim7', en: 'Diminished 7th', fa: 'کاستهٔ هفتم', steps: [0, 3, 6, 9] },
  { id: '6', symbol: '6', en: 'Major 6th', fa: 'ماژور ششم', steps: [0, 4, 7, 9] },
  { id: 'm6', symbol: 'm6', en: 'Minor 6th', fa: 'مینور ششم', steps: [0, 3, 7, 9] },
  { id: 'add9', symbol: 'add9', en: 'Added 9th', fa: 'اد ۹', steps: [0, 2, 4, 7] },
  { id: '9', symbol: '9', en: 'Dominant 9th', fa: 'نهم دومینانت', steps: [0, 2, 4, 7, 10] },
]
export const chordById = (id: string): ChordDef => CHORDS.find((c) => c.id === id) ?? CHORDS[0]!

export interface Chord {
  root: number
  type: string
}
export const chordName = (c: Chord, flats = false): string => pcName(c.root, flats) + chordById(c.type).symbol
export const chordPcs = (c: Chord): number[] => chordById(c.type).steps.map((s) => mod12(c.root + s))

export function parseChord(s: string): Chord | null {
  const m = /^([A-G][#b♯♭]?)(.*)$/.exec(s.trim())
  if (!m) return null
  const root = parseNote(m[1]!)
  if (root === null) return null
  const raw = m[2]!.replace(/\/.*$/, '')
  const alias: Record<string, string> = {
    min: 'm',
    '-': 'm',
    M7: 'maj7',
    '°': 'dim',
    '+': 'aug',
    min7: 'm7',
    '-7': 'm7',
    maj: '',
    M: '',
    ø: 'm7b5',
  }
  const sym = alias[raw] ?? raw
  const def = CHORDS.find((c) => c.symbol === sym)
  return def ? { root, type: def.id } : null
}

const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII']

export interface Diatonic extends Chord {
  roman: string
}
/** Triads or sevenths built on every degree of a seven-note scale. */
export function diatonicChords(root: number, scaleId: string, sevenths = false): Diatonic[] {
  const steps = scaleById(scaleId).steps
  if (steps.length !== 7) return []
  return steps.map((s, i) => {
    const at = (k: number) => mod12(steps[(i + k) % 7]! - s)
    const want = [0, at(2), at(4), ...(sevenths ? [at(6)] : [])]
    const def =
      CHORDS.find((c) => c.steps.length === want.length && want.every((w) => c.steps.includes(w))) ??
      CHORDS.find((c) => c.steps.length === 3 && want.slice(0, 3).every((w) => c.steps.includes(w))) ??
      CHORDS[0]!
    const minorish = want[1] === 3
    const num = minorish ? ROMAN[i]!.toLowerCase() : ROMAN[i]!
    const suffix = def.id.startsWith('dim') ? '°' : def.id === 'm7b5' ? 'ø' : def.id === 'aug' ? '+' : ''
    return { root: mod12(root + s), type: def.id, roman: num + suffix }
  })
}

/** Roman-numeral function of a chord relative to a key, chromatic degrees marked with a flat. */
export function romanNumeral(c: Chord, keyRoot: number): string {
  const i = mod12(c.root - keyRoot)
  const deg = ['I', 'bII', 'II', 'bIII', 'III', 'IV', '#IV', 'V', 'bVI', 'VI', 'bVII', 'VII'][i]!
  const def = chordById(c.type)
  const minorish = def.steps.includes(3)
  const text = minorish ? deg.replace(/[IV]+/, (r) => r.toLowerCase()) : deg
  const ext = { dim: '°', dim7: '°7', m7b5: 'ø7', aug: '+', min: '', maj: '' }[c.type]
  return text + (ext ?? def.symbol.replace(/^m(?!aj)/, ''))
}

export interface Tuning {
  id: string
  en: string
  fa: string
  /** Low to high, MIDI numbers. */
  notes: number[]
}
export const TUNINGS: Tuning[] = [
  { id: 'standard', en: 'Standard E', fa: 'استاندارد E', notes: [40, 45, 50, 55, 59, 64] },
  { id: 'dropD', en: 'Drop D', fa: 'دراپ D', notes: [38, 45, 50, 55, 59, 64] },
  { id: 'halfDown', en: 'Half-step down', fa: 'نیم‌پرده پایین‌تر', notes: [39, 44, 49, 54, 58, 63] },
  {
    id: 'dStandard',
    en: 'D standard (whole-step down)',
    fa: 'استاندارد D (یک پرده پایین‌تر)',
    notes: [38, 43, 48, 53, 57, 62],
  },
  { id: 'dropC', en: 'Drop C', fa: 'دراپ C', notes: [36, 43, 48, 53, 57, 62] },
  { id: 'openG', en: 'Open G', fa: 'اوپن G', notes: [38, 43, 50, 55, 59, 62] },
  { id: 'openD', en: 'Open D', fa: 'اوپن D', notes: [38, 45, 50, 54, 57, 62] },
  { id: 'dadgad', en: 'DADGAD', fa: 'DADGAD', notes: [38, 45, 50, 55, 57, 62] },
  { id: 'seven', en: '7-string standard', fa: 'استاندارد ۷ سیم', notes: [35, 40, 45, 50, 55, 59, 64] },
  { id: 'eight', en: '8-string standard', fa: 'استاندارد ۸ سیم', notes: [30, 35, 40, 45, 50, 55, 59, 64] },
  { id: 'bass4', en: 'Bass, 4-string', fa: 'بیس ۴ سیم', notes: [28, 33, 38, 43] },
  { id: 'bass5', en: 'Bass, 5-string', fa: 'بیس ۵ سیم', notes: [23, 28, 33, 38, 43] },
]

/** Fret per string (low to high); -1 is muted. */
export type Voicing = number[]

const OPEN: Record<string, Voicing> = {
  C: [-1, 3, 2, 0, 1, 0],
  D: [-1, -1, 0, 2, 3, 2],
  E: [0, 2, 2, 1, 0, 0],
  G: [3, 2, 0, 0, 0, 3],
  A: [-1, 0, 2, 2, 2, 0],
  Am: [-1, 0, 2, 2, 1, 0],
  Em: [0, 2, 2, 0, 0, 0],
  Dm: [-1, -1, 0, 2, 3, 1],
  F: [1, 3, 3, 2, 1, 1],
  Bm: [-1, 2, 4, 4, 3, 2],
  C7: [-1, 3, 2, 3, 1, 0],
  D7: [-1, -1, 0, 2, 1, 2],
  E7: [0, 2, 0, 1, 0, 0],
  G7: [3, 2, 0, 0, 0, 1],
  A7: [-1, 0, 2, 0, 2, 0],
  B7: [-1, 2, 1, 2, 0, 2],
  Cmaj7: [-1, 3, 2, 0, 0, 0],
  Dmaj7: [-1, -1, 0, 2, 2, 2],
  Fmaj7: [-1, -1, 3, 2, 1, 0],
  Gmaj7: [3, 2, 0, 0, 0, 2],
  Amaj7: [-1, 0, 2, 1, 2, 0],
  Am7: [-1, 0, 2, 0, 1, 0],
  Em7: [0, 2, 0, 0, 0, 0],
  Dm7: [-1, -1, 0, 2, 1, 1],
  Dsus2: [-1, -1, 0, 2, 3, 0],
  Asus2: [-1, 0, 2, 2, 0, 0],
  Dsus4: [-1, -1, 0, 2, 3, 3],
  Asus4: [-1, 0, 2, 2, 3, 0],
  Esus4: [0, 2, 2, 2, 0, 0],
  Cadd9: [-1, 3, 2, 0, 3, 0],
}

/**
 * Generate playable voicings: root in the bass, every required tone present (the fifth may be dropped
 * from four-note chords), at most four fingers with a barre counted once, span of four frets.
 */
export function findVoicings(chord: Chord, tuning: number[], maxFret = 14): Voicing[] {
  const def = chordById(chord.type)
  const pcs = def.steps.map((s) => mod12(chord.root + s))
  const required = def.steps
    .filter((s) => !(def.steps.length > 3 && s === 7))
    .map((s) => mod12(chord.root + s))
  const n = tuning.length
  const found = new Map<string, { v: Voicing; score: number }>()
  for (let pos = 0; pos <= maxFret - 3; pos++) {
    const options = tuning.map((open) => {
      const o = [-1]
      for (let f = pos; f < pos + 4; f++) if (pcs.includes(mod12(open + f))) o.push(f)
      if (pos > 0 && pos < 5 && pcs.includes(mod12(open))) o.push(0)
      return o
    })
    const walk = (s: number, v: Voicing) => {
      if (s === n) {
        const played = v.map((f, i) => [f, i] as const).filter(([f]) => f >= 0)
        if (
          played.length < Math.min(3, def.steps.length) ||
          (def.id !== '5' && played.length < Math.min(4, n))
        )
          return
        const first = played[0]![1]
        const last = played[played.length - 1]![1]
        if (last - first + 1 !== played.length) return // no interior mutes
        if (def.id !== '5' && last !== n - 1 && last !== n - 2) return
        if (def.id === '5' && played.length > 3) return
        if (mod12(Math.min(...played.map(([f, i]) => tuning[i]! + f))) !== chord.root) return
        const have = new Set(played.map(([f, i]) => mod12(tuning[i]! + f)))
        if (!required.every((p) => have.has(p))) return
        const fretted = played.filter(([f]) => f > 0).map(([f]) => f)
        const low = Math.min(...fretted, 99)
        const atLow = fretted.filter((f) => f === low).length
        const opens = played.some(([f]) => f === 0)
        const barre = !opens && atLow >= 2
        const fingers = fretted.length - (barre ? atLow - 1 : 0)
        if (fingers > 4) return
        const key = v.join(',')
        const score =
          low * 0.6 + fingers * 0.8 - played.length * 1.2 + (Math.max(...fretted, 0) - (low === 99 ? 0 : low))
        if (!found.has(key)) found.set(key, { v: v.slice(), score })
        return
      }
      for (const f of options[s]!) {
        v.push(f)
        walk(s + 1, v)
        v.pop()
      }
    }
    walk(0, [])
  }
  const list = [...found.values()].sort((a, b) => a.score - b.score)
  // keep the best few shapes in each fretboard region
  const picked: Voicing[] = []
  const std = tuning.join() === TUNINGS[0]!.notes.join()
  const open = std ? (OPEN[chordName(chord)] ?? OPEN[chordName(chord, true)]) : undefined
  if (open) picked.push(open)
  const regions = new Map<number, number>()
  for (const { v } of list) {
    const low = Math.min(...v.filter((f) => f > 0), 99)
    const region = low === 99 ? 0 : low
    const c = regions.get(region) ?? 0
    if (c >= 1 || picked.some((p) => p.join() === v.join())) continue
    regions.set(region, c + 1)
    picked.push(v)
    if (picked.length >= 8) break
  }
  return picked.sort((a, b) => (a === open ? -1 : b === open ? 1 : Math.max(...a) - Math.max(...b)))
}

export const voicingNotes = (v: Voicing, tuning: number[]): number[] =>
  v.flatMap((f, i) => (f >= 0 ? [tuning[i]! + f] : []))

/** Name possible chords for a set of pitch classes; first entry has the bass as root when possible. */
export function identifyChord(midis: number[]): Chord[] {
  if (!midis.length) return []
  const pcs = [...new Set(midis.map(mod12))]
  const bass = mod12(Math.min(...midis))
  const out: Chord[] = []
  for (const root of [bass, ...pcs.filter((p) => p !== bass)])
    for (const c of CHORDS)
      if (c.steps.length === pcs.length && c.steps.every((s) => pcs.includes(mod12(root + s))))
        out.push({ root, type: c.id })
  return out
}

export interface Position {
  string: number
  fret: number
}
/** Scale tones inside a fret window: the basis for position/box views. */
export function scalePosition(
  root: number,
  scaleId: string,
  tuning: number[],
  startFret: number,
  span = 4,
): Position[] {
  const pcs = scaleById(scaleId).steps.map((s) => mod12(root + s))
  const out: Position[] = []
  tuning.forEach((open, string) => {
    for (let fret = startFret; fret <= startFret + span; fret++)
      if (pcs.includes(mod12(open + fret))) out.push({ string, fret })
  })
  return out
}

/** Scales that contain every given pitch class, best (fewest extra tones) first. */
export function matchingScales(pcs: number[]): { root: number; id: string }[] {
  const out: { root: number; id: string; extra: number }[] = []
  for (const s of SCALES) {
    if (s.id === 'chromatic') continue
    for (let root = 0; root < 12; root++) {
      const set = new Set(s.steps.map((x) => mod12(root + x)))
      if (pcs.every((p) => set.has(p))) out.push({ root, id: s.id, extra: set.size - pcs.length })
    }
  }
  return out.sort((a, b) => a.extra - b.extra)
}

export const PROGRESSIONS: { id: string; degrees: number[]; scale: string; en: string; fa: string }[] = [
  {
    id: 'pop',
    degrees: [0, 4, 5, 3],
    scale: 'major',
    en: 'I–V–vi–IV: bright pop loop',
    fa: 'I–V–vi–IV: لوپ روشن پاپ',
  },
  {
    id: 'doowop',
    degrees: [0, 5, 3, 4],
    scale: 'major',
    en: 'I–vi–IV–V: classic ballad',
    fa: 'I–vi–IV–V: بالاد کلاسیک',
  },
  {
    id: 'folk',
    degrees: [0, 3, 4, 0],
    scale: 'major',
    en: 'I–IV–V–I: folk and country',
    fa: 'I–IV–V–I: فولک و کانتری',
  },
  { id: 'jazz', degrees: [1, 4, 0, 0], scale: 'major', en: 'ii–V–I: jazz cadence', fa: 'ii–V–I: کادانس جز' },
  {
    id: 'andalusian',
    degrees: [0, 6, 5, 4],
    scale: 'minor',
    en: 'i–VII–VI–v: descending minor',
    fa: 'i–VII–VI–v: مینور پایین‌رونده',
  },
  {
    id: 'epic',
    degrees: [0, 5, 2, 6],
    scale: 'minor',
    en: 'i–VI–III–VII: modern rock',
    fa: 'i–VI–III–VII: راک مدرن',
  },
]
