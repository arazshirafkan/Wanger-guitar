import { mkdirSync, writeFileSync } from 'node:fs'

/** 16-bit mono WAV without any project code, so the tests do not trust the writer they are checking. */
export function wav(x: Float32Array, sr: number): Buffer {
  const b = Buffer.alloc(44 + x.length * 2)
  b.write('RIFF', 0)
  b.writeUInt32LE(36 + x.length * 2, 4)
  b.write('WAVEfmt ', 8)
  b.writeUInt32LE(16, 16)
  b.writeUInt16LE(1, 20)
  b.writeUInt16LE(1, 22)
  b.writeUInt32LE(sr, 24)
  b.writeUInt32LE(sr * 2, 28)
  b.writeUInt16LE(2, 32)
  b.writeUInt16LE(16, 34)
  b.write('data', 36)
  b.writeUInt32LE(x.length * 2, 40)
  x.forEach((v, i) => b.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(v * 32767))), 44 + i * 2))
  return b
}

/** Decaying harmonic plucks: enough like a string for onset and pitch detection. */
export function plucks(
  notes: [time: number, midi: number][],
  seconds: number,
  sr: number,
  gain = 0.4,
): Float32Array {
  const x = new Float32Array(Math.round(seconds * sr))
  for (const [t, m] of notes) {
    const f = 440 * 2 ** ((m - 69) / 12)
    const at = Math.round(t * sr)
    for (let i = 0; i < sr * 1.2 && at + i < x.length; i++) {
      const s = i / sr
      let v = 0
      for (let h = 1; h <= 6 && f * h < sr / 2; h++)
        v += (Math.sin(2 * Math.PI * f * h * s) * Math.exp(-s * (2 + h * 1.5))) / h
      x[at + i]! += v * gain * Math.min(1, i / 60)
    }
  }
  return x
}

export default function setup(): void {
  const dir = `${import.meta.dirname}/.tmp`
  mkdirSync(dir, { recursive: true })
  const scale = [45, 48, 50, 52, 55, 57, 60, 62, 64, 67, 64, 62, 60, 57, 55, 52]
  writeFileSync(
    `${dir}/mic.wav`,
    wav(
      plucks(
        scale.map((m, i) => [i * 0.5, m]),
        8,
        48000,
      ),
      48000,
    ),
  )
  // C G Am F at 120 BPM, twice, with a bass note under each chord
  const chords = [
    [48, 60, 64, 67],
    [43, 59, 62, 67],
    [45, 60, 64, 69],
    [41, 60, 65, 69],
  ]
  const song: [number, number][] = []
  for (let bar = 0; bar < 12; bar++)
    for (let beat = 0; beat < 4; beat++)
      for (const m of chords[bar % 4]!) song.push([bar * 2 + beat * 0.5, m])
  writeFileSync(`${dir}/song.wav`, wav(plucks(song, 24.5, 44100, 0.12), 44100))
}
