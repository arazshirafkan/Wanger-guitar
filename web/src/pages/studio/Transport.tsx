import {
  ArrowLeft,
  Circle,
  Download,
  HelpCircle,
  MessageCircleQuestion,
  Pause,
  Play,
  Redo2,
  Repeat,
  SkipBack,
  Timer,
  Undo2,
} from 'lucide-react'
import { useEffect, useRef } from 'react'
import { useNavigate } from 'react-router'
import { setTempo } from '@/engine/edits'
import type { SnapMode } from '@/engine/edits'
import { InputError, OutputError } from '@/engine/host'
import type { T } from '@/i18n'
import { useT } from '@/i18n'
import { logError } from '@/lib/errors'
import { useAssistantPanel } from '@/store/panel'
import { onPlayhead, playhead, useStudio } from '@/store/studio'
import { Button, cx, IconButton, toast } from '@/ui/kit'
import { Meter } from './Meter'
import { barBeat, preciseTime } from './util'

export const togglePlay = (t: T): void => {
  const s = useStudio.getState()
  if (s.recording) void toggleRecord(t)
  else if (s.playing) s.stop()
  else
    s.play().catch((e: unknown) => {
      logError(e)
      toast(t(e instanceof OutputError ? 'output.silent' : 'transport.failed'), 'error')
    })
}
export const toggleRecord = async (t: T): Promise<void> => {
  try {
    await useStudio.getState().record({ take: t('track.take') })
  } catch (e) {
    if (e instanceof InputError) toast(t(`input.${e.code}`), 'error')
    else if (e instanceof Error && e.message === 'no-track') toast(t('transport.noTrack'), 'error')
    else {
      logError(e)
      toast(t(e instanceof OutputError ? 'output.silent' : 'transport.failed'), 'error')
    }
  }
}

function Clock() {
  const ref = useRef<HTMLSpanElement>(null)
  const p = useStudio((s) => s.project)!
  useEffect(() => {
    const f = () => {
      const el = ref.current
      if (!el) return
      el.children[0]!.textContent = playhead.time < 0 ? '…' : barBeat(playhead.time, p)
      el.children[1]!.textContent = preciseTime(playhead.time)
    }
    f()
    return onPlayhead(f)
  }, [p])
  return (
    <span
      ref={ref}
      className="ltr num flex h-9 min-w-14 items-baseline sm:min-w-28 gap-2 rounded-md bg-bg px-2.5 leading-9"
      role="timer"
    >
      <strong className="text-base">1.1</strong>
      <span className="hidden text-xs text-muted sm:inline">0:00.00</span>
    </span>
  )
}

/** Number box that commits on blur or Enter, so half-typed tempos never reach the engine. */
export function NumberBox({
  value,
  onCommit,
  min,
  max,
  label,
  width = 'w-16',
  digits = 0,
}: {
  value: number
  onCommit: (v: number) => void
  min: number
  max: number
  label: string
  width?: string
  digits?: number
}) {
  const shown = String(Number(value.toFixed(digits)))
  return (
    <input
      key={shown}
      type="text"
      inputMode="decimal"
      dir="ltr"
      aria-label={label}
      title={label}
      defaultValue={shown}
      className={cx('field num px-1.5! text-center', width)}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === 'Enter') e.currentTarget.blur()
        const d = e.key === 'ArrowUp' ? 1 : e.key === 'ArrowDown' ? -1 : 0
        if (d) {
          e.preventDefault()
          onCommit(Math.max(min, Math.min(max, value + d * 10 ** -digits)))
        }
      }}
      onBlur={(e) => {
        const v = Number(e.target.value.replace(',', '.'))
        if (!Number.isFinite(v) || e.target.value.trim() === '') e.target.value = shown
        else {
          const c = Math.max(min, Math.min(max, v))
          e.target.value = String(Number(c.toFixed(digits)))
          if (Math.abs(c - value) > 1e-9 && e.target.value !== shown) onCommit(c)
        }
      }}
    />
  )
}

const SIGS = ['4/4', '3/4', '2/4', '6/8', '5/4', '7/8', '12/8']
export const SNAPS: SnapMode[] = ['off', 'bar', 'beat', '1/8', '1/16', 'marker']

export function TransportButtons() {
  const t = useT()
  const p = useStudio((s) => s.project)!
  const playing = useStudio((s) => s.playing)
  const recording = useStudio((s) => s.recording)
  const locked = useStudio((s) => s.locked)
  const g = useStudio.getState
  return (
    <div className="flex items-center gap-1" dir="ltr">
      <IconButton label={t('transport.toStart')} onClick={() => g().seek(0)}>
        <SkipBack />
      </IconButton>
      <button
        type="button"
        aria-label={
          recording ? t('transport.pauseRecording') : playing ? t('transport.pause') : t('transport.play')
        }
        title={
          recording ? t('transport.pauseRecording') : playing ? t('transport.pause') : t('transport.play')
        }
        onClick={() => togglePlay(t)}
        className="inline-flex size-10 items-center justify-center rounded-full bg-accent text-accent-ink hover:brightness-110"
      >
        {playing ? (
          <Pause className="size-5 fill-current" />
        ) : (
          <Play className="ms-0.5 size-5 fill-current" />
        )}
      </button>
      <button
        type="button"
        aria-label={recording ? t('transport.stopRecording') : t('transport.record')}
        title={recording ? t('transport.stopRecording') : t('transport.record')}
        aria-pressed={recording}
        disabled={locked}
        onClick={() => void toggleRecord(t)}
        className={cx(
          'inline-flex size-10 items-center justify-center rounded-full border-2 border-rec disabled:opacity-40',
          recording ? 'bg-rec text-bg' : 'text-rec hover:bg-rec/15',
        )}
      >
        <Circle className="size-4 fill-current" />
      </button>
      <IconButton
        label={t('transport.loop')}
        active={p.loop.enabled}
        onClick={() => g().update((q) => ({ ...q, loop: { ...q.loop, enabled: !q.loop.enabled } }))}
      >
        <Repeat />
      </IconButton>
      <IconButton
        label={t('transport.metronome')}
        active={p.metronome}
        onClick={() => g().update((q) => ({ ...q, metronome: !q.metronome }))}
      >
        <Timer />
      </IconButton>
    </div>
  )
}

export function TopBar({ onExport, onHelp }: { onExport: () => void; onHelp: () => void }) {
  const t = useT()
  const nav = useNavigate()
  const p = useStudio((s) => s.project)!
  const save = useStudio((s) => s.save)
  const past = useStudio((s) => s.past.length)
  const future = useStudio((s) => s.future.length)
  const snap = useStudio((s) => s.snap)
  const countIn = useStudio((s) => s.countIn)
  const assistant = useAssistantPanel((s) => s.toggle)
  const g = useStudio.getState
  return (
    <header className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-line bg-surface px-2 py-1.5 md:px-3">
      <div className="flex min-w-0 flex-1 items-center gap-1.5 md:max-w-[300px]">
        <IconButton label={t('studio.back')} onClick={() => void nav('/studio')}>
          <ArrowLeft className="rtl:rotate-180" />
        </IconButton>
        <input
          key={p.name}
          defaultValue={p.name}
          aria-label={t('project.name')}
          maxLength={120}
          dir="auto"
          className="h-8 min-w-0 flex-1 rounded-md border border-transparent bg-transparent px-1.5 text-[15px] font-semibold hover:border-line focus:bg-bg"
          onKeyDown={(e) => {
            e.stopPropagation()
            if (e.key === 'Enter') e.currentTarget.blur()
          }}
          onBlur={(e) => {
            const v = e.target.value.trim()
            if (v && v !== p.name) g().update((q) => ({ ...q, name: v }))
            else e.target.value = p.name
          }}
        />
        <button
          type="button"
          onClick={() => void g().saveNow('manual')}
          className={cx(
            'shrink-0 rounded-sm px-1 text-xs',
            save === 'error' ? 'text-rec' : 'text-muted max-sm:hidden',
          )}
          title={t('studio.saveHint')}
        >
          <span role="status">{t(`save.${save}`)}</span>
        </button>
      </div>
      <div className="flex items-center gap-1">
        <IconButton label={t('edit.undo')} disabled={!past} onClick={g().undo}>
          <Undo2 className="rtl:-scale-x-100" />
        </IconButton>
        <IconButton label={t('edit.redo')} disabled={!future} onClick={g().redo}>
          <Redo2 className="rtl:-scale-x-100" />
        </IconButton>
      </div>
      <div className="hidden md:block">
        <TransportButtons />
      </div>
      <Clock />
      <div className="hidden items-center gap-1.5 lg:flex">
        <NumberBox
          label={t('studio.tempo')}
          value={p.bpm}
          min={20}
          max={400}
          digits={2}
          onCommit={(v) => g().update((q) => setTempo(q, v))}
        />
        <span className="text-xs text-muted">BPM</span>
        <select
          dir="ltr"
          aria-label={t('studio.timeSignature')}
          className="field px-1!"
          value={p.timeSignature.join('/')}
          onChange={(e) =>
            g().update((q) => ({
              ...q,
              timeSignature: e.target.value.split('/').map(Number) as [number, number],
            }))
          }
        >
          {[...new Set([...SIGS, p.timeSignature.join('/')])].map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
        <select
          aria-label={t('studio.snap')}
          className="field px-1!"
          value={snap}
          onChange={(e) => g().set({ snap: e.target.value as SnapMode })}
        >
          {SNAPS.map((s) => (
            <option key={s} value={s}>
              {t(`snap.${s}`)}
            </option>
          ))}
        </select>
        <Button
          size="sm"
          variant="ghost"
          aria-pressed={countIn}
          className={countIn ? 'text-accent' : 'text-muted'}
          onClick={() => g().set({ countIn: !countIn })}
        >
          {t('transport.countIn')}
        </Button>
      </div>
      <div className="ms-auto flex items-center gap-1">
        <div className="hidden w-24 lg:block">
          <Meter pick={(m) => m.master} />
        </div>
        <IconButton label={t('assistant.title')} onClick={assistant}>
          <MessageCircleQuestion />
        </IconButton>
        <IconButton label={t('shortcuts.title')} className="hidden md:inline-flex" onClick={onHelp}>
          <HelpCircle />
        </IconButton>
        <Button size="sm" variant="primary" onClick={onExport}>
          <Download className="size-4" />
          <span className="max-sm:sr-only">{t('export.title')}</span>
        </Button>
      </div>
    </header>
  )
}
