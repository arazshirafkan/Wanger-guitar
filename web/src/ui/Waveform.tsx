import { useEffect, useRef, useState } from 'react'
import { db, PEAK_BUCKET } from '@/lib/db'

const cache = new Map<string, Promise<Float32Array | null>>()
export function loadPeaks(id: string): Promise<Float32Array | null> {
  let p = cache.get(id)
  if (!p) {
    p = db()
      .then((d) => d.get('peaks', id))
      .then((x) => x?.data ?? null)
    cache.set(id, p)
    void p.then((v) => !v && cache.delete(id))
  }
  return p
}
export function usePeaks(id: string | undefined): Float32Array | null {
  const [v, set] = useState<{ id: string; data: Float32Array | null } | null>(null)
  useEffect(() => {
    let on = true
    if (id) void loadPeaks(id).then((data) => on && set({ id, data }))
    return () => {
      on = false
    }
  }, [id])
  return v && v.id === id ? v.data : null
}

export interface WaveView {
  /** Frames per second of the asset. */
  sampleRate: number
  offset: number
  duration: number
  reverse?: boolean
  gain?: number
}

/** Draw min/max columns; cost depends on pixels, not on audio length. */
export function drawWave(
  c: CanvasRenderingContext2D,
  peaks: Float32Array,
  v: WaveView,
  x0: number,
  y0: number,
  w: number,
  h: number,
  clip: [number, number] = [x0, x0 + w],
): void {
  const per = v.sampleRate / PEAK_BUCKET
  const mid = y0 + h / 2
  const g = (h / 2) * (v.gain ?? 1)
  c.beginPath()
  for (let x = Math.max(Math.floor(x0), Math.floor(clip[0])); x < Math.min(x0 + w, clip[1]); x++) {
    const p = (x - x0) / w
    const q = v.reverse ? 1 - p : p
    const a = Math.floor((v.offset + q * v.duration) * per)
    const b = Math.max(a + 1, Math.floor((v.offset + (q + (v.reverse ? -1 : 1) / w) * v.duration) * per))
    let lo = 0
    let hi = 0
    for (let i = Math.max(0, Math.min(a, b)); i < Math.max(a, b); i++) {
      lo = Math.min(lo, peaks[i * 2] ?? 0)
      hi = Math.max(hi, peaks[i * 2 + 1] ?? 0)
    }
    const top = Math.max(y0, mid - hi * g)
    const bot = Math.min(y0 + h, mid - lo * g)
    c.rect(x, top, 1, Math.max(1, bot - top))
  }
  c.fill()
}

export const cssVar = (name: string): string =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim()

/** Size a canvas for the device pixel ratio and return a context scaled to CSS pixels. */
export function prepareCanvas(el: HTMLCanvasElement): { c: CanvasRenderingContext2D; w: number; h: number } {
  const r = Math.min(3, window.devicePixelRatio || 1)
  const w = el.clientWidth
  const h = el.clientHeight
  if (el.width !== Math.round(w * r) || el.height !== Math.round(h * r)) {
    el.width = Math.round(w * r)
    el.height = Math.round(h * r)
  }
  const c = el.getContext('2d')!
  c.setTransform(r, 0, 0, r, 0, 0)
  c.clearRect(0, 0, w, h)
  return { c, w, h }
}

export interface Span {
  start: number
  end: number
  color: string
}

/** Overview waveform with optional spans, a play position and click-to-seek. */
export function WaveOverview({
  assetId,
  sampleRate,
  duration,
  spans = [],
  position,
  selection,
  onSeek,
  label,
  height = 84,
}: {
  assetId: string
  sampleRate: number
  duration: number
  spans?: Span[]
  position?: number
  selection?: { start: number; end: number } | null
  onSeek?: (t: number) => void
  label: string
  height?: number
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  const peaks = usePeaks(assetId)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const draw = () => {
      const { c, w, h } = prepareCanvas(el)
      const x = (t: number) => (t / duration) * w
      if (selection) {
        c.fillStyle = cssVar('--raised')
        c.fillRect(x(selection.start), 0, x(selection.end) - x(selection.start), h)
      }
      for (const s of spans) {
        c.globalAlpha = 0.3
        c.fillStyle = cssVar(s.color)
        c.fillRect(x(s.start), 0, Math.max(2, x(s.end) - x(s.start)), h)
      }
      c.globalAlpha = 1
      c.fillStyle = cssVar('--accent')
      if (peaks) drawWave(c, peaks, { sampleRate, offset: 0, duration }, 0, 4, w, h - 8)
      if (position !== undefined) {
        c.fillStyle = cssVar('--text')
        c.fillRect(x(position), 0, 1.5, h)
      }
    }
    draw()
    const o = new ResizeObserver(draw)
    o.observe(el)
    return () => o.disconnect()
  })
  const seek = (clientX: number) => {
    const r = ref.current!.getBoundingClientRect()
    onSeek?.(Math.max(0, Math.min(duration, ((clientX - r.left) / r.width) * duration)))
  }
  return (
    <div dir="ltr" className="overflow-hidden rounded-md border border-line bg-bg">
      <canvas
        ref={ref}
        style={{ height }}
        className="block w-full touch-pan-y"
        {...(onSeek
          ? {
              role: 'slider',
              tabIndex: 0,
              'aria-label': label,
              'aria-valuemin': 0,
              'aria-valuemax': Math.round(duration),
              'aria-valuenow': Math.round(position ?? 0),
              onPointerDown: (e: React.PointerEvent) => seek(e.clientX),
              onKeyDown: (e: React.KeyboardEvent) => {
                if (e.key === 'ArrowRight') onSeek(Math.min(duration, (position ?? 0) + 2))
                else if (e.key === 'ArrowLeft') onSeek(Math.max(0, (position ?? 0) - 2))
              },
            }
          : { role: 'img', 'aria-label': label })}
      />
    </div>
  )
}
