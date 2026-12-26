import { Check, Play, Scissors, Square, Trash2, Wand2 } from 'lucide-react'
import { useState } from 'react'
import { BUILTIN_PRESETS } from '@/content/presets'
import type { AudioHealth } from '@/dsp/cleanup'
import * as E from '@/engine/edits'
import { makeEffect, makeRegion, makeTrack } from '@/engine/factory'
import type { EffectInstance, Region, Track } from '@/engine/types'
import type { MsgKey } from '@/i18n'
import { clock, useFormat, useT } from '@/i18n'
import type { CleanupOptions } from '@/workers/ops'
import type { AssetMeta } from '@/lib/db'
import { useStudio } from '@/store/studio'
import { Button, cx, Notice, Section, Slider, Source, toast, Toggle } from '@/ui/kit'
import { usePlayer } from '@/ui/player'
import { chainFromPreset, setChain } from './Fx'
import { jobFailed, useSelectedRegion, useSelectedTrack } from './util'

export function CleanupPanel() {
  const t = useT()
  const sel = useSelectedRegion()
  if (!sel?.region.assetId) return <p className="p-5 text-sm text-muted">{t('cleanup.pick')}</p>
  return <Cleanup key={`${sel.region.id}:${sel.region.assetId}`} region={sel.region} />
}

function Cleanup({ region }: { region: Region }) {
  const t = useT()
  const f = useFormat()
  const job = useStudio((s) => s.job)
  const update = useStudio((s) => s.update)
  const [h, setH] = useState<AudioHealth | null>(null)
  const [hum, setHum] = useState(true)
  const [click, setClick] = useState(false)
  const [noise, setNoise] = useState(true)
  const [amount, setAmount] = useState(12)
  const [busy, setBusy] = useState(false)
  const [out, setOut] = useState<{ asset: AssetMeta; repairedClicks: number; hum: number } | null>(null)
  const before = usePlayer(region.assetId)
  const after = usePlayer(out?.asset.id)
  const clip = { assetId: region.assetId!, offset: region.offset, duration: region.duration }
  const run = <R,>(p: Promise<R>, then: (r: R) => void) => {
    setBusy(true)
    p.then(then)
      .catch(jobFailed(t))
      .finally(() => setBusy(false))
  }
  const check = () =>
    run(job(t('cleanup.check'), 'health', { clip }), (r) => {
      setH(r)
      setHum(r.humHz > 0)
      setClick(r.clicks > 0)
      setNoise(r.noiseFloorDb > -62)
    })
  const silences = (h?.silence ?? []).filter((s) => s.end - s.start > 0.6)
  const opts: CleanupOptions = {
    dc: true,
    ...(hum ? { hum: 'auto' as const } : {}),
    ...(click ? { declick: 6 } : {}),
    ...(noise ? { noise: { db: amount } } : {}),
  }
  const change =
    <A,>(fn: (v: A) => void) =>
    (v: A) => {
      fn(v)
      setOut(null)
    }
  return (
    <div className="grid h-full gap-5 overflow-y-auto p-4 md:grid-cols-2">
      <div>
        <Button size="sm" variant={h ? 'plain' : 'primary'} disabled={busy} onClick={check}>
          <Wand2 className="size-4" />
          {t('cleanup.check')}
        </Button>
        {h ? (
          <dl className="mt-3 grid grid-cols-[1fr_auto] gap-x-4 gap-y-1.5 text-sm">
            {(
              [
                ['cleanup.noiseFloor', `${h.noiseFloorDb.toFixed(0)} dB`],
                ['cleanup.signal', `${h.signalDb.toFixed(0)} dB`],
                ['cleanup.hum', h.humHz ? `${h.humHz} Hz` : '–'],
                ['cleanup.clicks', String(h.clicks)],
                ['cleanup.clipping', String(h.clippedRuns)],
                ['cleanup.dc', `${(h.dcOffset * 100).toFixed(2)}%`],
              ] as [MsgKey, string][]
            ).map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="text-muted">{t(k)}</dt>
                <dd className="ltr num text-end">{v}</dd>
              </div>
            ))}
            <dd className="col-span-2">
              <Source kind="measured" />
            </dd>
          </dl>
        ) : (
          <p className="mt-3 text-sm text-muted">{t('cleanup.intro')}</p>
        )}
        {h && h.clippedRuns > 0 && (
          <div className="mt-3">
            <Notice tone="warn">{t('cleanup.clipWarn')}</Notice>
          </div>
        )}
        {silences.length > 0 && (
          <Button
            size="sm"
            className="mt-3"
            onClick={() => {
              const trackId = useStudio.getState().trackId!
              update((p) => {
                const owner = E.findRegion(p, region.id)?.track.id ?? trackId
                return silences.reduce(
                  (q, s) =>
                    E.silenceRange(q, {
                      start: region.start + s.start + 0.05,
                      end: region.start + s.end - 0.05,
                      trackIds: [owner],
                    }),
                  p,
                )
              })
              toast(t('cleanup.silenceDone', { n: silences.length }))
            }}
          >
            <Scissors className="size-4" />
            {t('cleanup.removeSilence', { n: silences.length })}
          </Button>
        )}
      </div>
      <div className="flex flex-col gap-3">
        <Toggle
          label={t('cleanup.doHum')}
          hint={t('cleanup.doHumHint')}
          checked={hum}
          onChange={change(setHum)}
        />
        <Toggle
          label={t('cleanup.doClick')}
          hint={t('cleanup.doClickHint')}
          checked={click}
          onChange={change(setClick)}
        />
        <Toggle
          label={t('cleanup.doNoise')}
          hint={t('cleanup.doNoiseHint')}
          checked={noise}
          onChange={change(setNoise)}
        />
        {noise && (
          <Slider
            label={t('cleanup.amount')}
            value={amount}
            min={3}
            max={30}
            suffix=" dB"
            onChange={change(setAmount)}
          />
        )}
        <div className="flex flex-wrap gap-1.5">
          <Button
            size="sm"
            variant="primary"
            disabled={busy || !(hum || click || noise)}
            onClick={() => run(job(t('panel.cleanup'), 'cleanup', { clip, opts }), setOut)}
          >
            {t('pitch.render')}
          </Button>
          <Button
            size="sm"
            onClick={() => (
              after.stop(),
              before.playing
                ? before.stop()
                : void before.play(region.offset, region.offset + region.duration)
            )}
          >
            {before.playing ? <Square className="size-3.5" /> : <Play className="size-3.5" />}
            {t('pitch.before')}
          </Button>
          <Button
            size="sm"
            disabled={!out}
            onClick={() => (before.stop(), after.playing ? after.stop() : void after.play(0))}
          >
            {after.playing ? <Square className="size-3.5" /> : <Play className="size-3.5" />}
            {t('pitch.after')}
          </Button>
          <Button
            size="sm"
            disabled={!out}
            onClick={() =>
              update((p) =>
                E.mapRegions(p, [region.id], (q) =>
                  E.replaceAudio(
                    q,
                    out!.asset.id,
                    out!.asset.length / out!.asset.sampleRate,
                    t('panel.cleanup'),
                  ),
                ),
              )
            }
          >
            {t('pitch.apply')}
          </Button>
        </div>
        {out && (
          <p className="text-[13px] text-muted">
            {out.hum ? t('cleanup.resultHum', { n: out.hum }) : ''}{' '}
            {click ? t('cleanup.resultClicks', { n: f.num(out.repairedClicks) }) : ''}
          </p>
        )}
        <p className="text-xs text-muted">{t('pitch.safe')}</p>
      </div>
    </div>
  )
}

export function TakesPanel() {
  const t = useT()
  const track = useSelectedTrack()
  const range = useStudio((s) => s.range)
  const update = useStudio((s) => s.update)
  const [cur, setCur] = useState<Region | null>(null)
  const player = usePlayer(cur?.assetId)
  if (!track?.takes.length) return <p className="p-5 text-sm text-muted">{t('takes.empty')}</p>
  const usable = range?.trackIds.includes(track.id) ? range : null
  return (
    <div className="h-full overflow-y-auto p-4">
      <p className="mb-3 text-sm text-muted">{t('takes.hint')}</p>
      <ul className="divide-y divide-line border-y border-line">
        {track.takes.map((k) => (
          <li key={k.id} className="flex flex-wrap items-center gap-2 py-2 text-sm">
            <span className="flex-1" dir="auto">
              {k.name || track.name}
              <span className="ltr num ms-2 text-[13px] text-muted">
                {clock(k.start)}–{clock(k.start + k.duration)}
              </span>
            </span>
            <Button
              size="sm"
              onClick={() => {
                if (player.playing && cur?.id === k.id) player.stop()
                else if (cur?.assetId === k.assetId) void player.play(k.offset, k.offset + k.duration)
                else setCur(k)
              }}
            >
              {player.playing && cur?.id === k.id ? (
                <Square className="size-3.5" />
              ) : (
                <Play className="size-3.5" />
              )}
              {cur?.id === k.id ? t('takes.listen') : t('takes.load')}
            </Button>
            <Button
              size="sm"
              onClick={() => update((p) => E.mapTrack(p, track.id, (x) => E.chooseTake(x, k.id)))}
            >
              <Check className="size-3.5" />
              {t('takes.use')}
            </Button>
            <Button
              size="sm"
              disabled={!usable}
              title={usable ? undefined : t('takes.needRange')}
              onClick={() =>
                usable &&
                update((p) => E.mapTrack(p, track.id, (x) => E.compTake(x, k.id, usable.start, usable.end)))
              }
            >
              {t('takes.useRange')}
            </Button>
            <Button
              size="sm"
              variant="danger"
              aria-label={`${t('common.delete')}: ${k.name}`}
              onClick={() =>
                update((p) =>
                  E.mapTrack(p, track.id, (x) => ({ ...x, takes: x.takes.filter((q) => q.id !== k.id) })),
                )
              }
            >
              <Trash2 className="size-3.5" />
            </Button>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** One slider per job a singer thinks about; each maps to a real effect in the chain. */
const MACROS: {
  id: string
  type: string
  param: string
  min: number
  max: number
  def: number
  unit: string
  add: Record<string, number>
}[] = [
  {
    id: 'clarity',
    type: 'eq',
    param: 'highmidGain',
    min: 0,
    max: 8,
    def: 0,
    unit: ' dB',
    add: { hp: 100, highmidFreq: 3600 },
  },
  {
    id: 'steady',
    type: 'compressor',
    param: 'threshold',
    min: -45,
    max: -5,
    def: -5,
    unit: ' dB',
    add: { ratio: 3.5, attack: 8, release: 110, makeup: 5 },
  },
  { id: 'ess', type: 'deesser', param: 'amount', min: 0, max: 18, def: 0, unit: ' dB', add: {} },
  { id: 'double', type: 'stereo', param: 'double', min: 0, max: 60, def: 0, unit: '%', add: {} },
  {
    id: 'echo',
    type: 'delay',
    param: 'mix',
    min: 0,
    max: 40,
    def: 0,
    unit: '%',
    add: { time: 280, feedback: 22 },
  },
  {
    id: 'room',
    type: 'reverb',
    param: 'mix',
    min: 0,
    max: 50,
    def: 0,
    unit: '%',
    add: { decay: 1.7, predelay: 30 },
  },
]
const ORDER = ['gate', 'eq', 'compressor', 'deesser', 'stereo', 'delay', 'reverb']

export function VocalPanel() {
  const t = useT()
  const g = useStudio.getState
  const tracks = useStudio((s) => s.project!.tracks)
  const sel = useSelectedRegion()
  const picked = useSelectedTrack()
  const track = picked?.role === 'vocal' ? picked : tracks.find((k) => k.role === 'vocal')
  const automation = useStudio((s) => s.automation)
  if (!track)
    return (
      <div className="p-5 text-sm">
        <p className="mb-3 text-muted">{t('vocal.none')}</p>
        <Button
          size="sm"
          onClick={() =>
            g().update((p) => ({
              ...p,
              tracks: [...p.tracks, makeTrack(t('track.vocal'), 'audio', 'vocal', p.tracks.length)],
            }))
          }
        >
          {t('vocal.add')}
        </Button>
      </div>
    )
  const set = (m: (typeof MACROS)[number], v: number) => {
    const e = track.effects.find((x) => x.type === m.type)
    let next: EffectInstance[]
    if (e)
      next = track.effects.map((x) =>
        x === e ? { ...x, bypass: false, params: { ...x.params, [m.param]: v } } : x,
      )
    else {
      const add = makeEffect(m.type, { ...m.add, [m.param]: v })
      const at = track.effects.findIndex((x) => ORDER.indexOf(x.type) > ORDER.indexOf(m.type))
      next =
        at < 0 ? [...track.effects, add] : [...track.effects.slice(0, at), add, ...track.effects.slice(at)]
    }
    setChain(track.id, next, `macro:${track.id}:${m.id}`)
  }
  const automate = (target: string) =>
    g().set({ trackId: track.id, automation: { ...automation, [track.id]: target } })
  const region = sel?.track.id === track.id && sel.region.assetId ? sel.region : null
  return (
    <div className="grid h-full gap-x-8 gap-y-5 overflow-y-auto p-4 lg:grid-cols-[1.2fr_1fr_1fr]">
      <Section title={t('vocal.shape')} aside={<span dir="auto">{track.name}</span>} className="mb-0!">
        <div className="mb-4 flex flex-wrap gap-1.5">
          {BUILTIN_PRESETS.filter((p) => p.target === 'vocal').map((p) => (
            <Button key={p.id} size="sm" onClick={() => setChain(track.id, chainFromPreset(p))}>
              {t(`preset.${p.category}` as MsgKey)}
            </Button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-x-6 gap-y-3">
          {MACROS.map((m) => {
            const e = track.effects.find((x) => x.type === m.type && !x.bypass)
            const v = e?.params[m.param] ?? m.def
            // lower threshold means more compression, so that slider shows how far it is pulled down
            const flip = m.type === 'compressor'
            return (
              <Slider
                key={m.id}
                label={t(`vocal.${m.id}` as MsgKey)}
                value={flip ? m.max - v : v}
                min={flip ? 0 : m.min}
                max={flip ? m.max - m.min : m.max}
                step={0.5}
                suffix=""
                digits={0}
                onChange={(x) => set(m, flip ? m.max - x : x)}
              />
            )
          })}
        </div>
      </Section>
      <Section title={t('vocal.repair')} className="mb-0!">
        <div className="flex flex-col items-start gap-2">
          <Button size="sm" disabled={!region} onClick={() => g().set({ panel: 'pitch' })}>
            {t('vocal.tune')}
          </Button>
          <Button size="sm" disabled={!region} onClick={() => g().set({ panel: 'cleanup' })}>
            {t('vocal.clean')}
          </Button>
          <Button
            size="sm"
            disabled={!track.takes.length}
            onClick={() => g().set({ panel: 'takes', trackId: track.id })}
          >
            {t('takes.open', { n: track.takes.length })}
          </Button>
          {!region && <p className="text-[13px] text-muted">{t('vocal.selectRegion')}</p>}
        </div>
        <h3 className="mt-4 mb-2 text-sm">{t('vocal.automation')}</h3>
        <div className="flex flex-wrap gap-1.5">
          <Button size="sm" onClick={() => automate('volume')}>
            {t('mixer.volume')}
          </Button>
          {(
            [
              ['reverb', 'mix'],
              ['delay', 'mix'],
              ['deesser', 'amount'],
            ] as const
          ).map(([type, param]) => {
            const e = track.effects.find((x) => x.type === type)
            return (
              <Button key={type} size="sm" disabled={!e} onClick={() => e && automate(`fx:${e.id}:${param}`)}>
                {t(`fx.${type}`)}
              </Button>
            )
          })}
        </div>
      </Section>
      <Harmony track={track} region={region} />
    </div>
  )
}

const VOICES: [MsgKey, number][] = [
  ['vocal.thirdUp', 4],
  ['vocal.minorThirdUp', 3],
  ['vocal.fifthUp', 7],
  ['vocal.octaveDown', -12],
]
function Harmony({ track, region }: { track: Track; region: Region | null }) {
  const t = useT()
  const g = useStudio.getState
  const [busy, setBusy] = useState(false)
  const make = (name: string, semis: number) => {
    if (!region) return
    setBusy(true)
    g()
      .job(t('vocal.harmony'), 'stretch', {
        clip: { assetId: region.assetId!, offset: region.offset, duration: region.duration },
        rate: 1,
        semitones: semis,
      })
      .then((a) =>
        g().update((p) => ({
          ...p,
          tracks: p.tracks.flatMap((k) =>
            k.id === track.id
              ? [
                  k,
                  makeTrack(`${track.name} – ${name}`, 'audio', 'vocal', track.color + 1, {
                    volumeDb: -10,
                    pan: semis > 0 ? 0.35 : -0.35,
                    sends: track.sends,
                    regions: [
                      makeRegion({
                        start: region.start + 0.012,
                        duration: a.length / a.sampleRate,
                        assetId: a.id,
                        name,
                        fadeIn: region.fadeIn,
                        fadeOut: region.fadeOut,
                        gainDb: region.gainDb,
                      }),
                    ],
                  }),
                ]
              : [k],
          ),
        })),
      )
      .catch(jobFailed(t))
      .finally(() => setBusy(false))
  }
  return (
    <Section title={t('vocal.harmony')} className="mb-0!">
      <div className={cx('flex flex-wrap gap-1.5', busy && 'opacity-60')}>
        {VOICES.map(([k, s]) => (
          <Button key={k} size="sm" disabled={!region || busy} onClick={() => make(t(k), s)}>
            {t(k)}
          </Button>
        ))}
      </div>
      <p className="mt-2 text-[13px] text-muted">{t('vocal.harmonyHint')}</p>
    </Section>
  )
}
