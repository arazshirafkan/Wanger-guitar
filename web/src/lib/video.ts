import { feedAudio, mediabunny, toSample } from './media'

export type VideoStyle = 'waveform' | 'spectrum' | 'artwork' | 'footage'
export interface VideoOptions {
  width: number
  height: number
  fps: number
  style: VideoStyle
  title: string
  subtitle: string
  background: string
  accent: string
  artwork?: Blob
  footage?: Blob
  /** Seconds into the footage that match the start of the audio. */
  footageOffset?: number
  videoBitrate?: number
  onProgress?: (p: number) => void
  signal?: AbortSignal
}

export interface VideoResult {
  blob: Blob
  ext: 'mp4' | 'webm'
  codec: string
}

type Ctx = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D

const cover = (c: Ctx, img: CanvasImageSource, iw: number, ih: number, w: number, h: number) => {
  const s = Math.max(w / iw, h / ih)
  c.drawImage(img, (w - iw * s) / 2, (h - ih * s) / 2, iw * s, ih * s)
}

export interface FrameState {
  t: number
  duration: number
  peaks: Float32Array
  levels: Float32Array
}

export function drawFrame(
  c: Ctx,
  o: VideoOptions,
  s: FrameState,
  image: { src: CanvasImageSource; w: number; h: number } | null,
): void {
  const { width: w, height: h } = o
  const u = Math.min(w, h) / 100
  c.fillStyle = o.background
  c.fillRect(0, 0, w, h)
  if (image) {
    cover(c, image.src, image.w, image.h, w, h)
    if (o.style !== 'artwork' && o.style !== 'footage') {
      c.fillStyle = 'rgba(12,14,15,0.55)'
      c.fillRect(0, 0, w, h)
    }
  }
  const mid = h * 0.52
  if (o.style === 'waveform') {
    const bars = s.peaks.length
    const x0 = w * 0.08
    const bw = (w * 0.84) / bars
    const p = s.t / s.duration
    for (let i = 0; i < bars; i++) {
      const a = Math.max(0.6 * u, s.peaks[i]! * h * 0.22)
      c.fillStyle = i / bars <= p ? o.accent : 'rgba(255,255,255,0.28)'
      c.fillRect(x0 + i * bw, mid - a, bw * 0.62, a * 2)
    }
  } else if (o.style === 'spectrum') {
    const n = s.levels.length
    const bw = (w * 0.84) / n
    c.fillStyle = o.accent
    s.levels.forEach((v, i) => {
      const a = Math.max(0.5 * u, v * h * 0.42)
      c.fillRect(w * 0.08 + i * bw, h * 0.74 - a, bw * 0.7, a)
    })
  }
  if (o.title || o.subtitle) {
    c.textAlign = 'center'
    c.shadowColor = 'rgba(0,0,0,0.6)'
    c.shadowBlur = image ? 2 * u : 0
    c.fillStyle = '#f4f5f3'
    c.font = `650 ${5.4 * u}px "Archivo Variable", "Vazirmatn Variable", sans-serif`
    c.fillText(o.title, w / 2, h * 0.86, w * 0.88)
    c.font = `400 ${3 * u}px "Archivo Variable", "Vazirmatn Variable", sans-serif`
    c.fillStyle = 'rgba(244,245,243,0.75)'
    c.fillText(o.subtitle, w / 2, h * 0.86 + 4.6 * u, w * 0.88)
    c.shadowBlur = 0
  }
}

/** Bar heights for the static waveform, normalised to the loudest bar. */
export function barPeaks(ch: Float32Array[], bars: number): Float32Array {
  const n = ch[0]!.length
  const out = new Float32Array(bars)
  for (let b = 0; b < bars; b++) {
    let e = 0
    const a = Math.floor((b * n) / bars)
    const z = Math.floor(((b + 1) * n) / bars)
    for (const c of ch) for (let i = a; i < z; i += 8) e += c[i]! * c[i]!
    out[b] = Math.sqrt(e / Math.max(1, z - a))
  }
  const top = Math.max(...out, 1e-6)
  return out.map((v) => v / top)
}

/** MP4/H.264 where the browser can encode it (what the platforms want), WebM/VP9 otherwise. */
export async function renderVideo(ch: Float32Array[], sr: number, o: VideoOptions): Promise<VideoResult> {
  const mb = await mediabunny()
  if (typeof VideoEncoder === 'undefined') throw new Error('video-unsupported')
  const size = { width: o.width, height: o.height }
  const avc = await mb.canEncodeVideo('avc', size)
  const codec = avc ? 'avc' : await mb.getFirstEncodableVideoCodec(['vp9', 'av1', 'vp8'], size)
  if (!codec) throw new Error('video-unsupported')
  const { getFFT, hann } = await import('@/dsp/fft')
  const { resample } = await import('@/dsp/resample')
  const pcm = ch.map((c) => resample(c, sr, 48000))
  const n = pcm[0]!.length
  const duration = n / 48000
  const canvas = new OffscreenCanvas(o.width, o.height)
  const c = canvas.getContext('2d')!
  await document.fonts?.ready
  let still: ImageBitmap | null = null
  if (o.artwork) still = await createImageBitmap(o.artwork)
  let frames:
    AsyncGenerator<{ canvas: HTMLCanvasElement | OffscreenCanvas } | null, void, unknown> | undefined
  let footW = 0
  let footH = 0
  if (o.style === 'footage' && o.footage) {
    const input = new mb.Input({ source: new mb.BlobSource(o.footage), formats: mb.ALL_FORMATS })
    const vt = await input.getPrimaryVideoTrack()
    if (!vt || !(await vt.canDecode())) throw new Error('footage-unreadable')
    const sink = new mb.CanvasSink(vt, { poolSize: 2 })
    const end = await vt.computeDuration()
    const off = o.footageOffset ?? 0
    footW = await vt.getDisplayWidth()
    footH = await vt.getDisplayHeight()
    frames = sink.canvasesAtTimestamps(
      (function* () {
        for (let i = 0; i < Math.ceil(duration * o.fps); i++)
          yield Math.max(0, Math.min(end - 0.001, i / o.fps + off))
      })(),
    )
  }
  const target = new mb.BufferTarget()
  const out = new mb.Output({
    format: avc ? new mb.Mp4OutputFormat({ fastStart: 'in-memory' }) : new mb.WebMOutputFormat(),
    target,
  })
  const bitrate = o.videoBitrate ?? Math.round(o.width * o.height * o.fps * 0.09)
  const vs = new mb.CanvasSource(canvas, { codec, bitrate })
  const as = new mb.AudioSampleSource(
    avc ? { codec: 'aac', bitrate: 256000 } : { codec: 'opus', bitrate: 192000 },
  )
  out.addVideoTrack(vs, { frameRate: o.fps })
  out.addAudioTrack(as)
  await out.start()
  const peaks = barPeaks(pcm, 90)
  const levels = new Float32Array(48)
  const fft = getFFT(2048)
  const win = hann(2048)
  const re = new Float64Array(2048)
  const im = new Float64Array(2048)
  try {
    const total = Math.ceil(duration * o.fps)
    let at = 0
    for (let f = 0; f < total; f++) {
      o.signal?.throwIfAborted()
      const t = f / o.fps
      // interleave audio with video so neither queue grows without bound
      if (at < n && at / 48000 <= t + 1) {
        const end = Math.min(n, at + 48000)
        const s = toSample(mb, pcm, 48000, at, end - at)
        await as.add(s)
        s.close()
        at = end
      }
      if (o.style === 'spectrum') {
        const p0 = Math.round(t * 48000) - 1024
        for (let i = 0; i < 2048; i++) re[i] = (pcm[0]![p0 + i] ?? 0) * win[i]!
        im.fill(0)
        fft.forward(re, im)
        for (let k = 0; k < levels.length; k++) {
          const lo = Math.floor(2 * Math.pow(400, k / levels.length))
          const hi = Math.max(lo + 1, Math.floor(2 * Math.pow(400, (k + 1) / levels.length)))
          let m = 0
          for (let b = lo; b < hi && b < 1024; b++) m = Math.max(m, Math.hypot(re[b]!, im[b]!))
          const v = Math.max(0, Math.min(1, 1 + (20 * Math.log10(m / 512 + 1e-6)) / 65))
          levels[k] = Math.max(v, levels[k]! * 0.86)
        }
      }
      let image: Parameters<typeof drawFrame>[3] = still
        ? { src: still, w: still.width, h: still.height }
        : null
      if (frames) {
        const r = await frames.next()
        if (!r.done && r.value) image = { src: r.value.canvas, w: footW, h: footH }
      }
      drawFrame(c, o, { t, duration, peaks, levels }, image)
      await vs.add(t, 1 / o.fps)
      if (f % 10 === 0) o.onProgress?.(f / total)
    }
    await feedAudio(mb, as, pcm, 48000, { from: at, signal: o.signal })
    await out.finalize()
  } catch (e) {
    await out.cancel()
    throw e
  } finally {
    still?.close()
  }
  return {
    blob: new Blob([target.buffer!], { type: avc ? 'video/mp4' : 'video/webm' }),
    ext: avc ? 'mp4' : 'webm',
    codec,
  }
}
