import type { Instrument, Level } from './exercises'

/** Original teaching text written for this project. */
export interface LessonText {
  title: string
  goal: string
  body: string[]
  check: string[]
}
export interface Lesson {
  id: string
  path: PathId
  level: Level
  en: LessonText
  fa: LessonText
  exercises: string[]
  /** Fretboard view that illustrates the lesson. */
  fretboard?: { root: number; scale?: string; chord?: string }
}
export type PathId = 'foundations' | 'rhythm' | 'chords' | 'lead' | 'fingerstyle' | 'theory' | 'advanced'
export interface LearningPath {
  id: PathId
  en: [title: string, summary: string]
  fa: [title: string, summary: string]
  instruments: Instrument[]
  quiz: 'theory' | 'fretboard' | 'ear'
}

export const PATHS: LearningPath[] = [
  {
    id: 'foundations',
    en: ['Foundations', 'Posture, tuning, clean notes and a steady pulse.'],
    fa: ['پایه‌ها', 'نشستن، کوک، نت تمیز و ضرب ثابت.'],
    instruments: ['acoustic', 'electric', 'classical', 'bass'],
    quiz: 'fretboard',
  },
  {
    id: 'rhythm',
    en: ['Rhythm', 'Subdivision, rests, syncopation and muting.'],
    fa: ['ریتم', 'تقسیم ضرب، سکوت، ضدضرب و میوت.'],
    instruments: ['acoustic', 'electric', 'classical', 'bass'],
    quiz: 'theory',
  },
  {
    id: 'chords',
    en: ['Chords', 'Open shapes, fast changes, barres and progressions.'],
    fa: ['آکوردها', 'فرم‌های باز، تعویض سریع، باره و پروگرشن.'],
    instruments: ['acoustic', 'electric', 'classical'],
    quiz: 'theory',
  },
  {
    id: 'lead',
    en: ['Lead playing', 'Pentatonics, bends, vibrato, slides and legato.'],
    fa: ['سولو و ملودی', 'پنتاتونیک، بند، ویبراتو، اسلاید و لگاتو.'],
    instruments: ['electric', 'acoustic'],
    quiz: 'fretboard',
  },
  {
    id: 'fingerstyle',
    en: ['Fingerstyle and classical', 'Right-hand independence, arpeggios and tone.'],
    fa: ['فینگراستایل و کلاسیک', 'استقلال دست راست، آرپژ و صدا.'],
    instruments: ['acoustic', 'classical'],
    quiz: 'ear',
  },
  {
    id: 'theory',
    en: ['Theory you can hear', 'Intervals, keys, modes and why chords move.'],
    fa: ['تئوری شنیدنی', 'فاصله‌ها، تنالیته، مُدها و دلیل حرکت آکوردها.'],
    instruments: ['acoustic', 'electric', 'classical', 'bass'],
    quiz: 'ear',
  },
  {
    id: 'advanced',
    en: ['Advanced technique', 'Speed picking, string skipping, sweeps and gallops.'],
    fa: ['تکنیک پیشرفته', 'پیکینگ سریع، پرش سیم، سوییپ و گالوپ.'],
    instruments: ['electric'],
    quiz: 'fretboard',
  },
]

const L = (
  id: string,
  path: PathId,
  level: Level,
  exercises: string[],
  en: [string, string, string[], string[]],
  fa: [string, string, string[], string[]],
  fretboard?: Lesson['fretboard'],
): Lesson => {
  const text = ([title, goal, body, check]: [string, string, string[], string[]]): LessonText => ({
    title,
    goal,
    body,
    check,
  })
  return { id, path, level, exercises, en: text(en), fa: text(fa), ...(fretboard ? { fretboard } : {}) }
}

export const LESSONS: Lesson[] = [
  L(
    'hold-and-tune',
    'foundations',
    1,
    ['open-strings'],
    [
      'Holding and tuning',
      'Sit so the guitar stays put without your hands, then tune all six strings.',
      [
        'The neck should not drop when you let go of it. If it does, raise it with a strap or footstool until your fretting hand is free to move instead of carrying weight.',
        'Tune from below the note upwards. A string tuned down to pitch leaves slack at the nut and drifts flat after a few minutes. Standard tuning from thick to thin is E A D G B E.',
      ],
      [
        'The neck stays level with both hands off it',
        'Every string reads within 5 cents in the tuner',
        'You can name the six strings without looking',
      ],
    ],
    [
      'گرفتن ساز و کوک',
      'طوری بنشین که گیتار بدون کمک دست ثابت بماند، بعد هر شش سیم را کوک کن.',
      [
        'وقتی دسته را رها می‌کنی نباید پایین بیفتد. اگر می‌افتد با بند یا زیرپایی آن را بالاتر بیاور تا دست چپ به‌جای نگه‌داشتن وزن، آزادِ حرکت باشد.',
        'همیشه از پایینِ نت به سمت بالا کوک کن. سیمی که از بالا به نت برسد کنار شیطانک شل می‌ماند و بعد از چند دقیقه افت می‌کند. کوک استاندارد از سیم کلفت به نازک: E A D G B E.',
      ],
      [
        'دسته بدون دست‌ها تراز می‌ماند',
        'هر سیم در تیونر کمتر از ۵ سنت خطا دارد',
        'نام شش سیم را بدون نگاه می‌گویی',
      ],
    ],
  ),
  L(
    'clean-notes',
    'foundations',
    1,
    ['c-major-open', 'chromatic-1234'],
    [
      'One clean note',
      'Fret notes that ring clearly with as little pressure as possible.',
      [
        'Press just behind the fret, not in the middle of the space. The closer you are, the less force you need, and less force means faster hands later.',
        'To find the right pressure, touch the string lightly so it only thuds, then add pressure slowly while picking until the note clears. Stop there. Most players squeeze about twice as hard as necessary.',
      ],
      [
        'No buzz on any note of the exercise',
        'Your thumb is not sore after two minutes',
        'Fingers stay close to the strings when lifted',
      ],
    ],
    [
      'یک نت تمیز',
      'نت‌ها را با کمترین فشار ممکن، شفاف بگیر.',
      [
        'انگشت را درست پشت فلز فرت بگذار، نه وسط خانه. هر چه نزدیک‌تر باشی نیروی کمتری لازم است و نیروی کمتر یعنی دست سریع‌تر در آینده.',
        'برای پیدا کردن فشار درست، سیم را آرام لمس کن تا فقط صدای خفه بدهد، بعد هنگام مضراب زدن کم‌کم فشار بده تا نت باز شود. همان‌جا بایست. بیشتر نوازنده‌ها تقریباً دو برابر لازم فشار می‌دهند.',
      ],
      [
        'هیچ نتی در تمرین وز نمی‌کند',
        'بعد از دو دقیقه شست درد نمی‌گیرد',
        'انگشت‌ها بعد از برداشتن نزدیک سیم می‌مانند',
      ],
    ],
    { root: 0, scale: 'major' },
  ),
  L(
    'pick-basics',
    'foundations',
    1,
    ['open-strings', 'quarter-pulse'],
    [
      'Holding the pick',
      'Get an even sound from down and up strokes.',
      [
        'Let only a few millimetres of the pick show past your thumb. More than that and it snags; less and it slips.',
        'Angle the pick slightly so its edge glides over the string. Play the same note with down and up strokes and listen: if you can tell which is which, the up stroke is usually too shallow.',
      ],
      [
        'Down and up strokes sound the same',
        'The pick has not rotated after a minute',
        'Your wrist moves, not your elbow',
      ],
    ],
    [
      'گرفتن پیک',
      'صدای یکنواخت از ضربهٔ پایین و بالا بگیر.',
      [
        'فقط چند میلی‌متر از نوک پیک از شست بیرون باشد. بیشتر از آن گیر می‌کند و کمتر از آن لیز می‌خورد.',
        'پیک را کمی زاویه بده تا لبه‌اش روی سیم سُر بخورد. یک نت را با ضربهٔ پایین و بالا بزن و گوش کن: اگر فرقشان معلوم است، معمولاً ضربهٔ بالا سطحی است.',
      ],
      ['ضربهٔ پایین و بالا یک صدا دارند', 'پیک بعد از یک دقیقه نچرخیده', 'مچ حرکت می‌کند نه آرنج'],
    ],
  ),
  L(
    'reading-tab',
    'foundations',
    1,
    ['c-major-open', 'bass-root-fifth'],
    [
      'Reading tablature',
      'Read string, fret and timing from a tab.',
      [
        'Six lines are the six strings, with the thinnest on top. A number is the fret to press; 0 is an open string. Numbers stacked vertically are played together.',
        'Spacing shows order, not exact duration, so count along with the beat numbers above the staff. In this app the cursor follows the beat for you while you practise.',
      ],
      ['You can play a one-bar tab without stopping', 'You count the beat out loud while reading'],
    ],
    [
      'خواندن تبلچر',
      'سیم، فرت و زمان را از روی تب بخوان.',
      [
        'شش خط همان شش سیم‌اند و نازک‌ترین سیم بالاست. عدد یعنی فرتی که می‌گیری و صفر یعنی سیم باز. عددهای روی هم با هم نواخته می‌شوند.',
        'فاصلهٔ عددها ترتیب را نشان می‌دهد نه مدت دقیق را، پس با شمارهٔ ضرب‌های بالای خط‌ها بشمار. در این برنامه هنگام تمرین نشانگر همراه ضرب حرکت می‌کند.',
      ],
      ['یک میزان تب را بدون توقف می‌زنی', 'هنگام خواندن ضرب را بلند می‌شماری'],
    ],
  ),
  L(
    'practice-habit',
    'foundations',
    1,
    ['quarter-pulse'],
    [
      'How to practise',
      'Turn fifteen minutes into measurable progress.',
      [
        'Pick a tempo where you can play three clean repetitions in a row. Raise it by a few BPM only after that. Repeating mistakes at full speed trains the mistakes.',
        'Short daily sessions beat one long weekend session because motor memory settles between sessions. Stop if you feel sharp pain or tingling; dull fingertip soreness in the first weeks is normal.',
      ],
      ['You know your clean tempo for one exercise', 'You practised on three different days this week'],
    ],
    [
      'چطور تمرین کنیم',
      'پانزده دقیقه را به پیشرفت قابل اندازه‌گیری تبدیل کن.',
      [
        'تمپویی انتخاب کن که سه بار پشت سر هم تمیز بزنی. فقط بعد از آن چند BPM بالا برو. تکرار اشتباه با سرعت کامل، همان اشتباه را تمرین می‌دهد.',
        'تمرین کوتاه روزانه از یک جلسهٔ طولانی آخر هفته بهتر است، چون حافظهٔ حرکتی بین جلسه‌ها جا می‌افتد. با درد تیز یا گزگز دست نگه‌دار؛ سوزش خفیف سر انگشت در هفته‌های اول طبیعی است.',
      ],
      ['تمپوی تمیز خودت را در یک تمرین می‌دانی', 'این هفته در سه روز متفاوت تمرین کردی'],
    ],
  ),

  L(
    'pulse',
    'rhythm',
    1,
    ['quarter-pulse', 'open-strings'],
    [
      'Locking to a click',
      'Play quarter notes that hide the metronome.',
      [
        'When your note and the click land together the click seems to disappear. If you hear a flam, you are early or late. The report after each take tells you which, in milliseconds.',
        'Tap your foot and keep it going through mistakes. The pulse belongs to your body; your hands just decorate it.',
      ],
      ['Average timing error under 25 ms', 'Your foot never stops during the take'],
    ],
    [
      'قفل شدن روی مترونوم',
      'سیاه‌هایی بزن که صدای مترونوم را پنهان کنند.',
      [
        'وقتی نت تو و کلیک با هم بنشینند انگار کلیک ناپدید می‌شود. اگر دو صدای چسبیده می‌شنوی، زود یا دیر زده‌ای. گزارش بعد از هر اجرا مقدارش را به میلی‌ثانیه می‌گوید.',
        'با پا ضرب بگیر و حتی هنگام اشتباه قطعش نکن. ضرب در بدن توست و دست‌ها فقط تزئینش می‌کنند.',
      ],
      ['میانگین خطای زمانی زیر ۲۵ میلی‌ثانیه', 'پایت در طول اجرا نمی‌ایستد'],
    ],
  ),
  L(
    'subdivide',
    'rhythm',
    2,
    ['eighth-rests', 'syncopation'],
    [
      'Subdivision and rests',
      'Place notes between the beats and keep silence in time.',
      [
        'Count “one and two and”. Your picking hand keeps swinging on every count, but only touches the string where a note is written. The missed strokes keep you in time through the rests.',
        'A rest is an event too: stop the string with either hand exactly where the silence starts.',
      ],
      ['Rests are silent, not ringing', 'Your hand keeps moving through the gaps'],
    ],
    [
      'تقسیم ضرب و سکوت',
      'نت‌ها را بین ضرب‌ها بنشان و سکوت را هم سر وقت نگه دار.',
      [
        'بشمار «یک و دو و». دست مضراب روی هر شمارش حرکت می‌کند ولی فقط جایی که نت هست به سیم می‌خورد. همین ضربه‌های خالی تو را در سکوت‌ها سر وقت نگه می‌دارند.',
        'سکوت هم یک اتفاق است: سیم را دقیقاً همان‌جا که سکوت شروع می‌شود با یکی از دست‌ها خفه کن.',
      ],
      ['سکوت‌ها واقعاً ساکت‌اند', 'دست در فاصله‌ها از حرکت نمی‌ایستد'],
    ],
  ),
  L(
    'palm-muting',
    'rhythm',
    2,
    ['palm-mute', 'power-riff'],
    [
      'Palm muting',
      'Control how tight or open a riff sounds.',
      [
        'Rest the edge of your picking hand on the strings right where they leave the bridge. A few millimetres forward chokes the note, a few back lets it ring. Find the spot where pitch is clear but sustain is short.',
        'Keep the hand down between muted notes and lift it only for accents. The contrast between muted and open notes is what makes a riff move.',
      ],
      ['Muted notes still have a clear pitch', 'Accents are louder than muted notes every time'],
    ],
    [
      'پالم میوت',
      'بسته یا باز بودن صدای ریف را کنترل کن.',
      [
        'لبهٔ کف دست مضراب را درست جایی بگذار که سیم از خرک جدا می‌شود. چند میلی‌متر جلوتر نت خفه می‌شود و چند میلی‌متر عقب‌تر باز می‌ماند. جایی را پیدا کن که نت معلوم باشد ولی کشش کوتاه بماند.',
        'بین نت‌های میوت دست را بالا نیاور و فقط برای تأکیدها بردار. تضاد نت بسته و باز است که ریف را زنده می‌کند.',
      ],
      ['نت‌های میوت هنوز زیروبمی روشن دارند', 'تأکیدها همیشه بلندتر از میوت‌ها هستند'],
    ],
  ),
  L(
    'sixteenths',
    'rhythm',
    4,
    ['funk-16', 'gallop'],
    [
      'Sixteenth-note grooves',
      'Keep a constant sixteenth motion and choose what sounds.',
      [
        'Funk and metal gallops share one idea: the picking hand is a clock running in sixteenths. The fretting hand decides which strokes ring, by pressing or just touching the strings.',
        'Practise the motion on muted strings first until it is boring, then add the notes. If the groove rushes, the mistake is nearly always before a rest, not after it.',
      ],
      ['Timing spread under 20 ms', 'You can talk while playing the muted version'],
    ],
    [
      'گرووهای دولاچنگ',
      'حرکت دولاچنگ را ثابت نگه دار و انتخاب کن کدام ضربه صدا بدهد.',
      [
        'فانک و گالوپ متال یک ایده دارند: دست مضراب ساعتی است که با دولاچنگ کار می‌کند. دست چپ با فشار دادن یا فقط لمس سیم تصمیم می‌گیرد کدام ضربه صدا بدهد.',
        'اول حرکت را روی سیم‌های خفه تمرین کن تا کاملاً عادی شود، بعد نت‌ها را اضافه کن. اگر گروو جلو می‌افتد، خطا تقریباً همیشه قبل از سکوت است نه بعد از آن.',
      ],
      ['پراکندگی زمانی زیر ۲۰ میلی‌ثانیه', 'نسخهٔ میوت را هنگام حرف زدن می‌زنی'],
    ],
  ),

  L(
    'first-chords',
    'chords',
    1,
    ['em-am', 'g-c-d'],
    [
      'First open chords',
      'Play Em, Am, C, G and D with every string ringing.',
      [
        'Curl your fingers so each one touches only its own string. Pick the chord one string at a time and fix the first dull string you find before moving on.',
        'Some strings are left out on purpose: D starts from the fourth string, Am and C from the fifth. Aim the pick, do not just swing at all six.',
      ],
      ['Every string of all five chords rings', 'You skip the right bass strings'],
    ],
    [
      'اولین آکوردهای باز',
      'Em، Am، C، G و D را طوری بگیر که همهٔ سیم‌ها صدا بدهند.',
      [
        'انگشت‌ها را خم کن تا هر کدام فقط سیم خودش را لمس کند. آکورد را سیم‌به‌سیم بزن و اولین سیم خفه را قبل از ادامه درست کن.',
        'بعضی سیم‌ها عمداً زده نمی‌شوند: D از سیم چهارم و Am و C از سیم پنجم شروع می‌شوند. پیک را نشانه بگیر، نه اینکه به هر شش سیم بزنی.',
      ],
      ['همهٔ سیم‌های پنج آکورد صدا می‌دهند', 'سیم‌های بمِ اضافی را درست رد می‌کنی'],
    ],
    { root: 7, chord: 'maj' },
  ),
  L(
    'fast-changes',
    'chords',
    2,
    ['g-c-d', 'pop-loop'],
    [
      'Changing on time',
      'Arrive at the next chord on the beat.',
      [
        'Look for anchor fingers: ones that stay, or slide along the same string, between two shapes. From C to Am only one finger moves.',
        'If you are late, release the old chord half a beat earlier rather than delaying the new one. Listeners forgive a short open-string moment; they notice a late downbeat.',
      ],
      ['Transition delay under 60 ms', 'Four bars without a gap in the strumming'],
    ],
    [
      'تعویض سر وقت',
      'روی ضرب به آکورد بعدی برس.',
      [
        'دنبال انگشت لنگر باش: انگشتی که بین دو فرم می‌ماند یا روی همان سیم سُر می‌خورد. از C به Am فقط یک انگشت جابه‌جا می‌شود.',
        'اگر دیر می‌رسی، آکورد قبلی را نیم ضرب زودتر رها کن و آکورد جدید را عقب نینداز. شنونده لحظهٔ کوتاه سیم باز را می‌بخشد ولی ضربِ یکِ دیررسیده را می‌فهمد.',
      ],
      ['تأخیر تعویض زیر ۶۰ میلی‌ثانیه', 'چهار میزان بدون وقفه در استرام'],
    ],
    { root: 0, chord: 'maj' },
  ),
  L(
    'barre',
    'chords',
    2,
    ['f-barre', 'barre-move'],
    [
      'Barre chords',
      'Hold a barre without cramping.',
      [
        'Roll your index finger slightly onto its bony side and pull back with your arm instead of squeezing with your thumb. You only need the barre to press the strings no other finger covers.',
        'Learn the E shape and the A shape. With the root on the sixth or fifth string they give you every major and minor chord on the neck.',
      ],
      [
        'The first, second and sixth strings ring in F',
        'You can hold the shape for four bars',
        'You can find Bb and B without counting frets',
      ],
    ],
    [
      'آکورد باره',
      'باره را بدون گرفتگی دست نگه دار.',
      [
        'انگشت اشاره را کمی به پهلوی استخوانی‌اش بچرخان و به‌جای فشار شست، با بازو به عقب بکش. باره فقط باید سیم‌هایی را بگیرد که انگشت دیگری رویشان نیست.',
        'فرم E و فرم A را یاد بگیر. با پایه روی سیم ششم یا پنجم، همهٔ آکوردهای ماژور و مینور دسته را داری.',
      ],
      [
        'سیم‌های اول، دوم و ششم در F صدا می‌دهند',
        'فرم را چهار میزان نگه می‌داری',
        'Bb و B را بدون شمردن فرت پیدا می‌کنی',
      ],
    ],
    { root: 5, chord: 'maj' },
  ),
  L(
    'progressions',
    'chords',
    2,
    ['pop-loop'],
    [
      'Progressions that work',
      'Understand why the same four chords fill so many songs.',
      [
        'Number the chords of a key: I ii iii IV V vi. Songs are patterns of those numbers, so I–V–vi–IV is G D Em C in G and C G Am F in C.',
        'V wants to go home to I, IV steps away gently, vi is the sad twin of I. Change one chord in a loop you like and listen to how the pull changes.',
      ],
      ['You can play I–V–vi–IV in two keys', 'You can hear which chord feels like home'],
    ],
    [
      'پروگرشن‌هایی که جواب می‌دهند',
      'بفهم چرا چهار آکورد ثابت این همه آهنگ ساخته‌اند.',
      [
        'آکوردهای تنالیته را شماره بزن: I ii iii IV V vi. آهنگ‌ها الگوهایی از همین شماره‌ها هستند؛ I–V–vi–IV در G می‌شود G D Em C و در C می‌شود C G Am F.',
        'V می‌خواهد به خانه یعنی I برگردد، IV آرام فاصله می‌گیرد و vi نسخهٔ غمگین I است. در لوپی که دوست داری یک آکورد را عوض کن و ببین کشش چه تغییری می‌کند.',
      ],
      ['I–V–vi–IV را در دو تنالیته می‌زنی', 'می‌شنوی کدام آکورد حس خانه می‌دهد'],
    ],
    { root: 7, scale: 'major' },
  ),

  L(
    'pentatonic',
    'lead',
    2,
    ['am-pentatonic'],
    [
      'The minor pentatonic box',
      'Own one position well enough to improvise in it.',
      [
        'Five notes, two per string, and none of them clash with a minor or blues backing. That is why nearly every rock solo starts here.',
        'Find the roots inside the box first. Phrases that end on a root sound finished; phrases that end elsewhere ask a question. Alternate the two.',
      ],
      ['You can play it up and down at 100 BPM', 'You can point at every A in the box'],
    ],
    [
      'باکس پنتاتونیک مینور',
      'یک پوزیشن را آن‌قدر بلد باش که در آن بداهه بزنی.',
      [
        'پنج نت، دو نت روی هر سیم، و هیچ‌کدام با همراهی مینور یا بلوز ناسازگار نیست. برای همین تقریباً هر سولوی راک از اینجا شروع می‌شود.',
        'اول پایه‌ها را داخل باکس پیدا کن. جمله‌ای که روی پایه تمام شود کامل به نظر می‌رسد و جمله‌ای که جای دیگر بایستد سؤال می‌پرسد. این دو را یکی در میان بزن.',
      ],
      ['بالا و پایین را با ۱۰۰ BPM می‌زنی', 'همهٔ نت‌های A را در باکس نشان می‌دهی'],
    ],
    { root: 9, scale: 'minorPentatonic' },
  ),
  L(
    'hammer-pull',
    'lead',
    2,
    ['hammer-ons', 'pull-offs'],
    [
      'Hammer-ons and pull-offs',
      'Sound notes with the fretting hand alone.',
      [
        'A hammer-on lands fast, right behind the fret, from about a centimetre away. Speed matters more than strength.',
        'A pull-off is a small pluck: the finger moves slightly downward as it leaves so the lower note speaks. Have the lower finger already in place before you pull.',
      ],
      ['Slurred notes are nearly as loud as picked ones', 'No extra open strings ring'],
    ],
    [
      'همر آن و پول آف',
      'نت را فقط با دست چپ به صدا دربیاور.',
      [
        'همر آن از حدود یک سانتی‌متری، سریع و درست پشت فرت فرود می‌آید. سرعت از قدرت مهم‌تر است.',
        'پول آف یک چیدن کوچک است: انگشت هنگام جدا شدن کمی رو به پایین می‌کشد تا نت پایین‌تر صدا بدهد. انگشتِ نت پایین‌تر باید از قبل سر جایش باشد.',
      ],
      ['نت‌های لگاتو تقریباً هم‌اندازهٔ نت‌های پیک‌خورده صدا دارند', 'سیم باز اضافه‌ای صدا نمی‌دهد'],
    ],
    { root: 9, scale: 'minorPentatonic' },
  ),
  L(
    'slides',
    'lead',
    2,
    ['slides'],
    [
      'Slides',
      'Connect positions without a gap.',
      [
        'Keep pressure on while you travel and look at the destination fret, not at your finger. Aim to arrive on the beat; the journey happens just before it.',
        'Slides are also a map: sliding from the fifth to the seventh fret on the third string takes you from the first pentatonic box to the second.',
      ],
      ['The note never dies on the way', 'You land in tune without overshooting'],
    ],
    [
      'اسلاید',
      'پوزیشن‌ها را بدون فاصله به هم وصل کن.',
      [
        'در طول مسیر فشار را نگه دار و به فرت مقصد نگاه کن نه به انگشتت. هدف این است که روی ضرب برسی و خود حرکت کمی قبل از آن باشد.',
        'اسلاید یک نقشه هم هست: سُر خوردن از فرت پنجم به هفتم روی سیم سوم تو را از باکس اول پنتاتونیک به باکس دوم می‌برد.',
      ],
      ['نت در مسیر قطع نمی‌شود', 'بدون رد کردن فرت دقیق فرود می‌آیی'],
    ],
    { root: 9, scale: 'minorPentatonic' },
  ),
  L(
    'bending',
    'lead',
    3,
    ['bends'],
    [
      'Bending in tune',
      'Reach the target pitch every time.',
      [
        'Push with three fingers together and turn the wrist; one finger alone tires and goes flat. Your thumb over the top of the neck gives leverage.',
        'Play the target note first, two frets up, sing it, then bend until it matches. The pitch report shows how many cents you missed by. Within ten cents sounds in tune to most ears.',
      ],
      ['Pitch error under 15 cents', 'Neighbouring strings stay quiet'],
    ],
    [
      'بند کوک',
      'هر بار به نت هدف برس.',
      [
        'با سه انگشت با هم فشار بده و مچ را بچرخان؛ یک انگشت تنها خسته می‌شود و کم می‌آورد. شست روی لبهٔ بالای دسته اهرم می‌سازد.',
        'اول نت هدف را دو فرت بالاتر بزن، با صدا بخوانش، بعد آن‌قدر بند کن تا یکی شوند. گزارش زیروبمی نشان می‌دهد چند سنت خطا داشتی. زیر ده سنت برای بیشتر گوش‌ها کوک است.',
      ],
      ['خطای زیروبمی زیر ۱۵ سنت', 'سیم‌های کناری ساکت می‌مانند'],
    ],
    { root: 9, scale: 'blues' },
  ),
  L(
    'vibrato',
    'lead',
    3,
    ['vibrato'],
    [
      'Vibrato',
      'Make held notes sing evenly.',
      [
        'Vibrato is a series of tiny equal bends. Start the note straight, wait a moment, then move. Always return to the original pitch or the note will sound sharp.',
        'Practise in time: two pulses per beat at 60 BPM, then three, then four. Even beats wide.',
      ],
      ['The width stays constant for four beats', 'You can choose slow or fast on purpose'],
    ],
    [
      'ویبراتو',
      'نت کشیده را یکنواخت به آواز درآور.',
      [
        'ویبراتو مجموعه‌ای از بندهای خیلی کوچک و برابر است. نت را صاف شروع کن، کمی صبر کن و بعد حرکت بده. همیشه به نت اصلی برگرد وگرنه نت زیر شنیده می‌شود.',
        'با ضرب تمرین کن: در ۶۰ BPM دو موج در هر ضرب، بعد سه، بعد چهار. یکنواختی از پهنا مهم‌تر است.',
      ],
      ['پهنا در چهار ضرب ثابت می‌ماند', 'آگاهانه آرام یا سریع می‌زنی'],
    ],
  ),
  L(
    'legato',
    'lead',
    4,
    ['legato-run'],
    [
      'Three-note legato',
      'Play long lines with one pick stroke per string.',
      [
        'Combine hammer-ons over three notes per string. Pick only the first note and let the fretting hand keep the volume level.',
        'The usual flaw is rhythm: slurred notes bunch together. Practise as triplets and accent the picked note so each group has a clear start.',
      ],
      ['Triplets stay even at 80 BPM', 'The third note is as clear as the first'],
    ],
    [
      'لگاتوی سه‌نتی',
      'خط‌های بلند را با یک ضربهٔ پیک در هر سیم بزن.',
      [
        'همر آن را روی سه نت در هر سیم ترکیب کن. فقط نت اول را پیک بزن و بگذار دست چپ بلندی صدا را ثابت نگه دارد.',
        'ایراد معمول ریتم است: نت‌های لگاتو به هم می‌چسبند. به شکل تریوله تمرین کن و نت پیک‌خورده را تأکید بده تا شروع هر گروه روشن باشد.',
      ],
      ['تریوله‌ها در ۸۰ BPM یکنواخت‌اند', 'نت سوم به وضوح نت اول است'],
    ],
    { root: 9, scale: 'dorian' },
  ),

  L(
    'right-hand',
    'fingerstyle',
    2,
    ['pima'],
    [
      'Right-hand fingers',
      'Assign thumb, index, middle and ring to strings.',
      [
        'The letters come from Spanish: p thumb, i index, m middle, a ring. As a starting rule p plays the three bass strings and i, m, a take the third, second and first.',
        'Move from the knuckle and follow through into the palm. If the hand bounces, the movement is coming from the wrist.',
      ],
      ['The melody string is slightly louder than the rest', 'Your hand stays still while the fingers move'],
    ],
    [
      'انگشت‌های دست راست',
      'شست، اشاره، وسط و حلقه را به سیم‌ها بسپار.',
      [
        'حروف از اسپانیایی می‌آیند: p شست، i اشاره، m وسط، a حلقه. قانون شروع: p سه سیم بم را می‌زند و i و m و a به ترتیب سیم سوم، دوم و اول را.',
        'حرکت از بند اول انگشت باشد و به سمت کف دست ادامه پیدا کند. اگر دست بالا و پایین می‌پرد یعنی حرکت از مچ می‌آید.',
      ],
      ['سیم ملودی کمی بلندتر از بقیه است', 'دست ثابت است و فقط انگشت‌ها حرکت می‌کنند'],
    ],
    { root: 9, chord: 'min' },
  ),
  L(
    'alternating-bass',
    'fingerstyle',
    3,
    ['travis'],
    [
      'Alternating bass',
      'Keep the thumb walking while fingers play melody.',
      [
        'The thumb plays every beat, switching between two bass strings like a small drum kit. Get it automatic before adding a single melody note.',
        'Then add one finger at a time: first together with the thumb, then between thumb strokes. Never let the bass wait for the melody.',
      ],
      ['The bass does not stumble when the melody enters', 'You can mute the bass slightly with your palm'],
    ],
    [
      'باس متناوب',
      'شست را مثل قدم زدن نگه دار و با انگشت‌ها ملودی بزن.',
      [
        'شست هر ضرب را می‌زند و مثل یک درام کوچک بین دو سیم بم جابه‌جا می‌شود. قبل از اضافه کردن حتی یک نت ملودی، آن را خودکار کن.',
        'بعد انگشت‌ها را یکی‌یکی اضافه کن: اول همزمان با شست، بعد بین ضربه‌های شست. هیچ‌وقت نگذار باس منتظر ملودی بماند.',
      ],
      ['با ورود ملودی باس نمی‌لنگد', 'می‌توانی باس را با کف دست کمی خفه کنی'],
    ],
    { root: 0, chord: 'maj' },
  ),
  L(
    'classical-tone',
    'fingerstyle',
    3,
    ['classical-study', 'pima'],
    [
      'Tone and free stroke',
      'Shape tone colour with position and angle.',
      [
        'Free stroke lets the finger pass over the next string so chords ring; rest stroke lands on it for a fuller melody. Most arpeggio pieces mix the two.',
        'Playing near the bridge is bright, over the soundhole is round, near the neck is soft. Repeat a phrase in a new place instead of simply louder.',
      ],
      ['You can play one phrase in three colours', 'The top line stands out in the study'],
    ],
    [
      'رنگ صدا و ضربهٔ آزاد',
      'با محل و زاویهٔ انگشت رنگ صدا بساز.',
      [
        'در ضربهٔ آزاد انگشت از روی سیم بعدی رد می‌شود و آکورد باز می‌ماند؛ در ضربهٔ تکیه روی سیم بعدی می‌نشیند و ملودی پرتر می‌شود. بیشتر قطعه‌های آرپژی هر دو را دارند.',
        'نزدیک خرک صدا روشن، روی دهانه گرد و نزدیک دسته نرم است. به‌جای بلندتر زدن، تکرار جمله را جای دیگری بزن.',
      ],
      ['یک جمله را با سه رنگ می‌زنی', 'خط بالایی در اتود برجسته است'],
    ],
    { root: 4, scale: 'minor' },
  ),
  L(
    'arpeggios',
    'fingerstyle',
    2,
    ['arpeggio-major', 'pima'],
    [
      'Arpeggios',
      'Spell a chord one note at a time.',
      [
        'An arpeggio is a chord melted into a line: root, third, fifth and back. Knowing where those notes sit lets you solo through changes instead of over them.',
        'Name each tone as you play it. When you reach the third, listen for the moment the chord becomes major or minor.',
      ],
      [
        'You can name each note as root, third or fifth',
        'No two notes blur together unless you want them to',
      ],
    ],
    [
      'آرپژ',
      'آکورد را نت‌به‌نت هجی کن.',
      [
        'آرپژ آکوردی است که به خط ملودی تبدیل شده: پایه، سوم، پنجم و برگشت. وقتی جای این نت‌ها را بدانی، سولو از دل تعویض آکوردها رد می‌شود نه از رویشان.',
        'هر نت را هنگام زدن نام ببر. وقتی به سوم رسیدی گوش کن چطور آکورد ماژور یا مینور می‌شود.',
      ],
      ['هر نت را پایه، سوم یا پنجم می‌نامی', 'نت‌ها فقط وقتی بخواهی روی هم می‌افتند'],
    ],
    { root: 0, chord: 'maj' },
  ),

  L(
    'intervals',
    'theory',
    1,
    [],
    [
      'Intervals',
      'Hear and name the distance between two notes.',
      [
        'One fret is a semitone. Counting semitones gives every interval: three is a minor third, four a major third, seven a fifth, twelve an octave.',
        'On neighbouring strings a fifth is two frets up, except between the third and second strings, where everything shifts by one. Learn the shapes, then use the ear quiz to attach a sound to each.',
      ],
      ['You can build a fifth from any note', 'You recognise an octave and a fifth by ear'],
    ],
    [
      'فاصله‌ها',
      'فاصلهٔ دو نت را بشنو و نام ببر.',
      [
        'هر فرت یک نیم‌پرده است. با شمردن نیم‌پرده‌ها همهٔ فاصله‌ها ساخته می‌شوند: سه تا سوم کوچک، چهار تا سوم بزرگ، هفت تا پنجم و دوازده تا اکتاو.',
        'روی دو سیم کنار هم، پنجم دو فرت بالاتر است؛ به جز بین سیم سوم و دوم که همه چیز یک فرت جابه‌جا می‌شود. شکل‌ها را یاد بگیر و با کوییز شنوایی به هر کدام یک صدا وصل کن.',
      ],
      ['از هر نتی پنجم می‌سازی', 'اکتاو و پنجم را با گوش می‌شناسی'],
    ],
    { root: 0, scale: 'major' },
  ),
  L(
    'major-scale',
    'theory',
    1,
    ['c-major-open'],
    [
      'The major scale',
      'Build a major scale from any root.',
      [
        'The recipe is whole, whole, half, whole, whole, whole, half. Everything else in Western harmony is measured against it.',
        'Play it on one string to see the pattern, then in position to make it useful. When a melody feels bright and settled, this scale is usually underneath.',
      ],
      ['You can play it on one string from any root', 'You can say which degrees are half steps apart'],
    ],
    [
      'گام ماژور',
      'از هر پایه‌ای گام ماژور بساز.',
      [
        'دستورش این است: پرده، پرده، نیم‌پرده، پرده، پرده، پرده، نیم‌پرده. بقیهٔ هارمونی غربی نسبت به همین گام سنجیده می‌شود.',
        'روی یک سیم بزن تا الگو را ببینی، بعد در پوزیشن بزن تا کاربردی شود. وقتی ملودی روشن و آرام است معمولاً همین گام زیرش است.',
      ],
      ['از هر پایه روی یک سیم می‌زنی', 'می‌گویی کدام درجه‌ها نیم‌پرده فاصله دارند'],
    ],
    { root: 0, scale: 'major' },
  ),
  L(
    'keys-chords',
    'theory',
    2,
    ['pop-loop', 'g-c-d'],
    [
      'Keys and their chords',
      'Know which chords belong together.',
      [
        'Stack every other note of the scale and you get seven chords. In a major key I, IV and V are major; ii, iii and vi are minor; vii is diminished.',
        'To find the key of a song, look for the chord that feels finished, then check that the others fit the pattern. Song Explorer makes the same guess from audio and shows how sure it is.',
      ],
      ['You can list the chords of G and C major', 'You can find the key of a four-chord loop'],
    ],
    [
      'تنالیته و آکوردهایش',
      'بدان کدام آکوردها هم‌خانواده‌اند.',
      [
        'نت‌های گام را یکی در میان روی هم بگذار تا هفت آکورد به دست بیاید. در تنالیتهٔ ماژور I و IV و V ماژور، ii و iii و vi مینور و vii کاسته است.',
        'برای پیدا کردن تنالیتهٔ آهنگ، دنبال آکوردی باش که حس پایان می‌دهد و بعد ببین بقیه در الگو می‌نشینند یا نه. «کاوشگر آهنگ» همین حدس را از روی صدا می‌زند و میزان اطمینانش را هم نشان می‌دهد.',
      ],
      ['آکوردهای G و C ماژور را فهرست می‌کنی', 'تنالیتهٔ یک لوپ چهار آکوردی را پیدا می‌کنی'],
    ],
    { root: 7, scale: 'major' },
  ),
  L(
    'modes',
    'theory',
    3,
    ['a-dorian'],
    [
      'Modes by colour',
      'Hear modes as moods, not finger patterns.',
      [
        'Compare each mode with major or minor and learn the one note that differs. Dorian is minor with a raised sixth, Mixolydian is major with a flat seventh, Lydian is major with a raised fourth.',
        'Loop a single chord and play the mode over it. Lean on the special note: that is where the colour lives.',
      ],
      ['You can name the colour note of three modes', 'You can switch from minor to Dorian on purpose'],
    ],
    [
      'مُدها به‌عنوان رنگ',
      'مُد را به‌عنوان حس بشنو نه الگوی انگشت.',
      [
        'هر مُد را با ماژور یا مینور مقایسه کن و همان یک نت متفاوت را یاد بگیر. دورین مینوری با ششم بالاتر، میکسولیدین ماژوری با هفتم پایین‌تر و لیدین ماژوری با چهارم بالاتر است.',
        'یک آکورد را لوپ کن و مُد را رویش بزن. روی نت خاص مکث کن: رنگ مُد همان‌جاست.',
      ],
      ['نت رنگیِ سه مُد را نام می‌بری', 'آگاهانه از مینور به دورین می‌روی'],
    ],
    { root: 9, scale: 'dorian' },
  ),
  L(
    'ear',
    'theory',
    2,
    [],
    [
      'Training your ear',
      'Recognise chord types without looking.',
      [
        'Start with two choices: major sounds open, minor sounds shaded. Add dominant sevenths, which lean forward, and diminished, which sound unstable.',
        'Sing the root of a chord before you name it. Ten short rounds a day with the ear quiz are worth more than an hour once a week.',
      ],
      ['Eight of ten right in the ear quiz', 'You can sing the root of a strummed chord'],
    ],
    [
      'تربیت گوش',
      'نوع آکورد را بدون نگاه تشخیص بده.',
      [
        'با دو انتخاب شروع کن: ماژور باز و روشن است و مینور سایه‌دار. بعد هفتم دومینانت را اضافه کن که رو به جلو می‌کشد و کاسته را که ناپایدار است.',
        'قبل از نام بردن آکورد، پایه‌اش را بخوان. روزی ده دور کوتاه کوییز شنوایی از یک ساعت در هفته بهتر است.',
      ],
      ['هشت پاسخ درست از ده در کوییز شنوایی', 'پایهٔ آکورد استرام‌شده را می‌خوانی'],
    ],
  ),

  L(
    'alternate-picking',
    'advanced',
    3,
    ['alternate-16', 'chromatic-1234'],
    [
      'Alternate picking speed',
      'Get faster without tension.',
      [
        'Strict down-up motion, small and from the wrist. The pick should travel only as far as needed to clear the string.',
        'Use bursts: four fast notes, then rest on a long one. Bursts teach the hand what fast feels like while the rest lets tension go. Lengthen the burst before raising the tempo.',
      ],
      ['Sixteenths even at 100 BPM', 'Your forearm stays loose'],
    ],
    [
      'سرعت در پیکینگ متناوب',
      'بدون انقباض سریع‌تر شو.',
      [
        'حرکت دقیق پایین و بالا، کوچک و از مچ. پیک فقط باید به اندازهٔ رد شدن از سیم جابه‌جا شود.',
        'از انفجار کوتاه استفاده کن: چهار نت سریع و بعد مکث روی یک نت بلند. انفجار به دست یاد می‌دهد سرعت چه حسی دارد و مکث انقباض را رها می‌کند. قبل از بالا بردن تمپو طول انفجار را بیشتر کن.',
      ],
      ['دولاچنگ‌ها در ۱۰۰ BPM یکنواخت‌اند', 'ساعد شل می‌ماند'],
    ],
  ),
  L(
    'string-skipping',
    'advanced',
    3,
    ['string-skip'],
    [
      'String skipping',
      'Jump strings cleanly to escape scale patterns.',
      [
        'Leaving out a string turns a predictable scale into wide, vocal-sounding intervals. The difficulty is noise: the string you jump over must stay silent.',
        'Mute with the tip of the fretting finger touching the string below and the palm resting on the strings above. Practise slowly enough to hear unwanted noise.',
      ],
      ['No stray strings in the recording', 'Wide jumps stay in time'],
    ],
    [
      'پرش سیم',
      'تمیز از روی سیم بپر تا از الگوی گام بیرون بیایی.',
      [
        'رد کردن یک سیم گام قابل پیش‌بینی را به فاصله‌های باز و آوازی تبدیل می‌کند. سختی کار نویز است: سیمی که از رویش می‌پری باید ساکت بماند.',
        'با نوک انگشت چپ سیم پایینی را لمس کن و کف دست راست را روی سیم‌های بالایی بگذار. آن‌قدر آرام تمرین کن که نویز ناخواسته را بشنوی.',
      ],
      ['سیم اضافه‌ای در ضبط شنیده نمی‌شود', 'پرش‌های بلند سر وقت می‌مانند'],
    ],
    { root: 9, scale: 'minorPentatonic' },
  ),
  L(
    'sweeping',
    'advanced',
    4,
    ['sweep-3', 'sweep-5'],
    [
      'Sweep picking',
      'Rake through arpeggios with separate notes.',
      [
        'The pick falls through the strings in one continuous motion, like a slow strum, while the fretting hand releases each note as the next begins. If notes overlap you hear a chord, not an arpeggio.',
        'Start with three strings, far slower than feels necessary. The turnaround at the top is where timing breaks, so loop just that part.',
      ],
      ['Notes are separated, not strummed', 'The top note lands on the beat'],
    ],
    [
      'سوییپ پیکینگ',
      'آرپژ را با نت‌های جدا از هم جارو کن.',
      [
        'پیک با یک حرکت پیوسته مثل استرام آهسته از سیم‌ها پایین می‌افتد و دست چپ هر نت را با شروع نت بعدی رها می‌کند. اگر نت‌ها روی هم بمانند آکورد می‌شنوی نه آرپژ.',
        'با سه سیم و خیلی آهسته‌تر از چیزی که لازم به نظر می‌رسد شروع کن. زمان‌بندی در نقطهٔ برگشت بالا خراب می‌شود، پس همان قسمت را لوپ کن.',
      ],
      ['نت‌ها جدا هستند نه استرام', 'بالاترین نت روی ضرب می‌نشیند'],
    ],
    { root: 9, chord: 'min' },
  ),
]

export const lessonById = (id: string | undefined): Lesson | undefined => LESSONS.find((l) => l.id === id)
