import { useEffect, useRef } from 'react'
import { host } from '@/engine/host'
import type { Meters } from '@/engine/host'
import { useT } from '@/i18n'

const pos = (v: number) => Math.max(0, Math.min(1, 1 + (20 * Math.log10(v + 1e-6)) / 60))

/** Peak meter with hold; writes to the DOM directly because it updates 30 times a second. */
export function Meter({
  pick,
  vertical,
  className = '',
}: {
  pick: (m: Meters) => readonly [number, number] | undefined
  vertical?: boolean
  className?: string
}) {
  const t = useT()
  const ref = useRef<HTMLDivElement>(null)
  const get = useRef(pick)
  useEffect(() => {
    get.current = pick
  })
  useEffect(() => {
    const v = [0, 0]
    const hold = [0, 0]
    const at = [0, 0]
    return host.onMeters((m) => {
      const el = ref.current
      if (!el) return
      const x = get.current(m) ?? [0, 0]
      for (let i = 0; i < 2; i++) {
        v[i] = Math.max(pos(x[i]!), v[i]! - 0.03)
        if (v[i]! >= hold[i]! || performance.now() - at[i]! > 1200) {
          hold[i] = v[i]!
          at[i] = performance.now()
        }
        const row = el.children[i] as HTMLElement
        const bar = row.children[0] as HTMLElement
        const mark = row.children[1] as HTMLElement
        bar.style.transform = vertical ? `scaleY(${v[i]})` : `scaleX(${v[i]})`
        bar.style.background = x[i]! >= 0.999 ? 'var(--rec)' : v[i]! > 0.9 ? 'var(--warn)' : 'var(--accent)'
        mark.style.opacity = hold[i]! > 0 ? '1' : '0'
        mark.style[vertical ? 'bottom' : 'left'] = `${hold[i]! * 100}%`
      }
    })
  }, [vertical])
  return (
    <div
      ref={ref}
      dir="ltr"
      role="img"
      aria-label={t('mixer.level')}
      className={`flex gap-px ${vertical ? 'h-full w-3' : 'h-2 w-full flex-col'} ${className}`}
    >
      {[0, 1].map((i) => (
        <span key={i} className="relative flex-1 overflow-hidden rounded-[1px] bg-bg">
          <span
            className={`absolute inset-0 ${vertical ? 'origin-bottom' : 'origin-left'}`}
            style={{ transform: vertical ? 'scaleY(0)' : 'scaleX(0)' }}
          />
          <span
            className={`absolute bg-text ${vertical ? 'inset-x-0 h-px' : 'inset-y-0 w-px'}`}
            style={{ [vertical ? 'bottom' : 'left']: 0, opacity: 0 }}
          />
        </span>
      ))}
    </div>
  )
}
