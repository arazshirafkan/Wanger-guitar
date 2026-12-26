import { AudioLines, Check, FileMusic, Mic, SlidersHorizontal } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import type { Alignment } from '@/dsp/align'
import type { StemName } from '@/dsp/stems'
import { STEM_NAMES } from '@/dsp/stems'
import * as E from '@/engine/edits'
import { makeRegion, makeTrack, uid } from '@/engine/factory'
import { projectEnd } from '@/engine/mixer'
import type { Project, Region, Track } from '@/engine/types'
import { useFormat, useT } from '@/i18n'
import { mixFindings } from '@/lib/assistant'
import type { AssetMeta } from '@/lib/db'
import { db } from '@/lib/db'
import { logError } from '@/lib/errors'
import { AUDIO_ACCEPT, ImportError, importAudio } from '@/lib/media'
import { listProjects } from '@/lib/projects'
import { useServer } from '@/lib/api'
import { useSettings } from '@/lib/settings'
import { useLibrary } from '@/store/library'
import { useStudio } from '@/store/studio'
import { ExportPanel } from '@/ui/ExportPanel'
import {
  Button,
  cx,
  Empty,
  Notice,
  Page,
  Progress,
  Section,
  Segmented,
  Slider,
  Source,
  toast,
} from '@/ui/kit'
import { usePlayer } from '@/ui/player'
import { ReferencePlayer } from '@/ui/ReferencePlayer'
import { ChordLane, SongFacts } from '@/ui/SongView'
import type { MixCheck, SongAnalysis } from '@/workers/ops'
import { isAbort, runJob } from '@/workers/client'
import { projectFromAsset } from './create'
import type { StemEngine } from './songTools'
import { separate, serverStems } from './songTools'
import { TransportButtons } from './studio/Transport'

const STEPS = ['reference', 'stems', 'record', 'sync', 'check', 'export'] as const
type Step = (typeof STEPS)[number]

export default function Cover() {
  const { id } = useParams()
  return id ? <Workspace key={id} id={id} /> : <Start />
}

function Start() {
  const t = useT()
  const f = useFormat()
  const nav = useNavigate()
  const s = useSettings()
  const file = useRef<HTMLInputElement>(null)
  const [list, setList] = useState<Project[] | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => void listProjects().then((l) => setList(l.filter((p) => p.template === 'cover'))), [])
  const start = async (x: File) => {
    setBusy(true)
    try {
      const a = await importAudio(x, s.sampleRate)
      void nav(`/cover/${await projectFromAsset(a, 'cover', t, a.name, 'reference')}`)
    } catch (e) {
      toast(t(e instanceof ImportError ? `import.${e.code}` : 'import.unreadable'), 'error')
      setBusy(false)
    }
  }
  return (
    <Page title={t('cover.title')} lead={t('cover.lead')}>
      <div
        className="mb-9 flex flex-wrap items-center gap-5 rounded-lg border border-dashed border-line p-6"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault()
          const x = e.dataTransfer.files[0]
          if (x && !busy) void start(x)
        }}
      >
        <Button variant="primary" disabled={busy} onClick={() => file.current?.click()}>
          <FileMusic className="size-4" />
          {busy ? t('common.loading') : t('cover.choose')}
        </Button>
        <p className="max-w-lg text-sm text-muted">{t('cover.chooseHint')}</p>
        <input
          ref={file}
          type="file"
          accept={AUDIO_ACCEPT}
          hidden
          onChange={(e) => {
            const x = e.target.files?.[0]
            e.target.value = ''
            if (x) void start(x)
          }}
        />
      </div>
      <Section title={t('cover.mine')}>
        {list?.length ? (
          <ul className="divide-y divide-line">
            {list.map((p) => (
              <li key={p.id}>
                <Link to={`/cover/${p.id}`} className="flex justify-between gap-3 py-2.5 hover:text-accent">
                  <span className="truncate" dir="auto">
                    {p.name}
                  </span>
                  <span className="text-[13px] text-muted">{f.date(p.updatedAt)}</span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <Empty title={t('cover.none')} body={t('cover.noneBody')} />
        )}
      </Section>
    </Page>
  )
}

function Workspace({ id }: { id: string }) {
  const t = useT()
  const project = useStudio((s) => s.project)
  const [state, setState] = useState<'loading' | 'ok' | 'missing'>('loading')
  const [step, setStep] = useState<Step>('reference')
  const [analysis, setAnalysis] = useState<SongAnalysis | null>(null)
  const [mix, setMix] = useState<MixCheck | null>(null)
  useEffect(() => {
    let on = true
    useStudio
      .getState()
      .open(id)
      .then((r) => on && setState(r))
      .catch(() => on && setState('missing'))
    void db()
      .then((d) => d.get('kv', `song:${id}`))
      .then((a) => on && a && setAnalysis(a as SongAnalysis))
    return () => {
      on = false
      void useStudio.getState().close()
    }
  }, [id])
  if (state === 'loading') return <p className="p-10 text-muted">{t('common.loading')}</p>
  if (state === 'missing' || !project)
    return (
      <Page title={t('cover.title')}>
        <Empty title={t('studio.missing')} body={t('studio.missingBody')} />
      </Page>
    )
  const ref = project.tracks.find((k) => k.role === 'reference')
  const own = project.tracks.filter(
    (k) => k !== ref && k.kind === 'audio' && k.regions.length && !k.name.startsWith('Stem'),
  )
  const done: Record<Step, boolean> = {
    reference: !!analysis,
    stems: project.tracks.some((k) => STEM_NAMES.some((n) => k.name === t(`stem.${n}`))),
    record: own.length > 0,
    sync: own.some((k) => k.regions.some((r) => r.name.endsWith('✓'))),
    check: !!mix,
    export: false,
  }
  return (
    <Page
      title={project.name}
      lead={t('cover.workspaceLead')}
      actions={
        <>
          <TransportButtons />
          <Link
            to={`/studio/${id}`}
            className="inline-flex h-9 items-center gap-1.5 rounded-md border border-line bg-raised px-3.5 text-sm font-medium hover:border-muted"
          >
            <SlidersHorizontal className="size-4" />
            {t('home.openStudio')}
          </Link>
        </>
      }
    >
      <nav
        aria-label={t('cover.steps')}
        className="mb-7 flex gap-px overflow-x-auto rounded-md border border-line bg-line"
      >
        {STEPS.map((x) => (
          <button
            key={x}
            type="button"
            aria-current={step === x ? 'step' : undefined}
            onClick={() => setStep(x)}
            className={cx(
              'flex min-w-28 flex-1 items-center justify-center gap-1.5 px-3 py-2 text-sm whitespace-nowrap',
              step === x ? 'bg-accent font-medium text-accent-ink' : 'bg-surface hover:bg-raised',
            )}
          >
            {done[x] && <Check className="size-3.5" />}
            {t(`cover.step.${x}`)}
          </button>
        ))}
      </nav>
      {step === 'reference' && (
        <Reference
          track={ref}
          analysis={analysis}
          onAnalysis={(a) => {
            setAnalysis(a)
            void db().then((d) => d.put('kv', a, `song:${id}`))
          }}
        />
      )}
      {step === 'stems' && <Stems track={ref} />}
      {step === 'record' && <Record projectId={id} own={own} />}
      {step === 'sync' && <Sync reference={ref} own={own} />}
      {step === 'check' && <Check_ project={project} mix={mix} onMix={setMix} own={own} />}
      {step === 'export' && (
        <ExportPanel
          project={project}
          onConfig={(exportConfig) => useStudio.getState().update((q) => ({ ...q, exportConfig }))}
        />
      )}
    </Page>
  )
}

function useAsset(id: string | undefined): AssetMeta | null {
  const [a, set] = useState<AssetMeta | null>(null)
  useEffect(() => {
    let on = true
    if (id)
      void db()
        .then((d) => d.get('assets', id))
        .then((x) => on && set(x ?? null))
    return () => {
      on = false
    }
  }, [id])
  return a && a.id === id ? a : null
}

function Reference({
  track,
  analysis,
  onAnalysis,
}: {
  track?: Track
  analysis: SongAnalysis | null
  onAnalysis: (a: SongAnalysis) => void
}) {
  const t = useT()
  const region = track?.regions[0]
  const asset = useAsset(region?.processing?.sourceAssetId ?? region?.assetId)
  const player = usePlayer(asset?.id)
  const [loop, setLoop] = useState<{ start: number; end: number } | null>(null)
  const [busy, setBusy] = useState(false)
  const update = useStudio((s) => s.update)
  const project = useStudio((s) => s.project)!
  if (!asset) return <Empty title={t('cover.noReference')} body={t('cover.noReferenceBody')} />
  const analyse = async () => {
    setBusy(true)
    try {
      onAnalysis(await useStudio.getState().job(t('song.analysing'), 'song', { clip: { assetId: asset.id } }))
    } catch (e) {
      if (!isAbort(e)) toast(t('job.failed'), 'error')
    } finally {
      setBusy(false)
    }
  }
  const applied = analysis && project.markers.length > 0 && project.key?.root === analysis.key.root
  return (
    <>
      <ReferencePlayer asset={asset} player={player} analysis={analysis} loop={loop} onLoop={setLoop} />
      <div className="mt-6">
        {!analysis ? (
          <Button variant="primary" disabled={busy} onClick={() => void analyse()}>
            {busy ? t('song.analysing') : t('song.analyse')}
          </Button>
        ) : (
          <>
            <Section title={t('song.overview')}>
              <SongFacts a={analysis} />
              <Button
                size="sm"
                className="mt-4"
                disabled={!!applied}
                onClick={() =>
                  update((p) => ({
                    ...p,
                    bpm: analysis.tempo.bpm ? Math.round(analysis.tempo.bpm * 100) / 100 : p.bpm,
                    key: { root: analysis.key.root, scaleId: analysis.key.mode },
                    markers: analysis.sections.map((s) => ({
                      id: uid(),
                      time: (region?.start ?? 0) + s.start,
                      end: (region?.start ?? 0) + s.end,
                      name: t('song.part', { l: s.label }),
                    })),
                  }))
                }
              >
                {applied ? t('cover.applied') : t('cover.applyAnalysis')}
              </Button>
            </Section>
            <Section title={t('song.chords')} aside={t('song.chordsHint')}>
              <ChordLane a={analysis} position={player.position} onSeek={player.seek} />
            </Section>
          </>
        )}
      </div>
    </>
  )
}

function Stems({ track }: { track?: Track }) {
  const t = useT()
  const update = useStudio((s) => s.update)
  const tracks = useStudio((s) => s.project!.tracks)
  const region = track?.regions[0]
  const asset = useAsset(region?.assetId)
  const info = useServer((s) => s.info)
  const probe = useServer((s) => s.probe)
  useEffect(() => void probe(), [probe])
  const model = serverStems()
  const [engine, setEngine] = useState<StemEngine>('device')
  const [consent, setConsent] = useState(false)
  const [p, setP] = useState<number | null>(null)
  const ac = useRef<AbortController | null>(null)
  useEffect(() => () => ac.current?.abort(), [])
  if (!asset || !region) return <Empty title={t('cover.noReference')} body={t('cover.noReferenceBody')} />
  const made = STEM_NAMES.flatMap((n) => tracks.filter((k) => k.name === t(`stem.${n}`)))
  const run = async () => {
    ac.current = new AbortController()
    setP(0)
    try {
      const out = await separate(asset, engine, setP, ac.current.signal)
      const roles: Record<StemName, Track['role']> = {
        vocals: 'vocal',
        drums: 'drums',
        bass: 'bass',
        other: 'reference',
      }
      update((q) => ({
        ...q,
        tracks: [
          ...q.tracks
            .filter((k) => !made.some((m) => m.id === k.id))
            .map((k) => (k.id === track!.id ? { ...k, mute: true } : k)),
          ...STEM_NAMES.flatMap((n, i) =>
            out[n]
              ? [
                  makeTrack(t(`stem.${n}`), 'audio', roles[n], i + 3, {
                    volumeDb: track!.volumeDb,
                    regions: [makeRegion({ ...region, id: uid(), assetId: out[n].id, name: t(`stem.${n}`) })],
                  }),
                ]
              : [],
          ),
        ],
      }))
    } catch (e) {
      if (!isAbort(e)) {
        logError(e)
        toast(t('job.failed'), 'error')
      }
    } finally {
      setP(null)
    }
  }
  return (
    <div className="max-w-2xl">
      <p className="mb-4 text-muted">{t('stems.lead')}</p>
      <Segmented
        label={t('stems.engine')}
        value={engine}
        onChange={setEngine}
        options={[
          ['device', t('stems.device')],
          ...(model ? [['server', t('stems.server', { m: model })] as const] : []),
        ]}
      />
      <div className="mt-3">
        <Notice tone={engine === 'device' ? 'warn' : 'info'}>
          {engine === 'device' ? t('stems.deviceNote') : t('stems.serverNote')}
        </Notice>
      </div>
      {!model && (
        <p className="mt-2 text-[13px] text-muted">{info ? t('stems.needAccount') : t('stems.needServer')}</p>
      )}
      {engine === 'server' && (
        <label className="mt-3 flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={consent}
            onChange={(e) => setConsent(e.target.checked)}
            className="size-4 accent-(--accent)"
          />
          {t('stems.consent')}
        </label>
      )}
      <div className="mt-5">
        {p === null ? (
          <Button variant="primary" disabled={engine === 'server' && !consent} onClick={() => void run()}>
            <AudioLines className="size-4" />
            {made.length ? t('stems.again') : t('stems.run')}
          </Button>
        ) : (
          <div className="flex items-center gap-3" role="status">
            <Progress value={p} label={t('stems.run')} />
            <Button size="sm" onClick={() => ac.current?.abort()}>
              {t('common.cancel')}
            </Button>
          </div>
        )}
      </div>
      {made.length > 0 && (
        <ul className="mt-6 divide-y divide-line border-y border-line">
          {made.map((k) => (
            <li key={k.id} className="flex items-center gap-4 py-2.5">
              <span className="w-24 text-sm">{k.name}</span>
              <Button
                size="sm"
                aria-pressed={k.mute}
                variant={k.mute ? 'primary' : 'plain'}
                onClick={() => update((q) => E.mapTrack(q, k.id, (x) => ({ ...x, mute: !x.mute })))}
              >
                {k.mute ? t('stems.muted') : t('mixer.mute')}
              </Button>
              <div className="flex-1">
                <Slider
                  label={t('mixer.volume')}
                  value={k.volumeDb}
                  min={-40}
                  max={6}
                  suffix=" dB"
                  onChange={(volumeDb) =>
                    update((q) => E.mapTrack(q, k.id, (x) => ({ ...x, volumeDb })), `vol:${k.id}`)
                  }
                />
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function Record({ projectId, own }: { projectId: string; own: Track[] }) {
  const t = useT()
  const s = useSettings()
  const tracks = useStudio((x) =>
    x
      .project!.tracks.filter((k) => k.kind === 'audio' && (k.role === 'guitar' || k.role === 'vocal'))
      .map((k) => k.id)
      .join(),
  )
  const project = useStudio((x) => x.project)!
  const file = useRef<HTMLInputElement>(null)
  const [target, setTarget] = useState(tracks.split(',')[0] ?? '')
  const list = project.tracks.filter((k) => tracks.split(',').includes(k.id))
  const arm = (id: string) => {
    setTarget(id)
    useStudio
      .getState()
      .update((q) => ({ ...q, tracks: q.tracks.map((k) => ({ ...k, armed: k.id === id })) }))
    useStudio.getState().set({ trackId: id })
  }
  return (
    <div className="max-w-2xl">
      <p className="mb-4 text-muted">{t('cover.recordLead')}</p>
      {s.latencyMs === null && (
        <div className="mb-4">
          <Notice>
            {t('runner.noLatency')}{' '}
            <Link className="text-accent underline" to="/settings#audio">
              {t('runner.calibrate')}
            </Link>
          </Notice>
        </div>
      )}
      <ul className="divide-y divide-line border-y border-line">
        {list.map((k) => (
          <li key={k.id} className="flex items-center gap-3 py-3">
            <span className="flex-1" dir="auto">
              {k.name}
              <span className="block text-[13px] text-muted">
                {k.regions.length
                  ? t('cover.hasTakes', { n: k.regions.length + k.takes.length })
                  : t('cover.noTakes')}
              </span>
            </span>
            <Button
              size="sm"
              aria-pressed={k.armed}
              variant={k.armed ? 'danger' : 'plain'}
              onClick={() => arm(k.id)}
            >
              <Mic className="size-4" />
              {k.armed ? t('cover.armed') : t('track.arm')}
            </Button>
            <Button size="sm" onClick={() => (setTarget(k.id), file.current?.click())}>
              {t('studio.import')}
            </Button>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-sm text-muted">{t('cover.recordHow')}</p>
      {own.length > 0 && (
        <Link className="mt-3 inline-block text-sm text-accent" to={`/studio/${projectId}`}>
          {t('cover.editTakes')}
        </Link>
      )}
      <input
        ref={file}
        type="file"
        accept={AUDIO_ACCEPT}
        hidden
        onChange={(e) => {
          const x = e.target.files?.[0]
          e.target.value = ''
          if (x)
            importAudio(x, project.sampleRate)
              .then((a) => useStudio.getState().insertAsset(a, 0, target))
              .catch((err: unknown) =>
                toast(t(err instanceof ImportError ? `import.${err.code}` : 'import.unreadable'), 'error'),
              )
        }}
      />
    </div>
  )
}

/** Proposes an offset; the timeline only changes when the player accepts it. */
function Sync({ reference, own }: { reference?: Track; own: Track[] }) {
  const t = useT()
  const update = useStudio((s) => s.update)
  const [res, setRes] = useState<Record<string, Alignment>>({})
  const [busy, setBusy] = useState('')
  const ref = reference?.regions[0]
  const items: { track: Track; r: Region }[] = own.flatMap((track) =>
    track.regions.filter((r) => r.assetId).map((r) => ({ track, r })),
  )
  if (!ref?.assetId || !items.length) return <Empty title={t('sync.nothing')} body={t('sync.nothingBody')} />
  const measure = async (r: Region) => {
    setBusy(r.id)
    try {
      const a = await runJob('align', {
        reference: { assetId: ref.assetId!, offset: ref.offset, duration: ref.duration },
        other: { assetId: r.assetId!, offset: r.offset, duration: r.duration },
      })
      setRes((x) => ({ ...x, [r.id]: a }))
    } catch (e) {
      logError(e)
      toast(t('job.failed'), 'error')
    } finally {
      setBusy('')
    }
  }
  return (
    <div className="max-w-3xl">
      <p className="mb-4 text-muted">{t('sync.lead')}</p>
      <ul className="divide-y divide-line border-y border-line">
        {items.map(({ track, r }) => {
          const a = res[r.id]
          const to = a ? ref.start + a.offset : 0
          const move = a ? (to - r.start) * 1000 : 0
          return (
            <li key={r.id} className="flex flex-wrap items-center gap-3 py-3 text-sm">
              <span className="min-w-40 flex-1" dir="auto">
                {track.name}
                <span className="block text-[13px] text-muted">{r.name}</span>
              </span>
              {a && (
                <span className="text-[13px]">
                  <bdi className="ltr num">
                    {move >= 0 ? '+' : ''}
                    {move.toFixed(0)} ms
                  </bdi>{' '}
                  · {t('song.confidence', { n: Math.round(a.confidence * 100) })} <Source kind="estimated" />
                </span>
              )}
              <Button size="sm" disabled={!!busy} onClick={() => void measure(r)}>
                {busy === r.id ? t('sync.measuring') : t('sync.measure')}
              </Button>
              {a && (
                <Button
                  size="sm"
                  variant="primary"
                  disabled={Math.abs(move) < 1 || to + r.duration <= 0}
                  onClick={() =>
                    update((p) =>
                      E.mapRegions(p, [r.id], (x) =>
                        to >= 0
                          ? { ...x, start: to }
                          : { ...x, start: 0, offset: x.offset - to, duration: x.duration + to },
                      ),
                    )
                  }
                >
                  {t('sync.accept')}
                </Button>
              )}
              {a && a.confidence < 0.35 && <p className="w-full text-[13px] text-warn">{t('sync.low')}</p>}
              <div className="w-full max-w-sm">
                <Slider
                  label={t('sync.manual')}
                  value={Math.round(r.start * 1000)}
                  min={Math.max(0, Math.round(r.start * 1000) - 300)}
                  max={Math.round(r.start * 1000) + 300}
                  suffix=" ms"
                  onChange={(v) =>
                    update(
                      (p) => E.mapRegions(p, [r.id], (x) => ({ ...x, start: v / 1000 })),
                      `nudge:${r.id}`,
                    )
                  }
                />
              </div>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

function Check_({
  project,
  mix,
  onMix,
  own,
}: {
  project: Project
  mix: MixCheck | null
  onMix: (m: MixCheck) => void
  own: Track[]
}) {
  const t = useT()
  const { lang } = useFormat()
  const [busy, setBusy] = useState(false)
  const addSession = useLibrary((x) => x.addSession)
  const [saved, setSaved] = useState(false)
  const guitar = own.find((k) => k.role === 'guitar')?.regions[0]
  if (projectEnd(project) < 1) return <Empty title={t('export.nothing')} body={t('export.nothingBody')} />
  const run = async () => {
    setBusy(true)
    try {
      onMix(await checkMix(project))
    } catch (e) {
      if (!isAbort(e)) {
        logError(e)
        toast(t('job.failed'), 'error')
      }
    } finally {
      setBusy(false)
    }
  }
  const findings = mix ? mixFindings(mix, lang) : []
  return (
    <div>
      <p className="mb-4 max-w-2xl text-muted">{t('check.lead')}</p>
      <div className="flex flex-wrap gap-2">
        <Button variant={mix ? 'plain' : 'primary'} disabled={busy} onClick={() => void run()}>
          {busy ? t('check.running') : t('check.run')}
        </Button>
        {guitar?.assetId && (
          <Button
            disabled={busy || saved}
            onClick={() => {
              setBusy(true)
              runJob('performance', {
                clip: { assetId: guitar.assetId!, offset: guitar.offset, duration: guitar.duration },
                opts: { bpm: project.bpm },
              })
                .then((report) =>
                  addSession({
                    exerciseId: null,
                    title: project.name,
                    bpm: Math.round(project.bpm),
                    seconds: Math.round(guitar.duration),
                    assetId: guitar.assetId!,
                    report,
                    sourceProjectId: project.id,
                  }),
                )
                .then(() => {
                  setSaved(true)
                  toast(t('check.assessed'))
                })
                .catch((e: unknown) => {
                  logError(e)
                  toast(t('job.failed'), 'error')
                })
                .finally(() => setBusy(false))
            }}
          >
            {saved ? t('check.assessed') : t('check.assess')}
          </Button>
        )}
      </div>
      {mix && (
        <div className="mt-6 grid gap-8 md:grid-cols-2">
          <MixNumbers mix={mix} />
          <Section title={t('check.advice')} aside={<Source kind="rules" />}>
            {findings.length ? (
              <ul className="list-disc space-y-2 ps-5 text-sm">
                {findings.map((x) => (
                  <li key={x}>{x}</li>
                ))}
              </ul>
            ) : (
              <p className="text-sm">{t('check.clean')}</p>
            )}
          </Section>
        </div>
      )}
    </div>
  )
}

export async function checkMix(project: Project): Promise<MixCheck> {
  const job = useStudio.getState().job
  const a = await job('Mix', 'bounce', { project, name: 'mix check' })
  const mix = await job('Mix', 'mixCheck', { clip: { assetId: a.id } })
  const { deleteAsset } = await import('@/lib/db')
  await deleteAsset(a.id)
  useLibrary.setState({ lastMix: { projectId: project.id, mix } })
  return mix
}

export function MixNumbers({ mix }: { mix: MixCheck }) {
  const t = useT()
  const l = mix.loudness
  const rows: [string, string][] = [
    [t('check.loudness'), Number.isFinite(l.integrated) ? `${l.integrated.toFixed(1)} LUFS` : '–'],
    [t('check.peak'), `${l.truePeakDb.toFixed(1)} dBTP`],
    [t('check.range'), `${l.range.toFixed(1)} LU`],
    [t('check.crest'), `${mix.crestDb.toFixed(1)} dB`],
    [t('check.correlation'), mix.correlation.toFixed(2)],
    [t('cleanup.noiseFloor'), `${mix.health.noiseFloorDb.toFixed(0)} dB`],
    [t('cleanup.clipping'), String(mix.health.clippedRuns)],
  ]
  return (
    <Section title={t('check.numbers')} aside={<Source kind="measured" />}>
      <dl className="grid grid-cols-[1fr_auto] gap-y-1.5 text-sm">
        {rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-muted">{k}</dt>
            <dd className="ltr num text-end">{v}</dd>
          </div>
        ))}
      </dl>
      <h3 className="mt-5 mb-2 text-sm">{t('check.balance')}</h3>
      <ul className="flex flex-col gap-1.5" dir="ltr">
        {mix.bands.map((b) => (
          <li key={b.id} className="grid grid-cols-[84px_1fr_52px] items-center gap-2 text-[13px]">
            <span className="text-muted">{t(`band.${b.id}`)}</span>
            <span className="h-2.5 rounded-sm bg-line/50">
              <span
                className="block h-full rounded-sm bg-accent"
                style={{ width: `${Math.max(0, Math.min(100, 100 + b.db * 2.5))}%` }}
              />
            </span>
            <span className="num text-end">{b.db.toFixed(1)} dB</span>
          </li>
        ))}
      </ul>
    </Section>
  )
}
