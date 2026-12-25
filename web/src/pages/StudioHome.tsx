import { Download, FileAudio, Mic, Plus } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { EFFECTS } from '@/engine/effects'
import type { TemplateId } from '@/engine/factory'
import { TEMPLATES } from '@/engine/factory'
import { host, InputError, listDevices } from '@/engine/host'
import { projectEnd } from '@/engine/mixer'
import type { Project } from '@/engine/types'
import type { MsgKey } from '@/i18n'
import { clock, useFormat, useT } from '@/i18n'
import type { ExportRecord } from '@/lib/db'
import { db, storageInfo } from '@/lib/db'
import { AUDIO_ACCEPT, ImportError, importAudio } from '@/lib/media'
import { listProjects } from '@/lib/projects'
import { useSettings } from '@/lib/settings'
import { useLibrary } from '@/store/library'
import { Button, Empty, Page, Progress, Section, toast } from '@/ui/kit'
import { BUILTIN_PRESETS } from '@/content/presets'
import { createProject, projectFromAsset } from './create'
import { Meter } from './studio/Meter'

export default function StudioHome() {
  const t = useT()
  const f = useFormat()
  const nav = useNavigate()
  const s = useSettings()
  const presets = useLibrary((x) => x.presets)
  const [projects, setProjects] = useState<Project[] | null>(null)
  const [exports, setExports] = useState<ExportRecord[]>([])
  const [store, setStore] = useState({ used: 0, quota: 0 })
  const file = useRef<HTMLInputElement>(null)
  useEffect(() => {
    void listProjects().then(setProjects)
    void storageInfo().then(setStore)
    void db()
      .then((d) => d.getAllFromIndex('exports', 'at'))
      .then((l) => setExports(l.reverse().slice(0, 5)))
  }, [])
  const open = (id: string) => void nav(`/studio/${id}`)
  const make = (x: TemplateId, idea = false) => void createProject(x, t, idea).then(open)
  const last = projects?.[0]
  return (
    <Page
      title={t('studio.title')}
      lead={t('studio.lead')}
      actions={
        <>
          {last && (
            <Button variant="primary" onClick={() => open(last.id)}>
              {t('studio.continue', {
                name: last.name.length > 24 ? `${last.name.slice(0, 24)}…` : last.name,
              })}
            </Button>
          )}
          <Button variant={last ? 'plain' : 'primary'} onClick={() => make('custom')}>
            <Plus className="size-4" />
            {t('studio.new')}
          </Button>
          <Button onClick={() => make('custom', true)}>
            <Mic className="size-4" />
            {t('home.recordIdea')}
          </Button>
          <Button onClick={() => file.current?.click()}>
            <FileAudio className="size-4" />
            {t('studio.import')}
          </Button>
        </>
      }
    >
      <input
        ref={file}
        type="file"
        accept={AUDIO_ACCEPT}
        hidden
        onChange={(e) => {
          const x = e.target.files?.[0]
          e.target.value = ''
          if (x)
            importAudio(x, s.sampleRate)
              .then((a) => projectFromAsset(a, 'practice', t, a.name, 'guitar'))
              .then(open)
              .catch((err: unknown) =>
                toast(t(err instanceof ImportError ? `import.${err.code}` : 'import.unreadable'), 'error'),
              )
        }}
      />
      <div className="grid gap-x-10 lg:grid-cols-[1.5fr_1fr]">
        <div>
          <Section
            title={t('home.recentProjects')}
            aside={
              <Link to="/projects" className="text-accent">
                {t('home.seeAll')}
              </Link>
            }
          >
            {projects && !projects.length ? (
              <Empty title={t('home.noProjects')} body={t('studio.firstProject')} />
            ) : (
              <ul className="divide-y divide-line">
                {projects?.slice(0, 6).map((p) => (
                  <li key={p.id}>
                    <Link
                      to={`/studio/${p.id}`}
                      className="grid grid-cols-[1fr_auto] items-center gap-3 py-2.5 hover:text-accent"
                    >
                      <span className="min-w-0">
                        <span className="block truncate" dir="auto">
                          {p.name}
                        </span>
                        <span className="text-[13px] text-muted">
                          {t('timeline.tracks', { n: p.tracks.length })} ·{' '}
                          <bdi className="ltr num">
                            {p.bpm} BPM · {clock(projectEnd(p))}
                          </bdi>
                        </span>
                      </span>
                      <span className="text-[13px] text-muted">{f.date(p.updatedAt)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Section>
          <Section title={t('studio.templates')}>
            <ul className="grid gap-px overflow-hidden rounded-lg border border-line bg-line sm:grid-cols-2">
              {TEMPLATES.map((x) => (
                <li key={x} className="bg-surface">
                  <button
                    type="button"
                    onClick={() => make(x)}
                    className="h-full w-full px-4 py-3 text-start hover:bg-raised"
                  >
                    <span className="font-medium">{t(`template.${x}`)}</span>
                    <span className="block text-[13px] text-muted">{t(`template.${x}.hint`)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </Section>
        </div>
        <div>
          <DeviceStatus />
          <Section title={t('studio.storage')}>
            <Progress value={store.quota ? store.used / store.quota : 0} label={t('studio.storage')} />
            <p className="mt-2 text-[13px] text-muted">
              {store.quota
                ? t('studio.storageUse', { a: f.bytes(store.used), b: f.bytes(store.quota) })
                : t('studio.storageUnknown')}
            </p>
          </Section>
          <Section title={t('studio.exports')}>
            {exports.length ? (
              <ul className="divide-y divide-line text-sm">
                {exports.map((e) => (
                  <li key={e.id} className="flex items-center gap-3 py-2">
                    <Download className="size-4 text-muted" />
                    <span className="min-w-0 flex-1 truncate" dir="auto">
                      {e.name}
                    </span>
                    <span className="ltr num text-[13px] text-muted">
                      {f.bytes(e.bytes)}
                      {e.lufs !== null && ` · ${e.lufs.toFixed(1)} LUFS`}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted">{t('studio.noExports')}</p>
            )}
          </Section>
          <Section
            title={t('studio.effects')}
            aside={
              <Link to="/presets" className="text-accent">
                {t('studio.presetCount', { n: BUILTIN_PRESETS.length + presets.length })}
              </Link>
            }
          >
            <p className="text-sm text-muted">
              {EFFECTS.map((e) => t(`fx.${e.type}` as MsgKey)).join(f.lang === 'fa' ? '، ' : ', ')}
            </p>
          </Section>
        </div>
      </div>
    </Page>
  )
}

function DeviceStatus() {
  const t = useT()
  const s = useSettings()
  const [n, setN] = useState<{ i: number; o: number } | null>(null)
  const [live, setLive] = useState(false)
  const [err, setErr] = useState<InputError | null>(null)
  const count = useCallback(
    () => void listDevices().then((d) => setN({ i: d.inputs.length, o: d.outputs.length })),
    [],
  )
  useEffect(() => {
    count()
    const m = navigator.mediaDevices
    m?.addEventListener?.('devicechange', count)
    return () => {
      m?.removeEventListener?.('devicechange', count)
      host.closeInput()
    }
  }, [count])
  const test = async () => {
    if (live) {
      host.closeInput()
      setLive(false)
      return
    }
    setErr(null)
    try {
      await host.start(s.sampleRate)
      await host.openInput({ deviceId: s.inputId || undefined, mode: s.inputMode })
      setLive(true)
      count()
    } catch (e) {
      setErr(e instanceof InputError ? e : new InputError('unknown'))
    }
  }
  return (
    <Section
      title={t('studio.devices')}
      aside={
        <Link to="/settings#audio" className="text-accent">
          {t('nav.settings')}
        </Link>
      }
    >
      <dl className="grid grid-cols-[1fr_auto] gap-y-1.5 text-sm">
        <dt className="text-muted">{t('studio.inputs')}</dt>
        <dd>{n ? (n.i ? t('studio.found', { n: n.i }) : t('studio.noneFound')) : '…'}</dd>
        <dt className="text-muted">{t('settings.latency')}</dt>
        <dd>
          {s.latencyMs === null ? (
            t('studio.notMeasured')
          ) : (
            <bdi className="ltr num">{s.latencyMs.toFixed(0)} ms</bdi>
          )}
        </dd>
        <dt className="text-muted">{t('settings.sampleRate')}</dt>
        <dd className="ltr num">{s.sampleRate / 1000} kHz</dd>
      </dl>
      {live && (
        <div className="mt-3">
          <p className="mb-1 truncate text-[13px] text-muted">{host.input?.label}</p>
          <Meter pick={(m) => m.input} />
        </div>
      )}
      {err && <p className="mt-2 text-sm text-rec">{t(`input.${err.code}`)}</p>}
      <Button size="sm" className="mt-3" onClick={() => void test()}>
        {live ? t('studio.stopTest') : t('studio.testInput')}
      </Button>
    </Section>
  )
}
