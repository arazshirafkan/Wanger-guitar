import { Pause, Play, Wand2 } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import type {
  CorrectionMode,
  CorrectionSettings,
  EditableNote,
  PitchAnalysis,
  PolyReport,
  SourceKind,
} from '@/dsp/pitchcorrect'
import { assignTargets, correctionCurve, defaultCorrection, MODE_PRESETS } from '@/dsp/pitchcorrect'
import { hzToMidi } from '@/dsp/util'
import * as E from '@/engine/edits'
import type { Region, Track } from '@/engine/types'
import { useFormat, useT } from '@/i18n'
import type { AssetMeta } from '@/lib/db'
import { NOTE_NAMES, noteName, SCALES } from '@/lib/theory'
import { useStudio } from '@/store/studio'
import { Button, cx, Field, Notice, Segmented, Select, Slider, Source, Toggle } from '@/ui/kit'
import { usePlayer } from '@/ui/player'
import { jobFailed, useSelectedRegion } from './util'

/** Pitch classes the current setting allows. */
const pcsOf = (c: CorrectionSettings): number[] =>
  c.scaleId === 'custom'
    ? (c.customPcs ?? [])
    : (SCALES.find((s) => s.id === c.scaleId)?.steps ?? []).map((x) => (x + c.root) % 12)

const MODES: CorrectionMode[] = ['natural', 'transparent', 'strong', 'hard', 'manual']

export function PitchPanel() {
  const t = useT()
  const sel = useSelectedRegion()
  if (!sel?.region.assetId) return <p className="p-5 text-sm text-muted">{t('pitch.pick')}</p>
  return (
    <Editor
      key={`${sel.region.id}:${sel.region.assetId}:${sel.region.offset}:${sel.region.duration}`}
      region={sel.region}
      track={sel.track}
    />
  )
}

function Editor({ region, track }: { region: Region; track: Track }) {
  const t = useT()
  const { lang } = useFormat()
  const job = useStudio((s) => s.job)
  const update = useStudio((s) => s.update)
  const key = useStudio((s) => s.project!.key)
  const [kind, setKind] = useState<SourceKind>(track.role === 'vocal' ? 'vocal' : 'monoGuitar')
  const [analysis, setAnalysis] = useState<PitchAnalysis | null>(null)
  const [notes, setNotes] = useState<EditableNote[]>([])
  const [cfg, setCfg] = useState<CorrectionSettings>(() => ({
    ...defaultCorrection(),
    ...(key ? { root: key.root, scaleId: key.scaleId } : {}),
  }))
  const [strength, setStrength] = useState(100)
  const [poly, setPoly] = useState<PolyReport | null>(null)
  const [result, setResult] = useState<AssetMeta | null>(null)
  const [busy, setBusy] = useState(false)
  const before = usePlayer(region.assetId)
  const after = usePlayer(result?.id)
  const clip = { assetId: region.assetId!, offset: region.offset, duration: region.duration }

  const analyse = (k: SourceKind) => {
    setBusy(true)
    job(t('pitch.analysing'), 'pitch', { clip, kind: k })
      .then((a) => {
        setAnalysis(a)
        setNotes(assignTargets(a.notes, cfg))
      })
      .catch(jobFailed(t))
      .finally(() => setBusy(false))
  }
  const change = (x: Partial<CorrectionSettings>) => {
    const n = { ...cfg, ...x }
    setCfg(n)
    setResult(null)
    if (analysis && ('root' in x || 'scaleId' in x || 'customPcs' in x || 'mode' in x))
      setNotes(assignTargets(analysis.notes, n, notes))
  }
  const edit = (id: number, x: Partial<EditableNote>) => {
    setNotes((l) => l.map((n) => (n.id === id ? { ...n, ...x } : n)))
    setResult(null)
  }
  const render = () => {
    setBusy(true)
    const p =
      kind === 'polyGuitar'
        ? job(t('pitch.rendering'), 'correctPoly', { clip, strength: strength / 100 }).then((r) => {
            setPoly(r.report)
            setResult(r.asset)
          })
        : job(t('pitch.rendering'), 'correct', { clip, analysis: analysis!, notes, settings: cfg }).then(
            setResult,
          )
    p.catch(jobFailed(t)).finally(() => setBusy(false))
  }
  const meanError = useMemo(() => {
    const l = notes.filter((n) => !n.bypass)
    return l.length ? (l.reduce((s, n) => s + Math.abs(n.midi - n.target), 0) / l.length) * 100 : null
  }, [notes])

  return (
    <div className="flex h-full min-h-0 flex-col md:flex-row">
      <div className="flex shrink-0 flex-col gap-3 *:shrink-0 overflow-y-auto border-line p-3 md:w-72 md:border-e">
        <Segmented
          label={t('pitch.source')}
          value={kind}
          onChange={(k) => {
            setKind(k)
            setAnalysis(null)
            setNotes([])
            setResult(null)
            setPoly(null)
          }}
          options={[
            ['vocal', t('pitch.vocal')],
            ['monoGuitar', t('pitch.monoGuitar')],
            ['polyGuitar', t('pitch.polyGuitar')],
          ]}
        />
        {kind === 'polyGuitar' ? (
          <>
            <Notice tone="warn">{t('pitch.polyNote')}</Notice>
            <Slider
              label={t('pitch.strength')}
              value={strength}
              min={0}
              max={100}
              suffix="%"
              onChange={(v) => (setStrength(v), setResult(null))}
            />
          </>
        ) : (
          <>
            {!analysis && (
              <Button variant="primary" disabled={busy} onClick={() => analyse(kind)}>
                <Wand2 className="size-4" />
                {busy ? t('pitch.analysing') : t('pitch.analyse')}
              </Button>
            )}
            <div className="grid grid-cols-2 gap-2">
              <Field label={t('fretboard.root')}>
                <Select
                  value={cfg.root}
                  onChange={(root) => change({ root })}
                  options={NOTE_NAMES.map((n, i) => [i, n] as const)}
                />
              </Field>
              <Field label={t('fretboard.scale')}>
                <Select
                  value={cfg.scaleId}
                  onChange={(scaleId) =>
                    // start from the scale that was active, so only the odd notes need changing
                    change({ scaleId, ...(scaleId === 'custom' ? { customPcs: pcsOf(cfg) } : {}) })
                  }
                  options={[
                    ...SCALES.map((s) => [s.id, s[lang]] as const),
                    ['custom', t('pitch.customScale')] as const,
                  ]}
                />
              </Field>
            </div>
            {cfg.scaleId === 'custom' && (
              <div
                role="group"
                aria-label={t('pitch.customNotes')}
                dir="ltr"
                className="grid grid-cols-6 gap-1"
              >
                {NOTE_NAMES.map((n, pc) => {
                  const on = cfg.customPcs?.includes(pc) ?? false
                  return (
                    <button
                      key={n}
                      type="button"
                      aria-pressed={on}
                      onClick={() =>
                        change({
                          customPcs: on
                            ? cfg.customPcs!.filter((x) => x !== pc)
                            : [...(cfg.customPcs ?? []), pc],
                        })
                      }
                      className={cx(
                        'h-8 rounded-md border text-[13px]',
                        on
                          ? 'border-accent bg-accent text-accent-ink'
                          : 'border-line text-muted hover:text-text',
                      )}
                    >
                      {n}
                    </button>
                  )
                })}
              </div>
            )}
            <Field label={t('pitch.mode')} hint={t(`pitch.mode.${cfg.mode}.hint`)}>
              <Select
                value={cfg.mode}
                onChange={(mode) => change({ mode, ...MODE_PRESETS[mode] })}
                options={MODES.map((m) => [m, t(`pitch.mode.${m}`)] as const)}
              />
            </Field>
            <Slider
              label={t('pitch.strength')}
              value={cfg.strength * 100}
              min={0}
              max={100}
              suffix="%"
              onChange={(v) => change({ strength: v / 100 })}
            />
            <Slider
              label={t('pitch.speed')}
              value={cfg.speedMs}
              min={0}
              max={300}
              suffix=" ms"
              onChange={(speedMs) => change({ speedMs })}
            />
            <Slider
              label={t('pitch.humanize')}
              value={cfg.humanize * 100}
              min={0}
              max={100}
              suffix="%"
              onChange={(v) => change({ humanize: v / 100 })}
            />
            <Slider
              label={t('pitch.vibrato')}
              value={cfg.vibrato * 100}
              min={0}
              max={100}
              suffix="%"
              onChange={(v) => change({ vibrato: v / 100 })}
            />
            <Toggle
              label={t('pitch.formant')}
              checked={cfg.formant}
              onChange={(formant) => change({ formant })}
            />
          </>
        )}
        <div className="flex flex-wrap gap-1.5">
          <Button
            variant="primary"
            size="sm"
            disabled={busy || (kind !== 'polyGuitar' && !notes.length)}
            onClick={render}
          >
            {t('pitch.render')}
          </Button>
          <Button
            size="sm"
            onClick={() => (
              after.stop(),
              before.playing
                ? before.stop()
                : void before.play(region.offset, region.offset + region.duration)
            )}
          >
            {before.playing ? <Pause className="size-3.5" /> : <Play className="size-3.5" />}
            {t('pitch.before')}
          </Button>
          <Button
            size="sm"
            disabled={!result}
            onClick={() => (before.stop(), after.playing ? after.stop() : void after.play(0))}
          >
            {after.playing ? <Pause className="size-3.5" /> : <Play className="size-3.5" />}
            {t('pitch.after')}
          </Button>
          <Button
            size="sm"
            disabled={!result}
            onClick={() => {
              const r = result!
              update((p) =>
                E.mapRegions(p, [region.id], (q) =>
                  E.replaceAudio(q, r.id, r.length / r.sampleRate, t('panel.pitch')),
                ),
              )
            }}
          >
            {t('pitch.apply')}
          </Button>
        </div>
        <p className="text-xs text-muted">{t('pitch.safe')}</p>
      </div>
      <div className="flex min-h-56 min-w-0 flex-1 flex-col">
        {kind === 'polyGuitar' ? (
          <div className="overflow-y-auto p-4 text-sm">
            <p>{t('pitch.polyHow')}</p>
            {poly && (
              <ul className="mt-3 flex flex-wrap gap-2" dir="ltr">
                {poly.spans.map((s, i) => (
                  <li key={i} className="num rounded-md bg-raised px-2 py-1 text-xs">
                    {s.start.toFixed(1)}–{s.end.toFixed(1)} s: {s.cents > 0 ? '+' : ''}
                    {s.cents.toFixed(0)} cents
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : analysis ? (
          <>
            {!analysis.supported && (
              <div className="p-2">
                <Notice tone="warn">{t('pitch.unsupported')}</Notice>
              </div>
            )}
            <Roll analysis={analysis} notes={notes} cfg={cfg} duration={region.duration} onEdit={edit} />
            <p className="flex flex-wrap items-center gap-3 border-t border-line px-3 py-1.5 text-xs text-muted">
              <Source kind="measured" />
              <span>
                {t('pitch.summary', { n: notes.length, m: Math.round(analysis.monophonicity * 100) })}
              </span>
              {meanError !== null && <span>{t('pitch.meanError', { n: Math.round(meanError) })}</span>}
            </p>
          </>
        ) : (
          <p className="p-5 text-sm text-muted">{t('pitch.intro')}</p>
        )}
      </div>
    </div>
  )
}

const ROW = 15
function Roll({
  analysis,
  notes,
  cfg,
  duration,
  onEdit,
}: {
  analysis: PitchAnalysis
  notes: EditableNote[]
  cfg: CorrectionSettings
  duration: number
  onEdit: (id: number, x: Partial<EditableNote>) => void
}) {
  const t = useT()
  const [px, setPx] = useState(110)
  const [sel, setSel] = useState<number | null>(null)
  const drag = useRef<{ id: number; y: number; target: number } | null>(null)
  const box = useRef<HTMLDivElement>(null)
  const all = notes.flatMap((n) => [n.midi, n.target])
  const lo = Math.floor(Math.min(...all, 60)) - 3
  const hi = Math.ceil(Math.max(...all, 60)) + 3
  const H = (hi - lo + 1) * ROW
  const W = Math.max(300, duration * px)
  const Y = (m: number) => (hi - m + 0.5) * ROW
  const paths = useMemo(() => {
    const curve = correctionCurve(analysis.frames, notes, cfg)
    let a = ''
    let b = ''
    let on = false
    analysis.frames.forEach((f, i) => {
      if (f.confidence < 0.6 || f.hz <= 0) {
        on = false
        return
      }
      const m = hzToMidi(f.hz)
      const x = (f.time * px).toFixed(1)
      const c = on ? 'L' : 'M'
      a += `${c}${x} ${((hi - m + 0.5) * ROW).toFixed(1)}`
      b += `${c}${x} ${((hi - m - curve[i]! + 0.5) * ROW).toFixed(1)}`
      on = true
    })
    return { a, b }
  }, [analysis, notes, cfg, px, hi])
  useEffect(() => {
    // start where the notes are
    if (box.current && notes[0])
      box.current.scrollTop = Math.max(0, Y(notes[0].midi) - box.current.clientHeight / 2)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when a new analysis arrives
  }, [analysis])
  const chosen = notes.find((n) => n.id === sel)
  return (
    <>
      <div className="flex flex-wrap items-center gap-3 border-b border-line px-3 py-1 text-xs">
        <input
          type="range"
          className="slider w-28!"
          aria-label={t('studio.zoom')}
          min={30}
          max={400}
          value={px}
          onChange={(e) => setPx(Number(e.target.value))}
        />
        {chosen ? (
          <>
            <span className="ltr num">
              {noteName(Math.round(chosen.midi))} {((chosen.midi - Math.round(chosen.midi)) * 100).toFixed(0)}
              c → {noteName(Math.round(chosen.target))}{' '}
              {((chosen.target - Math.round(chosen.target)) * 100).toFixed(0)}c
            </span>
            <button
              type="button"
              className="text-accent"
              onClick={() => onEdit(chosen.id, { bypass: !chosen.bypass })}
            >
              {chosen.bypass ? t('pitch.noteOn') : t('pitch.noteOff')}
            </button>
            <button
              type="button"
              className="text-accent"
              onClick={() => onEdit(chosen.id, { target: chosen.midi, manual: true })}
            >
              {t('pitch.noteReset')}
            </button>
          </>
        ) : (
          <span className="text-muted">{t('pitch.dragHint')}</span>
        )}
      </div>
      <div ref={box} dir="ltr" className="min-h-0 flex-1 overflow-auto bg-bg">
        <div className="flex" style={{ width: W + 38 }}>
          <svg width="38" height={H} className="sticky left-0 z-10 shrink-0 bg-surface" aria-hidden>
            {Array.from({ length: hi - lo + 1 }, (_, i) => (
              <text
                key={i}
                x="33"
                y={i * ROW + 11}
                fontSize="9.5"
                textAnchor="end"
                fill={NOTE_NAMES[(hi - i) % 12]!.includes('#') ? 'var(--muted)' : 'var(--text)'}
              >
                {noteName(hi - i)}
              </text>
            ))}
          </svg>
          <svg width={W} height={H} role="group" aria-label={t('pitch.editor')}>
            {Array.from({ length: hi - lo + 1 }, (_, i) => (
              <rect
                key={i}
                x="0"
                y={i * ROW}
                width={W}
                height={ROW}
                fill={NOTE_NAMES[(hi - i) % 12]!.includes('#') ? 'transparent' : 'var(--surface)'}
              />
            ))}
            {notes.map((n) => (
              <g
                key={n.id}
                role="slider"
                tabIndex={0}
                aria-label={t('pitch.note', { a: noteName(Math.round(n.midi)), s: n.start.toFixed(1) })}
                aria-valuemin={lo}
                aria-valuemax={hi}
                aria-valuenow={Number(n.target.toFixed(2))}
                aria-valuetext={noteName(Math.round(n.target))}
                className={cx(
                  'cursor-ns-resize touch-none outline-none [&:focus-visible>rect]:stroke-2',
                  n.bypass && 'opacity-35',
                )}
                onFocus={() => setSel(n.id)}
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture(e.pointerId)
                  setSel(n.id)
                  drag.current = { id: n.id, y: e.clientY, target: n.target }
                }}
                onPointerMove={(e) => {
                  const d = drag.current
                  if (!d) return
                  const v = d.target + (d.y - e.clientY) / ROW
                  if (Math.abs(d.y - e.clientY) > 3)
                    onEdit(n.id, { target: e.altKey ? v : Math.round(v), manual: true })
                }}
                onPointerUp={() => {
                  drag.current = null
                }}
                onKeyDown={(e) => {
                  const d = e.key === 'ArrowUp' ? 1 : e.key === 'ArrowDown' ? -1 : 0
                  if (!d) return
                  e.preventDefault()
                  e.stopPropagation()
                  onEdit(n.id, {
                    target: e.altKey ? n.target + d * 0.05 : Math.round(n.target) + d,
                    manual: true,
                  })
                }}
              >
                <rect
                  x={n.start * px}
                  y={Y(n.midi) - ROW / 2 + 1}
                  width={Math.max(3, (n.end - n.start) * px)}
                  height={ROW - 2}
                  rx="3"
                  fill="var(--line)"
                />
                <rect
                  x={n.start * px}
                  y={Y(n.target) - ROW / 2 + 1}
                  width={Math.max(3, (n.end - n.start) * px)}
                  height={ROW - 2}
                  rx="3"
                  fill="var(--accent)"
                  fillOpacity={0.35}
                  stroke={sel === n.id ? 'var(--text)' : 'var(--accent)'}
                />
              </g>
            ))}
            <path
              d={paths.a}
              fill="none"
              stroke="var(--rec)"
              strokeWidth="1.2"
              opacity="0.75"
              pointerEvents="none"
            />
            <path d={paths.b} fill="none" stroke="var(--text)" strokeWidth="1.5" pointerEvents="none" />
          </svg>
        </div>
      </div>
      <p className="flex gap-4 px-3 pt-1 text-xs text-muted">
        <span>
          <i className="me-1 inline-block h-0.5 w-4 bg-rec align-middle" />
          {t('pitch.sung')}
        </span>
        <span>
          <i className="me-1 inline-block h-0.5 w-4 bg-text align-middle" />
          {t('pitch.corrected')}
        </span>
      </p>
    </>
  )
}
