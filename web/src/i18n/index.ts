import { useCallback } from 'react'
import type { Lang } from '@/lib/settings'
import { useSettings } from '@/lib/settings'
import { messages } from './messages'

export type MsgKey = keyof typeof messages
/** Column of each language in `messages`. A new language adds a column here and one string per entry. */
const COLUMN: Record<Lang, 0 | 1> = { en: 0, fa: 1 }
export const LANGS: { id: Lang; name: string; dir: 'ltr' | 'rtl' }[] = [
  { id: 'en', name: 'English', dir: 'ltr' },
  { id: 'fa', name: 'فارسی', dir: 'rtl' },
]

export type Vars = Record<string, string | number>
export type T = (key: MsgKey, vars?: Vars) => string

export function translate(lang: Lang, key: MsgKey, vars?: Vars): string {
  const s: string = messages[key][COLUMN[lang]]
  if (!vars) return s
  // {n|track|tracks} picks a word by count; {n} inserts the value
  return s
    .replace(/\{(\w+)\|([^|}]*)\|([^}]*)\}/g, (_, k: string, one: string, many: string) =>
      vars[k] === 1 ? one : many,
    )
    .replace(/\{(\w+)\}/g, (m, k: string) =>
      k in vars ? (typeof vars[k] === 'number' ? formatNumber(lang, vars[k]) : String(vars[k])) : m,
    )
}
export const formatNumber = (lang: Lang, n: number, digits = 1): string =>
  new Intl.NumberFormat(lang === 'fa' ? 'fa-IR' : 'en', { maximumFractionDigits: digits }).format(n)

export function useT(): T {
  const lang = useSettings((s) => s.lang)
  return useCallback((k, v) => translate(lang, k, v), [lang])
}

export function useFormat() {
  const lang = useSettings((s) => s.lang)
  const loc = lang === 'fa' ? 'fa-IR' : 'en'
  return {
    lang,
    num: (n: number, digits = 1) => formatNumber(lang, n, digits),
    date: (t: number) => new Intl.DateTimeFormat(loc, { dateStyle: 'medium', timeStyle: 'short' }).format(t),
    day: (t: number) => new Intl.DateTimeFormat(loc, { weekday: 'short', day: 'numeric' }).format(t),
    bytes: (b: number) => {
      const u = ['B', 'KB', 'MB', 'GB']
      const i = b > 0 ? Math.min(3, Math.floor(Math.log(b) / Math.log(1024))) : 0
      // isolated, or the unit jumps to the other side of the number in Persian text
      return `\u2066${formatNumber(lang, b / 1024 ** i, i > 1 ? 1 : 0)} ${u[i]}\u2069`
    },
  }
}

/** Tempo that keeps its order inside right-to-left text. */
export const bpmText = (n: number): string => `\u2066${n} BPM\u2069`
/** m:ss for lists and players. */
export const clock = (s: number): string =>
  `${Math.floor(Math.max(0, s) / 60)}:${String(Math.floor(Math.max(0, s) % 60)).padStart(2, '0')}`

/** Put language, direction and theme on the page. */
export function applyLook(lang: Lang, theme: 'dark' | 'light'): void {
  const h = document.documentElement
  h.lang = lang
  h.dir = LANGS.find((l) => l.id === lang)!.dir
  h.dataset.theme = theme
}
