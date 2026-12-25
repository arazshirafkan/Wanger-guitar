import type { ReactNode } from 'react'
import { INTERVALS, mod12, noteName, pcName } from '@/lib/theory'
import { cx } from './kit'

export interface Mark {
  string: number
  fret: number
  label?: string
  tone?: 'root' | 'note' | 'dim' | 'hit' | 'miss'
}
const W = 1000
const NUT = 34

/** Fret wires follow the 12th-root-of-two rule, squeezed a little so high frets stay tappable. */
function fretX(f: number, frets: number): number {
  const k = 26
  return NUT + ((W - NUT - 8) * (1 - Math.pow(2, -f / k))) / (1 - Math.pow(2, -frets / k))
}

export function Fretboard({
  tuning,
  marks,
  frets = 15,
  onPick,
  label,
  flats,
  highlight,
  caption,
}: {
  tuning: number[]
  marks: Mark[]
  frets?: number
  onPick?: (string: number, fret: number) => void
  label: string
  flats?: boolean
  highlight?: [number, number]
  caption?: ReactNode
}) {
  const n = tuning.length
  const gap = 30
  const top = 20
  const H = top + gap * (n - 1) + 40
  const y = (s: number) => top + (n - 1 - s) * gap
  const cx0 = (f: number) => (f === 0 ? NUT - 16 : (fretX(f - 1, frets) + fretX(f, frets)) / 2)
  const by = new Map(marks.map((m) => [`${m.string}:${m.fret}`, m]))
  return (
    <figure className="m-0">
      <div
        role="region"
        aria-label={label}
        tabIndex={0}
        className="overflow-x-auto rounded-lg border border-line bg-surface"
        dir="ltr"
      >
        <svg viewBox={`0 0 ${W} ${H}`} className="block w-full min-w-[640px]" role="group" aria-label={label}>
          {highlight && (
            <rect
              x={highlight[0] === 0 ? 0 : fretX(highlight[0] - 1, frets)}
              y={top - 14}
              width={fretX(highlight[1], frets) - (highlight[0] === 0 ? 0 : fretX(highlight[0] - 1, frets))}
              height={gap * (n - 1) + 28}
              fill="var(--accent)"
              opacity="0.1"
            />
          )}
          {[3, 5, 7, 9, 12, 15, 17, 19, 21]
            .filter((f) => f <= frets)
            .map((f) =>
              f === 12 ? (
                [-1, 1].map((d) => (
                  <circle
                    key={`${f}${d}`}
                    cx={cx0(f)}
                    cy={top + (gap * (n - 1)) / 2 + d * gap}
                    r="6"
                    fill="var(--line)"
                  />
                ))
              ) : (
                <circle key={f} cx={cx0(f)} cy={top + (gap * (n - 1)) / 2} r="6" fill="var(--line)" />
              ),
            )}
          {Array.from({ length: frets + 1 }, (_, f) => (
            <line
              key={f}
              x1={fretX(f, frets)}
              x2={fretX(f, frets)}
              y1={top - 6}
              y2={top + gap * (n - 1) + 6}
              stroke={f === 0 ? 'var(--text)' : 'var(--muted)'}
              strokeWidth={f === 0 ? 5 : 1.6}
              opacity={f === 0 ? 0.85 : 0.5}
            />
          ))}
          {tuning.map((_, s) => (
            <line
              key={s}
              x1={NUT}
              x2={W}
              y1={y(s)}
              y2={y(s)}
              stroke="var(--muted)"
              strokeWidth={1 + (n - 1 - s) * 0.42}
            />
          ))}
          {Array.from({ length: frets }, (_, i) => i + 1).map((f) => (
            <text
              key={f}
              x={cx0(f)}
              y={H - 6}
              textAnchor="middle"
              fontSize="13"
              fill="var(--muted)"
              className="num"
            >
              {f}
            </text>
          ))}
          {tuning.map((open, s) =>
            Array.from({ length: frets + 1 }, (_, f) => {
              const m = by.get(`${s}:${f}`)
              if (!m && !onPick) return null
              const name = noteName(open + f, flats)
              const x = cx0(f)
              const hit = !!onPick
              return (
                <g
                  key={`${s}:${f}`}
                  {...(hit
                    ? {
                        role: 'button',
                        tabIndex: m || (f === 0 && s === 0) ? 0 : -1,
                        'aria-label': `${name}, ${n - s}/${f}`,
                        onClick: () => onPick(s, f),
                        onKeyDown: (e: React.KeyboardEvent) => {
                          if (e.key !== 'Enter' && e.key !== ' ') return
                          e.preventDefault()
                          onPick(s, f)
                        },
                        className: 'group cursor-pointer outline-none',
                      }
                    : {})}
                >
                  {hit && (
                    <rect
                      x={f === 0 ? 0 : fretX(f - 1, frets)}
                      y={y(s) - gap / 2}
                      width={f === 0 ? NUT : fretX(f, frets) - fretX(f - 1, frets)}
                      height={gap}
                      fill="transparent"
                    />
                  )}
                  {hit && !m && (
                    <circle
                      cx={x}
                      cy={y(s)}
                      r="10"
                      fill="var(--muted)"
                      className="opacity-0 group-hover:opacity-30 group-focus-visible:opacity-60"
                    />
                  )}
                  {m && (
                    <>
                      <circle
                        cx={x}
                        cy={y(s)}
                        r="12.5"
                        fill={
                          {
                            root: 'var(--warn)',
                            note: 'var(--accent)',
                            dim: 'var(--raised)',
                            hit: 'var(--accent)',
                            miss: 'var(--rec)',
                          }[m.tone ?? 'note']
                        }
                        stroke={m.tone === 'dim' ? 'var(--muted)' : 'none'}
                        className={cx('group-focus-visible:stroke-text group-focus-visible:stroke-2')}
                      />
                      <text
                        x={x}
                        y={y(s) + 4.5}
                        textAnchor="middle"
                        fontSize="12.5"
                        fontWeight="650"
                        fill={m.tone === 'dim' ? 'var(--text)' : 'var(--accent-ink)'}
                      >
                        {m.label ?? pcName(open + f, flats)}
                      </text>
                    </>
                  )}
                </g>
              )
            }),
          )}
        </svg>
      </div>
      {caption && <figcaption className="mt-2 text-[13px] text-muted">{caption}</figcaption>}
    </figure>
  )
}

/** Marks for every tone of a set on the whole neck. */
export function marksFor(
  root: number,
  steps: number[],
  tuning: number[],
  frets: number,
  labels: 'notes' | 'intervals',
  flats: boolean,
  range?: [number, number],
): Mark[] {
  return tuning.flatMap((open, string) =>
    Array.from({ length: frets + 1 }, (_, fret) => fret).flatMap((fret): Mark[] => {
      const d = mod12(open + fret - root)
      if (!steps.includes(d) || (range && (fret < range[0] || fret > range[1]))) return []
      return [
        {
          string,
          fret,
          tone: d === 0 ? 'root' : 'note',
          label: labels === 'intervals' ? INTERVALS[d]! : pcName(open + fret, flats),
        },
      ]
    }),
  )
}

export function ChordDiagram({
  voicing,
  name,
  onPlay,
}: {
  voicing: number[]
  name: string
  onPlay?: () => void
}) {
  const n = voicing.length
  const used = voicing.filter((f) => f > 0)
  const low = Math.min(...used, 99)
  const base = Math.max(...used, 0) <= 4 ? 1 : low
  const rows = Math.max(4, Math.max(...used, 0) - base + 1)
  const X = (s: number) => 14 + s * 14
  const Y = (r: number) => 24 + r * 18
  const text = voicing.map((f) => (f < 0 ? 'x' : f)).join(' ')
  const svg = (
    <svg
      viewBox={`0 0 ${28 + (n - 1) * 14 + 12} ${Y(rows) + 8}`}
      className="h-32 w-auto"
      role="img"
      aria-label={`${name}: ${text}`}
    >
      {Array.from({ length: rows + 1 }, (_, r) => (
        <line
          key={r}
          x1={X(0)}
          x2={X(n - 1)}
          y1={Y(r)}
          y2={Y(r)}
          stroke="var(--muted)"
          strokeWidth={r === 0 && base === 1 ? 4 : 1}
        />
      ))}
      {voicing.map((f, s) => (
        <g key={s}>
          <line x1={X(s)} x2={X(s)} y1={Y(0)} y2={Y(rows)} stroke="var(--muted)" />
          {f <= 0 ? (
            <text x={X(s)} y={16} textAnchor="middle" fontSize="11" fill="var(--muted)">
              {f < 0 ? '×' : '○'}
            </text>
          ) : (
            <circle cx={X(s)} cy={Y(f - base) + 9} r="5.6" fill="var(--accent)" />
          )}
        </g>
      ))}
      {base > 1 && (
        <text x={X(n - 1) + 9} y={Y(0) + 13} fontSize="10" fill="var(--text)">
          {base}
        </text>
      )}
    </svg>
  )
  return onPlay ? (
    <button
      type="button"
      onClick={onPlay}
      dir="ltr"
      className="flex flex-col items-center rounded-md border border-line bg-surface p-2 hover:border-accent"
      aria-label={`${name} ${text}`}
    >
      {svg}
      <span className="num text-[11px] text-muted">{text}</span>
    </button>
  ) : (
    svg
  )
}
