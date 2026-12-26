import { ArrowRight, Circle, Headphones, Minus, Plus, Square } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'
import { exerciseBeats, exerciseById, expectedNotes, parseTab, tuningFor } from '@/content/exercises'
import type { PerformanceReport } from '@/dsp/performance'
import { makeProject, makeRegion, makeTrack } from '@/engine/factory'
import { host, InputError, OutputError } from '@/engine/host'
import { useFormat, useT } from '@/i18n'
import type { AssetMeta } from '@/lib/db'
import { nextTempo } from '@/lib/dna'
import { logError } from '@/lib/errors'
import { useSettings } from '@/lib/settings'
import { useLibrary } from '@/store/library'
import { Button, cx, Empty, IconButton, Notice, Page, Section, Slider, toast, Toggle } from '@/ui/kit'
import { Report } from '@/ui/Report'
import { TabView } from '@/ui/TabView'
import { runJob } from '@/workers/client'
import { trackNames } from './create'

type Phase = 'idle' | 'listening' | 'recording' | 'analysing' | 'done'

export default function Runner() {
  const { id } = useParams()
  const t = useT()
  const { lang } = useFormat()
  const [q] = useSearchParams()
  const s = useSettings()
  const lib = useLibrary()
  const e = exerciseById(id)
  const [bpm, setBpm] = useState(() => Math.max(30, Math.min(260, Number(q.get('bpm')) || e?.bpm || 80)))
  const [guide, setGuide] = useState(false)
  const [phase, setPhase] = useState<Phase>('idle')
  const [result, setResult] = useState<{ report: PerformanceReport; asset: AssetMeta } | null>(null)
  const [error, setError] = useState<InputError | null>(null)
  const [level, setLevel] = useState(0)
  const phaseRef = useRef<Phase>('idle')
  const go = (p: Phase) => {
    phaseRef.current = p
    setPhase(p)
  }
  const clock = useRef({ at: 0, pos: -99 })
  useEffect(
    () =>
      host.onMeters((m) => {
        clock.current = { at: performance.now(), pos: m.position }
        setLevel(Math.max(...m.input))
      }),
    [],
  )
  useEffect(
    () => () => {
      if (phaseRef.current === 'recording') void host.stopRecording()
      host.stop()
      host.closeInput()
    },
    [],
  )
  const beat = useCallback(() => {
    if (phaseRef.current !== 'listening' && phaseRef.current !== 'recording') return null
    // meters arrive 30 times a second; interpolate, and subtract output latency so the cursor matches the sound
    const lat = host.reportedLatency
    const p = clock.current.pos + (performance.now() - clock.current.at) / 1000 - lat.base - lat.output
    return (p * bpm) / 60
  }, [bpm])

  if (!e)
    return (
      <Page title={t('notFound.title')}>
        <Empty title={t('notFound.title')} body={t('notFound.exercise')} />
      </Page>
    )
  const total = (exerciseBeats(e) * 60) / bpm
  const tuning = tuningFor(e)

  const start = async (record: boolean) => {
    setError(null)
    setResult(null)
    const p = makeProject('practice', 'custom', trackNames(t), s.sampleRate)
    const sound = !record || guide
    const notes = parseTab(e).flatMap((n) =>
      n.notes.map((x) => ({
        time: (n.beat * 60) / bpm,
        duration: (n.beats * 60) / bpm,
        midi: tuning[x.string]! + x.fret + (n.technique === 'b' ? 2 : 0),
        velocity: 0.75,
      })),
    )
    const track = makeTrack('guide', 'instrument', 'guitar', 0, {
      instrument: 'guitar',
      volumeDb: record ? -10 : -2,
      regions: sound ? [makeRegion({ start: 0, duration: total + 1, notes })] : [],
    })
    const project = { ...p, bpm, metronome: true, tracks: [track] }
    try {
      await host.start(s.sampleRate, s.outputId || undefined)
      host.setProject(project)
      if (record) {
        await host.openInput({ deviceId: s.inputId || undefined, mode: s.inputMode })
        host.startRecording({ name: e[lang], from: 0, mode: s.inputMode })
      }
      host.play(-(60 / bpm) * 4)
      go(record ? 'recording' : 'listening')
    } catch (err) {
      host.stop()
      if (err instanceof InputError) setError(err)
      else {
        logError(err)
        toast(t(err instanceof OutputError ? 'output.silent' : 'runner.failed'), 'error')
      }
      go('idle')
    }
  }
  const finish = async () => {
    if (phaseRef.current === 'listening') {
      host.stop()
      go('idle')
      return
    }
    if (phaseRef.current !== 'recording') return
    go('analysing')
    try {
      const r = await host.stopRecording()
      host.stop()
      host.closeInput()
      const played = r ? r.at + r.asset.length / r.asset.sampleRate : 0
      if (!r || played < 2) {
        toast(t('runner.tooShort'))
        go('idle')
        return
      }
      // a take stopped early is judged only on what was reached
      const expected = expectedNotes(e, bpm).filter((n) => n.time < played - 0.1)
      const report = await runJob('performance', {
        clip: { assetId: r.asset.id },
        opts: { expected, startAt: -r.at, bpm, ...(s.latencyMs !== null ? { latencyMs: s.latencyMs } : {}) },
      })
      await lib.addSession({
        exerciseId: e.id,
        title: e[lang],
        seconds: Math.round(played),
        bpm,
        assetId: r.asset.id,
        report,
      })
      setResult({ report, asset: r.asset })
      go('done')
    } catch (err) {
      logError(err)
      toast(t('runner.failed'), 'error')
      go('idle')
    }
  }
  const active = phase === 'listening' || phase === 'recording'
  const next = nextTempo(e, lib.sessions)
  return (
    <Page
      title={e[lang]}
      lead={`${t(`level.${e.level}`)} · ${e.skills.map((k) => t(`skill.${k}`)).join(lang === 'fa' ? '، ' : ', ')}`}
      actions={
        <Link to="/practice" className="text-sm text-accent">
          {t('runner.back')}
        </Link>
      }
    >
      <AutoStop
        active={active}
        seconds={total + 0.8 + (s.latencyMs ?? 150) / 1000}
        onEnd={() => void finish()}
      />
      <TabView exercise={e} getBeat={beat} label={e[lang]} />
      <div className="mt-5 flex flex-wrap items-center gap-x-6 gap-y-4">
        {active ? (
          <Button variant={phase === 'recording' ? 'danger' : 'plain'} onClick={() => void finish()}>
            <Square className="size-4" />
            {t('common.stop')}
          </Button>
        ) : (
          <>
            <Button variant="primary" disabled={phase === 'analysing'} onClick={() => void start(true)}>
              <Circle className="size-4 fill-current" />
              {phase === 'analysing' ? t('runner.analysing') : t('runner.record')}
            </Button>
            <Button disabled={phase === 'analysing'} onClick={() => void start(false)}>
              <Headphones className="size-4" />
              {t('runner.listen')}
            </Button>
          </>
        )}
        <div className="flex items-center gap-2" dir="ltr">
          <IconButton
            label={t('metronome.slower')}
            disabled={active}
            onClick={() => setBpm(Math.max(30, bpm - 2))}
          >
            <Minus />
          </IconButton>
          <span className="num w-24 text-center text-lg font-semibold">{bpm} BPM</span>
          <IconButton
            label={t('metronome.faster')}
            disabled={active}
            onClick={() => setBpm(Math.min(260, bpm + 2))}
          >
            <Plus />
          </IconButton>
        </div>
        {!active && next.bpm !== bpm && next.reason !== 'start' && (
          <button type="button" className="text-sm text-accent" onClick={() => setBpm(next.bpm)}>
            {t(`tempo.${next.reason}`, { n: next.bpm })}
          </button>
        )}
        <Toggle checked={guide} onChange={setGuide} label={t('runner.guide')} hint={t('runner.guideHint')} />
      </div>
      {phase === 'recording' && (
        <div className="mt-4 flex items-center gap-3 text-sm" role="status">
          <span className="size-2.5 rounded-full bg-rec" />
          {t('runner.recording')}
          <span className="h-1.5 w-40 overflow-hidden rounded-full bg-line" dir="ltr">
            <span
              className={cx('block h-full', level > 0.98 ? 'bg-rec' : 'bg-accent')}
              style={{ width: `${Math.min(100, Math.max(0, 100 + 20 * Math.log10(level + 1e-5)))}%` }}
            />
          </span>
        </div>
      )}
      <div className="mt-4 flex flex-col gap-3">
        {error && <Notice tone="error">{t(`input.${error.code}`)}</Notice>}
        {s.latencyMs === null && !result && (
          <Notice>
            {t('runner.noLatency')}{' '}
            <Link to="/settings#audio" className="text-accent underline">
              {t('runner.calibrate')}
            </Link>
          </Notice>
        )}
      </div>
      {result && (
        <div className="mt-8 border-t border-line pt-7">
          <Report
            key={result.asset.id}
            report={result.report}
            asset={result.asset}
            title={e[lang]}
            exercise={e}
          />
          <div className="mt-6 flex flex-wrap items-center gap-3">
            <Button
              variant="primary"
              onClick={() => {
                setBpm(next.bpm)
                setResult(null)
                go('idle')
                window.scrollTo({ top: 0 })
              }}
            >
              {t(`tempo.${next.reason}`, { n: next.bpm })}
              <ArrowRight className="size-4 rtl:rotate-180" />
            </Button>
          </div>
        </div>
      )}
      {!result && (
        <Section title={t('runner.log')} className="mt-8">
          <LogWithoutMic exerciseId={e.id} title={e[lang]} bpm={bpm} />
        </Section>
      )}
    </Page>
  )
}

/** Watches the engine clock, so the take ends on the music rather than on a page timer. */
function AutoStop({ active, seconds, onEnd }: { active: boolean; seconds: number; onEnd: () => void }) {
  const end = useRef(onEnd)
  useEffect(() => {
    end.current = onEnd
  })
  useEffect(() => {
    if (!active) return
    let fired = false
    return host.onMeters((m) => {
      if (!fired && m.position >= seconds) {
        fired = true
        end.current()
      }
    })
  }, [active, seconds])
  return null
}

function LogWithoutMic({ exerciseId, title, bpm }: { exerciseId: string; title: string; bpm: number }) {
  const t = useT()
  const add = useLibrary((x) => x.addSession)
  const [m, setM] = useState(5)
  return (
    <form
      className="flex flex-wrap items-end gap-4"
      onSubmit={(ev) => {
        ev.preventDefault()
        void add({ exerciseId, title, bpm, seconds: m * 60 }).then(() => toast(t('runner.logged')))
      }}
    >
      <div className="w-52">
        <Slider label={t('runner.logMinutes')} value={m} min={1} max={60} onChange={setM} />
      </div>
      <Button type="submit">{t('runner.logSave')}</Button>
      <p className="w-full text-[13px] text-muted">{t('runner.logHint')}</p>
    </form>
  )
}
