import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { Instrument, Level } from '@/content/exercises'
import type { InputMode } from '@/engine/studio.worklet'

export type Lang = 'en' | 'fa'
export interface AiSettings {
  provider: 'local' | 'compatible' | 'server'
  baseUrl: string
  model: string
  /** Held in this browser only. */
  apiKey: string
  consent: boolean
  dailyLimit: number
}
export interface Settings {
  lang: Lang
  theme: 'dark' | 'light'
  name: string
  level: Level
  instrument: Instrument
  minutes: number
  tuningId: string
  customTuning: number[]
  a4: number
  inputId: string
  outputId: string
  inputMode: InputMode
  /** Measured round trip in ms; null until calibrated. */
  latencyMs: number | null
  sampleRate: number
  onboarded: boolean
  lessons: Record<string, number>
  quizBest: Record<string, number>
  ai: AiSettings
  aiUsage: { day: string; count: number }
}

export const DEFAULTS: Settings = {
  lang: typeof navigator !== 'undefined' && navigator.language?.startsWith('fa') ? 'fa' : 'en',
  theme: 'dark',
  name: '',
  level: 1,
  instrument: 'electric',
  minutes: 20,
  tuningId: 'standard',
  customTuning: [40, 45, 50, 55, 59, 64],
  a4: 440,
  inputId: '',
  outputId: '',
  inputMode: 'left',
  latencyMs: null,
  sampleRate: 48000,
  onboarded: false,
  lessons: {},
  quizBest: {},
  ai: {
    provider: 'local',
    baseUrl: 'http://localhost:11434/v1',
    model: '',
    apiKey: '',
    consent: false,
    dailyLimit: 50,
  },
  aiUsage: { day: '', count: 0 },
}

export const useSettings = create<Settings & { set: (p: Partial<Settings>) => void; reset: () => void }>()(
  persist((set) => ({ ...DEFAULTS, set: (p) => set(p), reset: () => set(DEFAULTS) }), {
    name: 'wanger-settings',
    version: 1,
    merge: (saved, cur) => ({
      ...cur,
      ...(saved as object),
      ai: { ...cur.ai, ...((saved as Partial<Settings> | undefined)?.ai ?? {}) },
    }),
  }),
)
