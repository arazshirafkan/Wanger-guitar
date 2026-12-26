import { Copy, Trash2, Undo } from 'lucide-react'
import { useState } from 'react'
import * as E from '@/engine/edits'
import { TRACK_COLORS } from '@/engine/factory'
import type { Region, Track, TrackRole } from '@/engine/types'
import { useT } from '@/i18n'
import { NOTE_NAMES, SCALES } from '@/lib/theory'
import { useSettings } from '@/lib/settings'
import { useStudio } from '@/store/studio'
import { Button, cx, Field, Select, Slider, toast, Toggle } from '@/ui/kit'
import { NumberBox } from './Transport'
import { jobFailed, useSelectedRegion, useSelectedTrack } from './util'

const ROLES: TrackRole[] = ['guitar', 'vocal', 'reference', 'bass', 'drums', 'keys', 'other']

export function Inspector() {
  const sel = useSelectedRegion()
  const count = useStudio((s) => s.selected.size)
  const track = useSelectedTrack()
  const t = useT()
  return (
    <div className="flex flex-col gap-6 p-3.5">
      {sel ? (
        <RegionProps key={sel.region.id} r={sel.region} track={sel.track} />
      ) : count > 1 ? (
        <p className="text-sm">{t('inspector.many', { n: count })}</p>
      ) : null}
      {track && <TrackProps key={track.id} track={track} />}
      <ProjectProps />
    </div>
  )
}

function RegionProps({ r, track }: { r: Region; track: Track }) {
  const t = useT()
  const g = useStudio.getState
  const [rate, setRate] = useState(100)
  const [semi, setSemi] = useState(0)
  const upd = (x: Partial<Region>, k?: string) =>
    g().update((p) => E.mapRegions(p, [r.id], (q) => ({ ...q, ...x })), k)
  const clip = { assetId: r.assetId!, offset: r.offset, duration: r.duration }
  const normalize = (mode: 'peak' | 'lufs', target: number) =>
    g()
      .job(t('region.normalize'), 'normalizeGain', { clip, mode, target })
      .then((gain) =>
        gain === null ? toast(t('region.silent')) : upd({ gainDb: Math.max(-60, Math.min(36, gain)) }),
      )
      .catch(jobFailed(t))
  const stretch = () =>
    g()
      .job(t('region.stretch'), 'stretch', { clip, rate: rate / 100, semitones: semi })
      .then((a) => {
        g().update((p) =>
          E.mapRegions(p, [r.id], (q) =>
            E.replaceAudio(q, a.id, a.length / a.sampleRate, `${rate}% ${semi}`),
          ),
        )
        setRate(100)
        setSemi(0)
      })
      .catch(jobFailed(t))
  return (
    <section>
      <h2 className="mb-3 text-[15px]">{t('inspector.region')}</h2>
      <div className="flex flex-col gap-3">
        <Field label={t('common.name')}>
          <input
            key={r.name}
            className="field"
            defaultValue={r.name}
            dir="auto"
            maxLength={120}
            onKeyDown={(e) => e.stopPropagation()}
            onBlur={(e) => e.target.value !== r.name && upd({ name: e.target.value })}
          />
        </Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label={t('region.start')}>
            <NumberBox
              label={t('region.start')}
              value={r.start}
              min={0}
              max={36000}
              digits={3}
              width="w-full"
              onCommit={(start) => upd({ start })}
            />
          </Field>
          <Field label={t('region.length')}>
            <span className="ltr num flex h-9 items-center px-1 text-sm">{r.duration.toFixed(3)} s</span>
          </Field>
        </div>
        {!r.notes && (
          <>
            <Slider
              label={t('region.gain')}
              value={r.gainDb}
              min={-36}
              max={24}
              step={0.5}
              digits={1}
              suffix=" dB"
              onChange={(gainDb) => upd({ gainDb }, 'r-gain')}
            />
            <Slider
              label={t('region.fadeIn')}
              value={r.fadeIn}
              min={0}
              max={Math.min(10, r.duration - r.fadeOut)}
              step={0.01}
              digits={2}
              suffix=" s"
              onChange={(fadeIn) => upd({ fadeIn }, 'r-fi')}
            />
            <Slider
              label={t('region.fadeOut')}
              value={r.fadeOut}
              min={0}
              max={Math.min(10, r.duration - r.fadeIn)}
              step={0.01}
              digits={2}
              suffix=" s"
              onChange={(fadeOut) => upd({ fadeOut }, 'r-fo')}
            />
          </>
        )}
        <div className="flex flex-wrap gap-4">
          <Toggle label={t('mixer.mute')} checked={r.muted} onChange={(muted) => upd({ muted })} />
          {!r.notes && (
            <Toggle
              label={t('region.reverse')}
              checked={r.reverse}
              onChange={(reverse) => upd({ reverse })}
            />
          )}
        </div>
        <div className="flex flex-wrap gap-1.5">
          <Button
            size="sm"
            onClick={() =>
              g().update((p) => ({
                ...p,
                loop: { enabled: true, start: r.start, end: r.start + r.duration },
              }))
            }
          >
            {t('region.loop')}
          </Button>
          {r.assetId && (
            <>
              <Button size="sm" onClick={() => void normalize('peak', -1)}>
                {t('region.normalizePeak')}
              </Button>
              <Button size="sm" onClick={() => void normalize('lufs', -18)}>
                {t('region.normalizeLoud')}
              </Button>
              <Button size="sm" onClick={() => g().set({ panel: 'pitch' })}>
                {t('panel.pitch')}
              </Button>
              <Button size="sm" onClick={() => g().set({ panel: 'cleanup' })}>
                {t('panel.cleanup')}
              </Button>
            </>
          )}
        </div>
        {r.assetId && (
          <details>
            <summary className="text-sm text-accent">{t('region.stretch')}</summary>
            <div className="mt-2 flex flex-col gap-2">
              <Slider
                label={t('player.speed')}
                value={rate}
                min={50}
                max={200}
                suffix="%"
                onChange={setRate}
              />
              <Slider label={t('player.semitones')} value={semi} min={-12} max={12} onChange={setSemi} />
              <Button size="sm" disabled={rate === 100 && semi === 0} onClick={() => void stretch()}>
                {t('common.apply')}
              </Button>
              <p className="text-xs text-muted">{t('region.stretchHint')}</p>
            </div>
          </details>
        )}
        {r.processing && (
          <div className="rounded-md bg-raised p-2.5 text-[13px]">
            <p className="text-muted">
              {t('region.processed')} <bdi>{r.processing.steps.join(', ')}</bdi>
            </p>
            <Button
              size="sm"
              className="mt-2"
              onClick={() => g().update((p) => E.mapRegions(p, [r.id], E.revertAudio))}
            >
              <Undo className="size-3.5 rtl:-scale-x-100" />
              {t('region.revert')}
            </Button>
          </div>
        )}
        {track.takes.length > 0 && (
          <Button size="sm" onClick={() => g().set({ panel: 'takes', trackId: track.id })}>
            {t('takes.open', { n: track.takes.length })}
          </Button>
        )}
      </div>
    </section>
  )
}

function TrackProps({ track }: { track: Track }) {
  const t = useT()
  const g = useStudio.getState
  const automation = useStudio((s) => s.automation)
  const upd = (x: Partial<Track>) => g().update((p) => E.mapTrack(p, track.id, (q) => ({ ...q, ...x })))
  return (
    <section>
      <h2 className="mb-3 text-[15px]">{t('inspector.track')}</h2>
      <div className="flex flex-col gap-3">
        <Field label={t('common.name')}>
          <input
            key={track.name}
            className="field"
            defaultValue={track.name}
            dir="auto"
            maxLength={80}
            onKeyDown={(e) => e.stopPropagation()}
            onBlur={(e) =>
              e.target.value.trim() && e.target.value !== track.name && upd({ name: e.target.value.trim() })
            }
          />
        </Field>
        <div role="group" aria-label={t('track.color')} className="flex gap-1.5" dir="ltr">
          {Array.from({ length: TRACK_COLORS }, (_, c) => (
            <button
              key={c}
              type="button"
              aria-label={`${t('track.color')} ${c + 1}`}
              aria-pressed={track.color === c}
              onClick={() => upd({ color: c })}
              className={cx(
                'size-6 rounded-full border-2',
                track.color === c ? 'border-text' : 'border-transparent',
              )}
              style={{ background: `var(--t${c})` }}
            />
          ))}
        </div>
        {track.kind !== 'bus' && (
          <Field label={t('track.role')}>
            <Select
              value={track.role}
              onChange={(role) => upd({ role })}
              options={ROLES.map((r) => [r, t(`role.${r}`)] as const)}
            />
          </Field>
        )}
        {track.kind === 'instrument' && (
          <Field label={t('track.instrument')}>
            <Select
              value={track.instrument ?? 'keys'}
              onChange={(instrument) => upd({ instrument })}
              options={(['keys', 'bass', 'guitar', 'drums'] as const).map(
                (r) => [r, t(`role.${r}`)] as const,
              )}
            />
          </Field>
        )}
        <Toggle
          label={t('automation.show')}
          checked={!!automation[track.id]}
          onChange={(on) => {
            const a = { ...automation }
            if (on) a[track.id] = 'volume'
            else delete a[track.id]
            g().set({ automation: a })
          }}
        />
        <div className="flex flex-wrap gap-1.5">
          <Button size="sm" onClick={() => g().set({ panel: 'effects' })}>
            {t('panel.effects')}
          </Button>
          {track.role === 'vocal' && (
            <Button size="sm" onClick={() => g().set({ panel: 'vocal' })}>
              {t('panel.vocal')}
            </Button>
          )}
          <Button
            size="sm"
            onClick={() => g().update((p) => E.duplicateTrack(p, track.id, t('common.copySuffix')))}
          >
            <Copy className="size-3.5" />
            {t('common.duplicate')}
          </Button>
          <Button size="sm" variant="danger" onClick={() => g().update((p) => E.deleteTrack(p, track.id))}>
            <Trash2 className="size-3.5" />
            {t('track.delete')}
          </Button>
        </div>
      </div>
    </section>
  )
}

function ProjectProps() {
  const t = useT()
  const p = useStudio((s) => s.project)!
  const lang = useSettings((s) => s.lang)
  const g = useStudio.getState
  return (
    <section>
      <h2 className="mb-3 text-[15px]">{t('inspector.project')}</h2>
      <div className="flex flex-col gap-3">
        <div className="grid grid-cols-2 gap-2">
          <Field label={t('song.key')}>
            <Select
              value={p.key?.root ?? -1}
              onChange={(root) =>
                g().update((q) => ({
                  ...q,
                  key: root < 0 ? null : { root, scaleId: q.key?.scaleId ?? 'major' },
                }))
              }
              options={[[-1, t('common.unset')] as const, ...NOTE_NAMES.map((n, i) => [i, n] as const)]}
            />
          </Field>
          <Field label={t('fretboard.scale')}>
            <Select
              value={p.key?.scaleId ?? 'major'}
              disabled={!p.key}
              onChange={(scaleId) => g().update((q) => ({ ...q, key: q.key && { ...q.key, scaleId } }))}
              options={SCALES.map((s) => [s.id, s[lang]] as const)}
            />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-2 lg:hidden">
          <Field label={t('studio.tempo')}>
            <NumberBox
              label={t('studio.tempo')}
              value={p.bpm}
              min={20}
              max={400}
              digits={2}
              width="w-full"
              onCommit={(v) => g().update((q) => E.setTempo(q, v))}
            />
          </Field>
        </div>
        {p.markers.length > 0 && (
          <div>
            <p className="mb-1 text-[13px] text-muted">{t('marker.title')}</p>
            <ul className="flex flex-col gap-1">
              {p.markers.map((m) => (
                <li key={m.id} className="flex gap-1">
                  <input
                    key={m.name}
                    aria-label={t('marker.title')}
                    className="field h-7! min-w-0 flex-1 text-[13px]!"
                    defaultValue={m.name}
                    dir="auto"
                    onKeyDown={(e) => e.stopPropagation()}
                    onBlur={(e) =>
                      g().update((q) => ({
                        ...q,
                        markers: q.markers.map((x) =>
                          x.id === m.id ? { ...x, name: e.target.value || m.name } : x,
                        ),
                      }))
                    }
                  />
                  <Button
                    size="sm"
                    className="h-7!"
                    aria-label={`${t('common.remove')}: ${m.name}`}
                    onClick={() =>
                      g().update((q) => ({ ...q, markers: q.markers.filter((x) => x.id !== m.id) }))
                    }
                  >
                    <Trash2 className="size-3.5" />
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        )}
        <Field label={t('project.notes')}>
          <textarea
            key={p.id}
            className="field min-h-20"
            dir="auto"
            defaultValue={p.notes}
            onKeyDown={(e) => e.stopPropagation()}
            onBlur={(e) => e.target.value !== p.notes && g().update((q) => ({ ...q, notes: e.target.value }))}
          />
        </Field>
        <p className="text-xs text-muted">{t('project.rate', { n: p.sampleRate / 1000 })}</p>
      </div>
    </section>
  )
}
