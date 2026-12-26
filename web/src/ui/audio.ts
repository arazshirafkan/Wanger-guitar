import type { InstrumentId } from '@/dsp/synth'
import { click, instrumentNote } from '@/dsp/synth'

let ctx: AudioContext | null = null
let live: AudioBufferSourceNode[] = []

export function auditionContext(): AudioContext {
  ctx ??= new AudioContext()
  void ctx.resume()
  return ctx
}

/** Sound notes with the built-in string model. `gap` staggers them: 0 for block chords, ~0.03 for a strum. */
export function playNotes(
  midis: number[],
  o: { gap?: number; inst?: InstrumentId; dur?: number } = {},
): void {
  const c = auditionContext()
  stopNotes()
  const g = c.createGain()
  g.gain.value = 0.7 / Math.sqrt(Math.max(1, (o.gap ?? 0) < 0.1 ? midis.length : 1))
  g.connect(c.destination)
  live = midis.map((m, i) => {
    const data = instrumentNote(o.inst ?? 'guitar', m, c.sampleRate)
    const b = c.createBuffer(1, data.length, c.sampleRate)
    b.getChannelData(0).set(data)
    const s = c.createBufferSource()
    const e = c.createGain()
    const at = c.currentTime + 0.02 + i * (o.gap ?? 0)
    const end = at + (o.dur ?? 2.2)
    e.gain.setValueAtTime(1, end)
    e.gain.linearRampToValueAtTime(0, end + 0.08)
    s.buffer = b
    s.connect(e).connect(g)
    s.start(at)
    s.stop(end + 0.1)
    return s
  })
}

export function stopNotes(): void {
  for (const s of live) {
    try {
      s.stop()
    } catch {
      // already finished
    }
  }
  live = []
}

/** Sample-accurate standalone metronome. Returns a stop function. */
export function startMetronome(
  get: () => { bpm: number; beats: number; subdivision: number },
  onBeat: (beat: number) => void,
): () => void {
  const c = auditionContext()
  const buf = (accent: boolean) => {
    const d = click(accent, c.sampleRate)
    const b = c.createBuffer(1, d.length, c.sampleRate)
    b.getChannelData(0).set(d)
    return b
  }
  const hi = buf(true)
  const lo = buf(false)
  let next = c.currentTime + 0.08
  let tick = 0
  const timers = new Set<ReturnType<typeof setTimeout>>()
  // schedule 150 ms ahead on the audio clock; the timer only has to be roughly on time
  const loop = setInterval(() => {
    while (next < c.currentTime + 0.15) {
      const { bpm, beats, subdivision } = get()
      const main = tick % subdivision === 0
      const beat = Math.floor(tick / subdivision) % beats
      const s = c.createBufferSource()
      const g = c.createGain()
      g.gain.value = main ? 1 : 0.35
      s.buffer = main && beat === 0 ? hi : lo
      s.connect(g).connect(c.destination)
      s.start(next)
      if (main) {
        const t = setTimeout(
          () => {
            timers.delete(t)
            onBeat(beat)
          },
          Math.max(0, (next - c.currentTime) * 1000),
        )
        timers.add(t)
      }
      next += 60 / bpm / subdivision
      tick++
    }
  }, 40)
  return () => {
    clearInterval(loop)
    timers.forEach(clearTimeout)
  }
}
