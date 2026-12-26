import { useEffect, useState } from 'react'
import { effectDef } from '@/engine/effects'
import type { ParamSpec } from '@/engine/effects'
import { findRegion } from '@/engine/edits'
import type { Project, Region, Track } from '@/engine/types'
import type { MsgKey, T } from '@/i18n'
import { useStudio } from '@/store/studio'
import { isAbort } from '@/workers/client'
import { logError } from '@/lib/errors'
import { toast } from '@/ui/kit'

export const HEAD = 212
export const HEAD_SM = 104
export const LANE = 76
export const AUTO_LANE = 56

export const barBeat = (t: number, p: Pick<Project, 'bpm' | 'timeSignature'>): string => {
  const beat = (60 / p.bpm) * (4 / p.timeSignature[1])
  const n = Math.max(0, t) / beat + 1e-6
  const bar = Math.floor(n / p.timeSignature[0])
  const b = Math.floor(n % p.timeSignature[0])
  return `${bar + 1}.${b + 1}`
}
export const preciseTime = (s: number): string => {
  const v = Math.max(0, s)
  return `${Math.floor(v / 60)}:${(v % 60).toFixed(2).padStart(5, '0')}`
}

export function formatParam(s: ParamSpec, v: number): string {
  if (s.options) return s.options[Math.round(v)] ?? ''
  if (s.unit === 'Hz') return v >= 1000 ? `${(v / 1000).toFixed(1)}k` : v.toFixed(v < 10 ? 1 : 0)
  const d = Math.abs(v) < 10 && s.max - s.min < 40 ? 1 : 0
  return `${v.toFixed(d)}${s.unit && s.unit !== 'cents' ? (s.unit === ':1' ? ':1' : ` ${s.unit}`) : ''}`
}

/** Automation targets of a track with their display range. */
export interface Target {
  id: string
  label: string
  min: number
  max: number
  def: number
}
export function automationTargets(t: Track, tr: T): Target[] {
  return [
    { id: 'volume', label: tr('mixer.volume'), min: -60, max: 12, def: t.volumeDb },
    { id: 'pan', label: tr('mixer.pan'), min: -1, max: 1, def: t.pan },
    ...t.effects.flatMap((e) =>
      (effectDef(e.type)?.params ?? [])
        .filter((p) => !p.options)
        .map((p) => ({
          id: `fx:${e.id}:${p.id}`,
          label: `${tr(`fx.${e.type}` as MsgKey)}: ${tr(`param.${p.id}` as MsgKey)}`,
          min: p.min,
          max: p.max,
          def: e.params[p.id] ?? p.def,
        })),
    ),
  ]
}

export function useSelectedRegion(): { region: Region; track: Track } | null {
  const p = useStudio((s) => s.project)
  const sel = useStudio((s) => s.selected)
  if (!p || sel.size !== 1) return null
  return findRegion(p, [...sel][0]!)
}
export function useSelectedTrack(): Track | null {
  return useStudio((s) => s.project?.tracks.find((t) => t.id === s.trackId) ?? null)
}

/** Report a failed job; a cancelled one is not a failure. */
export const jobFailed =
  (t: T) =>
  (e: unknown): void => {
    if (isAbort(e)) return
    logError(e)
    toast(t('job.failed'), 'error')
  }

export function useMedia(q: string): boolean {
  const [m, set] = useState(() => typeof matchMedia === 'function' && matchMedia(q).matches)
  useEffect(() => {
    const l = matchMedia(q)
    const on = () => set(l.matches)
    on()
    l.addEventListener('change', on)
    return () => l.removeEventListener('change', on)
  }, [q])
  return m
}
