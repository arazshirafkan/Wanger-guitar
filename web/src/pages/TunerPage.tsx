import { Minus, Play, Plus, Square } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Yin } from '@/dsp/pitch'
import { hzToMidi, median } from '@/dsp/util'
import { InputError } from '@/engine/host'
import { useT } from '@/i18n'
import { useSettings } from '@/lib/settings'
import { noteName, pcName } from '@/lib/theory'
import { playNotes, startMetronome } from '@/ui/audio'
import { Button, cx, IconButton, Notice, Page, Section, Slider } from '@/ui/kit'
import { TuningPicker, useTuning } from '@/ui/useTuning'

/** Continuous pitch from the microphone, independent of the studio engine. */
function useLivePitch(on: boolean, deviceId: string, onError: (e: InputError) => void) {
  const [hz, setHz] = useState(0)
  const err = useRef(onError)
  useEffect(() => {
    err.current = onError
  })
  useEffect(() => {
    if (!on) return
    let stop = false
    let raf = 0
    let stream: MediaStream | null = null
    const ctx = new AudioContext()
    void (async () => {
      try {
        if (!navigator.mediaDevices) throw new InputError('unsupported')
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            ...(deviceId ? { deviceId } : {}),
            echoCancellation: false,
            noiseSuppression: false,
            autoGainControl: false,
          },
        })
      } catch (e) {
        if (!stop)
          err.current(
            e instanceof InputError
              ? e
              : new InputError(
                  e instanceof DOMException && e.name === 'NotAllowedError' ? 'denied' : 'notFound',
                ),
          )
        return
      }
      if (stop) {
        stream.getTracks().forEach((t) => t.stop())
        return
      }
      void ctx.resume() // Safari may keep it asleep until the microphone is allowed
      const an = ctx.createAnalyser()
      an.fftSize = 8192
      ctx.createMediaStreamSource(stream).connect(an)
      const buf = new Float32Array(an.fftSize)
      const yin = new Yin(ctx.sampleRate, 26, 1000)
      const recent: number[] = []
      let last = 0
      const tick = (now: number) => {
        raf = requestAnimationFrame(tick)
        if (now - last < 50) return
        last = now
        an.getFloatTimeDomainData(buf)
        const r = yin.detect(buf, Math.max(0, buf.length - yin.window))
        if (r.confidence > 0.9) {
          recent.push(r.hz)
          if (recent.length > 5) recent.shift()
          setHz(median(recent))
        } else if (recent.length && r.confidence < 0.6) {
          recent.shift()
          if (!recent.length) setHz(0)
        }
      }
      raf = requestAnimationFrame(tick)
    })()
    return () => {
      stop = true
      cancelAnimationFrame(raf)
      stream?.getTracks().forEach((t) => t.stop())
      void ctx.close()
      setHz(0)
    }
  }, [on, deviceId])
  return hz
}

export default function TunerPage() {
  const t = useT()
  const s = useSettings()
  const tuning = useTuning()
  const [on, setOn] = useState(false)
  const [error, setError] = useState<InputError | null>(null)
  const hz = useLivePitch(on, s.inputId, (e) => {
    setError(e)
    setOn(false)
  })
  const midi = hz ? hzToMidi((hz * 440) / s.a4) : null
  const target =
    midi === null ? null : tuning.reduce((a, b) => (Math.abs(b - midi) < Math.abs(a - midi) ? b : a))
  // far from every string: show the nearest note instead of a misleading string target
  const ref = midi === null ? null : Math.abs(target! - midi) > 3 ? Math.round(midi) : target!
  const cents = midi === null ? 0 : (midi - ref!) * 100
  const ok = midi !== null && Math.abs(cents) <= 5
  return (
    <Page title={t('tuner.title')} lead={t('tuner.lead')}>
      <div className="grid gap-10 lg:grid-cols-[1.4fr_1fr]">
        <section aria-label={t('tuner.title')}>
          <div className="panel px-5 py-7">
            <div className="flex min-h-32 flex-col items-center" aria-live="off">
              <span className={cx('ltr text-6xl font-bold', ok ? 'text-accent' : 'text-text')}>
                {ref === null ? '–' : pcName(ref)}
              </span>
              <span className="ltr num mt-2 text-sm text-muted">
                {midi === null
                  ? on
                    ? t('tuner.waiting')
                    : t('tuner.off')
                  : `${hz.toFixed(1)} Hz  ${cents >= 0 ? '+' : ''}${cents.toFixed(0)} cents`}
              </span>
            </div>
            <svg viewBox="0 0 400 46" className="mt-3 w-full" aria-hidden>
              {Array.from({ length: 21 }, (_, i) => (
                <line
                  key={i}
                  x1={20 + i * 18}
                  x2={20 + i * 18}
                  y1={i % 5 ? 18 : 10}
                  y2="30"
                  stroke={i === 10 ? 'var(--accent)' : 'var(--muted)'}
                  strokeWidth={i === 10 ? 3 : 1.4}
                />
              ))}
              {midi !== null && (
                <path
                  d={`M${200 + Math.max(-50, Math.min(50, cents)) * 3.6} 32l7 12h-14z`}
                  fill={ok ? 'var(--accent)' : 'var(--warn)'}
                />
              )}
            </svg>
            <p className="min-h-6 text-center text-sm" role="status">
              {midi === null ? '' : ok ? t('tuner.inTune') : cents < 0 ? t('tuner.up') : t('tuner.down')}
            </p>
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <Button
              variant={on ? 'plain' : 'primary'}
              onClick={() => {
                setError(null)
                setOn(!on)
              }}
            >
              {on ? t('tuner.stop') : t('tuner.start')}
            </Button>
            <div className="flex gap-1" dir="ltr" role="group" aria-label={t('tuner.reference')}>
              {tuning.map((m, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => playNotes([m])}
                  className={cx(
                    'h-9 min-w-10 rounded-md border px-2 text-sm',
                    ref === m && midi !== null
                      ? 'border-accent text-accent'
                      : 'border-line hover:border-muted',
                  )}
                >
                  {noteName(m)}
                </button>
              ))}
            </div>
          </div>
          {error && (
            <div className="mt-3">
              <Notice tone="error">{t(`input.${error.code}`)}</Notice>
            </div>
          )}
          <div className="mt-5 flex flex-wrap items-end gap-4">
            <TuningPicker />
            <div className="w-44">
              <Slider
                label={t('tuner.a4')}
                value={s.a4}
                min={430}
                max={450}
                suffix=" Hz"
                onChange={(a4) => s.set({ a4 })}
              />
            </div>
          </div>
        </section>
        <Metronome />
      </div>
    </Page>
  )
}

export function Metronome() {
  const t = useT()
  const [bpm, setBpm] = useState(90)
  const [beats, setBeats] = useState(4)
  const [sub, setSub] = useState(1)
  const [beat, setBeat] = useState(-1)
  const [running, setRunning] = useState(false)
  const live = useRef({ bpm, beats, subdivision: sub })
  const taps = useRef<number[]>([])
  useEffect(() => {
    live.current = { bpm, beats, subdivision: sub }
  }, [bpm, beats, sub])
  useEffect(() => {
    if (!running) return
    const stop = startMetronome(() => live.current, setBeat)
    return () => {
      stop()
      setBeat(-1)
    }
  }, [running])
  const clampBpm = (v: number) => Math.max(30, Math.min(260, Math.round(v)))
  return (
    <Section title={t('metronome.title')}>
      <div className="panel p-5">
        <div className="mb-3 flex justify-center gap-2.5" dir="ltr" aria-hidden>
          {Array.from({ length: beats }, (_, i) => (
            <span
              key={i}
              className={cx(
                'size-4 rounded-full border',
                beat === i ? (i === 0 ? 'border-warn bg-warn' : 'border-accent bg-accent') : 'border-line',
              )}
            />
          ))}
        </div>
        <div className="flex items-center justify-center gap-3" dir="ltr">
          <IconButton label={t('metronome.slower')} onClick={() => setBpm(clampBpm(bpm - 1))}>
            <Minus />
          </IconButton>
          <span className="num w-28 text-center text-4xl font-bold">{bpm}</span>
          <IconButton label={t('metronome.faster')} onClick={() => setBpm(clampBpm(bpm + 1))}>
            <Plus />
          </IconButton>
        </div>
        <Slider label="BPM" value={bpm} min={30} max={260} onChange={setBpm} />
        <div className="mt-4 grid grid-cols-2 gap-4">
          <Slider label={t('metronome.beats')} value={beats} min={1} max={12} onChange={setBeats} />
          <Slider label={t('metronome.subdivision')} value={sub} min={1} max={4} onChange={setSub} />
        </div>
        <div className="mt-4 flex gap-2">
          <Button variant="primary" onClick={() => setRunning(!running)}>
            {running ? <Square className="size-4" /> : <Play className="size-4" />}
            {running ? t('common.stop') : t('common.start')}
          </Button>
          <Button
            onClick={() => {
              const now = performance.now()
              taps.current = [...taps.current.filter((x) => now - x < 2500), now].slice(-6)
              const n = taps.current.length
              if (n > 2) setBpm(clampBpm((60000 * (n - 1)) / (now - taps.current[0]!)))
            }}
          >
            {t('metronome.tap')}
          </Button>
        </div>
      </div>
    </Section>
  )
}
