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

/** Reads PCM 16/24/32-bit and float WAV, the formats this app and its server exchange. */
export function decodeWav(buf: ArrayBuffer): { channels: Float32Array[]; sampleRate: number } {
  const v = new DataView(buf)
  const tag = (o: number) =>
    String.fromCharCode(v.getUint8(o), v.getUint8(o + 1), v.getUint8(o + 2), v.getUint8(o + 3))
  if (buf.byteLength < 44 || tag(0) !== 'RIFF' || tag(8) !== 'WAVE') throw new Error('Not a WAV file')
  let fmt = { float: false, ch: 0, rate: 0, bits: 0 }
  for (let o = 12; o + 8 <= buf.byteLength;) {
    const size = v.getUint32(o + 4, true)
    if (tag(o) === 'fmt ') {
      const code = v.getUint16(o + 8, true)
      // extensible files keep the real code at the start of the GUID
      const real = code === 0xfffe && size >= 26 ? v.getUint16(o + 32, true) : code
      fmt = {
        float: real === 3,
        ch: v.getUint16(o + 10, true),
        rate: v.getUint32(o + 12, true),
        bits: v.getUint16(o + 22, true),
      }
    } else if (tag(o) === 'data') {
      const { float, ch, rate, bits } = fmt
      const bytes = bits / 8
      if (!ch || ![2, 3, 4].includes(bytes) || (float && bytes !== 4))
        throw new Error('Unsupported WAV format')
      const n = Math.floor(Math.min(size, buf.byteLength - o - 8) / bytes / ch)
      const channels = Array.from({ length: ch }, () => new Float32Array(n))
      let at = o + 8
      for (let i = 0; i < n; i++)
        for (let c = 0; c < ch; c++, at += bytes)
          channels[c]![i] = float
            ? v.getFloat32(at, true)
            : bytes === 2
              ? v.getInt16(at, true) / 0x8000
              : bytes === 3
                ? ((v.getUint8(at) << 8) | (v.getUint8(at + 1) << 16) | (v.getUint8(at + 2) << 24)) /
                  0x80000000
                : v.getInt32(at, true) / 0x80000000
      return { channels, sampleRate: rate }
    }
    o += 8 + size + (size & 1)
  }
  throw new Error('No audio data')
}
