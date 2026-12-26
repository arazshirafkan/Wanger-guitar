import { resample } from '@/dsp/resample'
import type { AssetMeta } from '@/lib/db'
import { db, loadPcm, RecordingWriter } from '@/lib/db'
import workletUrl from './studio.worklet.ts?worker&url'
import { projectAssetIds } from './mixer'
import type { FromWorklet, InputMode, ToWorklet } from './studio.worklet'
import type { Project } from './types'

export type Meters = Extract<FromWorklet, { type: 'meters' }>
export type InputErrorCode = 'denied' | 'notFound' | 'busy' | 'unsupported' | 'unknown'
export class InputError extends Error {
  constructor(readonly code: InputErrorCode) {
    super(`Audio input: ${code}`)
  }
}

/** The browser did not start playing, usually because there is no speaker or headphone. */
export class OutputError extends Error {
  constructor() {
    super('Audio output did not start')
  }
}
const RESUME_MS = 5000

export interface InputInfo {
  label: string
  deviceId: string
  channels: number
  sampleRate: number
  /** Seconds, when the browser reports it. */
  latency: number | null
}

/** Owns the AudioContext, the worklet and the microphone. One instance serves the whole app. */
class AudioHost {
  ctx: AudioContext | null = null
  private node: AudioWorkletNode | null = null
  private opening: AudioContext | null = null
  private starting: Promise<void> | null = null
  private stream: MediaStream | null = null
  private source: MediaStreamAudioSourceNode | null = null
  analyser: AnalyserNode | null = null
  meters: Meters | null = null
  input: InputInfo | null = null
  private readonly loaded = new Set<string>()
  private project: Project | null = null
  private writer: RecordingWriter | null = null
  private recordedAt = 0
  /** Set when the browser refuses an input whose rate differs from the context's; see `openInput`. */
  private nativeRate = false
  private onRecorded: (() => void) | null = null
  private readonly meterSubs = new Set<(m: Meters) => void>()
  private readonly inputLost = new Set<() => void>()

  get sampleRate(): number {
    return this.ctx?.sampleRate ?? 48000
  }

  onMeters(fn: (m: Meters) => void): () => void {
    this.meterSubs.add(fn)
    return () => this.meterSubs.delete(fn)
  }
  onInputLost(fn: () => void): () => void {
    this.inputLost.add(fn)
    return () => this.inputLost.delete(fn)
  }

  /** Must first be called from a user gesture, as browsers require. */
  async start(sampleRate = 48000, sinkId?: string): Promise<void> {
    if (this.ctx && !this.nativeRate && this.ctx.sampleRate !== sampleRate) await this.dispose()
    this.starting ??= this.boot(sampleRate).catch((e: unknown) => {
      this.starting = null
      throw e
    })
    // Safari only lets sound start inside the tap itself, so this must not wait for the worklet to load
    const running = this.resume()
    running.catch(() => undefined) // reported below, unless loading fails first
    await this.starting
    await running
    if (sinkId !== undefined) await this.setOutput(sinkId)
  }

  private async resume(): Promise<void> {
    const ctx = this.opening ?? this.ctx
    if (!ctx || ctx.state === 'running') return
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      await Promise.race([
        ctx.resume(),
        // without a sound output the browser leaves this pending for ever
        new Promise((_, no) => (timer = setTimeout(() => no(new OutputError()), RESUME_MS))),
      ])
    } finally {
      clearTimeout(timer)
    }
  }

  private async boot(sampleRate: number): Promise<void> {
    if (typeof AudioWorkletNode === 'undefined')
      throw new Error('AudioWorklet is not available in this browser')
    const ctx = new AudioContext({
      ...(this.nativeRate ? {} : { sampleRate }),
      latencyHint: 'interactive',
    })
    this.opening = ctx
    try {
      await ctx.audioWorklet.addModule(workletUrl)
    } finally {
      this.opening = null
    }
    const node = new AudioWorkletNode(ctx, 'wanger-studio', {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [2],
    })
    node.port.onmessage = (e: MessageEvent<FromWorklet>) => this.receive(e.data)
    const an = ctx.createAnalyser()
    an.fftSize = 4096
    an.smoothingTimeConstant = 0.75
    node.connect(an).connect(ctx.destination)
    this.ctx = ctx
    this.node = node
    this.analyser = an
    this.loaded.clear()
    if (this.project) this.post({ type: 'project', project: this.project })
  }

  async dispose(): Promise<void> {
    this.closeInput()
    await this.ctx?.close()
    this.ctx = this.node = this.analyser = null
    this.starting = null
    this.meters = null
    this.loaded.clear()
  }

  private post(m: ToWorklet, transfer: Transferable[] = []): void {
    this.node?.port.postMessage(m, transfer)
  }

  private receive(m: FromWorklet): void {
    if (m.type === 'meters') {
      this.meters = m
      for (const f of this.meterSubs) f(m)
    } else if (m.type === 'chunk') {
      if (this.writer) {
        if (!this.writer.length) this.recordedAt = m.at
        this.writer.append(m.channels)
      }
    } else this.onRecorded?.()
  }

  setProject(p: Project): void {
    this.project = p
    this.post({ type: 'project', project: p })
  }

  /** Make sure the worklet holds PCM for everything on the timeline. Missing audio is returned, not thrown. */
  async loadAssets(p: Project): Promise<string[]> {
    const ids = projectAssetIds(p)
    const missing: string[] = []
    const d = await db()
    for (const id of ids) {
      if (this.loaded.has(id)) continue
      const m = await d.get('assets', id)
      if (!m) {
        missing.push(id)
        continue
      }
      try {
        const channels = (await loadPcm(id)).map((c) => resample(c, m.sampleRate, this.sampleRate))
        this.loaded.add(id)
        this.post(
          { type: 'asset', id, pcm: { channels } },
          channels.map((c) => c.buffer),
        )
      } catch {
        missing.push(id)
      }
    }
    return missing
  }

  releaseAssets(p: Project | null): void {
    const ids = p ? projectAssetIds(p) : new Set<string>()
    for (const id of this.loaded) if (!ids.has(id)) this.loaded.delete(id)
    this.post({ type: 'keep', ids: [...ids] })
  }

  play(from: number): void {
    this.post({ type: 'play', from })
  }
  stop(): void {
    this.post({ type: 'stop' })
  }
  seek(to: number): void {
    this.post({ type: 'seek', to })
  }
  setMonitor(track: string | null): void {
    this.post({ type: 'monitor', track })
  }

  async setOutput(id: string): Promise<boolean> {
    const c = this.ctx as (AudioContext & { setSinkId?: (id: string) => Promise<void> }) | null
    if (!c?.setSinkId) return false
    try {
      await c.setSinkId(id)
      return true
    } catch {
      return false
    }
  }
  static get canChooseOutput(): boolean {
    return typeof AudioContext !== 'undefined' && 'setSinkId' in AudioContext.prototype
  }

  /** Voice-call processing is switched off: it ruins instruments. */
  async openInput(o: { deviceId?: string; mode: InputMode }): Promise<InputInfo> {
    if (!navigator.mediaDevices?.getUserMedia) throw new InputError('unsupported')
    await this.start(this.sampleRate)
    this.closeInput()
    let s: MediaStream
    try {
      s = await navigator.mediaDevices.getUserMedia({
        audio: {
          ...(o.deviceId ? { deviceId: { exact: o.deviceId } } : {}),
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
          channelCount: { ideal: 2 },
          sampleRate: { ideal: this.sampleRate },
        },
      })
    } catch (e) {
      const n = e instanceof DOMException ? e.name : ''
      throw new InputError(
        n === 'NotAllowedError' || n === 'SecurityError'
          ? 'denied'
          : n === 'NotFoundError' || n === 'OverconstrainedError'
            ? 'notFound'
            : n === 'NotReadableError'
              ? 'busy'
              : 'unknown',
      )
    }
    const track = s.getAudioTracks()[0]!
    const st = track.getSettings() as MediaTrackSettings & { latency?: number }
    track.addEventListener('ended', () => {
      this.closeInput()
      for (const f of this.inputLost) f()
    })
    try {
      this.source = this.ctx!.createMediaStreamSource(s)
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'NotSupportedError') || this.nativeRate) {
        for (const t of s.getTracks()) t.stop()
        throw e
      }
      // Firefox does not resample inputs. Run at the device's own rate instead: everything on the timeline is
      // kept in seconds, and project audio is resampled when it is loaded.
      this.nativeRate = true
      await this.dispose()
      await this.start()
      if (this.project) await this.loadAssets(this.project)
      this.source = this.ctx!.createMediaStreamSource(s)
    }
    this.stream = s
    this.source.connect(this.node!)
    this.post({ type: 'input', mode: o.mode })
    this.input = {
      label: track.label,
      deviceId: st.deviceId ?? '',
      channels: st.channelCount ?? 1,
      sampleRate: st.sampleRate ?? this.sampleRate,
      latency: st.latency ?? null,
    }
    return this.input
  }

  closeInput(): void {
    this.source?.disconnect()
    for (const t of this.stream?.getTracks() ?? []) t.stop()
    this.source = null
    this.stream = null
    this.input = null
  }

  /** Output latency as reported by the browser; excludes the input side. */
  get reportedLatency(): { base: number; output: number } {
    return { base: this.ctx?.baseLatency ?? 0, output: this.ctx?.outputLatency ?? 0 }
  }

  get recording(): boolean {
    return this.writer !== null
  }

  startRecording(o: {
    name: string
    from: number
    mode: InputMode
    projectId?: string
    trackId?: string
  }): void {
    this.writer = new RecordingWriter({
      name: o.name,
      sampleRate: this.sampleRate,
      channels: o.mode === 'stereo' ? 2 : 1,
      recordedAt: o.from,
      projectId: o.projectId,
      trackId: o.trackId,
    })
    this.recordedAt = o.from
    this.post({ type: 'record', on: true, from: o.from })
  }

  /** Resolves with the stored take and its timeline position, or null when nothing was captured. */
  async stopRecording(): Promise<{ asset: AssetMeta; at: number } | null> {
    const w = this.writer
    if (!w) return null
    await new Promise<void>((r) => {
      const t = setTimeout(r, 1500)
      this.onRecorded = () => {
        clearTimeout(t)
        r()
      }
      this.post({ type: 'record', on: false })
    })
    this.onRecorded = null
    this.writer = null
    const asset = await w.finish()
    return asset.length ? { asset, at: this.recordedAt } : null
  }
}

export const host = new AudioHost()
export const canChooseOutput = AudioHost.canChooseOutput

export async function listDevices(): Promise<{ inputs: MediaDeviceInfo[]; outputs: MediaDeviceInfo[] }> {
  const all = (await navigator.mediaDevices?.enumerateDevices?.()) ?? []
  return {
    inputs: all.filter((d) => d.kind === 'audioinput'),
    outputs: all.filter((d) => d.kind === 'audiooutput'),
  }
}
