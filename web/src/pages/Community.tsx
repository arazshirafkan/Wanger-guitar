import { Download, Flag, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { effectDef, sanitizeParams } from '@/engine/effects'
import { useT } from '@/i18n'
import type { SharedPreset } from '@/lib/api'
import { api, useServer } from '@/lib/api'
import { useLibrary } from '@/store/library'
import { Account } from '@/ui/Account'
import { Button, confirmDialog, Empty, Notice, Page, Section, Segmented, toast } from '@/ui/kit'
import { PresetRow, usePreview } from './Presets'
import { apiMessage } from './Projects'

export default function Community() {
  const t = useT()
  const { info, me, probe } = useServer()
  const [list, setList] = useState<SharedPreset[] | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [target, setTarget] = useState<'guitar' | 'vocal'>('guitar')
  const [q, setQ] = useState('')
  const [playing, preview] = usePreview()
  const save = useLibrary((s) => s.savePreset)
  useEffect(() => void probe(), [probe])
  const load = useCallback(() => {
    api<SharedPreset[]>(`/community/presets?target=${target}&q=${encodeURIComponent(q)}`)
      .then((l) => {
        // presets come from other people: unknown effects are dropped and every value is clamped
        setList(
          l.map((p) => ({
            ...p,
            effects: p.effects
              .filter((e) => effectDef(e.type))
              .map((e) => ({ ...e, params: sanitizeParams(e.type, e.params) })),
          })),
        )
        setError(null)
      })
      .catch(setError)
  }, [target, q])
  useEffect(() => {
    if (!info) return
    const i = setTimeout(load, 200)
    return () => clearTimeout(i)
  }, [info, me, load])
  const fail = (e: unknown) => toast(t(apiMessage(e)), 'error')
  return (
    <Page title={t('community.title')} lead={t('community.lead')}>
      {info === null && (
        <div className="max-w-2xl">
          <Notice>{t('community.noServer')}</Notice>
          <p className="mt-4 text-sm text-muted">{t('community.offline')}</p>
        </div>
      )}
      {info && !me && (
        <Section title={t('community.join')}>
          <Account />
        </Section>
      )}
      {info && (
        <Section
          title={t('community.presets')}
          aside={
            <Segmented
              label={t('preset.target')}
              value={target}
              onChange={setTarget}
              options={[
                ['guitar', t('role.guitar')],
                ['vocal', t('role.vocal')],
              ]}
            />
          }
        >
          <input
            type="search"
            className="field mb-2 w-64"
            placeholder={t('community.search')}
            aria-label={t('community.search')}
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          {error !== null && <Notice tone="error">{t(apiMessage(error))}</Notice>}
          {list && !list.length && <Empty title={t('community.empty')} body={t('community.emptyBody')} />}
          <ul className="divide-y divide-line">
            {list?.map((p) => (
              <PresetRow key={p.id} p={p} playing={playing === p.id} onPlay={() => preview(p.id, p)}>
                <span className="self-center text-[13px] text-muted">
                  {t('community.by', { a: p.author, n: p.installs })}
                </span>
                <Button
                  size="sm"
                  onClick={() =>
                    void save({ name: p.name, category: 'mine', target: p.target, effects: p.effects }).then(
                      () => {
                        toast(t('community.installed'))
                        if (me)
                          api(`/community/presets/${p.id}/install`, { method: 'POST' })
                            .then(load)
                            .catch(() => undefined)
                      },
                    )
                  }
                >
                  <Download className="size-3.5" />
                  {t('community.install')}
                </Button>
                {p.mine ? (
                  <Button
                    size="sm"
                    variant="danger"
                    onClick={() =>
                      void confirmDialog({
                        title: t('community.remove'),
                        body: p.name,
                        action: t('common.delete'),
                        danger: true,
                      }).then((ok) =>
                        ok
                          ? api(`/community/presets/${p.id}`, { method: 'DELETE' }).then(load).catch(fail)
                          : undefined,
                      )
                    }
                  >
                    <Trash2 className="size-3.5" />
                    {t('common.delete')}
                  </Button>
                ) : (
                  me && (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() =>
                        api(`/community/presets/${p.id}/report`, {
                          method: 'POST',
                          json: { reason: 'inappropriate' },
                        })
                          .then(() => toast(t('community.reported')))
                          .catch(fail)
                      }
                    >
                      <Flag className="size-3.5" />
                      {t('community.report')}
                    </Button>
                  )
                )}
              </PresetRow>
            ))}
          </ul>
        </Section>
      )}
    </Page>
  )
}
