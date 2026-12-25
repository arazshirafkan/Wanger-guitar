import type { InstrumentId } from '@/dsp/synth'

export const PROJECT_FORMAT_VERSION = 2

export interface EffectInstance {
  id: string
  type: string
  bypass: boolean
  params: Record<string, number>
}

export interface MidiNote {
  /** Seconds from region start. */
  time: number
  duration: number
  midi: number
  /** 0..1 */
  velocity: number
}

/** How a region's audio was derived from its untouched source. */
export interface RegionProcessing {
  sourceAssetId: string
  sourceOffset: number
  sourceDuration: number
  steps: string[]
}

export interface Region {
  id: string
  name: string
  start: number
  duration: number
  /** Audio regions reference immutable PCM; MIDI regions carry notes. */
  assetId?: string
  offset: number
  gainDb: number
  fadeIn: number
  fadeOut: number
  reverse: boolean
  muted: boolean
  notes?: MidiNote[]
  processing?: RegionProcessing
}

export interface AutomationPoint {
  time: number
  value: number
}
export interface AutomationLane {
  /** "volume", "pan" or "fx:<effectId>:<param>". */
  target: string
  enabled: boolean
  points: AutomationPoint[]
}

export type TrackKind = 'audio' | 'instrument' | 'bus'
export type TrackRole = 'guitar' | 'vocal' | 'reference' | 'bass' | 'drums' | 'keys' | 'other'

export interface Track {
  id: string
  name: string
  kind: TrackKind
  role: TrackRole
  color: number
  volumeDb: number
  pan: number
  mute: boolean
  solo: boolean
  armed: boolean
  instrument?: InstrumentId
  /** "master" or a bus track id. */
  output: string
  sends: { bus: string; gainDb: number }[]
  effects: EffectInstance[]
  automation: AutomationLane[]
  regions: Region[]
  /** Alternative takes kept with the track but not played. */
  takes: Region[]
  groupId?: string
}

export interface Marker {
  id: string
  time: number
  name: string
  /** Set when the marker opens a section. */
  end?: number
}

export interface ExportConfig {
  profile: string
  format: string
  normalize: boolean
  targetLufs: number
}

export interface Project {
  formatVersion: number
  id: string
  name: string
  template: string
  createdAt: number
  updatedAt: number
  sampleRate: number
  bpm: number
  timeSignature: [number, number]
  key: { root: number; scaleId: string } | null
  tracks: Track[]
  masterDb: number
  masterEffects: EffectInstance[]
  markers: Marker[]
  loop: { enabled: boolean; start: number; end: number }
  metronome: boolean
  exportConfig: ExportConfig
  notes: string
}

/** PCM as the engine needs it: planar floats at the engine sample rate. */
export interface PcmAsset {
  channels: Float32Array[]
}
