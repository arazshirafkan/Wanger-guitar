import { ChevronDown } from 'lucide-react'
import { mapTrack } from '@/engine/edits'
import { wouldLoop } from '@/engine/mixer'
import type { Track } from '@/engine/types'
import { useT } from '@/i18n'
import { useStudio } from '@/store/studio'
import { cx, Knob } from '@/ui/kit'
import { Meter } from './Meter'

const fmtPan = (v: number) =>
  Math.abs(v) < 0.01 ? 'C' : v < 0 ? `L${Math.round(-v * 100)}` : `R${Math.round(v * 100)}`

function Fader({ value, label, onChange }: { value: number; label: string; onChange: (v: number) => void }) {
  return (
    <input
      type="range"
      className="slider h-full! w-5!"
      style={{ writingMode: 'vertical-lr', direction: 'rtl' }}
      aria-label={label}
      aria-orientation="vertical"
      aria-valuetext={`${value.toFixed(1)} dB`}
      min={-60}
      max={12}
      step={0.5}
      value={value}
      onChange={(e) => onChange(Number(e.target.value))}
      onDoubleClick={() => onChange(0)}
    />
  )
}

function Strip({ track }: { track: Track }) {
  const t = useT()
  const p = useStudio((s) => s.project)!
  const sel = useStudio((s) => s.trackId === track.id)
  const g = useStudio.getState
  const upd = (x: Partial<Track>, k?: string) =>
    g().update((q) => mapTrack(q, track.id, (r) => ({ ...r, ...x })), k)
  const buses = p.tracks.filter(
    (b) => b.kind === 'bus' && b.id !== track.id && !wouldLoop(p.tracks, track.id, b.id),
  )
  return (
    <section
      aria-label={track.name}
      className={cx(
        'flex h-full w-[104px] shrink-0 flex-col items-center gap-1.5 border-e border-line px-2 py-2',
        sel && 'bg-raised',
      )}
      style={{ boxShadow: `inset 0 3px 0 var(--t${track.color})` }}
    >
      <button
        type="button"
        dir="auto"
        onClick={() => g().set({ trackId: track.id })}
        className="w-full truncate text-center text-[13px] font-medium"
      >
        {track.name}
      </button>
      <button
        type="button"
        onClick={() => g().set({ trackId: track.id, panel: 'effects' })}
        className="flex w-full items-center justify-center gap-1 rounded-sm bg-bg text-[11px] text-muted hover:text-text"
      >
        {t('mixer.fx', { n: track.effects.length })}
        <ChevronDown className="size-3 -rotate-90" />
      </button>
      {buses.map((b) => {
        const s = track.sends.find((x) => x.bus === b.id)
        return (
          <label key={b.id} className="w-full text-[11px] text-muted">
            <span className="flex justify-between">
              <span className="truncate">{b.name}</span>
              <span className="num">{s ? s.gainDb.toFixed(0) : '–'}</span>
            </span>
            <input
              type="range"
              className="slider h-3!"
              aria-label={`${t('mixer.send')}: ${track.name} → ${b.name}`}
              min={-61}
              max={6}
              value={s?.gainDb ?? -61}
              onChange={(e) => {
                const v = Number(e.target.value)
                upd(
                  {
                    sends: [
                      ...track.sends.filter((x) => x.bus !== b.id),
                      ...(v > -61 ? [{ bus: b.id, gainDb: v }] : []),
                    ],
                  },
                  `send:${track.id}:${b.id}`,
                )
              }}
            />
          </label>
        )
      })}
      <Knob
        label={t('mixer.pan')}
        value={track.pan}
        min={-1}
        max={1}
        def={0}
        format={fmtPan}
        onChange={(pan) => upd({ pan }, `pan:${track.id}`)}
      />
      <div className="flex min-h-24 flex-1 gap-2">
        <Fader
          label={`${t('mixer.volume')}: ${track.name}`}
          value={track.volumeDb}
          onChange={(volumeDb) => upd({ volumeDb }, `vol:${track.id}`)}
        />
        <Meter vertical pick={(m) => m.tracks[track.id]} />
      </div>
      <span className="num text-xs">{track.volumeDb.toFixed(1)} dB</span>
      <div className="flex gap-1">
        <button
          type="button"
          aria-pressed={track.mute}
          aria-label={`${t('mixer.mute')}: ${track.name}`}
          onClick={() => upd({ mute: !track.mute })}
          className={cx(
            'size-7 rounded-sm text-xs font-bold',
            track.mute ? 'bg-warn text-bg' : 'bg-bg text-muted hover:text-text',
          )}
        >
          M
        </button>
        <button
          type="button"
          aria-pressed={track.solo}
          aria-label={`${t('mixer.solo')}: ${track.name}`}
          onClick={() => upd({ solo: !track.solo })}
          className={cx(
            'size-7 rounded-sm text-xs font-bold',
            track.solo ? 'bg-accent text-accent-ink' : 'bg-bg text-muted hover:text-text',
          )}
        >
          S
        </button>
      </div>
      {buses.length > 0 && (
        <select
          aria-label={`${t('mixer.output')}: ${track.name}`}
          className="field h-6! w-full px-1! text-[11px]!"
          value={track.output}
          onChange={(e) => upd({ output: e.target.value })}
        >
          <option value="master">{t('mixer.master')}</option>
          {buses.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </select>
      )}
    </section>
  )
}

export function MixerPanel() {
  const t = useT()
  const p = useStudio((s) => s.project)!
  const g = useStudio.getState
  return (
    <div dir="ltr" className="flex h-full overflow-x-auto">
      {p.tracks.map((k) => (
        <Strip key={k.id} track={k} />
      ))}
      <section
        aria-label={t('mixer.master')}
        className="flex h-full w-[104px] shrink-0 flex-col items-center gap-1.5 border-e border-line bg-surface px-2 py-2"
      >
        <span className="text-[13px] font-semibold">{t('mixer.master')}</span>
        <div className="flex min-h-24 flex-1 gap-2">
          <Fader
            label={`${t('mixer.volume')}: ${t('mixer.master')}`}
            value={p.masterDb}
            onChange={(masterDb) => g().update((q) => ({ ...q, masterDb }), 'vol:master')}
          />
          <Meter vertical pick={(m) => m.master} />
        </div>
        <span className="num text-xs">{p.masterDb.toFixed(1)} dB</span>
      </section>
    </div>
  )
}
