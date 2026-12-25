import { ChevronDown, ChevronUp, Circle, Flag } from 'lucide-react'
import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { valueAt } from '@/engine/automation'
import * as E from '@/engine/edits'
import { uid } from '@/engine/factory'
import { audibleTracks, projectEnd } from '@/engine/mixer'
import type { AutomationLane, Project, Region, Track } from '@/engine/types'
import { useT } from '@/i18n'
import type { AssetMeta } from '@/lib/db'
import { db } from '@/lib/db'
import { onPlayhead, playhead, useStudio } from '@/store/studio'
import { cx, IconButton } from '@/ui/kit'
import { cssVar, drawWave, prepareCanvas, usePeaks } from '@/ui/Waveform'
import { Meter } from './Meter'
import { AUTO_LANE, automationTargets, barBeat, HEAD, HEAD_SM, LANE, useMedia } from './util'

const RULER = 40
const metaCache = new Map<string, AssetMeta>()
/** Source lengths limit how far an edge can be dragged out. */
function useAssetMeta(id: string | undefined): AssetMeta | null {
  const [m, set] = useState<AssetMeta | null>(id ? (metaCache.get(id) ?? null) : null)
  useEffect(() => {
    let on = true
    if (!id) return
    const hit = metaCache.get(id)
    if (hit) set(hit)
    else
      void db()
        .then((d) => d.get('assets', id))
        .then((a) => {
          if (a) metaCache.set(id, a)
          if (on) set(a ?? null)
        })
    return () => {
      on = false
    }
  }, [id])
  return m
}

type Drag = {
  kind: 'move' | 'start' | 'end' | 'fadeIn' | 'fadeOut'
  x: number
  base: Project
  token: string
  moved: boolean
}

const RegionView = memo(function RegionView({
  r,
  track,
  zoom,
  view,
  selected,
  height,
  audible,
}: {
  r: Region
  track: Track
  zoom: number
  view: [number, number]
  selected: boolean
  height: number
  audible: boolean
}) {
  const t = useT()
  const meta = useAssetMeta(r.assetId)
  const peaks = usePeaks(r.assetId)
  const canvas = useRef<HTMLCanvasElement>(null)
  const drag = useRef<Drag | null>(null)
  const x = r.start * zoom
  const w = Math.max(4, r.duration * zoom)
  // the canvas covers only the visible slice, so zooming in never creates a huge bitmap
  const a = Math.max(0, view[0] - x - 100)
  const b = Math.min(w, view[1] - x + 100)
  const visible = b > a
  const color = `--t${track.color}`

  useLayoutEffect(() => {
    const el = canvas.current
    if (!el || !visible) return
    const { c, w: cw, h } = prepareCanvas(el)
    c.fillStyle = cssVar(color)
    if (r.notes) {
      const ms = r.notes.map((n) => n.midi)
      const lo = Math.min(...ms, 60) - 2
      const hi = Math.max(...ms, 60) + 2
      for (const n of r.notes)
        c.fillRect(
          n.time * zoom - a,
          h - ((n.midi - lo) / (hi - lo)) * h,
          Math.max(2, n.duration * zoom - 1),
          Math.max(2, h / (hi - lo)),
        )
    } else if (peaks && meta)
      drawWave(
        c,
        peaks,
        {
          sampleRate: meta.sampleRate,
          offset: r.offset,
          duration: r.duration,
          reverse: r.reverse,
          gain: Math.pow(10, r.gainDb / 20),
        },
        -a,
        0,
        w,
        h,
        [0, cw],
      )
    // fades
    c.strokeStyle = cssVar('--text')
    c.lineWidth = 1.2
    c.beginPath()
    if (r.fadeIn > 0) {
      c.moveTo(-a, h)
      c.lineTo(r.fadeIn * zoom - a, 0)
    }
    if (r.fadeOut > 0) {
      c.moveTo(w - a, h)
      c.lineTo(w - r.fadeOut * zoom - a, 0)
    }
    c.stroke()
  })

  const down = (kind: Drag['kind']) => (e: React.PointerEvent) => {
    if (e.button) return
    e.stopPropagation()
    const s = useStudio.getState()
    if (e.shiftKey || e.metaKey || e.ctrlKey) {
      const n = new Set(s.selected)
      if (n.has(r.id)) n.delete(r.id)
      else n.add(r.id)
      s.set({ selected: n, trackId: track.id, range: null })
      return
    }
    const already = s.selected.has(r.id)
    if (!already) s.set({ selected: new Set([r.id]), range: null })
    s.set({ trackId: track.id })
    // on touch the first tap selects and leaves the gesture free for scrolling
    if (e.pointerType === 'touch' && !already) return
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    drag.current = { kind, x: e.clientX, base: s.project!, token: `drag:${uid()}`, moved: false }
  }
  const move = (e: React.PointerEvent) => {
    const d = drag.current
    if (!d) return
    if (!d.moved && Math.abs(e.clientX - d.x) < 3 && d.kind !== 'move') return
    const s = useStudio.getState()
    const dt = (e.clientX - d.x) / zoom
    const snap = (v: number) => (e.altKey ? Math.max(0, v) : E.snapTime(d.base, v, s.snap))
    if (d.kind === 'move') {
      const el = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-track]')
      const to = el?.dataset.track
      if (!d.moved && Math.abs(e.clientX - d.x) < 3 && (!to || to === track.id)) return
      const shift = snap(r0(d.base).start + dt) - r0(d.base).start
      s.update(() => E.moveRegions(d.base, s.selected, shift, to), d.token)
    } else if (d.kind === 'start' || d.kind === 'end') {
      const o = r0(d.base)
      const at = snap((d.kind === 'start' ? o.start : o.start + o.duration) + dt)
      const limit = meta ? meta.length / meta.sampleRate : Infinity
      s.update(
        () => E.mapRegions(d.base, [r.id], (q) => E.trimRegion(q, d.kind as 'start' | 'end', at, limit)),
        d.token,
      )
    } else {
      const o = r0(d.base)
      s.update(
        () =>
          E.mapRegions(d.base, [r.id], (q) =>
            d.kind === 'fadeIn'
              ? { ...q, fadeIn: Math.max(0, Math.min(o.duration - o.fadeOut, o.fadeIn + dt)) }
              : { ...q, fadeOut: Math.max(0, Math.min(o.duration - o.fadeIn, o.fadeOut - dt)) },
          ),
        d.token,
      )
    }
    d.moved = true
  }
  const r0 = (p: Project) => E.findRegion(p, r.id)!.region
  const up = () => {
    drag.current = null
  }
  const key = (e: React.KeyboardEvent) => {
    const s = useStudio.getState()
    if (e.key === 'Enter' || (e.key === ' ' && e.shiftKey)) {
      s.set({ selected: new Set([r.id]), trackId: track.id, range: null })
      if (r.notes) s.set({ panel: 'midi' })
      e.preventDefault()
      e.stopPropagation()
    } else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && s.selected.has(r.id)) {
      const beat = 60 / s.project!.bpm
      const step = (e.altKey ? 0.01 : beat) * (e.key === 'ArrowLeft' ? -1 : 1)
      s.update((p) => E.moveRegions(p, s.selected, step), 'nudge')
      e.preventDefault()
      e.stopPropagation()
    }
  }
  const handle = 'absolute inset-y-0 w-2 cursor-ew-resize'
  return (
    <div
      role="button"
      tabIndex={0}
      aria-pressed={selected}
      aria-label={t('timeline.region', {
        name: r.name || track.name,
        a: r.start.toFixed(1),
        d: r.duration.toFixed(1),
      })}
      data-region={r.id}
      onPointerDown={down('move')}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      onKeyDown={key}
      onDoubleClick={() => useStudio.getState().set({ panel: r.notes ? 'midi' : 'pitch' })}
      className={cx(
        'group absolute top-1 overflow-hidden rounded-[4px] border bg-raised outline-offset-0',
        selected ? 'z-10 border-text' : 'border-line',
        (r.muted || !audible) && 'opacity-45',
      )}
      style={{
        left: x,
        width: w,
        height: height - 8,
        touchAction: selected ? 'none' : 'pan-x pan-y',
        borderTopColor: selected ? undefined : `var(${color})`,
        borderTopWidth: 2,
      }}
    >
      <span className="pointer-events-none sticky start-1 z-10 block w-fit max-w-full truncate px-1 text-[11px] leading-4 text-text">
        {r.name || track.name}
      </span>
      {visible && (
        <canvas
          ref={canvas}
          className="pointer-events-none absolute top-4 bottom-0.5"
          style={{ left: a, width: b - a, height: height - 30 }}
        />
      )}
      <span
        className={cx(handle, 'left-0')}
        onPointerDown={down('start')}
        onPointerMove={move}
        onPointerUp={up}
      />
      <span
        className={cx(handle, 'right-0')}
        onPointerDown={down('end')}
        onPointerMove={move}
        onPointerUp={up}
      />
      {selected && w > 40 && !r.notes && (
        <>
          <span
            className="absolute top-4 size-3 -translate-x-1/2 cursor-ew-resize rounded-full border border-bg bg-text"
            style={{ left: Math.max(8, r.fadeIn * zoom) }}
            onPointerDown={down('fadeIn')}
            onPointerMove={move}
            onPointerUp={up}
          />
          <span
            className="absolute top-4 size-3 translate-x-1/2 cursor-ew-resize rounded-full border border-bg bg-text"
            style={{ right: Math.max(8, r.fadeOut * zoom) }}
            onPointerDown={down('fadeOut')}
            onPointerMove={move}
            onPointerUp={up}
          />
        </>
      )}
    </div>
  )
})

function TrackHead({
  track,
  width,
  selected,
  height,
  index,
  count,
}: {
  track: Track
  width: number
  selected: boolean
  height: number
  index: number
  count: number
}) {
  const t = useT()
  const s = useStudio.getState
  const upd = (x: Partial<Track>, k?: string) =>
    s().update((p) => E.mapTrack(p, track.id, (q) => ({ ...q, ...x })), k)
  const small = width < 150
  const toggle = (on: boolean, label: string, letter: string, tone: string, x: Partial<Track>) => (
    <button
      type="button"
      aria-pressed={on}
      aria-label={`${label}: ${track.name}`}
      title={label}
      onClick={() => upd(x)}
      className={cx(
        'size-6 rounded-sm text-[11px] font-bold',
        on ? tone : 'bg-raised text-muted hover:text-text',
      )}
    >
      {letter}
    </button>
  )
  return (
    <div
      className={cx(
        'sticky left-0 z-20 flex shrink-0 flex-col justify-between border-e border-b border-line px-2 py-1.5',
        selected ? 'bg-raised' : 'bg-surface',
      )}
      style={{ width, height, boxShadow: `inset 3px 0 0 var(--t${track.color})` }}
      onPointerDown={() => s().set({ trackId: track.id })}
    >
      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={() => s().set({ trackId: track.id, selected: new Set() })}
          aria-pressed={selected}
          className="min-w-0 flex-1 truncate ps-1 text-start text-[13px] font-medium"
          dir="auto"
        >
          {track.name}
        </button>
        {!small && (
          <span className="flex opacity-0 focus-within:opacity-100 hover:opacity-100 [div:hover>&]:opacity-100">
            <button
              type="button"
              aria-label={`${t('track.up')}: ${track.name}`}
              disabled={index === 0}
              onClick={() => s().update((p) => E.moveTrack(p, track.id, -1))}
              className="text-muted hover:text-text disabled:opacity-30"
            >
              <ChevronUp className="size-3.5" />
            </button>
            <button
              type="button"
              aria-label={`${t('track.down')}: ${track.name}`}
              disabled={index === count - 1}
              onClick={() => s().update((p) => E.moveTrack(p, track.id, 1))}
              className="text-muted hover:text-text disabled:opacity-30"
            >
              <ChevronDown className="size-3.5" />
            </button>
          </span>
        )}
      </div>
      <div className="flex items-center gap-1">
        {toggle(track.mute, t('mixer.mute'), 'M', 'bg-warn text-bg', { mute: !track.mute })}
        {toggle(track.solo, t('mixer.solo'), 'S', 'bg-accent text-accent-ink', { solo: !track.solo })}
        {track.kind === 'audio' && (
          <button
            type="button"
            aria-pressed={track.armed}
            aria-label={`${t('track.arm')}: ${track.name}`}
            title={t('track.arm')}
            onClick={() =>
              s().update((p) => ({
                ...p,
                tracks: p.tracks.map((q) => ({ ...q, armed: q.id === track.id ? !track.armed : false })),
              }))
            }
            className={cx(
              'flex size-6 items-center justify-center rounded-sm',
              track.armed ? 'bg-rec text-bg' : 'bg-raised text-muted hover:text-text',
            )}
          >
            <Circle className="size-3 fill-current" />
          </button>
        )}
        {!small && (
          <input
            type="range"
            className="slider ms-1 min-w-0 flex-1"
            aria-label={`${t('mixer.volume')}: ${track.name}`}
            aria-valuetext={`${track.volumeDb.toFixed(1)} dB`}
            min={-60}
            max={12}
            step={0.5}
            value={track.volumeDb}
            onChange={(e) => upd({ volumeDb: Number(e.target.value) }, `vol:${track.id}`)}
          />
        )}
      </div>
      <Meter pick={(m) => m.tracks[track.id]} className="h-1!" />
    </div>
  )
}

function AutomationRow({
  track,
  target,
  zoom,
  width,
  headWidth,
}: {
  track: Track
  target: string
  zoom: number
  width: number
  headWidth: number
}) {
  const t = useT()
  const targets = automationTargets(track, t)
  const tg = targets.find((x) => x.id === target) ?? targets[0]!
  const lane: AutomationLane = track.automation.find((a) => a.target === tg.id) ?? {
    target: tg.id,
    enabled: true,
    points: [],
  }
  const s = useStudio.getState
  const drag = useRef<{ i: number; token: string } | null>(null)
  const [sel, setSel] = useState<number | null>(null)
  const H = AUTO_LANE - 10
  const Y = (v: number) => 5 + H * (1 - (v - tg.min) / (tg.max - tg.min))
  const V = (y: number) => Math.max(tg.min, Math.min(tg.max, tg.min + (1 - (y - 5) / H) * (tg.max - tg.min)))
  const put = (points: AutomationLane['points'], key?: string) =>
    s().update(
      (p) =>
        E.mapTrack(p, track.id, (q) => ({
          ...q,
          automation: [...q.automation.filter((a) => a.target !== tg.id), { ...lane, points }],
        })),
      key,
    )
  const pts = lane.points
  const path = pts.length
    ? `M0 ${Y(pts[0]!.value)}` +
      pts.map((p) => `L${p.time * zoom} ${Y(p.value)}`).join('') +
      `L${width} ${Y(pts[pts.length - 1]!.value)}`
    : `M0 ${Y(tg.def)}L${width} ${Y(tg.def)}`
  return (
    <div className="flex">
      <div
        className="sticky left-0 z-20 flex shrink-0 flex-col justify-center gap-1 border-e border-b border-line bg-surface px-2"
        style={{ width: headWidth, height: AUTO_LANE }}
      >
        <select
          aria-label={t('automation.target')}
          className="field h-6! w-full px-1! text-[11px]!"
          value={tg.id}
          onChange={(e) => s().set({ automation: { ...s().automation, [track.id]: e.target.value } })}
        >
          {targets.map((x) => (
            <option key={x.id} value={x.id}>
              {x.label}
            </option>
          ))}
        </select>
        <div className="flex justify-between text-[11px] text-muted">
          <button
            type="button"
            className="hover:text-text"
            onClick={() =>
              s().update((p) =>
                E.mapTrack(p, track.id, (q) => ({
                  ...q,
                  automation: q.automation.map((a) =>
                    a.target === tg.id ? { ...a, enabled: !a.enabled } : a,
                  ),
                })),
              )
            }
          >
            {lane.enabled ? t('automation.on') : t('automation.off')}
          </button>
          <button type="button" className="hover:text-text" onClick={() => put([])}>
            {t('common.clear')}
          </button>
        </div>
      </div>
      <svg
        role="application"
        aria-label={`${t('automation.lane')}: ${tg.label}`}
        width={width}
        height={AUTO_LANE}
        className="touch-none border-b border-line bg-bg"
        onPointerDown={(e) => {
          const r = e.currentTarget.getBoundingClientRect()
          const time = E.snapTime(s().project!, (e.clientX - r.left) / zoom, e.altKey ? 'off' : s().snap)
          const next = [
            ...pts.filter((p) => Math.abs(p.time - time) > 0.005),
            { time, value: V(e.clientY - r.top) },
          ].sort((a, b) => a.time - b.time)
          const token = `drag:${uid()}`
          put(next, token)
          const i = next.findIndex((p) => p.time === time)
          setSel(i)
          drag.current = { i, token }
          e.currentTarget.setPointerCapture(e.pointerId)
        }}
        onPointerMove={(e) => {
          const d = drag.current
          if (!d) return
          const r = e.currentTarget.getBoundingClientRect()
          const time = Math.max(
            pts[d.i - 1] ? pts[d.i - 1]!.time + 0.005 : 0,
            Math.min(pts[d.i + 1] ? pts[d.i + 1]!.time - 0.005 : Infinity, (e.clientX - r.left) / zoom),
          )
          put(
            pts.map((p, i) => (i === d.i ? { time, value: V(e.clientY - r.top) } : p)),
            d.token,
          )
        }}
        onPointerUp={() => {
          drag.current = null
        }}
      >
        <path
          d={path}
          fill="none"
          stroke={lane.enabled && pts.length ? 'var(--warn)' : 'var(--muted)'}
          strokeWidth="1.5"
          strokeDasharray={pts.length ? undefined : '4 4'}
          pointerEvents="none"
        />
        {pts.map((p, i) => (
          <circle
            key={i}
            cx={p.time * zoom}
            cy={Y(p.value)}
            r={sel === i ? 6 : 5}
            fill={sel === i ? 'var(--text)' : 'var(--warn)'}
            tabIndex={0}
            role="slider"
            aria-label={`${tg.label} ${p.time.toFixed(2)}s`}
            aria-valuemin={tg.min}
            aria-valuemax={tg.max}
            aria-valuenow={Number(p.value.toFixed(2))}
            onPointerDown={(e) => {
              e.stopPropagation()
              setSel(i)
              drag.current = { i, token: `drag:${uid()}` }
              e.currentTarget.ownerSVGElement!.setPointerCapture(e.pointerId)
            }}
            onDoubleClick={() => put(pts.filter((_, j) => j !== i))}
            onKeyDown={(e) => {
              const step = (tg.max - tg.min) / 50
              if (e.key === 'Delete' || e.key === 'Backspace') put(pts.filter((_, j) => j !== i))
              else if (e.key === 'ArrowUp' || e.key === 'ArrowDown')
                put(
                  pts.map((q, j) =>
                    j === i
                      ? {
                          ...q,
                          value: Math.max(
                            tg.min,
                            Math.min(tg.max, q.value + (e.key === 'ArrowUp' ? step : -step)),
                          ),
                        }
                      : q,
                  ),
                  'auto-key',
                )
              else return
              e.preventDefault()
              e.stopPropagation()
            }}
          />
        ))}
        {pts.length > 0 && <title>{`${tg.label}: ${valueAt(pts, playhead.time).toFixed(1)}`}</title>}
      </svg>
    </div>
  )
}

function Playhead({ zoom, head }: { zoom: number; head: number }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const f = () => {
      const el = ref.current
      if (!el) return
      const x = head + playhead.time * zoom
      el.style.transform = `translateX(${x}px)`
      const sc = el.closest<HTMLElement>('[data-scroll]')
      if (
        sc &&
        useStudio.getState().playing &&
        (x > sc.scrollLeft + sc.clientWidth - 40 || x < sc.scrollLeft + head)
      )
        sc.scrollLeft = x - head - 60
    }
    f()
    return onPlayhead(f)
  }, [zoom, head])
  return (
    <div ref={ref} className="pointer-events-none absolute inset-y-0 left-0 z-10 w-px bg-text" aria-hidden />
  )
}

export function Timeline() {
  const t = useT()
  const p = useStudio((s) => s.project)!
  const zoom = useStudio((s) => s.zoom)
  const selected = useStudio((s) => s.selected)
  const range = useStudio((s) => s.range)
  const trackId = useStudio((s) => s.trackId)
  const automation = useStudio((s) => s.automation)
  const snap = useStudio((s) => s.snap)
  const get = useStudio.getState
  const small = !useMedia('(min-width: 768px)')
  const head = small ? HEAD_SM : HEAD
  const laneH = small ? 64 : LANE
  const scroller = useRef<HTMLDivElement>(null)
  const [view, setView] = useState<[number, number]>([0, 2000])
  const beat = (60 / p.bpm) * (4 / p.timeSignature[1])
  const bar = beat * p.timeSignature[0]
  const end = Math.max(projectEnd(p) + bar * 8, bar * 24, p.loop.end + bar * 2)
  const width = Math.ceil(end * zoom)
  const audible = audibleTracks(p.tracks)

  const onScroll = useCallback(() => {
    const el = scroller.current
    if (!el) return
    const a = Math.floor(el.scrollLeft / 200) * 200
    const b = Math.ceil((el.scrollLeft + el.clientWidth) / 200) * 200
    setView((v) => (v[0] === a && v[1] === b ? v : [a, b]))
  }, [])
  useEffect(() => {
    onScroll()
    const el = scroller.current!
    const o = new ResizeObserver(onScroll)
    o.observe(el)
    // zoom around the pointer; needs a non-passive listener to stop the page zooming
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return
      e.preventDefault()
      const z = get().zoom
      const next = Math.max(4, Math.min(800, z * Math.exp(-e.deltaY / 300)))
      const x = e.clientX - el.getBoundingClientRect().left - head
      const time = (el.scrollLeft + x) / z
      get().set({ zoom: next })
      requestAnimationFrame(() => (el.scrollLeft = time * next - x))
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => {
      o.disconnect()
      el.removeEventListener('wheel', wheel)
    }
  }, [onScroll, get, head])

  // rubber-band selection over time and tracks
  const band = useRef<{ x: number; time: number; from: string; shift: boolean } | null>(null)
  const timeAt = (e: React.PointerEvent) => {
    const el = scroller.current!
    return Math.max(0, (e.clientX - el.getBoundingClientRect().left + el.scrollLeft - head) / zoom)
  }
  const laneDown = (id: string) => (e: React.PointerEvent) => {
    if (e.button) return
    get().set({ trackId: id, selected: new Set(), range: null })
    if (e.pointerType === 'touch') return
    e.currentTarget.setPointerCapture(e.pointerId)
    band.current = { x: e.clientX, time: timeAt(e), from: id, shift: e.shiftKey }
  }
  const laneMove = (e: React.PointerEvent) => {
    const b = band.current
    if (!b || Math.abs(e.clientX - b.x) < 5) return
    const to =
      document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-track]')?.dataset.track ??
      b.from
    const i = p.tracks.findIndex((k) => k.id === b.from)
    const j = p.tracks.findIndex((k) => k.id === to)
    const a = E.snapTime(p, b.time, snap)
    const z = E.snapTime(p, timeAt(e), snap)
    if (Math.abs(a - z) > 0.001)
      get().set({
        range: {
          start: Math.min(a, z),
          end: Math.max(a, z),
          trackIds: p.tracks.slice(Math.min(i, j), Math.max(i, j) + 1).map((k) => k.id),
        },
      })
  }
  const laneUp = (e: React.PointerEvent) => {
    if (e.pointerType === 'touch' || (band.current && !get().range))
      get().seek(E.snapTime(p, timeAt(e), e.altKey ? 'off' : snap))
    band.current = null
  }

  // ruler: click seeks, drag sets the loop
  const rdrag = useRef<{ a: number; token: string; moved: boolean } | null>(null)
  const every = Math.max(1, 2 ** Math.ceil(Math.log2(56 / (bar * zoom))))
  const first = Math.max(0, Math.floor(view[0] / (bar * zoom) / every) * every)
  const bars: number[] = []
  for (let b = first; b * bar * zoom <= view[1] + 100 && b * bar < end; b += every) bars.push(b)
  const grid = beat * zoom >= 9 ? beat * zoom : bar * zoom * (bar * zoom < 6 ? every : 1)

  return (
    <div
      ref={scroller}
      data-scroll
      dir="ltr"
      onScroll={onScroll}
      className="relative min-h-0 flex-1 overflow-auto bg-bg"
      role="region"
      aria-label={t('timeline.title')}
    >
      <div className="relative" style={{ width: head + width, minHeight: '100%' }}>
        <div className="sticky top-0 z-30 flex" style={{ height: RULER }}>
          <div
            className="sticky left-0 z-10 flex shrink-0 items-center justify-between border-e border-b border-line bg-surface px-2 text-[11px] text-muted"
            style={{ width: head }}
          >
            <span className="truncate">{t('timeline.tracks', { n: p.tracks.length })}</span>
            <IconButton
              label={t('marker.add')}
              onClick={() =>
                get().update((q) => ({
                  ...q,
                  markers: [
                    ...q.markers,
                    { id: uid(), time: playhead.time, name: t('marker.name', { n: q.markers.length + 1 }) },
                  ].sort((a, b) => a.time - b.time),
                }))
              }
            >
              <Flag />
            </IconButton>
          </div>
          <div
            className="relative flex-1 cursor-pointer touch-none overflow-hidden border-b border-line bg-surface select-none"
            role="slider"
            tabIndex={0}
            aria-label={t('timeline.position')}
            aria-valuemin={0}
            aria-valuemax={Math.round(end)}
            aria-valuenow={0}
            aria-valuetext={t('timeline.positionHint')}
            onKeyDown={(e) => {
              if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return
              e.preventDefault()
              e.stopPropagation()
              get().seek(playhead.time + (e.key === 'ArrowRight' ? beat : -beat))
            }}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId)
              rdrag.current = { a: timeAt(e), token: `drag:${uid()}`, moved: false }
            }}
            onPointerMove={(e) => {
              const d = rdrag.current
              if (!d) return
              const now = timeAt(e)
              if (!d.moved && Math.abs(now - d.a) * zoom < 6) return
              d.moved = true
              const [a, z] = [
                E.snapTime(p, Math.min(d.a, now), snap),
                E.snapTime(p, Math.max(d.a, now), snap),
              ]
              if (z - a > 0.02)
                get().update((q) => ({ ...q, loop: { enabled: true, start: a, end: z } }), d.token)
            }}
            onPointerUp={(e) => {
              if (rdrag.current && !rdrag.current.moved)
                get().seek(E.snapTime(p, timeAt(e), e.altKey ? 'off' : snap))
              rdrag.current = null
            }}
          >
            {p.loop.enabled && (
              <span
                className="absolute inset-y-0 border-x border-accent bg-accent/25"
                style={{ left: p.loop.start * zoom, width: (p.loop.end - p.loop.start) * zoom }}
              />
            )}
            {bars.map((b) => (
              <span
                key={b}
                className="num absolute bottom-0 h-4 border-s border-muted ps-1 text-[11px] leading-4 text-muted"
                style={{ left: b * bar * zoom }}
              >
                {b + 1}
              </span>
            ))}
            {p.markers.map((m) => (
              <button
                key={m.id}
                type="button"
                className="absolute top-0.5 max-w-32 truncate rounded-sm bg-raised px-1.5 text-[11px] leading-[18px] text-text hover:bg-line"
                style={{ left: m.time * zoom }}
                title={barBeat(m.time, p)}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={() => {
                  get().seek(m.time)
                  if (m.end) get().update((q) => ({ ...q, loop: { ...q.loop, start: m.time, end: m.end! } }))
                }}
              >
                {m.name}
              </button>
            ))}
          </div>
        </div>
        {p.tracks.map((track, i) => (
          <div key={track.id}>
            <div className="flex">
              <TrackHead
                track={track}
                width={head}
                selected={trackId === track.id}
                height={laneH}
                index={i}
                count={p.tracks.length}
              />
              <div
                data-track={track.id}
                className={cx('relative border-b border-line', trackId === track.id && 'bg-surface/60')}
                style={{
                  width,
                  height: laneH,
                  backgroundImage:
                    'linear-gradient(90deg, var(--line) 1px, transparent 1px), linear-gradient(90deg, color-mix(in srgb, var(--line) 45%, transparent) 1px, transparent 1px)',
                  backgroundSize: `${bar * zoom * (bar * zoom < 6 ? every : 1)}px 100%, ${grid}px 100%`,
                }}
                onPointerDown={laneDown(track.id)}
                onPointerMove={laneMove}
                onPointerUp={laneUp}
                onDoubleClick={(e) => {
                  if (track.kind !== 'instrument' || e.target !== e.currentTarget) return
                  const start = Math.floor(e.nativeEvent.offsetX / zoom / bar + 1e-6) * bar
                  const r = E.newMidiRegion(start, bar * 2, track.name)
                  get().update((q) => E.mapTrack(q, track.id, (k) => ({ ...k, regions: [...k.regions, r] })))
                  get().set({ selected: new Set([r.id]), panel: 'midi' })
                }}
              >
                {track.regions
                  .filter(
                    (r) => r.start * zoom < view[1] + 200 && (r.start + r.duration) * zoom > view[0] - 200,
                  )
                  .map((r) => (
                    <RegionView
                      key={r.id}
                      r={r}
                      track={track}
                      zoom={zoom}
                      view={view}
                      selected={selected.has(r.id)}
                      height={laneH}
                      audible={audible.has(track.id)}
                    />
                  ))}
                {track.kind === 'bus' && (
                  <span className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-xs text-muted">
                    {t('track.busHint')}
                  </span>
                )}
                {track.kind === 'instrument' && !track.regions.length && (
                  <span className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-xs text-muted">
                    {t('track.midiHint')}
                  </span>
                )}
                {range?.trackIds.includes(track.id) && (
                  <span
                    className="pointer-events-none absolute inset-y-0 z-10 border-x border-info bg-info/20"
                    style={{ left: range.start * zoom, width: (range.end - range.start) * zoom }}
                  />
                )}
              </div>
            </div>
            {automation[track.id] && (
              <AutomationRow
                track={track}
                target={automation[track.id]!}
                zoom={zoom}
                width={width}
                headWidth={head}
              />
            )}
          </div>
        ))}
        <Playhead zoom={zoom} head={head} />
      </div>
    </div>
  )
}
