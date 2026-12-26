import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router'
import { useLocation } from 'react-router'
import { canChooseOutput, host, InputError, listDevices } from '@/engine/host'
import { LANGS, useFormat, useT } from '@/i18n'
import { askModel, AssistantError } from '@/lib/assistant'
import { useServer } from '@/lib/api'
import { db, storageInfo, wipeAll } from '@/lib/db'
import { clearErrors, logError, readErrors } from '@/lib/errors'
import { measureLatency } from '@/lib/latency'
import { download } from '@/lib/media'
import { collectGarbage } from '@/lib/projects'
import { useSettings } from '@/lib/settings'
import {
  Button,
  confirmDialog,
  Field,
  Notice,
  Page,
  Section,
  Segmented,
  Select,
  Slider,
  toast,
  Toggle,
} from '@/ui/kit'
import { Meter } from './studio/Meter'

export default function SettingsPage() {
  const t = useT()
  const s = useSettings()
  const { hash } = useLocation()
  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView()
  }, [hash])
  return (
    <Page title={t('settings.title')}>
      <div className="grid gap-x-12 lg:grid-cols-2">
        <div>
          <Section title={t('settings.look')}>
            <div className="flex flex-wrap gap-6">
              <div>
                <p className="mb-1.5 text-[13px] text-muted">{t('settings.language')}</p>
                <Segmented
                  label={t('settings.language')}
                  value={s.lang}
                  onChange={(lang) => s.set({ lang })}
                  options={LANGS.map((l) => [l.id, l.name] as const)}
                />
              </div>
              <div>
                <p className="mb-1.5 text-[13px] text-muted">{t('settings.theme')}</p>
                <Segmented
                  label={t('settings.theme')}
                  value={s.theme}
                  onChange={(theme) => s.set({ theme })}
                  options={[
                    ['dark', t('settings.dark')],
                    ['light', t('settings.light')],
                  ]}
                />
              </div>
            </div>
          </Section>
          <div id="audio" className="scroll-mt-6">
            <Audio />
          </div>
        </div>
        <div>
          <div id="assistant" className="scroll-mt-6">
            <Ai />
          </div>
          <Data />
        </div>
      </div>
    </Page>
  )
}

function Audio() {
  const t = useT()
  const s = useSettings()
  const [dev, setDev] = useState<{ inputs: MediaDeviceInfo[]; outputs: MediaDeviceInfo[] }>({
    inputs: [],
    outputs: [],
  })
  const [live, setLive] = useState(false)
  const [error, setError] = useState<InputError | null>(null)
  const [cal, setCal] = useState<'idle' | 'running' | 'weak'>('idle')
  const refresh = useCallback(() => void listDevices().then(setDev), [])
  useEffect(() => {
    refresh()
    navigator.mediaDevices?.addEventListener?.('devicechange', refresh)
    return () => {
      navigator.mediaDevices?.removeEventListener?.('devicechange', refresh)
      host.closeInput()
    }
  }, [refresh])
  const open = async (o: Partial<Pick<typeof s, 'inputId' | 'inputMode' | 'sampleRate'>> = {}) => {
    const c = { inputId: s.inputId, inputMode: s.inputMode, sampleRate: s.sampleRate, ...o }
    setError(null)
    try {
      await host.start(c.sampleRate, s.outputId || undefined)
      await host.openInput({ deviceId: c.inputId || undefined, mode: c.inputMode })
      setLive(true)
      refresh()
      return true
    } catch (e) {
      setLive(false)
      setError(e instanceof InputError ? e : new InputError('unknown'))
      return false
    }
  }
  const change = (o: Partial<Pick<typeof s, 'inputId' | 'inputMode' | 'sampleRate'>>) => {
    s.set({ ...o, latencyMs: null })
    if (live) void open(o)
  }
  // names stay hidden until the browser grants microphone access
  const named = dev.inputs.some((d) => d.label)
  const calibrate = async () => {
    if (!(await open())) return
    setCal('running')
    try {
      const r = await measureLatency()
      if (r === null) setCal('weak')
      else {
        s.set({ latencyMs: r })
        setCal('idle')
        toast(t('latency.done', { n: Math.round(r) }))
      }
    } catch (e) {
      logError(e)
      setCal('weak')
    }
  }
  return (
    <Section title={t('settings.audio')}>
      <div className="flex flex-col gap-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t('settings.input')}>
            <Select
              value={s.inputId}
              onChange={(inputId) => change({ inputId })}
              options={[
                ['', t('settings.default')] as const,
                ...dev.inputs
                  .filter((d) => d.deviceId && d.deviceId !== 'default')
                  .map((d, i) => [d.deviceId, d.label || `${t('settings.input')} ${i + 1}`] as const),
              ]}
            />
          </Field>
          <Field label={t('settings.channel')}>
            <Select
              value={s.inputMode}
              onChange={(inputMode) => change({ inputMode })}
              options={[
                ['left', t('settings.left')],
                ['right', t('settings.right')],
                ['stereo', t('settings.stereo')],
              ]}
            />
          </Field>
          <Field label={t('settings.output')} hint={canChooseOutput ? undefined : t('settings.outputHint')}>
            <Select
              disabled={!canChooseOutput}
              value={s.outputId}
              onChange={(outputId) => {
                s.set({ outputId, latencyMs: null })
                void host.setOutput(outputId)
              }}
              options={[
                ['', t('settings.default')] as const,
                ...dev.outputs
                  .filter((d) => d.deviceId && d.deviceId !== 'default')
                  .map((d, i) => [d.deviceId, d.label || `${t('settings.output')} ${i + 1}`] as const),
              ]}
            />
          </Field>
          <Field label={t('settings.sampleRate')} hint={t('settings.sampleRateHint')}>
            <Select
              dir="ltr"
              value={s.sampleRate}
              onChange={(sampleRate) => change({ sampleRate })}
              options={[44100, 48000, 96000].map((r) => [r, `${r / 1000} kHz`] as const)}
            />
          </Field>
        </div>
        {!named && dev.inputs.length > 0 && (
          <p className="text-[13px] text-muted">{t('settings.namesHidden')}</p>
        )}
        <div className="flex items-center gap-4">
          <Button size="sm" onClick={() => (live ? (host.closeInput(), setLive(false)) : void open())}>
            {live ? t('studio.stopTest') : t('studio.testInput')}
          </Button>
          {live && (
            <span className="flex-1">
              <Meter pick={(m) => m.input} />
              <span className="mt-1 block text-xs text-muted">{t('settings.levelHint')}</span>
            </span>
          )}
        </div>
        {error && <Notice tone="error">{t(`input.${error.code}`)}</Notice>}
        <div className="border-t border-line pt-4">
          <h3 className="mb-1 text-sm">{t('settings.latency')}</h3>
          <p className="mb-3 text-[13px] text-muted">{t('latency.how')}</p>
          <div className="flex flex-wrap items-center gap-3">
            <Button size="sm" disabled={cal === 'running'} onClick={() => void calibrate()}>
              {cal === 'running' ? t('latency.running') : t('latency.measure')}
            </Button>
            <strong className="ltr num">{s.latencyMs === null ? '–' : `${s.latencyMs.toFixed(1)} ms`}</strong>
          </div>
          {cal === 'weak' && (
            <div className="mt-3">
              <Notice tone="warn">{t('latency.weak')}</Notice>
            </div>
          )}
          <div className="mt-3 max-w-64">
            <Slider
              label={t('latency.manual')}
              value={Math.round(s.latencyMs ?? 0)}
              min={0}
              max={400}
              suffix=" ms"
              onChange={(latencyMs) => s.set({ latencyMs })}
            />
          </div>
        </div>
      </div>
    </Section>
  )
}

function Ai() {
  const t = useT()
  const s = useSettings()
  const { info, me, probe } = useServer()
  const [test, setTest] = useState<string | null>(null)
  const ai = s.ai
  const set = (x: Partial<typeof ai>) => s.set({ ai: { ...ai, ...x } })
  useEffect(() => void probe(), [probe])
  return (
    <Section title={t('assistant.title')}>
      <div className="flex flex-col gap-4">
        <Segmented
          label={t('ai.provider')}
          value={ai.provider}
          onChange={(provider) => (set({ provider }), setTest(null))}
          options={[
            ['local', t('ai.local')],
            ['compatible', t('ai.compatible')],
            ...(info?.ai && me ? [['server', t('ai.server')] as const] : []),
          ]}
        />
        <p className="text-[13px] text-muted">{t(`ai.${ai.provider}.hint`)}</p>
        {ai.provider === 'compatible' && (
          <>
            <Field label={t('ai.url')}>
              <input
                type="url"
                dir="ltr"
                className="field"
                value={ai.baseUrl}
                onChange={(e) => set({ baseUrl: e.target.value })}
              />
            </Field>
            <Field label={t('ai.model')}>
              <input
                dir="ltr"
                className="field"
                value={ai.model}
                placeholder="llama3.2"
                onChange={(e) => set({ model: e.target.value })}
              />
            </Field>
            <Field label={t('ai.key')} hint={t('ai.keyHint')}>
              <input
                type="password"
                dir="ltr"
                autoComplete="off"
                className="field"
                value={ai.apiKey}
                onChange={(e) => set({ apiKey: e.target.value })}
              />
            </Field>
          </>
        )}
        {ai.provider !== 'local' && (
          <>
            <Toggle
              checked={ai.consent}
              onChange={(consent) => set({ consent })}
              label={t('ai.consent')}
              hint={t('ai.consentHint')}
            />
            <Slider
              label={t('ai.limit')}
              value={ai.dailyLimit}
              min={5}
              max={200}
              step={5}
              onChange={(dailyLimit) => set({ dailyLimit })}
            />
            <div className="flex items-center gap-3">
              <Button
                size="sm"
                disabled={!ai.consent}
                onClick={() => {
                  setTest(t('common.loading'))
                  askModel(
                    ai,
                    [{ role: 'user', content: 'Reply with the single word: ready' }],
                    { lang: s.lang, page: 'settings', profile: [] },
                    0,
                  )
                    .then(() => setTest(t('ai.works')))
                    .catch((e: unknown) =>
                      setTest(t(e instanceof AssistantError ? `ai.error.${e.code}` : 'ai.error.network')),
                    )
                }}
              >
                {t('ai.test')}
              </Button>
              <span role="status" className="text-sm">
                {test}
              </span>
            </div>
          </>
        )}
      </div>
    </Section>
  )
}

function Data() {
  const t = useT()
  const f = useFormat()
  const [used, setUsed] = useState<{ used: number; quota: number } | null>(null)
  const [persisted, setPersisted] = useState<boolean | null>(null)
  const [errors, setErrors] = useState(readErrors)
  const load = useCallback(() => {
    void storageInfo().then(setUsed)
    void navigator.storage?.persisted?.().then(setPersisted)
  }, [])
  useEffect(load, [load])
  return (
    <Section title={t('data.title')}>
      <p className="mb-3 text-sm text-muted">{t('data.where')}</p>
      {used && (
        <p className="mb-3 text-sm">
          {t('studio.storageUse', { a: f.bytes(used.used), b: f.bytes(used.quota) })}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {persisted === false && (
          <Button
            size="sm"
            onClick={() =>
              void navigator.storage
                .persist()
                .then((ok) => (setPersisted(ok), toast(t(ok ? 'data.persisted' : 'data.notPersisted'))))
            }
          >
            {t('data.persist')}
          </Button>
        )}
        <Button
          size="sm"
          onClick={() => void collectGarbage().then((n) => (toast(t('data.cleaned', { n })), load()))}
        >
          {t('data.clean')}
        </Button>
        <Button
          size="sm"
          onClick={() =>
            void db().then(async (d) => {
              // the assistant settings hold an API key, so they stay out of the export
              const settings: Record<string, unknown> = { ...useSettings.getState() }
              delete settings.ai
              const out = {
                exportedAt: new Date().toISOString(),
                settings,
                projects: await d.getAll('projects'),
                sessions: await d.getAll('sessions'),
                evidence: await d.getAll('evidence'),
                goals: await d.getAll('goals'),
                presets: await d.getAll('presets'),
                songs: await d.getAll('songs'),
              }
              download(
                new Blob([JSON.stringify(out, null, 1)], { type: 'application/json' }),
                'wanger-data.json',
              )
            })
          }
        >
          {t('data.export')}
        </Button>
        <Button
          size="sm"
          variant="danger"
          onClick={() =>
            void confirmDialog({
              title: t('data.wipe'),
              body: t('data.wipeBody'),
              action: t('data.wipe'),
              danger: true,
            }).then(async (ok) => {
              if (!ok) return
              await wipeAll()
              localStorage.clear()
              location.assign(import.meta.env.BASE_URL)
            })
          }
        >
          {t('data.wipe')}
        </Button>
      </div>
      <h3 className="mt-6 mb-1 text-sm">{t('data.errors')}</h3>
      <p className="mb-2 text-[13px] text-muted">
        {errors.length ? t('data.errorCount', { n: errors.length }) : t('data.noErrors')}
      </p>
      {errors.length > 0 && (
        <div className="flex gap-2">
          <Button
            size="sm"
            onClick={() =>
              void navigator.clipboard
                .writeText(JSON.stringify(errors, null, 1))
                .then(() => toast(t('data.copied')))
            }
          >
            {t('data.copyErrors')}
          </Button>
          <Button size="sm" onClick={() => (clearErrors(), setErrors([]))}>
            {t('common.clear')}
          </Button>
        </div>
      )}
      <p className="mt-6 text-[13px] text-muted">{t('data.licences')}</p>
      <Link to="/privacy" className="mt-2 inline-block text-sm text-accent underline">
        {t('privacy.title')}
      </Link>
    </Section>
  )
}
