import { AudioLines, Import, Keyboard, Plus, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router'
import * as E from '@/engine/edits'
import { makeEffect, makeTrack } from '@/engine/factory'
import { host, InputError } from '@/engine/host'
import type { TrackKind, TrackRole } from '@/engine/types'
import type { MsgKey } from '@/i18n'
import { useFormat, useT } from '@/i18n'
import type { AssetMeta, Snapshot } from '@/lib/db'
import { AUDIO_ACCEPT, ImportError, importAudio } from '@/lib/media'
import { listSnapshots } from '@/lib/projects'
import { useSettings } from '@/lib/settings'
import type { BottomPanel } from '@/store/studio'
import { playhead, recoverRecordings, useStudio } from '@/store/studio'
import { Button, cx, Dialog, Empty, IconButton, Notice, Progress, toast } from '@/ui/kit'
import { ExportPanel } from '@/ui/ExportPanel'
import { FxPanel } from './Fx'
import { Inspector } from './Inspector'
import { Meter } from './Meter'
import { MidiPanel } from './MidiPanel'
import { MixerPanel } from './Mixer'
import { CleanupPanel, TakesPanel, VocalPanel } from './Panels'
import { PitchPanel } from './PitchPanel'
import { Timeline } from './Timeline'
import { togglePlay, toggleRecord, TopBar, TransportButtons } from './Transport'
import { useMedia } from './util'

const PANELS: Exclude<BottomPanel, null>[] = [
  'mixer',
  'effects',
  'vocal',
  'pitch',
  'midi',
  'cleanup',
  'takes',
]
const VIEW = {
  mixer: MixerPanel,
  effects: FxPanel,
  vocal: VocalPanel,
  pitch: PitchPanel,
  midi: MidiPanel,
  cleanup: CleanupPanel,
  takes: TakesPanel,
}

const KEYS: [string, MsgKey][] = [
  ['Space', 'shortcuts.play'],
  ['R', 'shortcuts.record'],
  ['Home', 'shortcuts.start'],
  ['L', 'shortcuts.loop'],
  ['C', 'shortcuts.click'],
  ['S', 'shortcuts.split'],
  ['Ctrl/⌘ Z', 'edit.undo'],
  ['Ctrl/⌘ Shift Z', 'edit.redo'],
  ['Ctrl/⌘ C / X / V', 'shortcuts.clipboard'],
  ['Ctrl/⌘ D', 'common.duplicate'],
  ['Ctrl/⌘ S', 'shortcuts.save'],
  ['Delete', 'common.delete'],
  ['← →', 'shortcuts.nudge'],
  ['+ −', 'shortcuts.zoom'],
  ['M', 'shortcuts.marker'],
  ['Alt', 'shortcuts.alt'],
]

export default function Studio() {
  const { id } = useParams()
  const t = useT()
  const project = useStudio((s) => s.project)
  const [state, setState] = useState<'loading' | 'ok' | 'missing' | 'error'>('loading')
  useEffect(() => {
    let on = true
    const s = useStudio.getState()
    s.open(id!)
      .then(async (r) => {
        if (!on) return
        setState(r)
        if (r === 'ok') {
          const n = await recoverRecordings(id!)
          if (n && on) toast(t('studio.recovered', { n }))
        }
      })
      .catch(() => on && setState('error'))
    return () => {
      on = false
      void useStudio.getState().close()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a language change must not reopen the project
  }, [id])
  if (state === 'missing' || state === 'error')
    return (
      <div className="mx-auto max-w-lg p-8">
        <Empty
          title={t(state === 'missing' ? 'studio.missing' : 'studio.unreadable')}
          body={t(state === 'missing' ? 'studio.missingBody' : 'studio.unreadableBody')}
        >
          <Link className="text-accent underline" to="/projects">
            {t('nav.projects')}
          </Link>
        </Empty>
      </div>
    )
  if (state === 'loading' || !project) return <p className="p-10 text-muted">{t('common.loading')}</p>
  return <Editor />
}

function useShortcuts() {
  const t = useT()
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement
      if (el.closest('input:not([type=range]), textarea, select, dialog, [contenteditable]')) return
      const s = useStudio.getState()
      const mod = e.ctrlKey || e.metaKey
      const k = e.key.toLowerCase()
      const run = (fn: () => void) => {
        e.preventDefault()
        fn()
      }
      if (mod) {
        if (k === 'z') run(e.shiftKey ? s.redo : s.undo)
        else if (k === 'y') run(s.redo)
        else if (k === 'c') run(s.copy)
        else if (k === 'x') run(s.cut)
        else if (k === 'v') run(s.paste)
        else if (k === 'd') run(s.duplicate)
        else if (k === 's') run(() => void s.saveNow('manual'))
        else if (k === 'a')
          run(() =>
            s.set({ selected: new Set(s.project!.tracks.flatMap((x) => x.regions.map((r) => r.id))) }),
          )
        return
      }
      if (e.altKey) return
      // Space presses a focused button everywhere else; in the editor it belongs to the transport
      if (e.code === 'Space' && !e.shiftKey) run(() => togglePlay(t))
      else if (k === 'r') run(() => void toggleRecord(t))
      else if (k === 'home') run(() => s.seek(0))
      else if (k === 'l')
        run(() => s.update((p) => ({ ...p, loop: { ...p.loop, enabled: !p.loop.enabled } })))
      else if (k === 'c') run(() => s.update((p) => ({ ...p, metronome: !p.metronome })))
      else if (k === 's') run(s.split)
      else if (k === 'delete' || k === 'backspace') run(s.remove)
      else if (k === '+' || k === '=') run(() => s.set({ zoom: Math.min(800, s.zoom * 1.3) }))
      else if (k === '-') run(() => s.set({ zoom: Math.max(4, s.zoom / 1.3) }))
      else if (k === 'm')
        run(() =>
          s.update((p) => ({
            ...p,
            markers: [
              ...p.markers,
              {
                id: crypto.randomUUID(),
                time: playhead.time,
                name: t('marker.name', { n: p.markers.length + 1 }),
              },
            ],
          })),
        )
      else if (k === 'escape') s.set({ selected: new Set(), range: null })
    }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [t])
}

function usePersisted(key: string, def: number): [number, (v: number) => void] {
  const [v, set] = useState(() => Number(localStorage.getItem(key)) || def)
  return [
    v,
    (x) => {
      set(x)
      localStorage.setItem(key, String(Math.round(x)))
    },
  ]
}

function Editor() {
  const t = useT()
  const s = useSettings()
  const st = useStudio()
  const p = st.project!
  const small = !useMedia('(min-width: 768px)')
  const wide = useMedia('(min-width: 1100px)')
  const [dialog, setDialog] = useState<'export' | 'help' | 'add' | 'versions' | 'inspector' | null>(null)
  const [panelH, setPanelH] = usePersisted('wanger-panel-h', 300)
  const [sideW, setSideW] = usePersisted('wanger-side-w', 270)
  const file = useRef<HTMLInputElement>(null)
  useShortcuts()

  // tracks armed for recording can be heard through their effects
  const [monitor, setMonitor] = useState(false)
  const armed = p.tracks.find((k) => k.armed)?.id ?? null
  useEffect(() => {
    if (!monitor || !armed) {
      host.setMonitor(null)
      return
    }
    host
      .start(p.sampleRate, s.outputId || undefined)
      .then(() =>
        host.input ? undefined : host.openInput({ deviceId: s.inputId || undefined, mode: s.inputMode }),
      )
      .then(() => host.setMonitor(armed))
      .catch((e: unknown) => {
        setMonitor(false)
        toast(t(`input.${e instanceof InputError ? e.code : 'unknown'}`), 'error')
      })
  }, [monitor, armed, p.sampleRate, s.inputId, s.inputMode, s.outputId, t])
  useEffect(
    () =>
      host.onInputLost(() => {
        setMonitor(false)
        toast(t('input.lost'), 'error')
        if (useStudio.getState().recording) void useStudio.getState().record({ take: t('track.take') })
      }),
    [t],
  )

  const importFiles = useCallback(
    async (files: Iterable<File>) => {
      for (const f of files) {
        try {
          const a: AssetMeta = await importAudio(f, useStudio.getState().project!.sampleRate)
          const cur = useStudio.getState()
          let tr = cur.project!.tracks.find((k) => k.id === cur.trackId && k.kind === 'audio')
          const at = playhead.time
          const end = at + a.length / a.sampleRate
          if (!tr || tr.regions.some((r) => r.start < end && r.start + r.duration > at)) {
            tr = makeTrack(a.name.slice(0, 40), 'audio', 'other', cur.project!.tracks.length)
            const fresh = tr
            cur.update((q) => ({ ...q, tracks: [...q.tracks, fresh] }))
          }
          cur.insertAsset(a, at, tr.id)
        } catch (e) {
          toast(
            `${f.name}: ${t(e instanceof ImportError ? `import.${e.code}` : 'import.unreadable')}`,
            'error',
          )
        }
      }
    },
    [t],
  )
  const View = st.panel ? VIEW[st.panel] : null
  const drag = (set: (v: number) => void, from: number, axis: 'x' | 'y', min: number, max: number) => ({
    onPointerDown: (e: React.PointerEvent) => {
      const el = e.currentTarget as HTMLElement
      const start = axis === 'x' ? e.clientX : e.clientY
      const sign = axis === 'x' && document.documentElement.dir === 'rtl' ? -1 : 1
      el.setPointerCapture(e.pointerId)
      const move = (m: PointerEvent) =>
        set(Math.max(min, Math.min(max, from + sign * (start - (axis === 'x' ? m.clientX : m.clientY)))))
      el.addEventListener('pointermove', move)
      el.addEventListener('pointerup', () => el.removeEventListener('pointermove', move), { once: true })
    },
    onKeyDown: (e: React.KeyboardEvent) => {
      const d = { ArrowUp: 24, ArrowLeft: 24, ArrowDown: -24, ArrowRight: -24 }[e.key]
      if (!d) return
      e.preventDefault()
      e.stopPropagation()
      set(Math.max(min, Math.min(max, from + d)))
    },
  })

  return (
    <div
      className="flex h-dvh flex-col overflow-hidden"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault()
        void importFiles(e.dataTransfer.files)
      }}
    >
      <h1 className="sr-only">{t('studio.heading', { name: p.name })}</h1>
      <TopBar onExport={() => setDialog('export')} onHelp={() => setDialog('help')} />
      {st.locked && <Notice tone="warn">{t('studio.locked')}</Notice>}
      {st.missing.length > 0 && (
        <Notice tone="error">{t('studio.missingAudio', { n: st.missing.length })}</Notice>
      )}
      {st.save === 'error' && <Notice tone="error">{t('studio.saveFailed')}</Notice>}
      <div className="flex min-h-0 flex-1">
        <main className="flex min-w-0 flex-1 flex-col">
          <div className="flex items-center gap-1.5 overflow-x-auto border-b border-line bg-surface px-2 py-1 [&>*]:shrink-0">
            <Button size="sm" onClick={() => setDialog('add')}>
              <Plus className="size-4" />
              {t('track.add')}
            </Button>
            <Button size="sm" onClick={() => file.current?.click()}>
              <Import className="size-4" />
              {t('studio.import')}
            </Button>
            <Button size="sm" variant="ghost" onClick={st.split}>
              {t('edit.split')}
            </Button>
            <Button size="sm" variant="ghost" disabled={!st.selected.size} onClick={st.duplicate}>
              {t('common.duplicate')}
            </Button>
            <Button size="sm" variant="ghost" disabled={!st.selected.size && !st.range} onClick={st.remove}>
              {t('common.delete')}
            </Button>
            {st.range && (
              <>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => st.update((q) => E.cropToRange(q, st.range!))}
                >
                  {t('edit.crop')}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    st.update((q) => ({
                      ...q,
                      loop: { enabled: true, start: st.range!.start, end: st.range!.end },
                    }))
                  }
                >
                  {t('region.loop')}
                </Button>
              </>
            )}
            <button
              type="button"
              aria-pressed={monitor}
              disabled={!armed}
              title={armed ? t('monitor.hint') : t('monitor.needArm')}
              onClick={() => setMonitor(!monitor)}
              className={cx(
                'inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-[13px] disabled:opacity-40',
                monitor ? 'bg-warn text-bg' : 'text-muted hover:text-text',
              )}
            >
              <AudioLines className="size-4" />
              {t('monitor.title')}
            </button>
            {(monitor || st.recording) && (
              <span className="w-24">
                <Meter pick={(m) => m.input} />
              </span>
            )}
            <span className="ms-auto flex items-center gap-1.5">
              <Button size="sm" variant="ghost" onClick={() => setDialog('versions')}>
                {t('versions.title')}
              </Button>
              {!wide && (
                <Button size="sm" variant="ghost" onClick={() => setDialog('inspector')}>
                  {t('inspector.title')}
                </Button>
              )}
              <input
                type="range"
                dir="ltr"
                className="slider w-24!"
                aria-label={t('studio.zoom')}
                min={0}
                max={100}
                value={(100 * Math.log(st.zoom / 4)) / Math.log(200)}
                onChange={(e) => st.set({ zoom: 4 * Math.pow(200, Number(e.target.value) / 100) })}
              />
            </span>
          </div>
          {p.tracks.length ? (
            <Timeline />
          ) : (
            <div className="flex-1 overflow-auto p-6">
              <Empty title={t('studio.empty')} body={t('studio.emptyBody')}>
                <Button variant="primary" size="sm" onClick={() => setDialog('add')}>
                  {t('track.add')}
                </Button>
                <Button size="sm" onClick={() => file.current?.click()}>
                  {t('studio.import')}
                </Button>
              </Empty>
            </div>
          )}
        </main>
        {wide && (
          <>
            <div
              role="separator"
              tabIndex={0}
              aria-orientation="vertical"
              aria-label={t('studio.resizeSide')}
              aria-valuenow={Math.round(sideW)}
              className="w-1 cursor-col-resize touch-none bg-line hover:bg-accent focus-visible:bg-accent"
              {...drag(setSideW, sideW, 'x', 220, 460)}
            />
            <aside
              className="shrink-0 overflow-y-auto bg-surface"
              style={{ width: sideW }}
              aria-label={t('inspector.title')}
            >
              <Inspector />
            </aside>
          </>
        )}
      </div>
      {View && !small && (
        <div
          role="separator"
          tabIndex={0}
          aria-orientation="horizontal"
          aria-label={t('studio.resizePanel')}
          aria-valuenow={Math.round(panelH)}
          className="h-1 cursor-row-resize touch-none bg-line hover:bg-accent focus-visible:bg-accent"
          {...drag(setPanelH, panelH, 'y', 160, 620)}
        />
      )}
      {View && (
        <section
          aria-label={t(`panel.${st.panel!}`)}
          className="min-h-0 shrink-0 overflow-hidden border-line bg-surface max-md:border-t"
          style={{ height: small ? '52dvh' : `min(${panelH}px, 62dvh)` }}
        >
          <View />
        </section>
      )}
      <div className="flex items-center border-t border-line bg-surface">
        <div className="flex min-w-0 flex-1 overflow-x-auto" role="group" aria-label={t('panel.title')}>
          {PANELS.map((k) => (
            <button
              key={k}
              type="button"
              aria-pressed={st.panel === k}
              onClick={() => st.set({ panel: st.panel === k ? null : k })}
              className={cx(
                'h-9 px-3.5 text-[13px] whitespace-nowrap',
                st.panel === k
                  ? 'bg-raised font-medium shadow-[inset_0_2px_0_var(--accent)]'
                  : 'text-muted hover:text-text',
              )}
            >
              {t(`panel.${k}`)}
            </button>
          ))}
        </div>
        <span className="hidden px-3 text-xs text-muted lg:block">
          <Load />
        </span>
      </div>
      {small && (
        <div className="flex justify-center border-t border-line bg-surface py-1.5 pb-[calc(6px+env(safe-area-inset-bottom))]">
          <TransportButtons />
        </div>
      )}
      {st.jobs.length > 0 && (
        <div
          className="fixed end-4 bottom-14 z-40 w-72 rounded-lg border border-line bg-raised p-3 shadow-lg"
          role="status"
        >
          {st.jobs.map((j) => (
            <div key={j.id} className="flex items-center gap-2 py-1">
              <div className="min-w-0 flex-1">
                <p className="mb-1 truncate text-[13px]">{j.label}</p>
                <Progress value={j.progress} label={j.label} />
              </div>
              <IconButton label={`${t('common.cancel')}: ${j.label}`} onClick={j.cancel}>
                <X />
              </IconButton>
            </div>
          ))}
        </div>
      )}
      <input
        ref={file}
        type="file"
        accept={AUDIO_ACCEPT}
        multiple
        hidden
        onChange={(e) => {
          const l = [...(e.target.files ?? [])]
          e.target.value = ''
          void importFiles(l)
        }}
      />
      <Dialog open={dialog === 'export'} onClose={() => setDialog(null)} title={t('export.title')} wide>
        <ExportPanel project={p} onConfig={(exportConfig) => st.update((q) => ({ ...q, exportConfig }))} />
      </Dialog>
      <Dialog open={dialog === 'inspector'} onClose={() => setDialog(null)} title={t('inspector.title')}>
        <Inspector />
      </Dialog>
      <Dialog open={dialog === 'help'} onClose={() => setDialog(null)} title={t('shortcuts.title')}>
        <dl className="grid grid-cols-[auto_1fr] gap-x-5 gap-y-2 text-sm">
          {KEYS.map(([k, m]) => (
            <div key={k} className="contents">
              <dt className="ltr">
                <kbd className="rounded-sm border border-line bg-raised px-1.5 py-0.5 font-sans text-xs">
                  {k}
                </kbd>
              </dt>
              <dd>{t(m)}</dd>
            </div>
          ))}
        </dl>
      </Dialog>
      <AddTrack open={dialog === 'add'} onClose={() => setDialog(null)} />
      {dialog === 'versions' && <Versions onClose={() => setDialog(null)} />}
    </div>
  )
}

function Load() {
  const t = useT()
  const { num } = useFormat()
  const [v, set] = useState<{ load: number; latency: number } | null>(null)
  useEffect(() => {
    let last = 0
    return host.onMeters((m) => {
      if (performance.now() - last < 1000) return
      last = performance.now()
      const l = host.reportedLatency
      set({ load: m.load, latency: (l.base + l.output) * 1000 })
    })
  }, [])
  return v ? (
    <>{t('studio.load', { n: num(v.load * 100, 0), l: num(v.latency, 0) })}</>
  ) : (
    <Keyboard className="size-4" aria-hidden />
  )
}

const KINDS: {
  kind: TrackKind
  role: TrackRole
  name:
    | 'track.guitar'
    | 'track.vocal'
    | 'track.reference'
    | 'track.drums'
    | 'track.bass'
    | 'track.keys'
    | 'track.other'
    | 'track.reverb'
  hint: MsgKey
}[] = [
  { kind: 'audio', role: 'guitar', name: 'track.guitar', hint: 'track.hint.audio' },
  { kind: 'audio', role: 'vocal', name: 'track.vocal', hint: 'track.hint.audio' },
  { kind: 'audio', role: 'reference', name: 'track.reference', hint: 'track.hint.audio' },
  { kind: 'audio', role: 'other', name: 'track.other', hint: 'track.hint.audio' },
  { kind: 'instrument', role: 'drums', name: 'track.drums', hint: 'track.hint.midi' },
  { kind: 'instrument', role: 'bass', name: 'track.bass', hint: 'track.hint.midi' },
  { kind: 'instrument', role: 'keys', name: 'track.keys', hint: 'track.hint.midi' },
  { kind: 'bus', role: 'other', name: 'track.reverb', hint: 'track.hint.bus' },
]
function AddTrack({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useT()
  const st = useStudio.getState
  return (
    <Dialog open={open} onClose={onClose} title={t('track.add')}>
      <ul className="grid grid-cols-2 gap-2">
        {KINDS.map((k) => (
          <li key={k.name}>
            <button
              type="button"
              className="w-full rounded-md border border-line bg-raised px-3 py-2 text-start text-sm hover:border-muted"
              onClick={() => {
                const n = st().project!.tracks
                const tr = makeTrack(t(k.name), k.kind, k.role, n.length, {
                  ...(k.kind === 'instrument' ? { instrument: k.role as 'drums' | 'bass' | 'keys' } : {}),
                  ...(k.kind === 'bus' ? { effects: [makeEffect('reverb', { mix: 100 })] } : {}),
                })
                st().update((p) => ({ ...p, tracks: [...p.tracks, tr] }))
                st().set({ trackId: tr.id })
                onClose()
              }}
            >
              {t(k.name)}
              <span className="block text-xs text-muted">{t(k.hint)}</span>
            </button>
          </li>
        ))}
      </ul>
    </Dialog>
  )
}

function Versions({ onClose }: { onClose: () => void }) {
  const t = useT()
  const f = useFormat()
  const p = useStudio((s) => s.project)!
  const [list, setList] = useState<Snapshot[] | null>(null)
  useEffect(() => {
    void listSnapshots(p.id).then(setList)
  }, [p.id])
  return (
    <Dialog open onClose={onClose} title={t('versions.title')}>
      <p className="mb-3 text-sm text-muted">{t('versions.hint')}</p>
      {list?.length === 0 && <p className="text-sm">{t('versions.none')}</p>}
      <ul className="divide-y divide-line">
        {list?.map((v) => (
          <li key={v.id} className="flex items-center justify-between gap-3 py-2 text-sm">
            <span>
              {f.date(v.at)}
              <span className="block text-xs text-muted">
                {t(`versions.${v.reason}`)} · {t('timeline.tracks', { n: v.project.tracks.length })}
              </span>
            </span>
            <Button
              size="sm"
              onClick={() => {
                // goes through undo history, so restoring can itself be undone
                useStudio.getState().update((cur) => ({ ...v.project, id: cur.id }))
                toast(t('versions.restored'))
                onClose()
              }}
            >
              {t('versions.restore')}
            </Button>
          </li>
        ))}
      </ul>
    </Dialog>
  )
}
