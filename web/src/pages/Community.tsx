import { Download, Flag, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { effectDef, sanitizeParams } from '@/engine/effects'
import { useT } from '@/i18n'
import type { ReportedPreset, SharedPreset } from '@/lib/api'
import { api, useServer } from '@/lib/api'
import { useLibrary } from '@/store/library'
import { Account } from '@/ui/Account'
import { Button, confirmDialog, Dialog, Empty, Notice, Page, Section, Segmented, toast } from '@/ui/kit'
import { PresetRow, usePreview } from './Presets'
import { apiMessage } from './Projects'

export default function Community() {
  const t = useT()
  const { info, me, probe } = useServer()
  const [list, setList] = useState<SharedPreset[] | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [target, setTarget] = useState<'guitar' | 'vocal'>('guitar')
  const [q, setQ] = useState('')
  const [reporting, setReporting] = useState<SharedPreset | null>(null)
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
                    <Button size="sm" variant="ghost" onClick={() => setReporting(p)}>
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
      {me?.admin && <Moderation onChange={load} />}
      <Dialog open={!!reporting} onClose={() => setReporting(null)} title={t('report.title')}>
        <div className="flex flex-col items-start gap-2">
          {(['inappropriate', 'spam', 'broken'] as const).map((reason) => (
            <Button
              key={reason}
              onClick={() => {
                const id = reporting!.id
                setReporting(null)
                api(`/community/presets/${id}/report`, { method: 'POST', json: { reason } })
                  .then(() => toast(t('community.reported')))
                  .catch(fail)
              }}
            >
              {t(`report.${reason}`)}
            </Button>
          ))}
        </div>
      </Dialog>
    </Page>
  )
}

/** Only for addresses the operator listed as administrators. */
function Moderation({ onChange }: { onChange: () => void }) {
  const t = useT()
  const [list, setList] = useState<ReportedPreset[] | null>(null)
  const [playing, preview] = usePreview()
  const fail = (e: unknown) => toast(t(apiMessage(e)), 'error')
  const load = useCallback(() => {
    api<ReportedPreset[]>('/community/moderation')
      .then((l) =>
        setList(
          l.map((p) => ({
            ...p,
            effects: p.effects
              .filter((e) => effectDef(e.type))
              .map((e) => ({ ...e, params: sanitizeParams(e.type, e.params) })),
          })),
        ),
      )
      .catch((e: unknown) => toast(t(apiMessage(e)), 'error'))
  }, [t])
  useEffect(load, [load])
  const act = (id: string, method: 'POST' | 'DELETE') =>
    api(`/community/moderation/${id}${method === 'POST' ? '/approve' : ''}`, { method })
      .then(() => {
        load()
        onChange()
      })
      .catch(fail)
  return (
    <Section title={t('mod.title')}>
      {list && !list.length && <p className="text-sm text-muted">{t('mod.empty')}</p>}
      <ul className="divide-y divide-line">
        {list?.map((p) => (
          <PresetRow
            key={p.id}
            p={{ ...p, category: 'mine' }}
            playing={playing === p.id}
            onPlay={() => preview(p.id, p)}
          >
            <span className="self-center text-[13px] text-muted">
              {p.hidden && `${t('mod.hidden')} · `}
              {Object.entries(p.reports)
                .map(([r, n]) => `${t(`report.${r as 'spam'}`)}: ${n}`)
                .join(' · ')}
            </span>
            <Button
              size="sm"
              aria-label={t('mod.keepLabel', { n: p.name })}
              onClick={() => void act(p.id, 'POST')}
            >
              {t('mod.keep')}
            </Button>
            <Button
              size="sm"
              variant="danger"
              onClick={() =>
                void confirmDialog({
                  title: t('mod.delete'),
                  body: p.name,
                  action: t('common.delete'),
                  danger: true,
                }).then((ok) => (ok ? act(p.id, 'DELETE') : undefined))
              }
            >
              {t('common.delete')}
            </Button>
          </PresetRow>
        ))}
      </ul>
    </Section>
  )
}
