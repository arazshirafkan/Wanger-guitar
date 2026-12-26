import { FileMusic, Trash2, Wand2 } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { uid } from '@/engine/factory'
import { useFormat, useT } from '@/i18n'
import type { AssetMeta, Song } from '@/lib/db'
import { db } from '@/lib/db'
import { logError } from '@/lib/errors'
import { AUDIO_ACCEPT, ImportError, importAudio } from '@/lib/media'
import { collectGarbage } from '@/lib/projects'
import { useSettings } from '@/lib/settings'
import { useLibrary } from '@/store/library'
import { Button, confirmDialog, cx, Empty, Page, Progress, Section, toast } from '@/ui/kit'
import { usePlayer } from '@/ui/player'
import { ReferencePlayer } from '@/ui/ReferencePlayer'
import { ChordLane, SectionList, SongFacts } from '@/ui/SongView'
import { isAbort, runJob } from '@/workers/client'
import { projectFromAsset } from './create'
import { addSong } from './songTools'

export default function Songs() {
  const t = useT()
  const s = useSettings()
  const [songs, setSongs] = useState<Song[] | null>(null)
  const [q, setQ] = useSearchParams()
  const file = useRef<HTMLInputElement>(null)
  const load = useCallback(
    () =>
      db()
        .then((d) => d.getAll('songs'))
        .then((l) => setSongs(l.sort((a, b) => b.createdAt - a.createdAt))),
    [],
  )
  useEffect(() => void load(), [load])
  const cur = songs?.find((x) => x.id === q.get('id')) ?? songs?.[0]
  const add = async (f: File) => {
    try {
      const song = await addSong(await importAudio(f, s.sampleRate))
      await load()
      setQ({ id: song.id })
    } catch (e) {
      toast(t(e instanceof ImportError ? `import.${e.code}` : 'import.unreadable'), 'error')
    }
  }
  return (
    <Page
      title={t('songs.title')}
      lead={t('songs.lead')}
      actions={
        <Button variant="primary" onClick={() => file.current?.click()}>
          <FileMusic className="size-4" />
          {t('songs.add')}
        </Button>
      }
    >
      <input
        ref={file}
        type="file"
        accept={AUDIO_ACCEPT}
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (f) void add(f)
        }}
      />
      {songs && !songs.length && <Empty title={t('songs.empty')} body={t('songs.emptyBody')} />}
      {cur && (
        <div className="grid gap-8 lg:grid-cols-[210px_1fr]">
          <nav aria-label={t('songs.list')} className="flex gap-1 overflow-x-auto lg:flex-col">
            {songs!.map((x) => (
              <button
                key={x.id}
                type="button"
                aria-current={x.id === cur.id || undefined}
                onClick={() => setQ({ id: x.id })}
                dir="auto"
                className={cx(
                  'max-w-52 shrink-0 truncate rounded-md px-3 py-2 text-start text-sm',
                  x.id === cur.id ? 'bg-raised font-medium' : 'text-muted hover:text-text',
                )}
              >
                {x.title}
              </button>
            ))}
          </nav>
          <SongDetail key={cur.id} song={cur} onChange={load} />
        </div>
      )}
    </Page>
  )
}

function SongDetail({ song, onChange }: { song: Song; onChange: () => Promise<unknown> }) {
  const t = useT()
  const f = useFormat()
  const nav = useNavigate()
  const [asset, setAsset] = useState<AssetMeta | null>(null)
  const [p, setP] = useState<number | null>(null)
  const [loop, setLoop] = useState<{ start: number; end: number } | null>(null)
  const player = usePlayer(song.assetId)
  const addSession = useLibrary((x) => x.addSession)
  const seconds = useRef(0)
  const ac = useRef<AbortController | null>(null)
  useEffect(() => {
    void db()
      .then((d) => d.get('assets', song.assetId))
      .then((a) => setAsset(a ?? null))
    useLibrary.setState({ lastSong: song.analysis })
    return () => ac.current?.abort()
  }, [song.assetId, song.analysis])
  // practice time counts only while something is looping
  useEffect(() => {
    if (!player.playing || !loop) return
    const i = setInterval(() => seconds.current++, 1000)
    return () => clearInterval(i)
  }, [player.playing, loop])
  useEffect(
    () => () => {
      if (seconds.current >= 30)
        void addSession({ exerciseId: null, title: song.title, bpm: null, seconds: seconds.current })
    },
    [addSession, song.title],
  )
  const save = async (x: Partial<Song>) => {
    await (await db()).put('songs', { ...song, ...x })
    await onChange()
  }
  const analyse = async () => {
    setP(0)
    ac.current = new AbortController()
    try {
      const analysis = await runJob(
        'song',
        { clip: { assetId: song.assetId } },
        { onProgress: setP, signal: ac.current.signal },
      )
      await save({ analysis })
    } catch (e) {
      if (!isAbort(e)) {
        logError(e)
        toast(t('job.failed'), 'error')
      }
    } finally {
      setP(null)
    }
  }
  if (!asset) return <p className="text-muted">{t('common.loading')}</p>
  const a = song.analysis
  const practise = (s: { start: number; end: number }) => {
    setLoop(s)
    void player.play(s.start, s.end, true)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }
  const toProject = async (section?: { start: number; end: number }) => {
    const id = await projectFromAsset(asset, 'cover', t, song.title, 'reference', a?.tempo.bpm)
    if (a || section) {
      const { loadProject, saveProject } = await import('@/lib/projects')
      const pr = (await loadProject(id))!
      await saveProject({
        ...pr,
        key: a ? { root: a.key.root, scaleId: a.key.mode } : null,
        markers: (a?.sections ?? []).map((s) => ({
          id: uid(),
          time: s.start,
          end: s.end,
          name: t('song.part', { l: s.label }),
        })),
        ...(section ? { loop: { enabled: true, ...section } } : {}),
      })
    }
    void nav(section ? `/studio/${id}` : `/cover/${id}`)
  }
  return (
    <div className="min-w-0">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <input
          key={song.title}
          aria-label={t('songs.name')}
          dir="auto"
          defaultValue={song.title}
          maxLength={120}
          className="min-w-0 flex-1 rounded-md border border-transparent bg-transparent text-xl font-semibold hover:border-line"
          onBlur={(e) =>
            e.target.value.trim() &&
            e.target.value !== song.title &&
            void save({ title: e.target.value.trim() })
          }
        />
        <Button
          size="sm"
          variant="danger"
          onClick={() =>
            void confirmDialog({
              title: t('songs.delete'),
              body: t('songs.deleteBody'),
              action: t('common.delete'),
              danger: true,
            }).then(async (ok) => {
              if (!ok) return
              await (await db()).delete('songs', song.id)
              await collectGarbage()
              await onChange()
            })
          }
        >
          <Trash2 className="size-4" />
          {t('common.delete')}
        </Button>
      </div>
      <ReferencePlayer
        asset={asset}
        player={player}
        analysis={a}
        loop={loop}
        onLoop={setLoop}
        spans={a?.difficult.map((d) => ({ ...d, color: '--warn' }))}
      />
      <div className={a ? 'mt-6' : 'mt-6 mb-8'}>
        {p !== null ? (
          <div className="flex max-w-md items-center gap-3" role="status">
            <Progress value={p} label={t('song.analysing')} />
            <Button size="sm" onClick={() => ac.current?.abort()}>
              {t('common.cancel')}
            </Button>
          </div>
        ) : !a ? (
          <Empty title={t('song.notAnalysed')} body={t('song.notAnalysedBody')}>
            <Button variant="primary" size="sm" onClick={() => void analyse()}>
              <Wand2 className="size-4" />
              {t('song.analyse')}
            </Button>
          </Empty>
        ) : (
          <>
            <Section title={t('song.overview')}>
              <SongFacts a={a} />
            </Section>
            <Section title={t('song.chords')} aside={t('song.chordsHint')}>
              <ChordLane a={a} position={player.position} onSeek={player.seek} />
            </Section>
            <SectionList a={a} onPick={practise} action={t('song.loopThis')} />
          </>
        )}
      </div>
      <Section title={t('song.next')}>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => void toProject()}>{t('song.toCover')}</Button>
          <Button disabled={!loop} onClick={() => loop && void toProject(loop)}>
            {t('song.recordSection')}
          </Button>
          {a && a.chords.length > 0 && (
            <Button
              onClick={() => void nav(`/learn/chords?root=${a.chords[0]!.root}&type=${a.chords[0]!.type}`)}
            >
              {t('song.learnChords')}
            </Button>
          )}
        </div>
        {!loop && <p className="mt-2 text-[13px] text-muted">{t('song.recordHint')}</p>}
      </Section>
      <Section title={t('project.notes')}>
        <textarea
          className="field min-h-24 w-full"
          dir="auto"
          defaultValue={song.notes}
          aria-label={t('project.notes')}
          onBlur={(e) => e.target.value !== song.notes && void save({ notes: e.target.value })}
        />
        <p className="mt-1 text-xs text-muted">{t('songs.added', { d: f.date(song.createdAt) })}</p>
      </Section>
    </div>
  )
}
