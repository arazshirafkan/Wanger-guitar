import { Download, Upload } from 'lucide-react'
import { useRef, useState } from 'react'
import * as E from '@/engine/edits'
import { makeRegion, uid } from '@/engine/factory'
import type { MidiNote, Region, Track } from '@/engine/types'
import { useT } from '@/i18n'
import { download } from '@/lib/media'
import { readMidi, writeMidi } from '@/lib/midifile'
import { NOTE_NAMES, noteName } from '@/lib/theory'
import { useStudio } from '@/store/studio'
import { playNotes } from '@/ui/audio'
import { Button, Select, Slider, toast } from '@/ui/kit'
import { useSelectedRegion, useSelectedTrack } from './util'

const ROW = 14
export function MidiPanel() {
  const t = useT()
  const sel = useSelectedRegion()
  const track = useSelectedTrack()
  const g = useStudio.getState
  const file = useRef<HTMLInputElement>(null)
  const load = async (f: File) => {
    try {
      const m = readMidi(new Uint8Array(await f.arrayBuffer()))
      const notes = m.tracks.flatMap((x) => x.notes)
      if (!notes.length || !track) throw new Error('empty')
      const p = g().project!
      // keep musical positions: the file's tempo is rescaled to the project's
      const k = m.bpm / p.bpm
      const scaled = notes.map((n) => ({ ...n, time: n.time * k, duration: n.duration * k }))
      const end = Math.max(...scaled.map((n) => n.time + n.duration))
      const r = makeRegion({ start: 0, duration: end, name: f.name.replace(/\.midi?$/i, ''), notes: scaled })
      g().update((q) => E.mapTrack(q, track.id, (x) => ({ ...x, regions: [...x.regions, r] })))
      g().set({ selected: new Set([r.id]) })
    } catch {
      toast(t('midi.badFile'), 'error')
    }
  }
  const input = (
    <input
      ref={file}
      type="file"
      accept=".mid,.midi,audio/midi"
      hidden
      onChange={(e) => {
        const f = e.target.files?.[0]
        e.target.value = ''
        if (f) void load(f)
      }}
    />
  )
  if (sel?.region.notes)
    return (
      <>
        <Editor
          key={sel.region.id}
          region={sel.region}
          track={sel.track}
          onImport={() => file.current?.click()}
        />
        {input}
      </>
    )
  return (
    <div className="p-5 text-sm">
      <p className="mb-3 text-muted">
        {track?.kind === 'instrument' ? t('midi.pick') : t('midi.needInstrument')}
      </p>
      {track?.kind === 'instrument' && (
        <div className="flex gap-2">
          <Button
            size="sm"
            onClick={() => {
              const p = g().project!
              const bar = (60 / p.bpm) * p.timeSignature[0] * (4 / p.timeSignature[1])
              const start = Math.max(0, ...track.regions.map((r) => r.start + r.duration))
              const r = E.newMidiRegion(Math.ceil(start / bar - 1e-6) * bar, bar * 2, track.name)
              g().update((q) => E.mapTrack(q, track.id, (x) => ({ ...x, regions: [...x.regions, r] })))
              g().set({ selected: new Set([r.id]) })
            }}
          >
            {t('midi.new')}
          </Button>
          <Button size="sm" onClick={() => file.current?.click()}>
            <Upload className="size-3.5" />
            {t('midi.import')}
          </Button>
        </div>
      )}
      {input}
    </div>
  )
}

const DRUM: Record<number, string> = {
  36: 'Kick',
  38: 'Snare',
  42: 'Hat',
  46: 'Open hat',
  45: 'Tom',
  49: 'Crash',
  51: 'Ride',
}

function Editor({ region: r, track, onImport }: { region: Region; track: Track; onImport: () => void }) {
  const t = useT()
  const p = useStudio((s) => s.project)!
  const update = useStudio((s) => s.update)
  const [div, setDiv] = useState(2)
  const [sel, setSel] = useState<number | null>(null)
  const [px, setPx] = useState(90)
  const drag = useRef<{ i: number; x: number; y: number; n: MidiNote; edge: boolean; token: string } | null>(
    null,
  )
  const notes = r.notes!
  const drums = track.instrument === 'drums'
  const lo = drums ? 35 : Math.min(36, ...notes.map((n) => n.midi - 3))
  const hi = drums ? 52 : Math.max(72, ...notes.map((n) => n.midi + 3))
  const step = 60 / p.bpm / div
  const W = r.duration * px
  const H = (hi - lo + 1) * ROW
  const put = (l: MidiNote[], key?: string) =>
    update((q) => E.mapRegions(q, [r.id], (x) => ({ ...x, notes: l })), key)
  const hear = (m: number) => playNotes([m], { inst: track.instrument ?? 'keys', dur: 0.4 })
  const q = (v: number) => Math.round(v / step) * step
  const cur = sel === null ? undefined : notes[sel]
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-1.5">
        <Select
          aria-label={t('midi.grid')}
          className="h-8!"
          value={div}
          onChange={setDiv}
          options={[
            [1, '1/4'],
            [2, '1/8'],
            [3, '1/8T'],
            [4, '1/16'],
            [8, '1/32'],
          ]}
        />
        <Button
          size="sm"
          onClick={() => put(notes.map((n) => ({ ...n, time: Math.min(r.duration - 0.01, q(n.time)) })))}
        >
          {t('midi.quantize')}
        </Button>
        <Button size="sm" onClick={onImport}>
          <Upload className="size-3.5" />
          {t('midi.import')}
        </Button>
        <Button
          size="sm"
          disabled={!notes.length}
          onClick={() =>
            download(
              new Blob([writeMidi(notes, p.bpm)], { type: 'audio/midi' }),
              `${r.name || track.name}.mid`,
            )
          }
        >
          <Download className="size-3.5" />
          {t('midi.export')}
        </Button>
        <input
          type="range"
          className="slider w-24!"
          aria-label={t('studio.zoom')}
          min={30}
          max={300}
          value={px}
          onChange={(e) => setPx(Number(e.target.value))}
        />
        {cur && (
          <div className="w-32">
            <Slider
              label={t('midi.velocity')}
              value={Math.round(cur.velocity * 127)}
              min={1}
              max={127}
              onChange={(v) =>
                put(
                  notes.map((n, i) => (i === sel ? { ...n, velocity: v / 127 } : n)),
                  'vel',
                )
              }
            />
          </div>
        )}
        <span className="text-xs text-muted">{t('midi.hint')}</span>
      </div>
      <div dir="ltr" className="min-h-0 flex-1 overflow-auto bg-bg">
        <div className="flex" style={{ width: W + 58 }}>
          <div className="sticky left-0 z-10 w-[58px] shrink-0 bg-surface">
            {Array.from({ length: hi - lo + 1 }, (_, i) => {
              const m = hi - i
              return (
                <button
                  key={m}
                  type="button"
                  tabIndex={-1}
                  onClick={() => hear(m)}
                  className={`block w-full border-b border-line pe-1.5 text-end text-[10px] leading-[13px] ${NOTE_NAMES[m % 12]!.includes('#') ? 'bg-bg text-muted' : 'text-text'}`}
                  style={{ height: ROW }}
                >
                  {drums ? (DRUM[m] ?? '') : noteName(m)}
                </button>
              )
            })}
          </div>
          <svg
            width={W}
            height={H}
            role="application"
            aria-label={t('midi.editor')}
            className="touch-none"
            onPointerDown={(e) => {
              const b = e.currentTarget.getBoundingClientRect()
              const midi = hi - Math.floor((e.clientY - b.top) / ROW)
              const time = Math.floor((e.clientX - b.left) / px / step) * step
              const n: MidiNote = { time, duration: step, midi, velocity: 0.8 }
              const token = `drag:${uid()}`
              put([...notes, n], token)
              setSel(notes.length)
              hear(midi)
              e.currentTarget.setPointerCapture(e.pointerId)
              drag.current = { i: notes.length, x: e.clientX, y: e.clientY, n, edge: true, token }
            }}
            onPointerMove={(e) => {
              const d = drag.current
              if (!d) return
              const dt = (e.clientX - d.x) / px
              const n = d.edge
                ? { ...d.n, duration: Math.max(step / 2, q(d.n.duration + dt)) }
                : {
                    ...d.n,
                    time: Math.max(0, Math.min(r.duration - 0.02, q(d.n.time + dt))),
                    midi: Math.max(lo, Math.min(hi, d.n.midi - Math.round((e.clientY - d.y) / ROW))),
                  }
              put(
                notes.map((x, i) => (i === d.i ? n : x)),
                d.token,
              )
            }}
            onPointerUp={() => {
              drag.current = null
            }}
          >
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
            {Array.from({ length: Math.floor(r.duration / step) + 1 }, (_, i) => (
              <line
                key={i}
                x1={i * step * px}
                x2={i * step * px}
                y1="0"
                y2={H}
                stroke="var(--line)"
                strokeOpacity={i % div ? 0.35 : 1}
              />
            ))}
            {notes.map((n, i) => (
              <g
                key={i}
                tabIndex={0}
                role="button"
                aria-label={t('midi.note', { n: noteName(n.midi), s: n.time.toFixed(2) })}
                className="outline-none [&:focus-visible>rect:first-child]:stroke-2"
                onFocus={() => setSel(i)}
                onPointerDown={(e) => {
                  e.stopPropagation()
                  setSel(i)
                  const b = e.currentTarget.getBoundingClientRect()
                  const edge = b.right - e.clientX < 7 && b.width > 12
                  drag.current = { i, x: e.clientX, y: e.clientY, n, edge, token: `drag:${uid()}` }
                  e.currentTarget.ownerSVGElement!.setPointerCapture(e.pointerId)
                }}
                onDoubleClick={() => {
                  put(notes.filter((_, j) => j !== i))
                  setSel(null)
                }}
                onKeyDown={(e) => {
                  const mv: Record<string, Partial<MidiNote>> = {
                    ArrowUp: { midi: n.midi + 1 },
                    ArrowDown: { midi: n.midi - 1 },
                    ArrowLeft: { time: Math.max(0, n.time - step) },
                    ArrowRight: { time: n.time + step },
                  }
                  if (e.key === 'Delete' || e.key === 'Backspace') {
                    put(notes.filter((_, j) => j !== i))
                    setSel(null)
                  } else if (mv[e.key])
                    put(
                      notes.map((x, j) => (j === i ? { ...x, ...mv[e.key] } : x)),
                      'midi-key',
                    )
                  else return
                  e.preventDefault()
                  e.stopPropagation()
                }}
              >
                <rect
                  x={n.time * px}
                  y={(hi - n.midi) * ROW + 1}
                  width={Math.max(4, n.duration * px - 1)}
                  height={ROW - 2}
                  rx="2"
                  fill={`var(--t${track.color})`}
                  fillOpacity={0.35 + n.velocity * 0.65}
                  stroke={sel === i ? 'var(--text)' : 'transparent'}
                />
              </g>
            ))}
          </svg>
        </div>
      </div>
    </div>
  )
}
