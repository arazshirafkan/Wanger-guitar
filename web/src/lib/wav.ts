import { rng } from '@/dsp/util'

export type WavDepth = 16 | 24 | 32

/** RIFF/WAVE writer. 16-bit output is TPDF-dithered; 32 means IEEE float. */
export function encodeWav(
  channels: Float32Array[],
  sampleRate: number,
  depth: WavDepth = 24,
): Uint8Array<ArrayBuffer> {
  const n = channels[0]!.length
  const nch = channels.length
  const bytes = depth / 8
  const data = n * nch * bytes
  const buf = new ArrayBuffer(44 + data)
  const v = new DataView(buf)
  const tag = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)))
  tag(0, 'RIFF')
  v.setUint32(4, 36 + data, true)
  tag(8, 'WAVEfmt ')
  v.setUint32(16, 16, true)
  v.setUint16(20, depth === 32 ? 3 : 1, true)
  v.setUint16(22, nch, true)
  v.setUint32(24, sampleRate, true)
  v.setUint32(28, sampleRate * nch * bytes, true)
  v.setUint16(32, nch * bytes, true)
  v.setUint16(34, depth, true)
  tag(36, 'data')
  v.setUint32(40, data, true)
  const r = rng(1)
  let o = 44
  for (let i = 0; i < n; i++)
    for (let c = 0; c < nch; c++) {
      const x = channels[c]![i]!
      if (depth === 32) v.setFloat32(o, x, true)
      else if (depth === 16)
        v.setInt16(
          o,
          Math.max(-32768, Math.min(32767, Math.round(x * 32767 + (x === 0 ? 0 : r() - r())))),
          true,
        )
      else {
        const s = Math.max(-8388608, Math.min(8388607, Math.round(x * 8388607)))
        v.setUint8(o, s & 255)
        v.setUint8(o + 1, (s >> 8) & 255)
        v.setUint8(o + 2, (s >> 16) & 255)
      }
      o += bytes
    }
  return new Uint8Array(buf)
}
