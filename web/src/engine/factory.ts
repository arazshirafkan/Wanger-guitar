import type { InstrumentId } from '@/dsp/synth'
import { defaultParams } from './effects'
import type { EffectInstance, Project, Region, Track, TrackKind, TrackRole } from './types'
import { PROJECT_FORMAT_VERSION } from './types'

export const uid = (): string => crypto.randomUUID().slice(0, 13)
export const TRACK_COLORS = 8

export const makeEffect = (type: string, params: Record<string, number> = {}): EffectInstance => ({
  id: uid(),
  type,
  bypass: false,
  params: { ...defaultParams(type), ...params },
})

export const makeRegion = (r: Partial<Region> & Pick<Region, 'start' | 'duration'>): Region => ({
  id: uid(),
  name: '',
  offset: 0,
  gainDb: 0,
  fadeIn: 0,
  fadeOut: 0,
  reverse: false,
  muted: false,
  ...r,
})

export const makeTrack = (
  name: string,
  kind: TrackKind = 'audio',
  role: TrackRole = 'other',
  color = 0,
  extra: Partial<Track> = {},
): Track => ({
  id: uid(),
  name,
  kind,
  role,
  color: color % TRACK_COLORS,
  volumeDb: 0,
  pan: 0,
  mute: false,
  solo: false,
  armed: false,
  output: 'master',
  sends: [],
  effects: [],
  automation: [],
  regions: [],
  takes: [],
  ...extra,
})

export const TEMPLATES = [
  'cover',
  'solo',
  'acoustic',
  'guitarVocal',
  'instrumental',
  'multitrack',
  'practice',
  'custom',
] as const
export type TemplateId = (typeof TEMPLATES)[number]

type Names = Record<
  | 'reference'
  | 'guitar'
  | 'guitarL'
  | 'guitarR'
  | 'lead'
  | 'vocal'
  | 'bass'
  | 'drums'
  | 'keys'
  | 'backing'
  | 'reverbBus',
  string
>

export function makeProject(name: string, template: TemplateId, names: Names, sampleRate = 48000): Project {
  const now = Date.now()
  let c = 0
  const audio = (n: string, role: TrackRole, x: Partial<Track> = {}) => makeTrack(n, 'audio', role, c++, x)
  const inst = (n: string, role: TrackRole, instrument: InstrumentId) =>
    makeTrack(n, 'instrument', role, c++, { instrument })
  const verb = () =>
    makeTrack(names.reverbBus, 'bus', 'other', c++, {
      effects: [makeEffect('reverb', { mix: 100, decay: 1.8 })],
    })
  const tracks = ((): Track[] => {
    switch (template) {
      case 'cover':
        return [
          audio(names.reference, 'reference', { volumeDb: -6 }),
          audio(names.guitar, 'guitar'),
          audio(names.vocal, 'vocal'),
          verb(),
        ]
      case 'solo':
        return [audio(names.backing, 'reference', { volumeDb: -4 }), audio(names.lead, 'guitar')]
      case 'acoustic':
        return [
          audio(names.guitar, 'guitar', {
            effects: [
              makeEffect('eq', { hp: 75, lowmidGain: -2.5, highGain: 2 }),
              makeEffect('compressor', { threshold: -22, ratio: 2.5 }),
            ],
          }),
        ]
      case 'guitarVocal':
        return [audio(names.guitar, 'guitar', { pan: -0.1 }), audio(names.vocal, 'vocal'), verb()]
      case 'instrumental':
        return [
          inst(names.drums, 'drums', 'drums'),
          inst(names.bass, 'bass', 'bass'),
          inst(names.keys, 'keys', 'keys'),
          audio(names.guitar, 'guitar'),
        ]
      case 'multitrack':
        return [
          audio(names.guitarL, 'guitar', { pan: -0.7 }),
          audio(names.guitarR, 'guitar', { pan: 0.7 }),
          audio(names.lead, 'guitar'),
          audio(names.bass, 'bass'),
          audio(names.vocal, 'vocal'),
          verb(),
        ]
      case 'practice':
        return [audio(names.guitar, 'guitar')]
      default:
        return []
    }
  })()
  const bus = tracks.find((t) => t.kind === 'bus')
  if (bus)
    for (const t of tracks)
      if (t.role === 'vocal' || (t.role === 'guitar' && template === 'guitarVocal'))
        t.sends.push({ bus: bus.id, gainDb: -14 })
  return {
    formatVersion: PROJECT_FORMAT_VERSION,
    id: uid(),
    name,
    template,
    createdAt: now,
    updatedAt: now,
    sampleRate,
    bpm: 120,
    timeSignature: [4, 4],
    key: null,
    tracks,
    masterDb: 0,
    masterEffects: [makeEffect('limiter')],
    markers: [],
    loop: { enabled: false, start: 0, end: 8 },
    metronome: template === 'practice' || template === 'instrumental',
    exportConfig: { profile: 'wav', format: 'wav24', normalize: false, targetLufs: -14 },
    notes: '',
  }
}
