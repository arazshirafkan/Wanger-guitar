import { instrumentNote } from '@/dsp/synth'
import { MixEngine } from '@/engine/mixer'
import { makeEffect, makeRegion, makeTrack } from '@/engine/factory'
import type { Project } from '@/engine/types'
import type { Preset } from '@/lib/db'
import { auditionContext } from './audio'

let node: AudioBufferSourceNode | null = null
export const stopPreview = (): void => {
  try {
    node?.stop()
  } catch {
    // finished
  }
  node = null
}

const RIFF = [40, 47, 52, 55, 59, 64, 62, 59]
/** Runs a short synthesised riff through the real engine, so a preset can be judged before it is used. */
export function previewPreset(p: Pick<Preset, 'effects'>, onEnd: () => void): void {
  stopPreview()
  const c = auditionContext()
  const sr = c.sampleRate
  const len = Math.round(sr * 4)
  const dry = new Float32Array(len)
  RIFF.forEach((m, i) => {
    const s = instrumentNote('guitar', m, sr)
    const at = Math.round(i * 0.25 * sr)
    for (let k = 0; k < s.length && at + k < len; k++) dry[at + k]! += s[k]! * 0.5
  })
  const track = makeTrack('preview', 'audio', 'guitar', 0, {
    effects: p.effects.map((e) => makeEffect(e.type, e.params)),
    regions: [makeRegion({ start: 0, duration: 4, assetId: 'x' })],
  })
  const project: Project = {
    formatVersion: 2,
    id: 'preview',
    name: '',
    template: 'custom',
    createdAt: 0,
    updatedAt: 0,
    sampleRate: sr,
    bpm: 120,
    timeSignature: [4, 4],
    key: null,
    tracks: [track],
    masterDb: 0,
    masterEffects: [makeEffect('limiter')],
    markers: [],
    loop: { enabled: false, start: 0, end: 1 },
    metronome: false,
    exportConfig: { profile: 'audio', format: 'wav24', normalize: false, targetLufs: -14 },
    notes: '',
  }
  const e = new MixEngine(sr)
  e.setProject(project)
  e.setAsset('x', { channels: [dry] })
  e.playing = true
  const out = c.createBuffer(2, len, sr)
  const L = out.getChannelData(0)
  const R = out.getChannelData(1)
  for (let i = 0; i + 128 <= len; i += 128) e.process(L.subarray(i, i + 128), R.subarray(i, i + 128), 128)
  node = c.createBufferSource()
  node.buffer = out
  node.connect(c.destination)
  node.onended = onEnd
  node.start()
}
