import type { AssetMeta } from './db'
import { saveAsset } from './db'
import { encodeWav } from './wav'

export type AudioFormat = 'wav16' | 'wav24' | 'wav32' | 'flac' | 'mp3' | 'm4a' | 'opus'
export const AUDIO_FORMATS: { id: AudioFormat; ext: string; mime: string; lossless: boolean }[] = [
  { id: 'wav24', ext: 'wav', mime: 'audio/wav', lossless: true },
  { id: 'wav16', ext: 'wav', mime: 'audio/wav', lossless: true },
  { id: 'wav32', ext: 'wav', mime: 'audio/wav', lossless: true },
  { id: 'flac', ext: 'flac', mime: 'audio/flac', lossless: true },
  { id: 'mp3', ext: 'mp3', mime: 'audio/mpeg', lossless: false },
  { id: 'm4a', ext: 'm4a', mime: 'audio/mp4', lossless: false },
  { id: 'opus', ext: 'ogg', mime: 'audio/ogg', lossless: false },
]

export const MAX_IMPORT_BYTES = 1024 * 1024 * 1024
export const AUDIO_ACCEPT = 'audio/*,video/mp4,.wav,.mp3,.flac,.m4a,.ogg,.aac,.opus'
export class ImportError extends Error {
  constructor(readonly code: 'tooLarge' | 'unreadable' | 'empty') {
    super(code)
  }
}

/** Set by the app: converts a file this browser cannot read, or returns null when that is not possible or not wanted. */
let convert: ((f: File) => Promise<ArrayBuffer | null>) | null = null
export const setImportFallback = (f: typeof convert): void => {
  convert = f
}
const decodeAt = (b: ArrayBuffer, rate: number) => new OfflineAudioContext(2, 1, rate).decodeAudioData(b)

/** Decode with the browser's own codecs at the project rate and store as PCM. The file itself is not altered. */
export async function importAudio(file: File, sampleRate: number): Promise<AssetMeta> {
  if (file.size > MAX_IMPORT_BYTES) throw new ImportError('tooLarge')
  let buf: AudioBuffer
  try {
    buf = await decodeAt(await file.arrayBuffer(), sampleRate)
  } catch {
    const wav = await convert?.(file).catch(() => null)
    if (!wav) throw new ImportError('unreadable')
    buf = await decodeAt(wav, sampleRate)
  }
  if (!buf.length) throw new ImportError('empty')
  const ch = Array.from({ length: Math.min(2, buf.numberOfChannels) }, (_, i) => buf.getChannelData(i))
  return saveAsset(ch, {
    name: file.name.replace(/\.[^.]+$/, ''),
    sampleRate: buf.sampleRate,
    kind: 'import',
  })
}

type Mb = typeof import('mediabunny')
let ready: Promise<Mb> | null = null
/** Encoders are WASM (LAME, libFLAC, FDK/FFmpeg AAC) and only downloaded when an export needs them. */
export function mediabunny(): Promise<Mb> {
  ready ??= (async () => {
    const mb = await import('mediabunny')
    const [mp3, flac, aac] = await Promise.all([
      import('@mediabunny/mp3-encoder'),
      import('@mediabunny/flac-encoder'),
      import('@mediabunny/aac-encoder'),
    ])
    if (!(await mb.canEncodeAudio('mp3'))) mp3.registerMp3Encoder()
    if (!(await mb.canEncodeAudio('flac'))) flac.registerFlacEncoder()
    if (!(await mb.canEncodeAudio('aac'))) aac.registerAacEncoder()
    return mb
  })()
  return ready
}

/** Wrap frames [at, at+len) of planar PCM for an encoder. */
export function toSample(
  mb: Mb,
  ch: Float32Array[],
  sr: number,
  at: number,
  len: number,
): InstanceType<Mb['AudioSample']> {
  const data = new Float32Array(len * ch.length)
  ch.forEach((c, i) => data.set(c.subarray(at, at + len), i * len))
  return new mb.AudioSample({
    data,
    format: 'f32-planar',
    numberOfChannels: ch.length,
    sampleRate: sr,
    timestamp: at / sr,
  })
}

/** Feed planar PCM to an encoder track in one-second pieces, starting at frame `from`. */
export async function feedAudio(
  mb: Mb,
  src: InstanceType<Mb['AudioSampleSource']>,
  ch: Float32Array[],
  sr: number,
  o: { from?: number; onProgress?: (p: number) => void; signal?: AbortSignal } = {},
): Promise<void> {
  const n = ch[0]!.length
  for (let at = o.from ?? 0; at < n; at += sr) {
    o.signal?.throwIfAborted()
    const s = toSample(mb, ch, sr, at, Math.min(sr, n - at))
    await src.add(s)
    s.close()
    o.onProgress?.(Math.min(1, (at + sr) / n))
  }
}

export async function encodeAudio(
  ch: Float32Array[],
  sr: number,
  format: AudioFormat,
  o: { bitrate?: number; onProgress?: (p: number) => void; signal?: AbortSignal } = {},
): Promise<Blob> {
  const f = AUDIO_FORMATS.find((x) => x.id === format)!
  if (format.startsWith('wav'))
    return new Blob([encodeWav(ch, sr, Number(format.slice(3)) as 16 | 24 | 32)], { type: f.mime })
  const mb = await mediabunny()
  const { resample } = await import('@/dsp/resample')
  // MP3, AAC and Opus top out at 48 kHz
  const rate = format === 'flac' ? sr : format === 'opus' ? 48000 : Math.min(48000, sr === 88200 ? 44100 : sr)
  const pcm = ch.map((c) => resample(c, sr, rate))
  const target = new mb.BufferTarget()
  const container = {
    flac: () => new mb.FlacOutputFormat(),
    mp3: () => new mb.Mp3OutputFormat(),
    m4a: () => new mb.Mp4OutputFormat(),
    opus: () => new mb.OggOutputFormat(),
  }[format as 'flac' | 'mp3' | 'm4a' | 'opus']()
  const codec = { flac: 'flac', mp3: 'mp3', m4a: 'aac', opus: 'opus' }[
    format as 'flac' | 'mp3' | 'm4a' | 'opus'
  ] as 'flac' | 'mp3' | 'aac' | 'opus'
  const out = new mb.Output({ format: container, target })
  const src = new mb.AudioSampleSource(codec === 'flac' ? { codec } : { codec, bitrate: o.bitrate ?? 256000 })
  out.addAudioTrack(src)
  await out.start()
  try {
    await feedAudio(mb, src, pcm, rate, o)
    await out.finalize()
  } catch (e) {
    await out.cancel()
    throw e
  }
  return new Blob([target.buffer!], { type: f.mime })
}

export function download(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name.replace(/[\\/:*?"<>|]/g, '_')
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}
