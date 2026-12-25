import { ArrowLeft, ArrowRight, Plus, Power, Save, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { BUILTIN_PRESETS } from '@/content/presets'
import * as E from '@/engine/edits'
import { effectDef, EFFECTS, eqResponse } from '@/engine/effects'
import { makeEffect, uid } from '@/engine/factory'
import { host } from '@/engine/host'
import type { EffectInstance } from '@/engine/types'
import type { MsgKey } from '@/i18n'
import { useT } from '@/i18n'
import type { Preset } from '@/lib/db'
import { useLibrary } from '@/store/library'
import { useStudio } from '@/store/studio'
import { Button, cx, Dialog, Field, IconButton, Knob, Segmented, Select, toast } from '@/ui/kit'
import { formatParam, useSelectedTrack } from './util'

/** Read and write the effect chain of a track, or of the master when `trackId` is null. */
export const setChain = (trackId: string | null, effects: EffectInstance[], key?: string): void =>
  useStudio
    .getState()
    .update(
      (p) =>
        trackId ? E.mapTrack(p, trackId, (t) => ({ ...t, effects })) : { ...p, masterEffects: effects },
      key,
    )
export const chainFromPreset = (p: Pick<Preset, 'effects'>): EffectInstance[] =>
  p.effects.map((e) => ({ ...structuredClone(e), id: uid() }))

function EqCurve({ params }: { params: Record<string, number> }) {
  const W = 210
  const H = 64
  const pts = Array.from({ length: 80 }, (_, i) => {
    const hz = 20 * Math.pow(1000, i / 79)
    return `${((i / 79) * W).toFixed(1)},${(H / 2 - (Math.max(-18, Math.min(18, eqResponse(params, hz))) / 18) * (H / 2)).toFixed(1)}`
  })
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-16 w-full rounded-sm bg-bg" aria-hidden>
      {[100, 1000, 10000].map((f) => (
        <line
          key={f}
          x1={(W * Math.log10(f / 20)) / 3}
          x2={(W * Math.log10(f / 20)) / 3}
          y1="0"
          y2={H}
          stroke="var(--line)"
        />
      ))}
      <line x1="0" x2={W} y1={H / 2} y2={H / 2} stroke="var(--line)" />
      <polyline points={pts.join(' ')} fill="none" stroke="var(--accent)" strokeWidth="1.8" />
    </svg>
  )
}

function Reduction({ id }: { id: string }) {
  const ref = useRef<HTMLSpanElement>(null)
  const t = useT()
  useEffect(
    () =>
      host.onMeters((m) => {
        const v = Math.min(1, Math.abs(m.reduction[id] ?? 0) / 20)
        if (ref.current) ref.current.style.transform = `scaleX(${v})`
      }),
    [id],
  )
  return (
    <span
      className="block h-1 overflow-hidden rounded-full bg-bg"
      role="img"
      aria-label={t('fx.reduction')}
      title={t('fx.reduction')}
      dir="ltr"
    >
      <span ref={ref} className="block h-full origin-right bg-warn" style={{ transform: 'scaleX(0)' }} />
    </span>
  )
}
const REDUCERS = new Set(['compressor', 'limiter', 'gate', 'deesser'])

function EffectCard({
  e,
  i,
  n,
  chain,
  trackId,
}: {
  e: EffectInstance
  i: number
  n: number
  chain: EffectInstance[]
  trackId: string | null
}) {
  const t = useT()
  const def = effectDef(e.type)
  if (!def) return null
  const name = t(`fx.${e.type}` as MsgKey)
  const put = (x: Partial<EffectInstance>, k?: string) =>
    setChain(
      trackId,
      chain.map((q) => (q.id === e.id ? { ...q, ...x } : q)),
      k,
    )
  const swap = (j: number) => {
    const c = chain.slice()
    ;[c[i], c[j]] = [c[j]!, c[i]!]
    setChain(trackId, c)
  }
  return (
    <li
      className={cx(
        'flex w-[232px] shrink-0 flex-col gap-2 rounded-lg border border-line bg-surface p-2.5',
        e.bypass && 'opacity-55',
      )}
    >
      <div className="flex items-center gap-0.5">
        <IconButton
          label={`${e.bypass ? t('fx.enable') : t('fx.bypass')}: ${name}`}
          active={!e.bypass}
          onClick={() => put({ bypass: !e.bypass })}
          className="size-7!"
        >
          <Power />
        </IconButton>
        <h3 className="flex-1 truncate px-1 text-sm">{name}</h3>
        <IconButton
          label={`${t('fx.earlier')}: ${name}`}
          disabled={i === 0}
          onClick={() => swap(i - 1)}
          className="size-7!"
        >
          <ArrowLeft />
        </IconButton>
        <IconButton
          label={`${t('fx.later')}: ${name}`}
          disabled={i === n - 1}
          onClick={() => swap(i + 1)}
          className="size-7!"
        >
          <ArrowRight />
        </IconButton>
        <IconButton
          label={`${t('common.remove')}: ${name}`}
          onClick={() =>
            setChain(
              trackId,
              chain.filter((q) => q.id !== e.id),
            )
          }
          className="size-7!"
        >
          <Trash2 />
        </IconButton>
      </div>
      {e.type === 'eq' && <EqCurve params={e.params} />}
      {REDUCERS.has(e.type) && <Reduction id={e.id} />}
      <div className="grid grid-cols-3 justify-items-center gap-x-1 gap-y-2.5">
        {def.params.map((s) => {
          const v = e.params[s.id] ?? s.def
          const label = t(`param.${s.id}` as MsgKey)
          const set = (x: number) => put({ params: { ...e.params, [s.id]: x } }, `fx:${e.id}:${s.id}`)
          return s.options ? (
            <Field key={s.id} label={label} className="col-span-3 w-full text-[11px]!">
              <Select
                dir="ltr"
                className="h-7! w-full text-xs!"
                value={Math.round(v)}
                onChange={set}
                options={s.options.map((o, k) => [k, o] as const)}
              />
            </Field>
          ) : (
            <Knob
              key={s.id}
              label={label}
              value={v}
              min={s.min}
              max={s.max}
              def={s.def}
              log={s.log}
              step={s.step}
              format={(x) => formatParam(s, x)}
              onChange={set}
            />
          )
        })}
      </div>
    </li>
  )
}

const GROUPS: [MsgKey, string[]][] = [
  ['fxGroup.dynamics', ['gate', 'compressor', 'limiter', 'deesser', 'gain']],
  ['fxGroup.tone', ['eq', 'amp', 'cabinet', 'overdrive', 'distortion', 'fuzz']],
  ['fxGroup.modulation', ['chorus', 'flanger', 'phaser', 'tremolo']],
  ['fxGroup.space', ['delay', 'reverb', 'stereo']],
  ['fxGroup.pitch', ['livetune']],
]

export function FxPanel() {
  const t = useT()
  const track = useSelectedTrack()
  const master = useStudio((s) => s.project!.masterEffects)
  const user = useLibrary((s) => s.presets)
  const savePreset = useLibrary((s) => s.savePreset)
  const [onMaster, setOnMaster] = useState(false)
  const [add, setAdd] = useState(false)
  const [save, setSave] = useState(false)
  const [name, setName] = useState('')
  const [ab, setAb] = useState<{ key: string; slot: 'A' | 'B'; other: EffectInstance[] } | null>(null)
  const isMaster = onMaster || !track
  const id = isMaster ? null : track.id
  const chain = isMaster ? master : track.effects
  const target = track?.role === 'vocal' ? 'vocal' : 'guitar'
  const presets = [...BUILTIN_PRESETS, ...user].filter((p) => p.target === target)
  const abNow = ab?.key === (id ?? 'master') ? ab : null
  const more = EFFECTS.map((e) => e.type).filter((x) => !GROUPS.some(([, g]) => g.includes(x)))

  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-2">
        <Segmented
          label={t('fx.chainOf')}
          value={isMaster ? 'master' : 'track'}
          onChange={(v) => setOnMaster(v === 'master')}
          options={
            track
              ? [
                  ['track', track.name],
                  ['master', t('mixer.master')],
                ]
              : [['master', t('mixer.master')]]
          }
        />
        <Button size="sm" onClick={() => setAdd(true)}>
          <Plus className="size-4" />
          {t('fx.add')}
        </Button>
        {!isMaster && (
          <select
            className="field h-8!"
            aria-label={t('fx.loadPreset')}
            value=""
            onChange={(e) => {
              const p = presets.find((x) => x.id === e.target.value)
              if (p) setChain(id, chainFromPreset(p))
            }}
          >
            <option value="" disabled>
              {t('fx.loadPreset')}
            </option>
            {presets.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({p.builtin ? t(`preset.${p.category}` as MsgKey) : t('preset.mine')})
              </option>
            ))}
          </select>
        )}
        {!isMaster && (
          <Button size="sm" disabled={!chain.length} onClick={() => setSave(true)}>
            <Save className="size-4" />
            {t('fx.savePreset')}
          </Button>
        )}
        <div className="flex items-center gap-1.5" title={t('fx.abHint')}>
          <Segmented
            label={t('fx.ab')}
            value={abNow?.slot ?? 'A'}
            onChange={(slot) => {
              if (slot === (abNow?.slot ?? 'A')) return
              // first switch copies the current chain, later ones swap the two versions
              const other = abNow ? abNow.other : chain.map((e) => ({ ...structuredClone(e), id: uid() }))
              setAb({ key: id ?? 'master', slot, other: chain })
              setChain(id, other)
            }}
            options={[
              ['A', 'A'],
              ['B', 'B'],
            ]}
          />
        </div>
        {chain.length > 0 && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() =>
              setChain(
                id,
                chain.map((e) => ({ ...e, bypass: chain.some((x) => !x.bypass) })),
              )
            }
          >
            {chain.some((x) => !x.bypass) ? t('fx.bypassAll') : t('fx.enableAll')}
          </Button>
        )}
      </div>
      {chain.length ? (
        <ol
          dir="ltr"
          className="flex min-h-0 flex-1 items-start gap-2 overflow-auto p-3"
          aria-label={t('fx.chain')}
        >
          {chain.map((e, i) => (
            <EffectCard key={e.id} e={e} i={i} n={chain.length} chain={chain} trackId={id} />
          ))}
        </ol>
      ) : (
        <p className="p-5 text-sm text-muted">{t('fx.empty')}</p>
      )}
      <Dialog open={add} onClose={() => setAdd(false)} title={t('fx.add')}>
        <div className="flex flex-col gap-4">
          {[...GROUPS, ...(more.length ? [['fxGroup.other', more] as [MsgKey, string[]]] : [])].map(
            ([g, list]) => (
              <div key={String(g)}>
                <h3 className="mb-1.5 text-[13px] text-muted">{t(g)}</h3>
                <div className="flex flex-wrap gap-1.5">
                  {list
                    .filter((x) => effectDef(x))
                    .map((x) => (
                      <Button
                        key={x}
                        size="sm"
                        onClick={() => {
                          const e = makeEffect(x)
                          // a limiter only protects when it stays last
                          const lim = isMaster && chain[chain.length - 1]?.type === 'limiter'
                          setChain(
                            id,
                            lim ? [...chain.slice(0, -1), e, chain[chain.length - 1]!] : [...chain, e],
                          )
                          setAdd(false)
                        }}
                      >
                        {t(`fx.${x}` as MsgKey)}
                      </Button>
                    ))}
                </div>
              </div>
            ),
          )}
        </div>
      </Dialog>
      <Dialog open={save} onClose={() => setSave(false)} title={t('fx.savePreset')}>
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            void savePreset({
              name: name.trim(),
              category: 'mine',
              target,
              effects: chain.map(({ type, bypass, params }) => ({ type, bypass, params: { ...params } })),
            }).then(() => {
              setSave(false)
              setName('')
              toast(t('fx.presetSaved'))
            })
          }}
        >
          <Field label={t('preset.name')}>
            <input
              className="field"
              required
              maxLength={60}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </Field>
          <Button type="submit" variant="primary" className="self-end" disabled={!name.trim()}>
            {t('common.save')}
          </Button>
        </form>
      </Dialog>
    </div>
  )
}
