import { BLOCK, MixEngine } from './mixer'
import type { MeterFrame } from './mixer'
import type { PcmAsset, Project } from './types'

export type InputMode = 'left' | 'right' | 'stereo'
export type ToWorklet =
  | { type: 'project'; project: Project }
  | { type: 'asset'; id: string; pcm: PcmAsset }
  | { type: 'keep'; ids: string[] }
  | { type: 'play'; from: number }
  | { type: 'stop' }
  | { type: 'seek'; to: number }
  | { type: 'monitor'; track: string | null }
  | { type: 'input'; mode: InputMode }
  | { type: 'record'; on: boolean; from?: number }
export type FromWorklet =
  | ({ type: 'meters'; input: [number, number]; clipped: boolean; load: number } & MeterFrame)
  | { type: 'chunk'; channels: Float32Array[]; at: number }
  | { type: 'recorded' }

const CHUNK = 16384

class StudioProcessor extends AudioWorkletProcessor {
  private readonly engine = new MixEngine(sampleRate)
  private readonly inL = new Float32Array(BLOCK)
  private readonly inR = new Float32Array(BLOCK)
  private mode: InputMode = 'left'
  private recording = false
  private recFrom = 0
  private recBuf: Float32Array[] = []
  private recLen = 0
  private recAt = 0
  private inPeak: [number, number] = [0, 0]
  private clipped = false
  private frames = 0
  private busy = 0
  private since = Date.now()
  private load = 0

  constructor() {
    super()
    this.port.onmessage = (e: MessageEvent<ToWorklet>) => this.handle(e.data)
  }

  private send(m: FromWorklet, transfer: Transferable[] = []): void {
    this.port.postMessage(m, transfer)
  }

  private handle(m: ToWorklet): void {
    const e = this.engine
    switch (m.type) {
      case 'project':
        e.setProject(m.project)
        break
      case 'asset':
        e.setAsset(m.id, m.pcm)
        break
      case 'keep':
        e.dropAssetsExcept(new Set(m.ids))
        break
      case 'play':
        e.position = Math.round(m.from * sampleRate)
        e.playing = true
        break
      case 'stop':
        e.playing = false
        if (e.position < 0) e.position = 0
        break
      case 'seek':
        e.position = Math.round(m.to * sampleRate)
        break
      case 'monitor':
        e.monitorTrack = m.track
        break
      case 'input':
        this.mode = m.mode
        break
      case 'record':
        if (m.on) {
          this.recording = true
          this.recFrom = Math.round((m.from ?? 0) * sampleRate)
          this.recLen = 0
          this.recBuf =
            this.mode === 'stereo'
              ? [new Float32Array(CHUNK), new Float32Array(CHUNK)]
              : [new Float32Array(CHUNK)]
        } else if (this.recording) {
          this.flush()
          this.recording = false
          this.send({ type: 'recorded' })
        }
    }
  }

  private flush(): void {
    if (!this.recLen) return
    const channels = this.recBuf.map((b) => b.slice(0, this.recLen))
    this.send(
      { type: 'chunk', channels, at: this.recAt / sampleRate },
      channels.map((c) => c.buffer),
    )
    this.recLen = 0
  }

  override process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    const t0 = Date.now()
    const out = outputs[0]!
    const L = out[0]!
    const R = out[1] ?? out[0]!
    const n = L.length
    const src = inputs[0]
    let live: [Float32Array, Float32Array] | undefined
    if (src?.[0]) {
      const a = src[0]
      const b = src[1] ?? a
      const l = this.mode === 'right' ? b : a
      const r = this.mode === 'stereo' ? b : l
      this.inL.set(l)
      this.inR.set(r)
      live = [this.inL, this.inR]
      for (let i = 0; i < n; i++) {
        const x = Math.abs(l[i]!)
        const y = Math.abs(r[i]!)
        if (x > this.inPeak[0]) this.inPeak[0] = x
        if (y > this.inPeak[1]) this.inPeak[1] = y
        if (x >= 0.999 || y >= 0.999) this.clipped = true
      }
      if (this.recording && this.engine.playing) this.capture(l, r, n)
    }
    this.engine.process(L, R, n, live)
    this.busy += Date.now() - t0
    this.frames += n
    if (this.frames >= sampleRate / 30) {
      this.frames = 0
      const now = Date.now()
      // Date.now() has 1 ms resolution, so load is averaged over a second before it is reported
      if (now - this.since > 1000) {
        this.load = this.busy / (now - this.since)
        this.busy = 0
        this.since = now
      }
      this.send({
        type: 'meters',
        input: this.inPeak,
        clipped: this.clipped,
        load: this.load,
        ...this.engine.meters(),
      })
      this.inPeak = [0, 0]
      this.clipped = false
    }
    return true
  }

  private capture(l: Float32Array, r: Float32Array, n: number): void {
    const pos = this.engine.position
    const skip = Math.max(0, this.recFrom - pos)
    for (let i = skip; i < n; i++) {
      if (!this.recLen) this.recAt = pos + i
      this.recBuf[0]![this.recLen] = l[i]!
      if (this.recBuf[1]) this.recBuf[1][this.recLen] = r[i]!
      if (++this.recLen === CHUNK) this.flush()
    }
  }
}

registerProcessor('wanger-studio', StudioProcessor)
