import type { MidiNote } from '@/engine/types'

const PPQ = 480

/** Standard MIDI File, format 0. */
export function writeMidi(notes: MidiNote[], bpm: number, channel = 0): Uint8Array<ArrayBuffer> {
  const toTick = (s: number) => Math.round((s * bpm * PPQ) / 60)
  const ev = notes
    .flatMap((n) => [
      { t: toTick(n.time), d: [0x90 | channel, n.midi, Math.max(1, Math.round(n.velocity * 127))], off: 0 },
      { t: toTick(n.time + n.duration), d: [0x80 | channel, n.midi, 0], off: 1 },
    ])
    .sort((a, b) => a.t - b.t || b.off - a.off)
  const vlq = (v: number) => {
    const o = [v & 127]
    while ((v >>= 7)) o.unshift((v & 127) | 128)
    return o
  }
  const us = Math.round(60e6 / bpm)
  const body = [0, 0xff, 0x51, 3, (us >> 16) & 255, (us >> 8) & 255, us & 255]
  let last = 0
  for (const e of ev) {
    body.push(...vlq(e.t - last), ...e.d)
    last = e.t
  }
  body.push(0, 0xff, 0x2f, 0)
  const u32 = (v: number) => [(v >>> 24) & 255, (v >> 16) & 255, (v >> 8) & 255, v & 255]
  const chars = (s: string) => [...s].map((c) => c.charCodeAt(0))
  return new Uint8Array([
    ...chars('MThd'),
    ...u32(6),
    0,
    0,
    0,
    1,
    PPQ >> 8,
    PPQ & 255,
    ...chars('MTrk'),
    ...u32(body.length),
    ...body,
  ])
}

export interface MidiFile {
  bpm: number
  tracks: { name: string; channel: number; notes: MidiNote[] }[]
}

/** Reads formats 0 and 1 including tempo changes; anything malformed throws. */
export function readMidi(data: Uint8Array): MidiFile {
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength)
  let o = 0
  const u8 = () => v.getUint8(o++)
  const u32 = () => {
    o += 4
    return v.getUint32(o - 4)
  }
  const vlq = () => {
    let r = 0
    for (let i = 0; i < 4; i++) {
      const b = u8()
      r = (r << 7) | (b & 127)
      if (!(b & 128)) break
    }
    return r
  }
  if (u32() !== 0x4d546864) throw new Error('Not a MIDI file')
  const hl = u32()
  const count = v.getUint16(o + 2)
  const div = v.getUint16(o + 4)
  o += hl
  if (div & 0x8000 || !div) throw new Error('SMPTE-timed MIDI files are not supported')
  const tempo: { tick: number; us: number }[] = []
  const raw: {
    name: string
    channel: number
    notes: { on: number; off: number; midi: number; vel: number }[]
  }[] = []
  for (let t = 0; t < count && o + 8 <= v.byteLength; t++) {
    const id = u32()
    const end = u32() + o
    if (id !== 0x4d54726b) {
      o = end
      continue
    }
    let tick = 0
    let status = 0
    let name = ''
    const open = new Map<number, { on: number; vel: number }>()
    const by = new Map<number, (typeof raw)[0]>()
    while (o < end) {
      tick += vlq()
      let b = u8()
      if (b < 0x80) {
        o--
        b = status
      } else if (b < 0xf0) status = b
      if (b === 0xff) {
        const type = u8()
        const len = vlq()
        if (type === 0x51 && len === 3) tempo.push({ tick, us: (v.getUint8(o) << 16) | v.getUint16(o + 1) })
        if (type === 3) name = new TextDecoder().decode(data.subarray(o, o + len))
        o += len
        continue
      }
      if (b === 0xf0 || b === 0xf7) {
        o += vlq()
        continue
      }
      const cmd = b & 0xf0
      const ch = b & 15
      const a = u8()
      const c = cmd === 0xc0 || cmd === 0xd0 ? 0 : u8()
      const key = (ch << 8) | a
      if (cmd === 0x90 && c > 0) open.set(key, { on: tick, vel: c })
      else if (cmd === 0x80 || cmd === 0x90) {
        const s = open.get(key)
        if (!s) continue
        open.delete(key)
        if (!by.has(ch)) by.set(ch, { name, channel: ch, notes: [] })
        by.get(ch)!.notes.push({ on: s.on, off: tick, midi: a, vel: s.vel })
      }
    }
    for (const x of by.values()) raw.push({ ...x, name: name || x.name })
    o = end
  }
  tempo.sort((a, b) => a.tick - b.tick)
  if (!tempo.length || tempo[0]!.tick > 0) tempo.unshift({ tick: 0, us: 500000 })
  const sec = (tick: number) => {
    let s = 0
    for (let i = 0; i < tempo.length && tempo[i]!.tick < tick; i++)
      s += ((Math.min(tick, tempo[i + 1]?.tick ?? Infinity) - tempo[i]!.tick) / div) * (tempo[i]!.us / 1e6)
    return s
  }
  return {
    bpm: 60e6 / tempo[0]!.us,
    tracks: raw.map((t) => ({
      name: t.name,
      channel: t.channel,
      notes: t.notes
        .map((n) => ({
          time: sec(n.on),
          duration: Math.max(0.01, sec(n.off) - sec(n.on)),
          midi: n.midi,
          velocity: n.vel / 127,
        }))
        .sort((a, b) => a.time - b.time),
    })),
  }
}
