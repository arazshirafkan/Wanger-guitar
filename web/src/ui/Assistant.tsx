import { Send, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router'
import { useT } from '@/i18n'
import type { Answer, AssistantAction, AssistantContext, ChatTurn } from '@/lib/assistant'
import { answerLocally, askModel, AssistantError, describeContext } from '@/lib/assistant'
import { skillProfile } from '@/lib/dna'
import { logError } from '@/lib/errors'
import { useSettings } from '@/lib/settings'
import { useLibrary } from '@/store/library'
import { useAssistantPanel } from '@/store/panel'
import { useStudio } from '@/store/studio'
import { BUILTIN_PRESETS } from '@/content/presets'
import { checkMix } from '@/pages/Cover'
import { chainFromPreset, setChain } from '@/pages/studio/Fx'
import { Button, IconButton, Source, toast } from './kit'

interface Msg {
  role: 'user' | 'assistant'
  text: string
  answer?: Answer
}
const KEEP: { list: Msg[] } = { list: [] }

function context(page: string): AssistantContext {
  const lib = useLibrary.getState()
  const p = useStudio.getState().project
  return {
    lang: useSettings.getState().lang,
    page,
    ...(p
      ? {
          project: {
            id: p.id,
            name: p.name,
            bpm: p.bpm,
            key: p.key,
            tracks: p.tracks.map((k) => ({
              name: k.name,
              role: k.role,
              effects: k.effects.filter((e) => !e.bypass).map((e) => e.type),
            })),
          },
        }
      : {}),
    ...(lib.lastMix && (!p || lib.lastMix.projectId === p.id) ? { mix: lib.lastMix.mix } : {}),
    ...(lib.lastReport ? { report: lib.lastReport } : {}),
    ...(lib.lastSong ? { song: lib.lastSong } : {}),
    profile: skillProfile(lib.evidence),
  }
}

function Text({ text }: { text: string }) {
  return (
    <div className="flex flex-col gap-1.5" dir="auto">
      {text.split('\n').map((l, i) =>
        l.startsWith('- ') ? (
          <p key={i} className="ps-4 -indent-3" dir="auto">
            • {l.slice(2)}
          </p>
        ) : (
          l && (
            <p key={i} dir="auto">
              {l}
            </p>
          )
        ),
      )}
    </div>
  )
}

export default function Assistant() {
  const t = useT()
  const s = useSettings()
  const { pathname } = useLocation()
  const close = useAssistantPanel((x) => x.toggle)
  const seed = useAssistantPanel((x) => x.seed)
  const [list, setList] = useState<Msg[]>(KEEP.list)
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState(false)
  const end = useRef<HTMLDivElement>(null)
  const box = useRef<HTMLTextAreaElement>(null)
  const ac = useRef<AbortController | null>(null)
  const project = useStudio((x) => x.project)
  const i = s.lang === 'fa' ? 1 : 0
  useEffect(() => {
    KEEP.list = list
    end.current?.scrollIntoView({ block: 'end' })
  }, [list])
  useEffect(() => {
    box.current?.focus()
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && close()
    window.addEventListener('keydown', esc)
    return () => {
      window.removeEventListener('keydown', esc)
      ac.current?.abort()
    }
  }, [close])
  const ask = async (question: string) => {
    if (!question.trim() || busy) return
    const next: Msg[] = [...list, { role: 'user', text: question.trim() }]
    setList(next)
    setQ('')
    const ctx = context(pathname)
    if (s.ai.provider === 'local') {
      const a = answerLocally(question, ctx)
      setList([...next, { role: 'assistant', text: a.text, answer: a }])
      return
    }
    setBusy(true)
    ac.current = new AbortController()
    const today = new Date().toDateString()
    const used = s.aiUsage.day === today ? s.aiUsage.count : 0
    try {
      const a = await askModel(
        s.ai,
        next.map((m): ChatTurn => ({ role: m.role, content: m.text })),
        ctx,
        used,
        ac.current.signal,
      )
      s.set({ aiUsage: { day: today, count: used + 1 } })
      setList([...next, { role: 'assistant', text: a.text, answer: a }])
    } catch (e) {
      if (ac.current.signal.aborted) return
      const code = e instanceof AssistantError ? e.code : 'network'
      if (!(e instanceof AssistantError)) logError(e)
      // fall back to the built-in answers, and say so
      const a = answerLocally(question, ctx)
      setList([...next, { role: 'assistant', text: `${t(`ai.error.${code}`)}\n${a.text}`, answer: a }])
    } finally {
      setBusy(false)
    }
  }
  const askRef = useRef(ask)
  useEffect(() => {
    askRef.current = ask
  })
  useEffect(() => {
    if (!seed) return
    useAssistantPanel.getState().clearSeed()
    void askRef.current(seed)
  }, [seed])

  const act = (a: AssistantAction) => {
    if (a.type === 'link')
      return (
        <Link
          to={a.to}
          className="inline-flex h-8 items-center rounded-md border border-line px-2.5 text-[13px] font-medium hover:border-muted"
        >
          {a.label[i]}
        </Link>
      )
    if (a.type === 'preset') {
      const track = project?.tracks.find((k) => k.id === useStudio.getState().trackId)
      const p = BUILTIN_PRESETS.find((x) => x.id === a.presetId)
      if (!track || !p)
        return (
          <Link
            to="/presets"
            className="inline-flex h-8 items-center rounded-md border border-line px-2.5 text-[13px] font-medium hover:border-muted"
          >
            {p?.name}
          </Link>
        )
      return (
        <Button
          size="sm"
          onClick={() => {
            setChain(track.id, chainFromPreset(p))
            toast(t('assistant.applied', { p: p.name, t: track.name }))
          }}
        >
          {a.label[i]}
        </Button>
      )
    }
    return (
      <Button
        size="sm"
        disabled={busy || !project}
        onClick={() => {
          setBusy(true)
          checkMix(project!)
            .then(() => {
              const r = answerLocally('mix', context(pathname))
              setList((l) => [...l, { role: 'assistant', text: r.text, answer: r }])
            })
            .catch(() => toast(t('job.failed'), 'error'))
            .finally(() => setBusy(false))
        }}
      >
        {a.label[i]}
      </Button>
    )
  }

  return (
    <aside
      aria-label={t('assistant.title')}
      className="fixed inset-y-0 end-0 z-40 flex w-full max-w-sm flex-col border-s border-line bg-surface shadow-xl"
    >
      <header className="flex items-center justify-between border-b border-line py-2.5 ps-4 pe-2.5">
        <h2 className="text-base">{t('assistant.title')}</h2>
        <IconButton label={t('common.close')} onClick={close}>
          <X />
        </IconButton>
      </header>
      <div className="flex-1 overflow-y-auto p-4 text-sm" role="log" aria-live="polite">
        {!list.length && (
          <div>
            <p className="mb-4 text-muted">{t('assistant.intro')}</p>
            <div className="flex flex-col items-start gap-1.5">
              {(['assistant.try1', 'assistant.try2', 'assistant.try3', 'assistant.try4'] as const).map(
                (k) => (
                  <button
                    key={k}
                    type="button"
                    dir="auto"
                    className="rounded-md border border-line px-3 py-1.5 text-start hover:border-muted"
                    onClick={() => void ask(t(k))}
                  >
                    {t(k)}
                  </button>
                ),
              )}
            </div>
          </div>
        )}
        {list.map((m, k) =>
          m.role === 'user' ? (
            <p key={k} dir="auto" className="ms-10 mb-4 rounded-md bg-raised px-3 py-2">
              {m.text}
            </p>
          ) : (
            <div key={k} className="mb-5">
              <Text text={m.text} />
              {m.answer && (
                <>
                  {m.answer.actions.length > 0 && (
                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      {m.answer.actions.map((a, j) => (
                        <span key={j}>{act(a)}</span>
                      ))}
                    </div>
                  )}
                  <p className="mt-2 flex items-center gap-2 text-xs text-muted">
                    <Source kind={m.answer.basis} />
                    {m.answer.used.length > 0 && t('assistant.used')}
                  </p>
                </>
              )}
            </div>
          ),
        )}
        {busy && (
          <p className="text-muted" role="status">
            {t('assistant.thinking')}
          </p>
        )}
        <div ref={end} />
      </div>
      <form
        className="border-t border-line p-3"
        onSubmit={(e) => {
          e.preventDefault()
          void ask(q)
        }}
      >
        <div className="flex items-end gap-2">
          <textarea
            ref={box}
            rows={2}
            dir="auto"
            className="field flex-1 resize-none"
            maxLength={2000}
            aria-label={t('assistant.question')}
            placeholder={t('assistant.question')}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              e.stopPropagation()
              if (e.key === 'Escape') close()
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                void ask(q)
              }
            }}
          />
          <Button
            type="submit"
            variant="primary"
            aria-label={t('assistant.send')}
            disabled={!q.trim() || busy}
          >
            <Send className="size-4 rtl:-scale-x-100" />
          </Button>
        </div>
        {s.ai.provider === 'local' ? (
          <p className="mt-1.5 text-xs text-muted">{t('assistant.local')}</p>
        ) : (
          <details className="mt-1.5 text-xs text-muted">
            <summary>{t('assistant.sends')}</summary>
            <pre className="ltr mt-1 max-h-32 overflow-auto rounded-sm bg-bg p-2 whitespace-pre-wrap">
              {describeContext(context(pathname))}
            </pre>
          </details>
        )}
      </form>
    </aside>
  )
}
