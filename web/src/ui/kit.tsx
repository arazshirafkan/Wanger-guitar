import { X } from 'lucide-react'
import type { ButtonHTMLAttributes, ReactNode, SelectHTMLAttributes } from 'react'
import { useEffect, useId, useRef } from 'react'
import { create } from 'zustand'
import { clamp } from '@/dsp/util'
import { useFormat, useT } from '@/i18n'

export const cx = (...c: (string | false | null | undefined)[]): string => c.filter(Boolean).join(' ')

type Variant = 'primary' | 'plain' | 'ghost' | 'danger'
const VARIANT: Record<Variant, string> = {
  primary: 'bg-accent text-accent-ink border-transparent hover:brightness-110',
  plain: 'bg-raised border-line hover:border-muted',
  ghost: 'border-transparent hover:bg-raised',
  danger: 'border-rec/60 text-rec hover:bg-rec/10',
}
export function Button({
  variant = 'plain',
  size = 'md',
  className,
  type = 'button',
  ...p
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: 'sm' | 'md' }) {
  return (
    <button
      type={type}
      className={cx(
        'inline-flex items-center justify-center gap-1.5 rounded-md border font-medium whitespace-nowrap transition-colors disabled:cursor-not-allowed disabled:opacity-45',
        size === 'sm' ? 'h-8 px-2.5 text-[13px]' : 'h-9 px-3.5 text-sm',
        VARIANT[variant],
        className,
      )}
      {...p}
    />
  )
}

export function IconButton({
  label,
  active,
  tone,
  className,
  ...p
}: Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'aria-label'> & {
  label: string
  active?: boolean
  tone?: 'rec' | 'warn'
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={active}
      className={cx(
        'inline-flex size-8 shrink-0 items-center justify-center rounded-md transition-colors disabled:cursor-not-allowed disabled:opacity-40 [&>svg]:size-4',
        active
          ? tone === 'rec'
            ? 'bg-rec text-bg'
            : tone === 'warn'
              ? 'bg-warn text-bg'
              : 'bg-accent text-accent-ink'
          : 'text-muted hover:bg-raised hover:text-text',
        className,
      )}
      {...p}
    />
  )
}

export function Field({
  label,
  hint,
  children,
  className,
}: {
  label: string
  hint?: string
  children: ReactNode
  className?: string
}) {
  return (
    <label className={cx('flex flex-col gap-1 text-[13px]', className)}>
      <span className="text-muted">{label}</span>
      {children}
      {hint && <span className="text-xs text-muted">{hint}</span>}
    </label>
  )
}

export function Select<T extends string | number>({
  value,
  onChange,
  options,
  className,
  ...p
}: Omit<SelectHTMLAttributes<HTMLSelectElement>, 'value' | 'onChange'> & {
  value: T
  onChange: (v: T) => void
  options: readonly (readonly [T, string])[]
}) {
  return (
    <select
      className={cx('field', className)}
      value={value}
      onChange={(e) => onChange(options.find(([v]) => String(v) === e.target.value)![0])}
      {...p}
    >
      {options.map(([v, l]) => (
        <option key={v} value={v} className="bg-raised text-text">
          {l}
        </option>
      ))}
    </select>
  )
}

export function Segmented<T extends string | number>({
  value,
  onChange,
  options,
  label,
}: {
  value: T
  onChange: (v: T) => void
  options: readonly (readonly [T, string])[]
  label: string
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className="inline-flex max-w-full flex-wrap gap-px overflow-hidden rounded-md border border-line bg-line"
    >
      {options.map(([v, l]) => (
        <button
          key={v}
          type="button"
          aria-pressed={v === value}
          onClick={() => onChange(v)}
          className={cx(
            'h-8 flex-1 px-3 text-[13px] whitespace-nowrap transition-colors',
            v === value ? 'bg-accent font-medium text-accent-ink' : 'bg-surface text-muted hover:text-text',
          )}
        >
          {l}
        </button>
      ))}
    </div>
  )
}

export function Slider({
  value,
  onChange,
  min,
  max,
  step = 1,
  label,
  suffix = '',
  digits = 0,
  onDone,
}: {
  value: number
  onChange: (v: number) => void
  min: number
  max: number
  step?: number
  label: string
  suffix?: string
  digits?: number
  onDone?: () => void
}) {
  return (
    <label className="flex flex-col text-[13px]">
      <span className="flex justify-between gap-2 text-muted">
        {label}
        <span className="ltr num text-text">
          {value.toFixed(digits)}
          {suffix}
        </span>
      </span>
      <input
        type="range"
        className="slider"
        dir="ltr"
        value={value}
        min={min}
        max={max}
        step={step}
        onChange={(e) => onChange(Number(e.target.value))}
        onPointerUp={onDone}
        onKeyUp={onDone}
      />
    </label>
  )
}

export function Toggle({
  checked,
  onChange,
  label,
  hint,
}: {
  checked: boolean
  onChange: (v: boolean) => void
  label: string
  hint?: string
}) {
  const id = useId()
  return (
    <div className="flex items-start gap-3">
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        onClick={() => onChange(!checked)}
        className={cx(
          'mt-0.5 flex h-5 w-9 shrink-0 items-center rounded-full border p-0.5 transition-colors',
          checked ? 'justify-end border-transparent bg-accent' : 'border-muted bg-bg',
        )}
      >
        <span className={cx('size-3.5 rounded-full', checked ? 'bg-accent-ink' : 'bg-muted')} />
      </button>
      <label htmlFor={id} className="text-sm">
        {label}
        {hint && <span className="block text-xs text-muted">{hint}</span>}
      </label>
    </div>
  )
}

const ANGLE = 135
/** Rotary control. Drag vertically, use arrow keys, double-click to reset. */
export function Knob({
  value,
  min,
  max,
  def,
  log,
  step,
  label,
  format,
  onChange,
  onDone,
}: {
  value: number
  min: number
  max: number
  def: number
  log?: boolean
  step?: number
  label: string
  format: (v: number) => string
  onChange: (v: number) => void
  onDone?: () => void
}) {
  const drag = useRef<{ y: number; p: number } | null>(null)
  const toPos = (v: number) => (log ? Math.log(v / min) / Math.log(max / min) : (v - min) / (max - min))
  const toVal = (p: number) => {
    const v = log ? min * Math.pow(max / min, p) : min + p * (max - min)
    return clamp(step ? Math.round(v / step) * step : v, min, max)
  }
  const pos = clamp(toPos(value), 0, 1)
  const a = (-ANGLE + pos * 2 * ANGLE) * (Math.PI / 180)
  const pt = (ang: number, r: number) => `${20 + r * Math.sin(ang)} ${20 - r * Math.cos(ang)}`
  const from =
    min < 0 && max > 0 && !log ? (-ANGLE + toPos(0) * 2 * ANGLE) * (Math.PI / 180) : (-ANGLE * Math.PI) / 180
  const [s, e] = from < a ? [from, a] : [a, from]
  return (
    <div className="flex w-[62px] flex-col items-center gap-0.5 select-none">
      <div
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={Number(value.toFixed(3))}
        aria-valuetext={format(value)}
        className="touch-none rounded-full"
        onPointerDown={(ev) => {
          ev.currentTarget.setPointerCapture(ev.pointerId)
          drag.current = { y: ev.clientY, p: pos }
        }}
        onPointerMove={(ev) => {
          if (!drag.current) return
          const p = clamp(drag.current.p + (drag.current.y - ev.clientY) / (ev.shiftKey ? 600 : 160), 0, 1)
          drag.current = { y: ev.clientY, p }
          onChange(toVal(p))
        }}
        onPointerUp={() => {
          drag.current = null
          onDone?.()
        }}
        onDoubleClick={() => onChange(def)}
        onKeyDown={(ev) => {
          const d = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 5, PageDown: -5 }[
            ev.key
          ]
          if (d)
            onChange(step ? clamp(value + Math.sign(d) * step, min, max) : toVal(clamp(pos + d * 0.02, 0, 1)))
          else if (ev.key === 'Home') onChange(min)
          else if (ev.key === 'End') onChange(max)
          else return
          ev.preventDefault()
        }}
      >
        <svg viewBox="0 0 40 40" className="size-10" aria-hidden>
          <path
            d={`M${pt((-ANGLE * Math.PI) / 180, 17)}A17 17 0 1 1 ${pt((ANGLE * Math.PI) / 180, 17)}`}
            fill="none"
            stroke="var(--line)"
            strokeWidth="3"
          />
          <path
            d={`M${pt(s, 17)}A17 17 0 ${e - s > Math.PI ? 1 : 0} 1 ${pt(e, 17)}`}
            fill="none"
            stroke="var(--accent)"
            strokeWidth="3"
          />
          <circle cx="20" cy="20" r="12" fill="var(--raised)" stroke="var(--line)" />
          <path d={`M${pt(a, 5)}L${pt(a, 11)}`} stroke="var(--text)" strokeWidth="2" strokeLinecap="round" />
        </svg>
      </div>
      <span className="max-w-full truncate text-[11px] leading-tight text-muted" title={label}>
        {label}
      </span>
      <span className="ltr num text-[11px] leading-tight">{format(value)}</span>
    </div>
  )
}

export function Dialog({
  open,
  onClose,
  title,
  children,
  wide,
}: {
  open: boolean
  onClose: () => void
  title: string
  children: ReactNode
  wide?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const t = useT()
  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (open && !d.open) d.showModal()
    if (!open && d.open) d.close()
  }, [open])
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
      onClose={onClose}
      className={cx(
        'm-auto max-h-[88dvh] w-[calc(100vw-24px)] overflow-hidden rounded-lg border border-line bg-surface p-0 text-text backdrop:bg-black/60',
        wide ? 'max-w-3xl' : 'max-w-md',
      )}
    >
      {open && (
        <div className="flex max-h-[88dvh] flex-col">
          <header className="flex items-center justify-between gap-3 border-b border-line py-2.5 ps-4 pe-2.5">
            <h2 className="text-base">{title}</h2>
            <IconButton label={t('common.close')} onClick={onClose}>
              <X />
            </IconButton>
          </header>
          <div className="overflow-y-auto p-4">{children}</div>
        </div>
      )}
    </dialog>
  )
}

interface ConfirmState {
  ask: { title: string; body: string; action: string; danger?: boolean; resolve: (v: boolean) => void } | null
}
const useConfirm = create<ConfirmState>(() => ({ ask: null }))
export const confirmDialog = (o: {
  title: string
  body: string
  action: string
  danger?: boolean
}): Promise<boolean> => new Promise((resolve) => useConfirm.setState({ ask: { ...o, resolve } }))
export function ConfirmHost() {
  const ask = useConfirm((s) => s.ask)
  const t = useT()
  const end = (v: boolean) => {
    ask?.resolve(v)
    useConfirm.setState({ ask: null })
  }
  return (
    <Dialog open={!!ask} onClose={() => end(false)} title={ask?.title ?? ''}>
      <p className="mb-4 text-sm">{ask?.body}</p>
      <div className="flex justify-end gap-2">
        <Button onClick={() => end(false)}>{t('common.cancel')}</Button>
        <Button variant={ask?.danger ? 'danger' : 'primary'} onClick={() => end(true)}>
          {ask?.action}
        </Button>
      </div>
    </Dialog>
  )
}

interface Toast {
  id: number
  text: string
  tone: 'info' | 'error'
  action?: { label: string; run: () => void }
}
const useToasts = create<{ list: Toast[] }>(() => ({ list: [] }))
let toastId = 0
export function toast(text: string, tone: Toast['tone'] = 'info', action?: Toast['action']): void {
  const id = ++toastId
  useToasts.setState((s) => ({ list: [...s.list.slice(-2), { id, text, tone, action }] }))
  setTimeout(
    () => useToasts.setState((s) => ({ list: s.list.filter((x) => x.id !== id) })),
    tone === 'error' || action ? 8000 : 3500,
  )
}
export function ToastHost() {
  const list = useToasts((s) => s.list)
  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed inset-x-3 bottom-20 z-50 flex flex-col items-center gap-2 md:bottom-6"
    >
      {list.map((x) => (
        <div
          key={x.id}
          className={cx(
            'pointer-events-auto flex max-w-lg items-center gap-3 rounded-md border bg-raised px-3.5 py-2 text-sm shadow-lg',
            x.tone === 'error' ? 'border-rec' : 'border-line',
          )}
        >
          <span>{x.text}</span>
          {x.action && (
            <button type="button" className="font-medium text-accent" onClick={x.action.run}>
              {x.action.label}
            </button>
          )}
        </div>
      ))}
    </div>
  )
}

export function Page({
  title,
  lead,
  actions,
  children,
}: {
  title: string
  lead?: string
  actions?: ReactNode
  children: ReactNode
}) {
  useEffect(() => {
    document.title = `${title} · Wanger Guitar`
  }, [title])
  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-6 md:px-8 md:py-9">
      <header className="mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div className="max-w-2xl">
          <h1 className="text-2xl md:text-[28px]">{title}</h1>
          {lead && <p className="mt-1.5 text-muted">{lead}</p>}
        </div>
        {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      </header>
      {children}
    </div>
  )
}

export function Section({
  title,
  aside,
  children,
  className,
}: {
  title: string
  aside?: ReactNode
  children: ReactNode
  className?: string
}) {
  return (
    <section className={cx('mb-8', className)}>
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-[17px]">{title}</h2>
        {aside && <div className="text-[13px] text-muted">{aside}</div>}
      </div>
      {children}
    </section>
  )
}

export function Empty({ title, body, children }: { title: string; body: string; children?: ReactNode }) {
  return (
    <div className="rounded-lg border border-dashed border-line px-5 py-8">
      <p className="font-medium">{title}</p>
      <p className="mt-1 max-w-prose text-sm text-muted">{body}</p>
      {children && <div className="mt-4 flex flex-wrap gap-2">{children}</div>}
    </div>
  )
}

export function Notice({
  tone = 'info',
  children,
}: {
  tone?: 'info' | 'warn' | 'error'
  children: ReactNode
}) {
  return (
    <div
      role={tone === 'error' ? 'alert' : undefined}
      className={cx(
        'rounded-md border-s-2 bg-raised px-3 py-2 text-[13px]',
        tone === 'warn' ? 'border-warn' : tone === 'error' ? 'border-rec' : 'border-info',
      )}
    >
      {children}
    </div>
  )
}

/** Where a figure comes from. Shown beside every analysis result. */
export function Source({ kind }: { kind: 'measured' | 'estimated' | 'model' | 'rules' | 'quiz' }) {
  const t = useT()
  const c = {
    measured: 'border-accent text-accent',
    estimated: 'border-warn text-warn',
    model: 'border-info text-info',
    rules: 'border-muted text-muted',
    quiz: 'border-muted text-muted',
  }[kind]
  return (
    <span
      className={cx('inline-block rounded-sm border px-1 text-[11px] leading-[17px] whitespace-nowrap', c)}
      title={t(`source.${kind}.hint`)}
    >
      {t(`source.${kind}`)}
    </span>
  )
}

/** Progress drawn as a guitar neck: wires at true fret spacing and an inlay on each finished item. */
export function NeckProgress({ total, done, label }: { total: number; done: boolean[]; label: string }) {
  const { num } = useFormat()
  const n = Math.max(1, total)
  const x = (k: number) => (100 * (1 - Math.pow(2, -k / 12))) / (1 - Math.pow(2, -n / 12))
  const count = done.filter(Boolean).length
  return (
    <div
      role="img"
      aria-label={`${label}: ${num(count)}/${num(total)}`}
      className="relative h-5 w-full overflow-hidden rounded-sm border border-line bg-bg"
      dir="ltr"
    >
      {Array.from({ length: n }, (_, i) => (
        <span
          key={i}
          className={cx('absolute inset-y-0 border-e border-line', done[i] && 'bg-accent/20')}
          style={{ left: `${x(i)}%`, width: `${x(i + 1) - x(i)}%` }}
        >
          <span
            className={cx(
              'absolute top-1/2 left-1/2 size-1.5 -translate-1/2 rounded-full',
              done[i] ? 'bg-accent' : 'bg-line',
            )}
          />
        </span>
      ))}
    </div>
  )
}

export function Progress({ value, label }: { value: number; label: string }) {
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuenow={Math.round(value * 100)}
      aria-valuemin={0}
      aria-valuemax={100}
      className="h-1.5 w-full overflow-hidden rounded-full bg-line"
    >
      <div
        className="h-full bg-accent transition-[width]"
        style={{ width: `${clamp(value, 0, 1) * 100}%` }}
      />
    </div>
  )
}
