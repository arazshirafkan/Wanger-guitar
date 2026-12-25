import type { PerformanceReport } from '@/dsp/performance'
import type { MixCheck, SongAnalysis } from '@/workers/ops'
import { BUILTIN_PRESETS } from '@/content/presets'
import type { SkillState } from './dna'
import { overallScore } from './dna'
import type { AiSettings, Lang } from './settings'
import type { Chord } from './theory'
import {
  chordById,
  chordName,
  chordPcs,
  diatonicChords,
  matchingScales,
  mod12,
  parseChord,
  parseNote,
  pcName,
  prefersFlats,
  romanNumeral,
  scaleById,
  SCALES,
} from './theory'

export interface AssistantContext {
  lang: Lang
  page: string
  project?: {
    id: string
    name: string
    bpm: number
    key: { root: number; scaleId: string } | null
    tracks: { name: string; role: string; effects: string[] }[]
  }
  mix?: MixCheck
  report?: { title: string; bpm: number | null; report: PerformanceReport }
  song?: SongAnalysis
  profile: SkillState[]
}

export type AssistantAction =
  | { type: 'link'; to: string; label: [en: string, fa: string] }
  | { type: 'preset'; presetId: string; label: [en: string, fa: string] }
  | { type: 'analyzeMix'; label: [en: string, fa: string] }

export interface Answer {
  /** Paragraphs; lines starting with "- " are list items. */
  text: string
  /** "rules": built-in theory and measurement logic. "model": text from a language model. */
  basis: 'rules' | 'model'
  /** Names of the measurements the answer relied on. */
  used: string[]
  actions: AssistantAction[]
}

const SKILL_NAMES: Record<string, [string, string]> = {
  rhythm: ['rhythm', 'ریتم'],
  timing: ['timing', 'زمان‌بندی'],
  pitch: ['pitch', 'زیروبمی'],
  technique: ['technique', 'تکنیک'],
  chords: ['chords', 'آکورد'],
  fretboard: ['fretboard knowledge', 'شناخت دسته'],
  theory: ['theory', 'تئوری'],
  speed: ['speed', 'سرعت'],
  consistency: ['consistency', 'ثبات'],
  expression: ['expression', 'بیان'],
}

/** Chord symbols in free text. Bare capital letters only count when several appear, so "A" in a sentence is ignored. */
export function findChords(q: string): Chord[] {
  const toks =
    q.match(
      /(?<![A-Za-z])[A-G](?:#|b|♯|♭)?(?:maj7|m7b5|maj|min7|min|m7|m6|m|dim7|dim|aug|sus2|sus4|add9|7|9|6|5)?(?![A-Za-z#])/g,
    ) ?? []
  const c = toks.flatMap((t) => parseChord(t) ?? [])
  return c.length > 1 || toks.some((t) => t.length > 1) ? c : []
}

export function guessKey(chords: Chord[]): { root: number; minor: boolean; fit: number } | null {
  if (!chords.length) return null
  let best: { root: number; minor: boolean; score: number; fit: number } | null = null
  for (let root = 0; root < 12; root++)
    for (const minor of [false, true]) {
      const d = diatonicChords(root, minor ? 'minor' : 'major')
      const pcs = new Set(d.map((x) => x.root))
      let inside = 0
      for (const c of chords) {
        const m = d.find((x) => x.root === c.root)
        const third = chordById(c.type).steps.includes(3)
        // a major V in minor keys is normal practice
        if (
          m &&
          (chordById(m.type).steps.includes(3) === third ||
            c.type === '5' ||
            (minor && c.root === mod12(root + 7) && !third))
        )
          inside++
        else if (pcs.has(c.root)) inside += 0.3
      }
      const score =
        inside + (chords[0]!.root === root ? 0.6 : 0) + (chords[chords.length - 1]!.root === root ? 0.4 : 0)
      if (!best || score > best.score) best = { root, minor, score, fit: inside / chords.length }
    }
  return best
}

const has = (q: string, ...w: string[]) => w.some((x) => q.includes(x))

/** Findings about a mix, strongest first. Thresholds are rules of thumb and are phrased that way. */
export function mixFindings(m: MixCheck, lang: Lang): string[] {
  const x = (en: string, fa: string) => (lang === 'fa' ? fa : en)
  const band = (id: string) => m.bands.find((b) => b.id === id)!.db
  const f1 = (v: number) => v.toFixed(1)
  const out: string[] = []
  if (m.health.clippedRuns > 0)
    out.push(
      x(
        `${m.health.clippedRuns} clipped spots found. Lower the input gain and record again; clipping cannot be undone by turning down.`,
        `${m.health.clippedRuns} نقطهٔ کلیپ پیدا شد. گین ورودی را کم کن و دوباره ضبط کن؛ پایین آوردن صدا کلیپ را برطرف نمی‌کند.`,
      ),
    )
  if (band('lowmid') > band('mid') + 4 || band('lowmid') > -3.5)
    out.push(
      x(
        `The 200–500 Hz range holds ${f1(band('lowmid'))} dB of the total energy, which usually reads as muddy. Try a 2–4 dB cut around 300 Hz on guitars and a high-pass at 80–100 Hz on everything except bass and kick.`,
        `بازهٔ ۲۰۰ تا ۵۰۰ هرتز ${f1(band('lowmid'))} dB از کل انرژی را دارد که معمولاً صدا را گِلی می‌کند. حدود ۳۰۰ هرتز را روی گیتارها ۲ تا ۴ dB کم کن و روی همهٔ ترک‌ها جز بیس و کیک، های‌پس ۸۰ تا ۱۰۰ هرتز بگذار.`,
      ),
    )
  if (band('sub') > band('bass') + 2 && band('sub') > -8)
    out.push(
      x(
        'There is a lot of energy below 60 Hz. On guitar and vocal tracks that is rumble; high-pass it.',
        'زیر ۶۰ هرتز انرژی زیادی هست. روی گیتار و وکال این فقط لرزش اضافه است؛ با های‌پس حذفش کن.',
      ),
    )
  if (band('presence') < -24)
    out.push(
      x(
        'The 2–6 kHz range is quiet, so the mix may sound dull. A gentle boost near 3.5 kHz on the lead part brings it forward.',
        'بازهٔ ۲ تا ۶ کیلوهرتز کم‌انرژی است و میکس شاید کدر به نظر برسد. تقویت ملایم حدود ۳.۵ کیلوهرتز روی ساز اصلی آن را جلو می‌آورد.',
      ),
    )
  if (band('presence') > -5)
    out.push(
      x(
        'The 2–6 kHz range dominates, which tires the ear. Cut 2–3 dB around 3–4 kHz on the brightest track.',
        'بازهٔ ۲ تا ۶ کیلوهرتز غالب است و گوش را خسته می‌کند. روی روشن‌ترین ترک حدود ۳ تا ۴ کیلوهرتز ۲ تا ۳ dB کم کن.',
      ),
    )
  if (m.loudness.truePeakDb > -0.5)
    out.push(
      x(
        `True peak is ${f1(m.loudness.truePeakDb)} dBTP. Keep it at or below -1 so lossy encoding does not clip.`,
        `اوج واقعی ${f1(m.loudness.truePeakDb)} dBTP است. آن را روی ۱- یا پایین‌تر نگه دار تا فشرده‌سازی باعث کلیپ نشود.`,
      ),
    )
  if (Number.isFinite(m.loudness.integrated) && m.loudness.integrated < -20)
    out.push(
      x(
        `Integrated loudness is ${f1(m.loudness.integrated)} LUFS, quiet next to typical streaming levels around -14.`,
        `بلندی کلی ${f1(m.loudness.integrated)} LUFS است که کنار سطح معمول پخش آنلاین (حدود ۱۴-) آرام است.`,
      ),
    )
  if (m.correlation < 0.1)
    out.push(
      x(
        `Stereo correlation is ${m.correlation.toFixed(2)}. Parts of the mix may vanish on mono speakers; reduce widening.`,
        `همبستگی استریو ${m.correlation.toFixed(2)} است. بخشی از میکس شاید در پخش مونو ناپدید شود؛ عریض‌سازی را کم کن.`,
      ),
    )
  if (Math.abs(m.balance) > 0.35)
    out.push(
      m.balance > 0
        ? x('The right side is clearly louder than the left.', 'سمت راست آشکارا بلندتر از چپ است.')
        : x('The left side is clearly louder than the right.', 'سمت چپ آشکارا بلندتر از راست است.'),
    )
  if (m.health.humHz)
    out.push(
      x(
        `Steady ${m.health.humHz} Hz mains hum detected. Use hum removal in the cleanup panel.`,
        `نویز برق ${m.health.humHz} هرتز پیدا شد. از حذف هام در پنل پاک‌سازی استفاده کن.`,
      ),
    )
  if (m.health.noiseFloorDb > -50 && m.health.signalDb - m.health.noiseFloorDb < 35)
    out.push(
      x(
        `The noise floor sits at ${f1(m.health.noiseFloorDb)} dB. Noise reduction or a gate would help quiet passages.`,
        `کف نویز روی ${f1(m.health.noiseFloorDb)} dB است. کاهش نویز یا گیت به بخش‌های آرام کمک می‌کند.`,
      ),
    )
  return out
}

export function reportFindings(r: PerformanceReport, lang: Lang): string[] {
  const x = (en: string, fa: string) => (lang === 'fa' ? fa : en)
  const m = r.metrics
  const out: string[] = []
  if (!r.usable)
    return [
      x(
        'Too few note attacks were found to judge this take. Record closer to the instrument or raise the input level.',
        'تعداد نت‌های تشخیص‌داده‌شده برای قضاوت کم است. نزدیک‌تر ضبط کن یا سطح ورودی را بالا ببر.',
      ),
    ]
  if (m.timingError) {
    const v = Math.round(m.timingError.value)
    out.push(
      v < 20
        ? x(
            `Notes land ${v} ms from the beat on average, which most listeners hear as tight.`,
            `نت‌ها به‌طور میانگین ${v} میلی‌ثانیه با ضرب فاصله دارند که برای بیشتر شنونده‌ها دقیق است.`,
          )
        : x(
            `Notes land ${v} ms from the beat on average. Slow down about 10% and aim for under 20 ms.`,
            `نت‌ها به‌طور میانگین ${v} میلی‌ثانیه با ضرب فاصله دارند. حدود ۱۰٪ آهسته‌تر بزن و زیر ۲۰ میلی‌ثانیه را هدف بگیر.`,
          ),
    )
  }
  if (m.tempoDrift && m.tempoDrift.value > 1.5)
    out.push(
      x(
        `The tempo drifts by about ${m.tempoDrift.value.toFixed(1)}%. Count out loud through long notes and rests.`,
        `تمپو حدود ${m.tempoDrift.value.toFixed(1)}٪ جابه‌جا می‌شود. در نت‌های کشیده و سکوت‌ها بلند بشمار.`,
      ),
    )
  if (m.noteAccuracy && m.noteAccuracy.value < 95)
    out.push(
      x(
        `${Math.round(100 - m.noteAccuracy.value)}% of the notes that could be checked had a different pitch than written.`,
        `${Math.round(100 - m.noteAccuracy.value)}٪ از نت‌های قابل بررسی با نت نوشته‌شده فرق داشتند.`,
      ),
    )
  if (m.missed && m.missed.value > 5)
    out.push(
      x(
        `About ${Math.round(m.missed.value)}% of expected notes were not heard. Soft notes can be missed by the detector, so check by ear.`,
        `حدود ${Math.round(m.missed.value)}٪ از نت‌های مورد انتظار شنیده نشد. نت‌های آرام گاهی تشخیص داده نمی‌شوند، پس با گوش هم بررسی کن.`,
      ),
    )
  if (m.pitchError && m.pitchError.value > 15)
    out.push(
      x(
        `Pitch varies ${Math.round(m.pitchError.value)} cents around the note centres. Check tuning, then fretting pressure and bends.`,
        `زیروبمی حدود ${Math.round(m.pitchError.value)} سنت دور نت‌ها نوسان دارد. اول کوک، بعد فشار انگشت و بندها را بررسی کن.`,
      ),
    )
  if (m.dynamics && m.dynamics.value > 5)
    out.push(
      x(
        `Attack level varies by ${m.dynamics.value.toFixed(1)} dB. If that was not intended, practise even pick strokes.`,
        `شدت ضربه‌ها ${m.dynamics.value.toFixed(1)} dB نوسان دارد. اگر عمدی نبوده، ضربه‌های یکنواخت تمرین کن.`,
      ),
    )
  if (m.pauses && m.pauses.value > 0)
    out.push(
      x(
        `${m.pauses.value} longer pauses were found. Loop the bar before each one.`,
        `${m.pauses.value} مکث بلند پیدا شد. میزان قبل از هر کدام را لوپ کن.`,
      ),
    )
  if (out.length === 1)
    out.push(
      x(
        'Nothing else stands out. Raise the tempo a little.',
        'مورد دیگری به چشم نمی‌آید. تمپو را کمی بالا ببر.',
      ),
    )
  return out
}

const STYLES: [string[], string][] = [
  [['blues', 'بلوز'], 'builtin:blues'],
  [['modern metal', 'djent', 'متال مدرن', 'جنت'], 'builtin:modern'],
  [['metal', 'متال'], 'builtin:metal'],
  [['hard rock', 'هارد'], 'builtin:hard'],
  [['shoegaze', 'شوگیز'], 'builtin:shoegaze'],
  [['ambient', 'امبینت', 'فضایی'], 'builtin:ambient'],
  [['funk', 'فانک'], 'builtin:funk'],
  [['indie', 'ایندی'], 'builtin:indie'],
  [['acoustic', 'آکوستیک', 'اکوستیک'], 'builtin:acoustic'],
  [['jazz', 'warm', 'جز', 'گرم'], 'builtin:warm'],
  [['clean', 'کلین', 'تمیز'], 'builtin:clean'],
  [['rock', 'راک'], 'builtin:classic'],
]

export function answerLocally(question: string, ctx: AssistantContext): Answer {
  const q = question.toLowerCase()
  const fa = ctx.lang === 'fa'
  const x = (en: string, f: string) => (fa ? f : en)
  const done = (text: string[], used: string[] = [], actions: AssistantAction[] = []): Answer => ({
    text: text.join('\n'),
    basis: 'rules',
    used,
    actions,
  })
  const chords = findChords(question)
  const names = (cs: Chord[], flats: boolean) => cs.map((c) => chordName(c, flats)).join(' – ')

  // --- audio questions ---
  const mixQuestion = has(
    q,
    'mud',
    'eq',
    'mix',
    'boomy',
    'harsh',
    'dull',
    'loud',
    'گلی',
    'گِلی',
    'کدر',
    'اکولایزر',
    'میکس',
    'بلندی',
    'تیز',
  )
  if (mixQuestion && chords.length < 2) {
    if (!ctx.mix)
      return done(
        [
          x(
            'I can answer that from measurements instead of guessing. Run the mix check on this project first: it measures loudness, frequency balance, stereo and noise on your device.',
            'می‌توانم به‌جای حدس، از روی اندازه‌گیری جواب بدهم. اول بررسی میکس را برای این پروژه اجرا کن: بلندی، تعادل فرکانسی، استریو و نویز روی دستگاه خودت سنجیده می‌شود.',
          ),
        ],
        [],
        ctx.project
          ? [{ type: 'analyzeMix', label: ['Run mix check', 'اجرای بررسی میکس'] }]
          : [{ type: 'link', to: '/studio', label: ['Open the Studio', 'باز کردن استودیو'] }],
      )
    const f = mixFindings(ctx.mix, ctx.lang)
    return done(
      f.length
        ? [x('From the last mix check:', 'بر اساس آخرین بررسی میکس:'), ...f.map((s) => `- ${s}`)]
        : [
            x(
              'The last mix check shows no obvious problem in balance, level, stereo or noise. What remains is taste: compare with a reference track at the same loudness.',
              'آخرین بررسی میکس مشکل روشنی در تعادل، سطح، استریو یا نویز نشان نمی‌دهد. باقی‌اش سلیقه است: با یک آهنگ مرجع در بلندی برابر مقایسه کن.',
            ),
          ],
      ['mixCheck'],
    )
  }
  if (has(q, 'tone', 'preset', 'amp', 'تُن', 'تن ', 'صدای گیتار', 'پریست', 'آمپ')) {
    const id = STYLES.find(([w]) => has(q, ...w))?.[1]
    const list = id
      ? BUILTIN_PRESETS.filter((p) => p.id === id)
      : ['builtin:warm', 'builtin:blues', 'builtin:classic'].map((i) =>
          BUILTIN_PRESETS.find((p) => p.id === i)!,
        )
    return done(
      [
        id
          ? x(
              `Start from “${list[0]!.name}”: ${list[0]!.effects.map((e) => e.type).join(' → ')}.`,
              `از «${list[0]!.name}» شروع کن: ${list[0]!.effects.map((e) => e.type).join(' ← ')}.`,
            )
          : x(
              'Tell me a style for a closer match. These three cover a lot of ground:',
              'اگر سبک را بگویی دقیق‌تر پیشنهاد می‌دهم. این سه تا طیف وسیعی را پوشش می‌دهند:',
            ),
        x(
          '- Set gain by ear until notes break up when you dig in, then back off a little: recorded gain sounds bigger than it feels.',
          '- گین را آن‌قدر بالا ببر که با ضربهٔ محکم صدا بشکند، بعد کمی کم کن: گین در ضبط بیشتر از حس نوازنده شنیده می‌شود.',
        ),
        x(
          '- If the tone fights the vocal, cut 2–3 dB near 3 kHz on the guitar instead of turning it down.',
          '- اگر با وکال درگیر است، به‌جای کم کردن صدا حدود ۳ کیلوهرتز گیتار را ۲ تا ۳ dB کم کن.',
        ),
      ],
      [],
      list.map((p) => ({ type: 'preset', presetId: p.id, label: [`Use ${p.name}`, `استفاده از ${p.name}`] })),
    )
  }
  if (
    has(
      q,
      'report',
      'analysis',
      'take',
      'performance',
      'timing',
      'گزارش',
      'تحلیل',
      'اجرا',
      'زمان‌بندی',
      'اجرای',
    )
  ) {
    if (ctx.report) {
      const o = overallScore(ctx.report.report)
      return done(
        [
          x(
            `About “${ctx.report.title}”${o !== null ? ` (overall ${o}/100)` : ''}:`,
            `دربارهٔ «${ctx.report.title}»${o !== null ? ` (نمرهٔ کلی ${o} از ۱۰۰)` : ''}:`,
          ),
          ...reportFindings(ctx.report.report, ctx.lang).map((s) => `- ${s}`),
        ],
        ['performanceReport'],
        [{ type: 'link', to: '/intelligence', label: ['Open Guitar Intelligence', 'باز کردن هوش گیتار'] }],
      )
    }
    if (!has(q, 'plan', 'برنامه'))
      return done(
        [
          x(
            'There is no analysed take yet. Record an exercise, or drop a recording into Performance Autopsy.',
            'هنوز اجرای تحلیل‌شده‌ای نیست. یک تمرین ضبط کن یا فایل ضبط‌شده را در کالبدشکافی اجرا بگذار.',
          ),
        ],
        [],
        [
          { type: 'link', to: '/practice', label: ['Go to Practice', 'رفتن به تمرین'] },
          { type: 'link', to: '/intelligence', label: ['Analyse a recording', 'تحلیل یک ضبط'] },
        ],
      )
  }
  if (
    has(q, 'plan', 'practice', 'improve', 'weak', 'برنامه', 'تمرین', 'پیشرفت', 'ضعف', 'بهتر') &&
    !has(q, 'cover', 'کاور')
  ) {
    const known = ctx.profile.filter((s) => s.score !== null).sort((a, b) => a.score! - b.score!)
    if (!known.length)
      return done(
        [
          x(
            'I have no measurements of your playing yet. Do one recorded exercise and one quiz, and the plan will be built from the results.',
            'هنوز اندازه‌ای از نوازندگی تو ندارم. یک تمرین ضبط‌شده و یک کوییز انجام بده تا برنامه از روی نتیجه ساخته شود.',
          ),
        ],
        [],
        [{ type: 'link', to: '/practice', label: ['Start practising', 'شروع تمرین'] }],
      )
    const w = known.slice(0, 2)
    return done(
      [
        x('Your lowest measured skills right now:', 'ضعیف‌ترین مهارت‌های اندازه‌گیری‌شدهٔ تو در حال حاضر:'),
        ...w.map((s) => `- ${SKILL_NAMES[s.skill]![fa ? 1 : 0]}: ${Math.round(s.score!)}/100`),
        x(
          'Today’s plan already leans on these. Play each exercise at the suggested tempo and move up only after two clean takes.',
          'برنامهٔ امروز همین حالا روی این‌ها تمرکز دارد. هر تمرین را با تمپوی پیشنهادی بزن و فقط بعد از دو اجرای تمیز بالا برو.',
        ),
      ],
      ['skillProfile'],
      [{ type: 'link', to: '/practice', label: ['Open today’s plan', 'باز کردن برنامهٔ امروز'] }],
    )
  }
  if (has(q, 'cover', 'کاور'))
    return done(
      [
        x(
          'A cover usually improves most from these, in order:',
          'کاور معمولاً به این ترتیب بیشترین پیشرفت را می‌کند:',
        ),
        x(
          '- Alignment: line your take up with the reference before mixing. Even 20 ms late sounds sluggish.',
          '- هم‌زمانی: قبل از میکس اجرا را با مرجع هم‌تراز کن. حتی ۲۰ میلی‌ثانیه تأخیر سنگین شنیده می‌شود.',
        ),
        x(
          '- One change that is yours: another tempo, tuning, key or a new intro.',
          '- یک تغییر مال خودت: تمپو، کوک، تنالیته یا مقدمهٔ متفاوت.',
        ),
        x('- Space: leave out what the vocal already plays.', '- فضا: آنچه وکال می‌خواند را دوباره نزن.'),
        ...(ctx.mix
          ? mixFindings(ctx.mix, ctx.lang)
              .slice(0, 2)
              .map((s) => `- ${s}`)
          : []),
      ],
      ctx.mix ? ['mixCheck'] : [],
      [{ type: 'link', to: '/cover', label: ['Open Cover Creator', 'باز کردن کاورساز'] }],
    )

  // --- key of the analysed song ---
  if (ctx.song && has(q, 'key', 'song', 'recording', 'tempo', 'تنالیته', 'آهنگ', 'گام آهنگ', 'تمپو', 'ضبط')) {
    const s = ctx.song
    const flats = prefersFlats(s.key.root, s.key.mode === 'minor')
    const uniq = [...new Map(s.chords.map((c) => [`${c.root}${c.type}`, c])).values()].slice(0, 6)
    const alt = s.key.alternatives[0]
    return done(
      [
        x(
          `Best estimate: ${pcName(s.key.root, flats)} ${s.key.mode}, ${Math.round(s.key.confidence * 100)}% confidence.`,
          `بهترین حدس: ${pcName(s.key.root, flats)} ${s.key.mode === 'major' ? 'ماژور' : 'مینور'} با اطمینان ${Math.round(s.key.confidence * 100)}٪.`,
        ),
        ...(alt && s.key.confidence < 0.6
          ? [
              x(
                `Close second: ${pcName(alt.root, flats)} ${alt.mode}. Play both root notes against the song; the one that feels like rest is right.`,
                `گزینهٔ نزدیک: ${pcName(alt.root, flats)} ${alt.mode === 'major' ? 'ماژور' : 'مینور'}. پایهٔ هر دو را روی آهنگ بزن؛ هر کدام حس آرامش داد همان است.`,
              ),
            ]
          : []),
        ...(s.tempo.bpm
          ? [
              x(
                `Tempo is about ${Math.round(s.tempo.bpm)} BPM (half or double time is possible).`,
                `تمپو حدود ${Math.round(s.tempo.bpm)} BPM است (نصف یا دو برابر هم ممکن است).`,
              ),
            ]
          : []),
        ...(uniq.length
          ? [
              x('Chords heard most clearly:', 'آکوردهایی که واضح‌تر شنیده شدند:'),
              ...uniq.map((c) => `- ${chordName(c, flats)} (${romanNumeral(c, s.key.root)})`),
            ]
          : []),
      ],
      ['songAnalysis'],
      [
        {
          type: 'link',
          to: `/learn/scales?root=${s.key.root}&scale=${s.key.mode}`,
          label: ['Show the scale on the neck', 'نمایش گام روی دسته'],
        },
      ],
    )
  }

  // --- theory: progressions ---
  if (chords.length >= 2) {
    const k = guessKey(chords)!
    const flats = prefersFlats(k.root, k.minor)
    const dia = diatonicChords(k.root, k.minor ? 'minor' : 'major')
    const odd = chords.filter(
      (c) =>
        !dia.some(
          (d) =>
            d.root === c.root && chordById(d.type).steps.includes(3) === chordById(c.type).steps.includes(3),
        ),
    )
    const lines = [
      x(
        `${names(chords, flats)} fits ${pcName(k.root, flats)} ${k.minor ? 'minor' : 'major'} best.`,
        `${names(chords, flats)} بیشتر از همه با ${pcName(k.root, flats)} ${k.minor ? 'مینور' : 'ماژور'} جور است.`,
      ),
      x(
        `In numbers: ${chords.map((c) => romanNumeral(c, k.root)).join(' – ')}.`,
        `به شماره: ${chords.map((c) => romanNumeral(c, k.root)).join(' – ')}.`,
      ),
    ]
    for (let i = 0; i + 1 < chords.length; i++) {
      const a = romanNumeral(chords[i]!, k.root).toUpperCase()
      const b = romanNumeral(chords[i + 1]!, k.root).toUpperCase()
      if (a.startsWith('V') && !a.startsWith('VI') && (b === 'I' || b.startsWith('I7')))
        lines.push(
          x(
            `- ${chordName(chords[i]!, flats)} → ${chordName(chords[i + 1]!, flats)} is the strongest pull home: the leading tone resolves up a semitone.`,
            `- ${chordName(chords[i]!, flats)} به ${chordName(chords[i + 1]!, flats)} قوی‌ترین کشش به خانه است: نت محسوس نیم‌پرده بالا حل می‌شود.`,
          ),
        )
      else if (a.startsWith('IV') && b === 'I')
        lines.push(
          x(
            `- ${chordName(chords[i]!, flats)} → ${chordName(chords[i + 1]!, flats)} is a softer, plagal return.`,
            `- ${chordName(chords[i]!, flats)} به ${chordName(chords[i + 1]!, flats)} بازگشت نرم‌تری است (پلاگال).`,
          ),
        )
      else {
        const common = chordPcs(chords[i]!).filter((p) => chordPcs(chords[i + 1]!).includes(p))
        if (common.length > 1)
          lines.push(
            x(
              `- ${chordName(chords[i]!, flats)} and ${chordName(chords[i + 1]!, flats)} share ${common.map((p) => pcName(p, flats)).join(' and ')}, so the change feels smooth.`,
              `- ${chordName(chords[i]!, flats)} و ${chordName(chords[i + 1]!, flats)} در ${common.map((p) => pcName(p, flats)).join(' و ')} مشترک‌اند و تعویض نرم شنیده می‌شود.`,
            ),
          )
      }
    }
    if (odd.length)
      lines.push(
        x(
          `- ${names([...new Map(odd.map((c) => [c.root + c.type, c])).values()], flats)} comes from outside the key; borrowed chords like that add colour.`,
          `- ${names([...new Map(odd.map((c) => [c.root + c.type, c])).values()], flats)} بیرون از تنالیته است؛ چنین آکوردهای قرضی رنگ اضافه می‌کنند.`,
        ),
      )
    lines.push(
      x(
        `To solo, start with ${pcName(k.root, flats)} ${k.minor ? 'minor' : 'major'} pentatonic and land on chord tones when the harmony changes.`,
        `برای سولو با پنتاتونیک ${k.minor ? 'مینور' : 'ماژور'} ${pcName(k.root, flats)} شروع کن و هنگام تعویض، روی نت‌های آکورد فرود بیا.`,
      ),
    )
    return done(
      lines,
      [],
      [
        {
          type: 'link',
          to: `/learn/scales?root=${k.root}&scale=${k.minor ? 'minorPentatonic' : 'majorPentatonic'}`,
          label: ['Show the pentatonic', 'نمایش پنتاتونیک'],
        },
      ],
    )
  }

  // --- theory: a scale or mode ---
  const sc = SCALES.filter((s) => s.id !== 'chromatic').find((s) => {
    const key = s.id.replace(/([A-Z])/g, ' $1').toLowerCase()
    return q.includes(key) || q.includes(s.fa.replace(/\s*\(.*\)/, ''))
  })
  if (sc || has(q, 'scale', 'mode', 'گام', 'مُد', 'مد ')) {
    const s = sc ?? scaleById('major')
    const m =
      /(?<![A-Za-z])([A-Ga-g][#b♯♭]?)(?=\s+(?:major|minor|harmonic|melodic|blues|dorian|phrygian|lydian|mixolydian|locrian|whole|pentatonic|ماژور|مینور|دورین|بلوز))/.exec(
        question,
      )
    const root = (m && parseNote(m[1]!)) ?? ctx.project?.key?.root ?? 9
    const flats = prefersFlats(root, s.steps.includes(3))
    const major = scaleById('major').steps
    const diff =
      s.steps.length === 7
        ? s.steps
            .map((v, i) => (v < major[i]! ? `♭${i + 1}` : v > major[i]! ? `♯${i + 1}` : ''))
            .filter(Boolean)
        : []
    return done(
      [
        x(
          `${pcName(root, flats)} ${s.en}: ${s.steps.map((v) => pcName(root + v, flats)).join(' ')}`,
          `${s.fa} از ${pcName(root, flats)}: ${s.steps.map((v) => pcName(root + v, flats)).join(' ')}`,
        ),
        x(
          `Steps in semitones: ${s.steps.map((v, i) => (s.steps[i + 1] ?? 12) - v).join(' ')}.`,
          `فاصله‌ها به نیم‌پرده: ${s.steps.map((v, i) => (s.steps[i + 1] ?? 12) - v).join(' ')}.`,
        ),
        ...(diff.length
          ? [
              x(
                `Compared with the major scale: ${diff.join(', ')}. Those are the notes that give it its colour.`,
                `در مقایسه با گام ماژور: ${diff.join('، ')}. رنگ گام از همین نت‌ها می‌آید.`,
              ),
            ]
          : []),
        ...(s.steps.length === 7
          ? [
              x(
                `Its chords: ${names(diatonicChords(root, s.id), flats)}.`,
                `آکوردهایش: ${names(diatonicChords(root, s.id), flats)}.`,
              ),
            ]
          : []),
      ],
      [],
      [
        {
          type: 'link',
          to: `/learn/scales?root=${root}&scale=${s.id}`,
          label: ['Show it on the neck', 'نمایش روی دسته'],
        },
      ],
    )
  }
  if (chords.length === 1) {
    const c = chords[0]!
    const flats = prefersFlats(c.root, chordById(c.type).steps.includes(3))
    const fits = matchingScales(chordPcs(c))
      .filter((m) => scaleById(m.id).steps.length >= 5)
      .slice(0, 4)
    return done(
      [
        x(
          `${chordName(c, flats)} is ${chordById(c.type).en.toLowerCase()}: ${chordPcs(c)
            .map((p) => pcName(p, flats))
            .join(' ')}.`,
          `${chordName(c, flats)} آکورد ${chordById(c.type).fa} است: ${chordPcs(c)
            .map((p) => pcName(p, flats))
            .join(' ')}.`,
        ),
        x('Scales that contain every note of it:', 'گام‌هایی که همهٔ نت‌هایش را دارند:'),
        ...fits.map((m) => `- ${pcName(m.root, flats)} ${fa ? scaleById(m.id).fa : scaleById(m.id).en}`),
      ],
      [],
      [
        {
          type: 'link',
          to: `/learn/chords?root=${c.root}&type=${c.type}`,
          label: ['Show shapes', 'نمایش فرم‌ها'],
        },
      ],
    )
  }
  return done([
    x(
      'The built-in assistant works from music theory and from measurements made on your device. It understands questions like:',
      'دستیار داخلی بر پایهٔ تئوری موسیقی و اندازه‌گیری‌های روی دستگاه خودت کار می‌کند. چنین پرسش‌هایی را می‌فهمد:',
    ),
    x('- Explain Am F C G', '- Am F C G را توضیح بده'),
    x('- What is A dorian?', '- گام A دورین چیست؟'),
    x('- Why does my mix sound muddy?', '- چرا میکس من گِلی است؟'),
    x('- Suggest a tone for blues', '- یک تُن برای بلوز پیشنهاد بده'),
    x('- What should I practise?', '- چه چیزی تمرین کنم؟'),
    x(
      'For open conversation, connect a language model in Settings. A local Ollama model is free.',
      'برای گفت‌وگوی آزاد، در تنظیمات یک مدل زبانی وصل کن. مدل محلی Ollama رایگان است.',
    ),
  ])
}

/** Exactly what an external model would receive besides the question. Never contains audio, names or file names. */
export function describeContext(c: AssistantContext): string {
  const o: string[] = [`Screen: ${c.page}`]
  if (c.project)
    o.push(
      `Project: ${c.project.bpm} BPM, key ${c.project.key ? `${pcName(c.project.key.root)} ${c.project.key.scaleId}` : 'unset'}, tracks: ${c.project.tracks.map((t) => `${t.role} [${t.effects.join(', ') || 'no effects'}]`).join('; ')}`,
    )
  if (c.mix)
    o.push(
      `Mix check: ${c.mix.loudness.integrated.toFixed(1)} LUFS, true peak ${c.mix.loudness.truePeakDb.toFixed(1)} dBTP, correlation ${c.mix.correlation.toFixed(2)}, bands dB ${c.mix.bands.map((b) => `${b.id} ${b.db.toFixed(1)}`).join(', ')}`,
    )
  if (c.report)
    o.push(
      `Last take at ${c.report.bpm ?? '?'} BPM: ${Object.entries(c.report.report.metrics)
        .map(([k, m]) => `${k} ${m.value.toFixed(1)}${m.unit}`)
        .join(', ')}`,
    )
  if (c.song)
    o.push(
      `Song analysis: ${pcName(c.song.key.root)} ${c.song.key.mode} (${Math.round(c.song.key.confidence * 100)}%), ${c.song.tempo.bpm.toFixed(0)} BPM, chords ${c.song.chords
        .slice(0, 16)
        .map((s) => chordName(s))
        .join(' ')}`,
    )
  const p = c.profile.filter((s) => s.score !== null)
  if (p.length) o.push(`Skill scores: ${p.map((s) => `${s.skill} ${Math.round(s.score!)}`).join(', ')}`)
  return o.join('\n')
}

export class AssistantError extends Error {
  constructor(readonly code: 'consent' | 'limit' | 'network' | 'auth' | 'response') {
    super(code)
  }
}

export interface ChatTurn {
  role: 'user' | 'assistant'
  content: string
}

/** Any OpenAI-compatible chat endpoint: Ollama, LM Studio, llama.cpp or a hosted service the user chooses. */
export async function askModel(
  ai: AiSettings,
  history: ChatTurn[],
  ctx: AssistantContext,
  usedToday: number,
  signal?: AbortSignal,
): Promise<Answer> {
  if (!ai.consent) throw new AssistantError('consent')
  if (usedToday >= ai.dailyLimit) throw new AssistantError('limit')
  const server = ai.provider === 'server'
  let res: Response
  try {
    res = await fetch(
      server
        ? `${import.meta.env.VITE_API_URL ?? ''}/api/ai/chat`
        : `${ai.baseUrl.replace(/\/+$/, '')}/chat/completions`,
      {
        method: 'POST',
        ...(server ? { credentials: 'include' as const } : {}),
        headers: {
          'Content-Type': 'application/json',
          ...(server ? { 'X-Wanger': '1' } : ai.apiKey ? { Authorization: `Bearer ${ai.apiKey}` } : {}),
        },
        body: JSON.stringify({
          model: ai.model,
          max_tokens: 700,
          messages: [
            {
              role: 'system',
              content: `You help a guitarist inside a practice and recording app. Be concrete and brief. Answer in ${ctx.lang === 'fa' ? 'Persian' : 'English'}. Only claim measurements listed here; you cannot hear audio.\n${describeContext(ctx)}`,
            },
            ...history.slice(-8),
          ],
        }),
        signal,
      },
    )
  } catch (e) {
    if (signal?.aborted) throw e
    throw new AssistantError('network')
  }
  if (res.status === 429) throw new AssistantError('limit')
  if (res.status === 401 || res.status === 403) throw new AssistantError('auth')
  if (!res.ok) throw new AssistantError('response')
  const j = (await res.json().catch(() => null)) as { choices?: { message?: { content?: string } }[] } | null
  const text = j?.choices?.[0]?.message?.content
  if (!text) throw new AssistantError('response')
  return { text, basis: 'model', used: [], actions: [] }
}
