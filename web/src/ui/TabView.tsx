import { useEffect, useMemo, useRef } from 'react'
import type { NoteResult } from '@/dsp/performance'
import type { Exercise } from '@/content/exercises'
import { exerciseBeats, parseTab, tuningFor } from '@/content/exercises'
import { pcName } from '@/lib/theory'

const TECH: Record<string, string> = { h: 'h', p: 'p', b: 'b', s: 'sl', v: '~', m: 'PM' }
const PX = 58
const ROW = 17

/** Tablature in four-beat rows; `beat` is read from a ref every frame so playback does not re-render React. */
export function TabView({
  exercise,
  getBeat,
  results,
  label,
}: {
  exercise: Exercise
  getBeat?: () => number | null
  results?: NoteResult[]
  label: string
}) {
  const tuning = tuningFor(exercise)
  const notes = useMemo(() => parseTab(exercise), [exercise])
  const total = Math.round(exerciseBeats(exercise))
  const perRow = 8
  const rows = Math.ceil(total / perRow)
  const n = tuning.length
  const H = n * ROW + 34
  const cursor = useRef<SVGRectElement>(null)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!getBeat) return
    let raf = 0
    let lastRow = -1
    const tick = () => {
      raf = requestAnimationFrame(tick)
      const b = getBeat()
      const c = cursor.current
      if (!c) return
      if (b === null || b < 0 || b >= total) {
        c.setAttribute('visibility', 'hidden')
        return
      }
      const r = Math.floor(b / perRow)
      c.setAttribute('visibility', 'visible')
      c.setAttribute('x', String(30 + (b - r * perRow) * PX))
      c.setAttribute('y', String(r * H + 12))
      if (r !== lastRow && box.current) {
        lastRow = r
        const scale = box.current.scrollWidth / (perRow * PX + 44)
        box.current.scrollTo({ top: Math.max(0, r * H * scale - 40), behavior: 'smooth' })
      }
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [getBeat, total, H])
  return (
    <div
      ref={box}
      dir="ltr"
      tabIndex={0}
      role="region"
      aria-label={label}
      className="max-h-[340px] overflow-auto rounded-lg border border-line bg-surface p-2"
    >
      <svg
        viewBox={`0 0 ${perRow * PX + 44} ${rows * H}`}
        className="w-full min-w-[520px]"
        role="img"
        aria-label={label}
      >
        <rect ref={cursor} width="3" height={n * ROW} fill="var(--warn)" visibility="hidden" />
        {Array.from({ length: rows }, (_, r) => {
          const beats = Math.min(perRow, total - r * perRow)
          return (
            <g key={r} transform={`translate(0 ${r * H})`}>
              {tuning.map((m, s) => (
                <g key={s}>
                  <line
                    x1="26"
                    x2={30 + beats * PX}
                    y1={20 + (n - 1 - s) * ROW}
                    y2={20 + (n - 1 - s) * ROW}
                    stroke="var(--line)"
                  />
                  <text
                    x="10"
                    y={24 + (n - 1 - s) * ROW}
                    fontSize="11"
                    fill="var(--muted)"
                    textAnchor="middle"
                  >
                    {pcName(m)}
                  </text>
                </g>
              ))}
              {Array.from({ length: beats + 1 }, (_, b) => (
                <g key={b}>
                  <line
                    x1={30 + b * PX}
                    x2={30 + b * PX}
                    y1="20"
                    y2={20 + (n - 1) * ROW}
                    stroke={b % 4 ? 'transparent' : 'var(--muted)'}
                  />
                  {b < beats && (
                    <text x={36 + b * PX} y="11" fontSize="10" fill="var(--muted)" className="num">
                      {((r * perRow + b) % 4) + 1}
                    </text>
                  )}
                </g>
              ))}
            </g>
          )
        })}
        {notes.map((x, i) => {
          const r = Math.floor(x.beat / perRow)
          const px = 40 + (x.beat - r * perRow) * PX
          const res = results?.[i]?.status
          const color =
            res === 'hit'
              ? 'var(--accent)'
              : res === 'wrongPitch'
                ? 'var(--warn)'
                : res === 'missed'
                  ? 'var(--rec)'
                  : 'var(--text)'
          return (
            <g key={i} transform={`translate(0 ${r * H})`}>
              {x.notes.map((p) => (
                <g key={p.string}>
                  <rect
                    x={px - 7}
                    y={12 + (n - 1 - p.string) * ROW}
                    width="14"
                    height="16"
                    fill="var(--surface)"
                  />
                  <text
                    x={px}
                    y={24.5 + (n - 1 - p.string) * ROW}
                    fontSize="12.5"
                    fontWeight="650"
                    fill={color}
                    textAnchor="middle"
                    className="num"
                  >
                    {p.fret}
                  </text>
                </g>
              ))}
              {(x.chord ?? x.technique) && (
                <text x={px} y={H - 8} fontSize="10.5" fill="var(--muted)" textAnchor="middle">
                  {x.chord ?? TECH[x.technique!]}
                </text>
              )}
            </g>
          )
        })}
      </svg>
    </div>
  )
}
