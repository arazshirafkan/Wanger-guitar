import { Archive, Cloud, CloudDownload, Copy, Trash2, Upload, Users } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { projectEnd } from '@/engine/mixer'
import type { Project } from '@/engine/types'
import type { MsgKey } from '@/i18n'
import { clock, useFormat, useT } from '@/i18n'
import type { Member, RemoteProject } from '@/lib/api'
import { api, ApiError, pullProject, pushProject, useServer } from '@/lib/api'
import { logError } from '@/lib/errors'
import { download } from '@/lib/media'
import {
  deleteProject,
  duplicateProject,
  exportBundle,
  importBundle,
  listProjects,
  ProjectFormatError,
} from '@/lib/projects'
import {
  Button,
  confirmDialog,
  Dialog,
  Empty,
  Field,
  IconButton,
  Page,
  Section,
  Select,
  toast,
} from '@/ui/kit'

export const apiMessage = (e: unknown): MsgKey => {
  if (!(e instanceof ApiError)) return 'api.unknown'
  const known: Record<string, MsgKey> = {
    network: 'api.network',
    conflict: 'api.conflict',
    'quota-exceeded': 'api.quota',
    'invalid-credentials': 'api.credentials',
    'email-taken': 'api.taken',
    'rate-limited': 'api.rate',
    'weak-password': 'api.password',
    'not-found': 'api.notFound',
    forbidden: 'api.forbidden',
    'too-large': 'import.tooLarge',
    invalid: 'api.invalid',
    'bad-link': 'api.badLink',
    'wrong-password': 'api.wrongPassword',
    'no-mail': 'account.noMail',
  }
  return known[e.code] ?? 'api.unknown'
}

export default function Projects() {
  const t = useT()
  const f = useFormat()
  const [list, setList] = useState<Project[] | null>(null)
  const [remote, setRemote] = useState<RemoteProject[]>([])
  const [q, setQ] = useState('')
  const [sort, setSort] = useState<'updated' | 'name'>('updated')
  const [busy, setBusy] = useState<{ id: string; p: number } | null>(null)
  const [share, setShare] = useState<RemoteProject | null>(null)
  const file = useRef<HTMLInputElement>(null)
  const { me, probe } = useServer()
  const load = useCallback(async () => setList(await listProjects()), [])
  const loadRemote = useCallback(async () => {
    if (useServer.getState().me) setRemote(await api<RemoteProject[]>('/projects').catch(() => []))
  }, [])
  useEffect(() => {
    void load()
    void probe().then(loadRemote)
  }, [load, loadRemote, probe])
  const fail = (e: unknown) => {
    if (!(e instanceof ApiError)) logError(e)
    toast(t(apiMessage(e)), 'error')
  }
  const push = async (p: Project, force = false): Promise<void> => {
    setBusy({ id: p.id, p: 0 })
    try {
      await pushProject(p, (v) => setBusy({ id: p.id, p: v }), force)
      toast(t('sync.pushed'))
      await loadRemote()
    } catch (e) {
      if (e instanceof ApiError && e.code === 'conflict') {
        if (
          await confirmDialog({
            title: t('sync.conflict'),
            body: t('sync.conflictBody'),
            action: t('sync.overwrite'),
          })
        )
          return await push(p, true)
      } else fail(e)
    } finally {
      setBusy(null)
    }
  }
  const pull = async (id: string) => {
    if (
      list?.some((p) => p.id === id) &&
      !(await confirmDialog({ title: t('sync.pull'), body: t('sync.pullBody'), action: t('sync.pull') }))
    )
      return
    setBusy({ id, p: 0 })
    try {
      await pullProject(id, (v) => setBusy({ id, p: v }))
      await load()
      toast(t('sync.pulled'))
    } catch (e) {
      fail(e)
    } finally {
      setBusy(null)
    }
  }
  const shown = (list ?? [])
    .filter((p) => p.name.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => (sort === 'name' ? a.name.localeCompare(b.name) : b.updatedAt - a.updatedAt))
  const online = new Map(remote.map((r) => [r.id, r]))
  return (
    <Page
      title={t('projects.title')}
      lead={t('projects.lead')}
      actions={
        <Button onClick={() => file.current?.click()}>
          <Upload className="size-4" />
          {t('projects.restore')}
        </Button>
      }
    >
      <input
        ref={file}
        type="file"
        accept=".wanger,.zip"
        hidden
        onChange={(e) => {
          const x = e.target.files?.[0]
          e.target.value = ''
          if (x)
            void x
              .arrayBuffer()
              .then((b) => importBundle(new Uint8Array(b)))
              .then(async (p) => {
                await load()
                toast(t('projects.restored', { name: p.name }))
              })
              .catch((err: unknown) => {
                if (!(err instanceof ProjectFormatError)) logError(err)
                toast(t(err instanceof ProjectFormatError ? 'projects.badFile' : 'api.unknown'), 'error')
              })
        }}
      />
      {list && !list.length ? (
        <Empty title={t('home.noProjects')} body={t('studio.firstProject')}>
          <Link to="/studio" className="text-accent underline">
            {t('home.openStudio')}
          </Link>
        </Empty>
      ) : (
        <>
          <div className="mb-3 flex flex-wrap gap-3">
            <input
              type="search"
              className="field w-64"
              placeholder={t('projects.search')}
              aria-label={t('projects.search')}
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
            <Select
              aria-label={t('projects.sort')}
              value={sort}
              onChange={setSort}
              options={[
                ['updated', t('projects.byDate')],
                ['name', t('projects.byName')],
              ]}
            />
          </div>
          <ul className="divide-y divide-line border-y border-line">
            {shown.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
                <Link to={`/studio/${p.id}`} className="min-w-52 flex-1 hover:text-accent">
                  <span className="font-medium" dir="auto">
                    {p.name}
                  </span>
                  <span className="block text-[13px] text-muted">
                    {t(`template.${p.template}` as MsgKey)} · {t('timeline.tracks', { n: p.tracks.length })} ·{' '}
                    <bdi className="ltr num">{clock(projectEnd(p))}</bdi> · {f.date(p.updatedAt)}
                  </span>
                </Link>
                {busy?.id === p.id && (
                  <span className="num text-[13px] text-muted">{f.num(Math.round(busy.p * 100))}%</span>
                )}
                <div className="flex gap-0.5">
                  {me && (
                    <IconButton
                      label={`${online.has(p.id) ? t('sync.update') : t('sync.push')}: ${p.name}`}
                      disabled={!!busy}
                      onClick={() => void push(p)}
                    >
                      <Cloud className={online.has(p.id) ? 'text-accent' : undefined} />
                    </IconButton>
                  )}
                  {online.get(p.id)?.role === 'owner' && (
                    <IconButton
                      label={`${t('share.title')}: ${p.name}`}
                      onClick={() => setShare(online.get(p.id)!)}
                    >
                      <Users />
                    </IconButton>
                  )}
                  <IconButton
                    label={`${t('projects.backup')}: ${p.name}`}
                    onClick={() =>
                      void exportBundle(p).then((z) =>
                        download(
                          new Blob([z as Uint8Array<ArrayBuffer>], { type: 'application/zip' }),
                          `${p.name}.wanger`,
                        ),
                      )
                    }
                  >
                    <Archive />
                  </IconButton>
                  <IconButton
                    label={`${t('common.duplicate')}: ${p.name}`}
                    onClick={() => void duplicateProject(p, `${p.name} ${t('common.copySuffix')}`).then(load)}
                  >
                    <Copy />
                  </IconButton>
                  <IconButton
                    label={`${t('common.delete')}: ${p.name}`}
                    onClick={() =>
                      void confirmDialog({
                        title: t('projects.delete', { name: p.name }),
                        body: t('projects.deleteBody'),
                        action: t('common.delete'),
                        danger: true,
                      }).then(async (ok) => {
                        if (ok) await deleteProject(p.id).then(load)
                      })
                    }
                  >
                    <Trash2 />
                  </IconButton>
                </div>
              </li>
            ))}
          </ul>
          {!shown.length && list && <p className="py-4 text-sm text-muted">{t('projects.noMatch')}</p>}
        </>
      )}
      {me && (
        <Section title={t('projects.cloud')} className="mt-9">
          {remote.length ? (
            <ul className="divide-y divide-line">
              {remote.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center gap-3 py-2.5 text-sm">
                  <span className="flex-1" dir="auto">
                    {r.name}
                    <span className="block text-[13px] text-muted">
                      {t(`share.${r.role}`)} {r.role !== 'owner' && `· ${r.owner}`} ·{' '}
                      {t('sync.revision', { n: r.revision })} · {f.date(r.updatedAt)}
                    </span>
                  </span>
                  <Button size="sm" disabled={!!busy} onClick={() => void pull(r.id)}>
                    <CloudDownload className="size-4" />
                    {t('sync.pull')}
                  </Button>
                  {r.role === 'owner' && (
                    <Button
                      size="sm"
                      variant="danger"
                      onClick={() =>
                        void confirmDialog({
                          title: t('sync.deleteRemote'),
                          body: t('sync.deleteRemoteBody'),
                          action: t('common.delete'),
                          danger: true,
                        }).then((ok) => {
                          if (ok) api(`/projects/${r.id}`, { method: 'DELETE' }).then(loadRemote).catch(fail)
                        })
                      }
                    >
                      {t('common.delete')}
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted">{t('projects.noCloud')}</p>
          )}
        </Section>
      )}
      {share && <Share project={share} onClose={() => setShare(null)} />}
    </Page>
  )
}

function Share({ project, onClose }: { project: RemoteProject; onClose: () => void }) {
  const t = useT()
  const [members, setMembers] = useState<Member[]>([])
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<'viewer' | 'editor'>('viewer')
  const load = useCallback(
    () => api<Member[]>(`/projects/${project.id}/members`).then(setMembers),
    [project.id],
  )
  const fail = (e: unknown) => toast(t(apiMessage(e)), 'error')
  useEffect(() => void load().catch(() => undefined), [load])
  return (
    <Dialog open onClose={onClose} title={t('share.title')}>
      <p className="mb-3 text-sm text-muted">{t('share.lead')}</p>
      <form
        className="mb-4 flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          api(`/projects/${project.id}/members`, { method: 'POST', json: { email, role } })
            .then(() => (setEmail(''), load()))
            .catch(fail)
        }}
      >
        <Field label={t('account.email')} className="flex-1">
          <input
            type="email"
            required
            className="field"
            dir="ltr"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </Field>
        <Select
          aria-label={t('share.role')}
          value={role}
          onChange={setRole}
          options={[
            ['viewer', t('share.viewer')],
            ['editor', t('share.editor')],
          ]}
        />
        <Button type="submit" variant="primary">
          {t('share.add')}
        </Button>
      </form>
      <ul className="divide-y divide-line text-sm">
        {members.map((m) => (
          <li key={m.userId} className="flex items-center gap-3 py-2">
            <span className="flex-1">
              {m.name || m.email}
              <span className="block text-[13px] text-muted">{t(`share.${m.role}`)}</span>
            </span>
            {m.role !== 'owner' && (
              <IconButton
                label={`${t('common.remove')}: ${m.email}`}
                onClick={() =>
                  void api(`/projects/${project.id}/members/${m.userId}`, { method: 'DELETE' })
                    .then(load)
                    .catch(fail)
                }
              >
                <Trash2 />
              </IconButton>
            )}
          </li>
        ))}
      </ul>
    </Dialog>
  )
}
