import { create } from 'zustand'

export const useAssistantPanel = create<{
  open: boolean
  seed: string
  toggle: () => void
  ask: (q: string) => void
  clearSeed: () => void
}>((set) => ({
  open: false,
  seed: '',
  toggle: () => set((s) => ({ open: !s.open })),
  ask: (seed) => set({ open: true, seed }),
  clearSeed: () => set({ seed: '' }),
}))
