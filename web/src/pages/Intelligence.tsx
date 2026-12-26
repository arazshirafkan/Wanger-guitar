import { FileAudio, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { exerciseById } from '@/content/exercises'
import { bpmText, useFormat, useT } from '@/i18n'
import type { AssetMeta, Evidence, PracticeSession, SkillId } from '@/lib/db'
import { db } from '@/lib/db'
import type { SkillState } from '@/lib/dna'
import { HALF_LIFE_DAYS, skillProfile } from '@/lib/dna'
import { logError } from '@/lib/errors'
import { AUDIO_ACCEPT, ImportError, importAudio } from '@/lib/media'
import { useSettings } from '@/lib/settings'
import { useLibrary } from '@/store/library'
import { useAssistantPanel } from '@/store/panel'
import { Button, confirmDialog, cx, Empty, Field, Notice, Page, Section, Source, toast } from '@/ui/kit'
import { Report } from '@/ui/Report'
import { runJob } from '@/workers/client'

export default function Intelligence() {
  const t = useT()
  const f = useFormat()
  const lib = useLibrary()
  const [q, setQ] = useSearchParams()
  const profile = skillProfile(lib.evidence)
  const known = profile.filter((p) => p.score !== null)
  const weak = [...known].sort((a, b) => a.score! - b.score!).filter((p) => p.score! < 80)
  const session = lib.sessions.find((x) => x.id === q.get('session'))
  const takes = lib.sessions.filter((x) => x.report)
  const [sel, setSel] = useState<SkillId | null>(null)
  const ask = useAssistantPanel((x) => x.ask)

  if (session?.report) return <SessionReport session={session} onBack={() => setQ({})} />
  return (
    <Page title={t('intel.title')} lead={t('intel.lead')}>
      <div className="grid gap-10 lg:grid-cols-[1.35fr_1fr]">
        <Section title={t('intel.dna')} aside={t('intel.dnaHint')}>
          <DnaChart profile={profile} selected={sel} onSelect={(k) => setSel(sel === k ? null : k)} />
          {!known.length && <p className="mt-3 text-sm text-muted">{t('intel.dnaEmpty')}</p>}
          {sel && <SkillDetail skill={profile.find((p) => p.skill === sel)!} evidence={lib.evidence} />}
        </Section>
        <Section title={t('intel.weakness')}>
          {weak.length ? (
            <ol className="divide-y divide-line border-y border-line">
              {weak.slice(0, 5).map((w) => (
                <li key={w.skill} className="py-3">
                  <div className="flex items-baseline justify-between">
                    <span className="font-medium">{t(`skill.${w.skill}`)}</span>
                    <span className="num text-lg font-semibold">{f.num(Math.round(w.score!))}</span>
                  </div>
                  <p className="mb-1.5 text-[13px] text-muted">{t(`weak.${w.skill}`)}</p>
                  <Link
                    className="text-sm text-accent"
                    to={
                      w.skill === 'theory' || w.skill === 'fretboard'
                        ? `/learn/quiz/${w.skill}`
                        : `/practice?skill=${w.skill}`
                    }
                  >
                    {t('intel.workOnIt')}
                  </Link>
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-sm text-muted">
              {known.length ? t('intel.noWeakness') : t('intel.noWeaknessYet')}
            </p>
          )}
          <Button size="sm" className="mt-4" onClick={() => ask(t('intel.askQuestion'))}>
            {t('intel.ask')}
          </Button>
        </Section>
      </div>
      <Autopsy onDone={(id) => setQ({ session: id })} />
      <Section title={t('intel.takes')}>
        {takes.length ? (
          <>
            <TakesChart takes={takes} />
            <ul className="mt-4 divide-y divide-line">
              {[...takes]
                .reverse()
                .slice(0, 20)
                .map((x) => (
                  <li key={x.id}>
                    <button
                      type="button"
                      onClick={() => setQ({ session: x.id })}
                      className="flex w-full items-center justify-between gap-3 py-2.5 text-start text-sm hover:text-accent"
                    >
                      <span>
                        {exerciseById(x.exerciseId)?.[f.lang] ?? x.title}
                        <span className="block text-[13px] text-muted">{f.date(x.at)}</span>
                      </span>
                      <span className="num text-lg font-semibold">
                        {x.overall === null ? '–' : f.num(x.overall)}
                      </span>
                    </button>
                  </li>
                ))}
            </ul>
          </>
        ) : (
          <Empty title={t('intel.noTakes')} body={t('intel.noTakesBody')} />
        )}
      </Section>
      <Section title={t('intel.howTitle')}>
        <ul className="grid gap-4 text-sm md:grid-cols-2">
          {(['measured', 'estimated', 'rules', 'model'] as const).map((k) => (
            <li key={k}>
              <Source kind={k} />
              <p className="mt-1 text-muted">{t(`source.${k}.hint`)}</p>
            </li>
          ))}
        </ul>
        <p className="mt-4 text-sm text-muted">{t('intel.decay', { n: HALF_LIFE_DAYS })}</p>
      </Section>
    </Page>
  )
}

/** Bars rather than a radar: lengths can be compared, and faint bars show thin evidence. */
function DnaChart({
  profile,
  selected,
  onSelect,
}: {
  profile: SkillState[]
  selected: SkillId | null
  onSelect: (s: SkillId) => void
}) {
  const t = useT()
  const f = useFormat()
  return (
    <ul className="flex flex-col gap-1">
      {profile.map((p) => (
        <li key={p.skill}>
          <button
            type="button"
            aria-expanded={selected === p.skill}
            onClick={() => onSelect(p.skill)}
            className={cx(
              'grid w-full grid-cols-[104px_1fr_84px] items-center gap-3 rounded-md px-2 py-1.5 text-start text-sm hover:bg-raised',
              selected === p.skill && 'bg-raised',
            )}
          >
            <span>{t(`skill.${p.skill}`)}</span>
            <span className="relative h-3.5 overflow-hidden rounded-sm bg-line/50" dir="ltr">
              {[25, 50, 75].map((x) => (
                <span key={x} className="absolute inset-y-0 w-px bg-line" style={{ left: `${x}%` }} />
              ))}
              {p.score !== null && (
                <span
                  className="absolute inset-y-0 left-0 rounded-e-sm bg-accent"
                  style={{ width: `${p.score}%`, opacity: 0.35 + 0.65 * p.confidence }}
                />
              )}
            </span>
            <span className="num text-end">
              {p.score === null ? (
                <span className="text-[13px] text-muted">{t('intel.unknown')}</span>
              ) : (
                <>
                  {f.num(Math.round(p.score))}
                  {p.trend !== null && Math.abs(p.trend) >= 1 && (
                    <span className={cx('ltr ms-1.5 text-xs', p.trend > 0 ? 'text-accent' : 'text-rec')}>
                      {p.trend > 0 ? '▲' : '▼'}
                      {Math.abs(Math.round(p.trend))}
                    </span>
                  )}
                </>
              )}
            </span>
          </button>
        </li>
      ))}
    </ul>
  )
}

function SkillDetail({ skill, evidence }: { skill: SkillState; evidence: Evidence[] }) {
  const t = useT()
  const f = useFormat()
  const list = evidence
    .filter((e) => e.skill === skill.skill)
    .slice(-6)
    .reverse()
  return (
    <div className="mt-3 rounded-md bg-raised p-3.5 text-sm">
      <p>{t('intel.evidence', { n: skill.count, c: Math.round(skill.confidence * 100) })}</p>
      <ul className="mt-2 space-y-1">
        {list.map((e) => (
          <li key={e.id} className="flex items-center gap-3 text-[13px] text-muted">
            <Source kind={e.provenance} />
            <span className="flex-1">
              {e.source.startsWith('quiz')
                ? t('evidence.quiz')
                : e.source === 'cover'
                  ? t('evidence.cover')
                  : t('evidence.take')}
            </span>
            <span>{f.date(e.at)}</span>
            <span className="num text-text">{f.num(Math.round(e.score))}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

function TakesChart({ takes }: { takes: PracticeSession[] }) {
  const t = useT()
  const f = useFormat()
  const pts = takes.filter((x) => x.overall !== null).slice(-40)
  if (pts.length < 2) return null
  const W = 640
  const X = (i: number) => 30 + (i * (W - 44)) / (pts.length - 1)
  const Y = (v: number) => 112 - v
  return (
    <figure dir="ltr">
      <svg
        viewBox={`0 0 ${W} 124`}
        className="w-full"
        role="img"
        aria-label={t('intel.chartLabel', { a: pts[0]!.overall!, b: pts[pts.length - 1]!.overall! })}
      >
        {[0, 50, 100].map((v) => (
          <g key={v}>
            <line x1="30" x2={W - 14} y1={Y(v)} y2={Y(v)} stroke="var(--line)" />
            <text x="24" y={Y(v) + 3.5} fontSize="9" textAnchor="end" fill="var(--muted)">
              {v}
            </text>
          </g>
        ))}
        <polyline
          points={pts.map((p, i) => `${X(i)},${Y(p.overall!)}`).join(' ')}
          fill="none"
          stroke="var(--accent)"
          strokeWidth="2"
        />
        {pts.map((p, i) => (
          <circle
            key={p.id}
            cx={X(i)}
            cy={Y(p.overall!)}
            r="3.5"
            fill="var(--accent)"
            stroke="var(--bg)"
            strokeWidth="1.5"
          >
            <title>{`${p.title}: ${p.overall} (${f.date(p.at)})`}</title>
          </circle>
        ))}
      </svg>
    </figure>
  )
}

function Autopsy({ onDone }: { onDone: (id: string) => void }) {
  const t = useT()
  const s = useSettings()
  const add = useLibrary((x) => x.addSession)
  const file = useRef<HTMLInputElement>(null)
  const [bpm, setBpm] = useState('')
  const [busy, setBusy] = useState(false)
  const run = async (fl: File) => {
    setBusy(true)
    try {
      const a = await importAudio(fl, s.sampleRate)
      const v = Number(bpm)
      const report = await runJob('performance', {
        clip: { assetId: a.id },
        opts: v >= 30 && v <= 300 ? { bpm: v } : {},
      })
      const x = await add({
        exerciseId: null,
        title: a.name,
        seconds: Math.round(a.length / a.sampleRate),
        bpm: report.bpm ? Math.round(report.bpm) : null,
        assetId: a.id,
        report,
      })
      onDone(x.id)
    } catch (e) {
      if (!(e instanceof ImportError)) logError(e)
      toast(e instanceof ImportError ? t(`import.${e.code}`) : t('runner.failed'), 'error')
    } finally {
      setBusy(false)
    }
  }
  return (
    <Section title={t('autopsy.title')} aside={t('autopsy.hint')}>
      <div
        className="flex flex-wrap items-end gap-4 rounded-lg border border-dashed border-line p-5"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault()
          const x = e.dataTransfer.files[0]
          if (x && !busy) void run(x)
        }}
      >
        <Button variant="primary" disabled={busy} onClick={() => file.current?.click()}>
          <FileAudio className="size-4" />
          {busy ? t('runner.analysing') : t('autopsy.choose')}
        </Button>
        <Field label={t('autopsy.bpm')}>
          <input
            className="field w-28"
            inputMode="numeric"
            value={bpm}
            onChange={(e) => setBpm(e.target.value)}
          />
        </Field>
        <p className="max-w-md flex-1 text-[13px] text-muted">{t('autopsy.body')}</p>
        <input
          ref={file}
          type="file"
          accept={AUDIO_ACCEPT}
          hidden
          onChange={(e) => {
            const x = e.target.files?.[0]
            e.target.value = ''
            if (x) void run(x)
          }}
        />
      </div>
    </Section>
  )
}

function SessionReport({ session, onBack }: { session: PracticeSession; onBack: () => void }) {
  const t = useT()
  const f = useFormat()
  const [asset, setAsset] = useState<AssetMeta | null>(null)
  const remove = useLibrary((x) => x.removeSession)
  useEffect(() => {
    let on = true
    if (session.assetId)
      void db()
        .then((d) => d.get('assets', session.assetId!))
        .then((a) => on && setAsset(a ?? null))
    return () => {
      on = false
    }
  }, [session.assetId])
  const e = exerciseById(session.exerciseId)
  return (
    <Page
      title={e?.[f.lang] ?? session.title}
      lead={`${f.date(session.at)}${session.bpm ? ` · ${bpmText(session.bpm)}` : ''}`}
      actions={
        <>
          <Button onClick={onBack}>{t('intel.back')}</Button>
          <Button
            variant="danger"
            onClick={() =>
              void confirmDialog({
                title: t('intel.deleteTake'),
                body: t('intel.deleteTakeBody'),
                action: t('common.delete'),
                danger: true,
              }).then((ok) => {
                if (ok) void remove(session.id).then(onBack)
              })
            }
          >
            <Trash2 className="size-4" />
            {t('common.delete')}
          </Button>
        </>
      }
    >
      {!session.report && <Notice>{t('report.unusable')}</Notice>}
      <Report report={session.report!} asset={asset} title={session.title} exercise={e} />
    </Page>
  )
}
