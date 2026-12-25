import { crossCorrelationPeak } from '@/dsp/align'
import { host } from '@/engine/host'

/** Short sweep: its autocorrelation has one sharp peak, so it is found even in a noisy room. */
export function chirp(sr: number): Float32Array {
  const n = Math.round(sr * 0.06)
  const x = new Float32Array(n)
  const T = n / sr
  for (let i = 0; i < n; i++) {
    const t = i / sr
    x[i] =
      0.6 * Math.sin(2 * Math.PI * (800 * t + ((4000 - 800) * t * t) / (2 * T))) * Math.sin((Math.PI * i) / n)
  }
  return x
}

/** Position of the chirp in a recording in seconds, or null when it is not clearly there. */
export function findChirp(rec: Float32Array, ref: Float32Array, sr: number): number | null {
  const { lag, sharpness } = crossCorrelationPeak(rec, ref)
  return sharpness > 8 ? lag / sr : null
}

/**
 * Plays five chirps through the current output and records them through the current input using the same worklet
 * path as a take, then returns the median round trip in ms. Null when fewer than three are heard clearly.
 */
export async function measureLatency(): Promise<number | null> {
  const sr = host.sampleRate
  const ref = chirp(sr)
  const { makeProject, makeRegion, makeTrack } = await import('@/engine/factory')
  const { saveAsset, deleteAsset, loadPcm } = await import('./db')
  const names = Object.fromEntries(
    [
      'reference',
      'guitar',
      'guitarL',
      'guitarR',
      'lead',
      'vocal',
      'bass',
      'drums',
      'keys',
      'backing',
      'reverbBus',
    ].map((k) => [k, k]),
  ) as Parameters<typeof makeProject>[2]
  const a = await saveAsset([ref], { name: 'chirp', sampleRate: sr, kind: 'derived' })
  const at = [0.3, 0.9, 1.5, 2.1, 2.7]
  const p = {
    ...makeProject('latency', 'custom', names, sr),
    masterEffects: [],
    metronome: false,
    tracks: [
      makeTrack('chirp', 'audio', 'other', 0, {
        regions: at.map((start) => makeRegion({ start, duration: ref.length / sr, assetId: a.id })),
      }),
    ],
  }
  host.setProject(p)
  await host.loadAssets(p)
  host.startRecording({ name: 'latency', from: 0, mode: 'left' })
  host.play(0)
  await new Promise((r) => setTimeout(r, 3600))
  const r = await host.stopRecording()
  host.stop()
  await deleteAsset(a.id)
  if (!r) return null
  const rec = (await loadPcm(r.asset.id))[0]!
  await deleteAsset(r.asset.id)
  const found = at.flatMap((s) => {
    const from = Math.round((s - r.at) * sr)
    const seg = rec.subarray(Math.max(0, from), from + Math.round(0.55 * sr))
    const t = findChirp(seg, ref, sr)
    return t === null ? [] : [t * 1000]
  })
  if (found.length < 3) return null
  return found.sort((x, y) => x - y)[Math.floor(found.length / 2)]!
}
