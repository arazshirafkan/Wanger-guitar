import { Download } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { audibleTracks, projectEnd } from '@/engine/mixer'
import type { Project } from '@/engine/types'
import { clock, useFormat, useT } from '@/i18n'
import type { ExportRecord } from '@/lib/db'
import { db } from '@/lib/db'
import { uid } from '@/engine/factory'
import { logError } from '@/lib/errors'
import type { AudioFormat } from '@/lib/media'
import { AUDIO_FORMATS, download, encodeAudio } from '@/lib/media'
import type { VideoStyle } from '@/lib/video'
import { isAbort, runJob } from '@/workers/client'
import type { Loudness } from '@/dsp/loudness'
import { Button, cx, Empty, Field, Notice, Progress, Select, Slider, Source, Toggle } from './kit'

export type ProfileId = 'youtube' | 'instagram' | 'tiktok' | 'square' | 'custom' | 'audio' | 'stems'
const VIDEO: Partial<Record<ProfileId, [number, number]>> = {
  youtube: [1920, 1080],
  instagram: [1080, 1920],
  tiktok: [1080, 1920],
  square: [1080, 1080],
  custom: [1280, 720],
}
const PROFILES: ProfileId[] = ['audio', 'youtube', 'instagram', 'tiktok', 'square', 'custom', 'stems']

interface Result {
  loudness: Loudness | null
  bytes: number
  seconds: number
  name: string
  codec?: string
}

/** Render, encode and save. Everything runs on this device; nothing is uploaded. */
export function ExportPanel({
  project: p,
  onConfig,
}: {
  project: Project
  onConfig?: (c: Project['exportConfig']) => void
}) {
  const t = useT()
  const f = useFormat()
  const saved = p.exportConfig
  const [profile, setProfile] = useState<ProfileId>(
    PROFILES.includes(saved.profile as ProfileId) ? (saved.profile as ProfileId) : 'audio',
  )
  const [format, setFormat] = useState<AudioFormat>(
    (AUDIO_FORMATS.some((x) => x.id === saved.format) ? saved.format : 'wav24') as AudioFormat,
  )
  const [normalize, setNormalize] = useState(saved.normalize)
  const [lufs, setLufs] = useState(saved.targetLufs)
  const [range, setRange] = useState<'all' | 'loop'>('all')
  const [style, setStyle] = useState<VideoStyle>('waveform')
  const [art, setArt] = useState<File | null>(null)
  const [title, setTitle] = useState(p.name)
  const [subtitle, setSubtitle] = useState('')
  const [offset, setOffset] = useState(0)
  const [size, setSize] = useState<[number, number]>([1280, 720])
  const [state, setState] = useState<{ step: 'mix' | 'encode' | 'video'; p: number } | null>(null)
  const [result, setResult] = useState<Result | null>(null)
  const [error, setError] = useState<string | null>(null)
  const abort = useRef<AbortController | null>(null)
  useEffect(() => () => abort.current?.abort(), [])
  const end = projectEnd(p)
  const video = VIDEO[profile]
  const dims = profile === 'custom' ? size : video

  if (end < 0.05) return <Empty title={t('export.nothing')} body={t('export.nothingBody')} />

  const run = async () => {
    const ac = (abort.current = new AbortController())
    const opt = { signal: ac.signal }
    setError(null)
    setResult(null)
    onConfig?.({ profile, format, normalize, targetLufs: lufs })
    const span = range === 'loop' ? { start: p.loop.start, end: p.loop.end } : {}
    const seconds = range === 'loop' ? p.loop.end - p.loop.start : end
    try {
      let blob: Blob
      let ext: string
      let loudness: Loudness | null = null
      let codec: string | undefined
      setState({ step: 'mix', p: 0 })
      if (profile === 'stems') {
        const { zipSync } = await import('fflate')
        const files: Record<string, [Uint8Array, { level: 0 }]> = {}
        const audible = audibleTracks(p.tracks)
        const parts = p.tracks.filter((k) => k.kind !== 'bus' && k.regions.length && audible.has(k.id))
        const fmt = AUDIO_FORMATS.find((x) => x.id === format)!
        for (const [i, k] of parts.entries()) {
          // buses stay in, so each stem carries its own reverb
          const solo = {
            ...p,
            masterEffects: [],
            tracks: p.tracks.map((x) => (x.kind === 'bus' ? x : { ...x, solo: false, mute: x.id !== k.id })),
          }
          const r = await runJob(
            'render',
            { project: solo, ...span },
            { ...opt, onProgress: (v) => setState({ step: 'mix', p: (i + v) / parts.length }) },
          )
          const b = await encodeAudio(r.channels, p.sampleRate, format, opt)
          files[`${String(i + 1).padStart(2, '0')} ${k.name.replace(/[\\/:*?"<>|]/g, '_')}.${fmt.ext}`] = [
            new Uint8Array(await b.arrayBuffer()),
            { level: 0 },
          ]
        }
        blob = new Blob([zipSync(files) as Uint8Array<ArrayBuffer>], { type: 'application/zip' })
        ext = 'zip'
      } else {
        const r = await runJob(
          'render',
          { project: p, ...span, ...(normalize ? { normalizeLufs: lufs } : {}) },
          { ...opt, onProgress: (v) => setState({ step: 'mix', p: v }) },
        )
        loudness = r.loudness
        if (dims) {
          setState({ step: 'video', p: 0 })
          const { renderVideo } = await import('@/lib/video')
          const v = await renderVideo(r.channels, p.sampleRate, {
            width: dims[0],
            height: dims[1],
            fps: 30,
            style,
            title,
            subtitle,
            background: '#16191a',
            accent: '#86cdb2',
            ...(art
              ? style === 'footage'
                ? { footage: art, footageOffset: offset }
                : { artwork: art }
              : {}),
            signal: ac.signal,
            onProgress: (x) => setState({ step: 'video', p: x }),
          })
          blob = v.blob
          ext = v.ext
          codec = v.codec
        } else {
          setState({ step: 'encode', p: 0 })
          blob = await encodeAudio(r.channels, p.sampleRate, format, {
            ...opt,
            onProgress: (x) => setState({ step: 'encode', p: x }),
          })
          ext = AUDIO_FORMATS.find((x) => x.id === format)!.ext
        }
      }
      const name = `${p.name}.${ext}`
      download(blob, name)
      const rec: ExportRecord = {
        id: uid(),
        projectId: p.id,
        name,
        format: dims ? `${ext} ${dims[0]}×${dims[1]}` : profile === 'stems' ? `zip ${format}` : format,
        at: Date.now(),
        bytes: blob.size,
        seconds,
        lufs: loudness && Number.isFinite(loudness.integrated) ? loudness.integrated : null,
      }
      await (await db()).put('exports', rec)
      setResult({ loudness, bytes: blob.size, seconds, name, ...(codec ? { codec } : {}) })
    } catch (e) {
      if (!isAbort(e)) {
        logError(e)
        const m = e instanceof Error ? e.message : ''
        setError(
          m === 'video-unsupported'
            ? t('export.noVideo')
            : m === 'footage-unreadable'
              ? t('export.badFootage')
              : t('export.failed'),
        )
      }
    } finally {
      setState(null)
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <div
        role="group"
        aria-label={t('export.for')}
        className="grid grid-cols-2 gap-px overflow-hidden rounded-md border border-line bg-line sm:grid-cols-4"
      >
        {PROFILES.map((x) => (
          <button
            key={x}
            type="button"
            aria-pressed={profile === x}
            onClick={() => setProfile(x)}
            className={cx(
              'px-3 py-2 text-start text-sm',
              profile === x ? 'bg-accent text-accent-ink' : 'bg-surface hover:bg-raised',
            )}
          >
            {t(`export.${x}`)}
            <span className={cx('ltr block text-xs', profile === x ? '' : 'text-muted')}>
              {VIDEO[x]
                ? (x === 'custom' ? size : VIDEO[x])!.join('×')
                : x === 'stems'
                  ? 'ZIP'
                  : 'WAV FLAC MP3'}
            </span>
          </button>
        ))}
      </div>
      {dims ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t('export.picture')}>
            <Select
              value={style}
              onChange={(s) => (setStyle(s), setArt(null))}
              options={(['waveform', 'spectrum', 'artwork', 'footage'] as const).map(
                (s) => [s, t(`export.style.${s}`)] as const,
              )}
            />
          </Field>
          <Field label={style === 'footage' ? t('export.footageFile') : t('export.imageFile')}>
            <input
              key={style}
              type="file"
              accept={style === 'footage' ? 'video/*' : 'image/*'}
              className="field py-1.5! text-xs!"
              onChange={(e) => setArt(e.target.files?.[0] ?? null)}
            />
          </Field>
          {style !== 'footage' && (
            <>
              <Field label={t('export.videoTitle')}>
                <input
                  className="field"
                  dir="auto"
                  maxLength={80}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                />
              </Field>
              <Field label={t('export.videoSubtitle')}>
                <input
                  className="field"
                  dir="auto"
                  maxLength={80}
                  value={subtitle}
                  onChange={(e) => setSubtitle(e.target.value)}
                />
              </Field>
            </>
          )}
          {style === 'footage' && (
            <Slider
              label={t('export.footageOffset')}
              value={offset}
              min={-10}
              max={30}
              step={0.05}
              digits={2}
              suffix=" s"
              onChange={setOffset}
            />
          )}
          {profile === 'custom' && (
            <div className="flex items-end gap-2" dir="ltr">
              {[0, 1].map((i) => (
                <Field key={i} label={t(i ? 'export.height' : 'export.width')}>
                  <input
                    type="number"
                    className="field w-24"
                    min={240}
                    max={3840}
                    step={2}
                    value={size[i]}
                    onChange={(e) =>
                      setSize(
                        (s) => s.map((v, j) => (j === i ? Number(e.target.value) : v)) as [number, number],
                      )
                    }
                  />
                </Field>
              ))}
            </div>
          )}
        </div>
      ) : (
        <Field label={t('export.format')} className="max-w-xs">
          <Select
            value={format}
            onChange={setFormat}
            options={AUDIO_FORMATS.map((x) => [x.id, t(`format.${x.id}`)] as const)}
          />
        </Field>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t('export.range')}>
          <Select
            value={range}
            onChange={setRange}
            options={[
              ['all', t('export.rangeAll', { d: clock(end) })],
              ['loop', t('export.rangeLoop', { d: clock(p.loop.end - p.loop.start) })],
            ]}
          />
        </Field>
        {profile !== 'stems' && (
          <div className="flex flex-col gap-2">
            <Toggle
              checked={normalize}
              onChange={setNormalize}
              label={t('export.normalize')}
              hint={t('export.normalizeHint')}
            />
            {normalize && (
              <Slider
                label={t('export.target')}
                value={lufs}
                min={-24}
                max={-8}
                suffix=" LUFS"
                onChange={setLufs}
              />
            )}
          </div>
        )}
      </div>
      {state ? (
        <div className="flex items-center gap-4" role="status">
          <div className="flex-1">
            <p className="mb-1.5 text-sm">{t(`export.step.${state.step}`)}</p>
            <Progress value={state.p} label={t(`export.step.${state.step}`)} />
          </div>
          <Button size="sm" onClick={() => abort.current?.abort()}>
            {t('common.cancel')}
          </Button>
        </div>
      ) : (
        <Button
          variant="primary"
          className="self-start"
          disabled={
            !!dims &&
            (dims[0] % 2 !== 0 ||
              dims[1] % 2 !== 0 ||
              dims[0] < 240 ||
              dims[1] < 240 ||
              (style !== 'waveform' && style !== 'spectrum' && !art))
          }
          onClick={() => void run()}
        >
          <Download className="size-4" />
          {t('export.run')}
        </Button>
      )}
      {error && <Notice tone="error">{error}</Notice>}
      {result && (
        <div className="rounded-md bg-raised p-3.5 text-sm" role="status">
          <p className="font-medium">
            {t('export.done')} <bdi>{result.name}</bdi>
          </p>
          <p className="mt-1 text-[13px] text-muted">
            <span className="ltr num">
              {f.bytes(result.bytes)} · {clock(result.seconds)}
              {result.loudness &&
                Number.isFinite(result.loudness.integrated) &&
                ` · ${result.loudness.integrated.toFixed(1)} LUFS · ${result.loudness.truePeakDb.toFixed(1)} dBTP`}
              {result.codec && ` · ${result.codec}`}
            </span>{' '}
            {result.loudness && <Source kind="measured" />}
          </p>
          {normalize && result.loudness && result.loudness.integrated < lufs - 0.6 && (
            <p className="mt-1 text-[13px] text-warn">{t('export.missed')}</p>
          )}
        </div>
      )}
      <p className="text-xs text-muted">{t('export.local')}</p>
    </div>
  )
}
