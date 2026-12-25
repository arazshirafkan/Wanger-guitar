import { Play, Share2, Square, Trash2, Upload } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { BUILTIN_PRESETS, GUITAR_CATEGORIES, VOCAL_CATEGORIES } from '@/content/presets'
import { effectDef, sanitizeParams } from '@/engine/effects'
import type { MsgKey } from '@/i18n'
import { useFormat, useT } from '@/i18n'
import { api, useServer } from '@/lib/api'
import type { Preset } from '@/lib/db'
import { download } from '@/lib/media'
import { useLibrary } from '@/store/library'
import { Button, confirmDialog, Empty, Page, Section, Segmented, Select, toast } from '@/ui/kit'
import { previewPreset, stopPreview } from '@/ui/presetAudio'
import { createProject } from './create'
import { apiMessage } from './Projects'
import { chainFromPreset } from './studio/Fx'

export function ChainLine({ p }: { p: Pick<Preset, 'effects'> }) {
  const t = useT()
  return (
    <span className="flex w-fit flex-wrap items-center gap-1 text-[13px] text-muted" dir="ltr">
      {p.effects.map((e, i) => (
        <span key={i} className="rounded-sm bg-raised px-1.5">
          {t(`fx.${e.type}` as MsgKey)}
        </span>
      ))}
    </span>
  )
}

export function PresetRow({
  p,
  playing,
  onPlay,
  children,
}: {
  p: Pick<Preset, 'name' | 'category' | 'target' | 'effects' | 'description'>
  playing: boolean
  onPlay: () => void
  children?: React.ReactNode
}) {
  const t = useT()
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
      <button
        type="button"
        aria-label={`${playing ? t('common.stop') : t('preset.preview')}: ${p.name}`}
        onClick={onPlay}
        className="inline-flex size-9 items-center justify-center rounded-full border border-line hover:border-accent hover:text-accent"
      >
        {playing ? (
          <Square className="size-3.5 fill-current" />
        ) : (
          <Play className="ms-0.5 size-3.5 fill-current" />
        )}
      </button>
      <div className="min-w-52 flex-1">
        <p className="font-medium">
          <bdi>{p.name}</bdi>{' '}
          <span className="text-[13px] font-normal text-muted">
            {p.category === 'mine'
              ? t(p.target === 'vocal' ? 'role.vocal' : 'role.guitar')
              : t(`preset.${p.category}` as MsgKey)}
          </span>
        </p>
        {p.description && (
          <p className="text-[13px]" dir="auto">
            {p.description}
          </p>
        )}
        <ChainLine p={p} />
      </div>
      <div className="flex gap-1.5">{children}</div>
    </li>
  )
}

export function usePreview(): [string | null, (id: string, p: Pick<Preset, 'effects'>) => void] {
  const [id, set] = useState<string | null>(null)
  useEffect(() => stopPreview, [])
  return [
    id,
    (x, p) => {
      if (id === x) {
        stopPreview()
        set(null)
      } else {
        previewPreset(p, () => set((c) => (c === x ? null : c)))
        set(x)
      }
    },
  ]
}

export default function Presets() {
  const t = useT()
  const nav = useNavigate()
  const { lang } = useFormat()
  const { presets, savePreset, deletePreset } = useLibrary()
  const { me, probe } = useServer()
  useEffect(() => void probe(), [probe])
  const [target, setTarget] = useState<'guitar' | 'vocal'>('guitar')
  const [cat, setCat] = useState('')
  const [playing, preview] = usePreview()
  const file = useRef<HTMLInputElement>(null)
  const mine = presets.filter((p) => p.target === target)
  const built = BUILTIN_PRESETS.filter((p) => p.target === target && (!cat || p.category === cat))
  const use = (p: Preset) =>
    void createProject('custom', t, false, (q) => ({ ...q, name: p.name })).then(async (id) => {
      const { loadProject, saveProject } = await import('@/lib/projects')
      const { makeTrack } = await import('@/engine/factory')
      const q = (await loadProject(id))!
      await saveProject({
        ...q,
        tracks: [
          makeTrack(t(`track.${p.target}`), 'audio', p.target, 0, {
            armed: true,
            effects: chainFromPreset(p),
          }),
        ],
      })
      void nav(`/studio/${id}`)
    })
  const importFile = async (f: File) => {
    try {
      const j = JSON.parse(await f.text()) as Partial<Preset>
      const effects = (Array.isArray(j.effects) ? j.effects : [])
        .filter((e) => effectDef(e?.type))
        .map((e) => ({
          type: e.type,
          bypass: e.bypass === true,
          params: sanitizeParams(e.type, e.params ?? {}),
        }))
      if (!effects.length || typeof j.name !== 'string') throw new Error('format')
      await savePreset({
        name: j.name.slice(0, 60),
        category: 'mine',
        target: j.target === 'vocal' ? 'vocal' : 'guitar',
        effects,
      })
      setTarget(j.target === 'vocal' ? 'vocal' : 'guitar')
    } catch {
      toast(t('preset.badFile'), 'error')
    }
  }
  return (
    <Page
      title={t('presets.title')}
      lead={t('presets.lead')}
      actions={
        <Button onClick={() => file.current?.click()}>
          <Upload className="size-4" />
          {t('preset.import')}
        </Button>
      }
    >
      <input
        ref={file}
        type="file"
        accept="application/json,.json"
        hidden
        onChange={(e) => {
          const x = e.target.files?.[0]
          e.target.value = ''
          if (x) void importFile(x)
        }}
      />
      <div className="mb-6 flex flex-wrap gap-3">
        <Segmented
          label={t('preset.target')}
          value={target}
          onChange={(v) => (setTarget(v), setCat(''))}
          options={[
            ['guitar', t('role.guitar')],
            ['vocal', t('role.vocal')],
          ]}
        />
        <Select
          aria-label={t('preset.category')}
          className="h-8!"
          value={cat}
          onChange={setCat}
          options={[
            ['', t('common.all')] as const,
            ...(target === 'guitar' ? GUITAR_CATEGORIES : VOCAL_CATEGORIES).map(
              (c) => [c as string, t(`preset.${c}`)] as const,
            ),
          ]}
        />
      </div>
      <Section title={t('preset.mine')}>
        {mine.length ? (
          <ul className="divide-y divide-line">
            {mine.map((p) => (
              <PresetRow key={p.id} p={p} playing={playing === p.id} onPlay={() => preview(p.id, p)}>
                <Button size="sm" onClick={() => use(p)}>
                  {t('preset.use')}
                </Button>
                <Button
                  size="sm"
                  onClick={() =>
                    download(
                      new Blob(
                        [JSON.stringify({ name: p.name, target: p.target, effects: p.effects }, null, 1)],
                        { type: 'application/json' },
                      ),
                      `${p.name}.json`,
                    )
                  }
                >
                  {t('preset.export')}
                </Button>
                {me && (
                  <Button
                    size="sm"
                    onClick={() =>
                      api('/community/presets', {
                        method: 'POST',
                        json: {
                          name: p.name,
                          description: '',
                          category: target === 'vocal' ? 'studioVocal' : 'clean',
                          target: p.target,
                          effects: p.effects,
                        },
                      })
                        .then(() => toast(t('community.published')))
                        .catch((e: unknown) => toast(t(apiMessage(e)), 'error'))
                    }
                  >
                    <Share2 className="size-3.5" />
                    {t('community.publish')}
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="danger"
                  aria-label={`${t('common.delete')}: ${p.name}`}
                  onClick={() =>
                    void confirmDialog({
                      title: t('preset.delete'),
                      body: p.name,
                      action: t('common.delete'),
                      danger: true,
                    }).then((ok) => (ok ? deletePreset(p.id) : undefined))
                  }
                >
                  <Trash2 className="size-3.5" />
                </Button>
              </PresetRow>
            ))}
          </ul>
        ) : (
          <Empty title={t('preset.noneMine')} body={t('preset.noneMineBody')} />
        )}
      </Section>
      <Section title={t('preset.builtin')} aside={t('preset.builtinHint')}>
        <ul className="divide-y divide-line" lang={lang}>
          {built.map((p) => (
            <PresetRow key={p.id} p={p} playing={playing === p.id} onPlay={() => preview(p.id, p)}>
              <Button size="sm" onClick={() => use(p)}>
                {t('preset.use')}
              </Button>
            </PresetRow>
          ))}
        </ul>
      </Section>
    </Page>
  )
}
