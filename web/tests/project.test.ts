import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import * as E from '@/engine/edits'
import { makeEffect, makeProject, makeRegion, makeTrack, TEMPLATES } from '@/engine/factory'
import { renderMix } from '@/engine/mixer'
import type { Project, Region, Track } from '@/engine/types'
import { db, finalizeRecording, interruptedRecordings, loadPcm, RecordingWriter, saveAsset } from '@/lib/db'
import { readMidi, writeMidi } from '@/lib/midifile'
import {
  collectGarbage,
  deleteProject,
  exportBundle,
  importBundle,
  listSnapshots,
  loadProject,
  parseProject,
  saveProject,
} from '@/lib/projects'
import { encodeWav } from '@/lib/wav'
import { noise, sine, SR } from './signals'

const NAMES = {
  reference: 'r',
  guitar: 'g',
  guitarL: 'l',
  guitarR: 'r',
  lead: 'l',
  vocal: 'v',
  bass: 'b',
  drums: 'd',
  keys: 'k',
  backing: 'b',
  reverbBus: 'v',
}
const proj = (tracks: Track[]): Project => ({
  ...makeProject('t', 'custom', NAMES),
  masterEffects: [],
  tracks,
})
const reg = (o: Partial<Region> = {}) =>
  makeRegion({ start: 1, duration: 2, offset: 0.5, assetId: 'x', ...o })
const src = noise(4, 0.5)
const render = (p: Project) =>
  renderMix(p, new Map([['x', { channels: [src] }]]), SR, { start: 0, end: 5 })[0]

describe('non-destructive edits', () => {
  for (const reverse of [false, true])
    it(`split and trim keep audio in place (reverse=${reverse})`, () => {
      const p = proj([makeTrack('a', 'audio', 'other', 0, { regions: [reg({ reverse })] })])
      const whole = render(p)
      const s = E.splitAt(p, 1.75)
      expect(s.tracks[0]!.regions).toHaveLength(2)
      expect(render(s)).toEqual(whole)
      const r = p.tracks[0]!.regions[0]!
      const t = E.trimRegion(E.trimRegion(r, 'start', 1.4, 4), 'end', 2.5, 4)
      const y = render(proj([makeTrack('a', 'audio', 'other', 0, { regions: [t] })]))
      for (let i = 1.4 * SR; i < 2.5 * SR; i += 11) expect(y[i]).toBe(whole[i])
      expect(y[Math.round(2.6 * SR)]).toBe(0)
      // dragging the edges back out restores the hidden audio
      const back = E.trimRegion(E.trimRegion(t, 'start', 1, 4), 'end', 3, 4)
      expect(back.offset).toBeCloseTo(0.5, 6)
      expect(back.duration).toBeCloseTo(2, 6)
    })
  it('cannot trim past the source', () => {
    expect(E.trimRegion(reg(), 'start', 0, 4).start).toBeCloseTo(0.5)
    expect(E.trimRegion(reg(), 'end', 99, 4).duration).toBeCloseTo(3.5)
  })
  it('copy, paste, silence and crop work on time ranges', () => {
    const t = makeTrack('a', 'audio', 'other', 0, { regions: [reg()] })
    const p = proj([t])
    const range = { start: 1.5, end: 2, trackIds: [t.id] }
    const items = E.copyItems(p, new Set(), range)
    const q = E.pasteItems(p, items, 3.5).project
    const y = render(q)
    const base = render(p)
    for (let i = 0; i < SR / 2; i += 13) expect(y[3.5 * SR + i]).toBe(base[1.5 * SR + i])
    const s = render(E.silenceRange(p, range))
    expect(s[1.7 * SR]).toBe(0)
    expect(s[2.2 * SR]).toBe(base[2.2 * SR])
    expect(E.cropToRange(p, range).tracks[0]!.regions[0]!.duration).toBeCloseTo(0.5)
  })
  it('moves between tracks of the same kind and never before zero', () => {
    const r = reg()
    const a = makeTrack('a', 'audio', 'other', 0, { regions: [r] })
    const b = makeTrack('b')
    const m = E.moveRegions(proj([a, b]), new Set([r.id]), -9, b.id)
    expect(m.tracks[0]!.regions).toHaveLength(0)
    expect(m.tracks[1]!.regions[0]!.start).toBe(0)
  })
  it('processing keeps a way back to the source', () => {
    const r = reg()
    const x = E.replaceAudio(E.replaceAudio(r, 'y', 1.5, 'clean'), 'z', 1.5, 'tuned')
    expect(x.processing!.steps).toEqual(['clean', 'tuned'])
    expect(E.revertAudio(x)).toEqual(r)
  })
  it('new takes push old ones aside and can be swapped back', () => {
    const a = reg({ id: 'a' })
    const b = reg({ id: 'b' })
    const t = E.addRecording(makeTrack('t', 'audio', 'other', 0, { regions: [a] }), b)
    expect([t.regions.map((r) => r.id), t.takes.map((r) => r.id)]).toEqual([['b'], ['a']])
    const u = E.chooseTake(t, 'a')
    expect([u.regions.map((r) => r.id), u.takes.map((r) => r.id)]).toEqual([['a'], ['b']])
  })
  it('a take that continues another never hides it, even when they overlap by a few milliseconds', () => {
    const a = makeRegion({ id: 'a', start: 0, duration: 2, assetId: 'x' })
    const b = makeRegion({ id: 'b', start: 1.97, duration: 2, assetId: 'y' })
    const t = E.addRecording(makeTrack('t', 'audio', 'other', 0, { regions: [a] }), b)
    expect(t.regions.map((r) => r.id)).toEqual(['a', 'b'])
    expect(t.regions[0]!.duration).toBeCloseTo(1.97)
    expect(t.takes).toEqual([])
  })
  it('snaps, re-tempos MIDI and unlinks deleted buses', () => {
    const bus = makeTrack('b', 'bus')
    const m = makeTrack('m', 'instrument', 'keys', 0, {
      output: bus.id,
      sends: [{ bus: bus.id, gainDb: 0 }],
      regions: [
        makeRegion({ start: 2, duration: 2, notes: [{ time: 1, duration: 0.5, midi: 60, velocity: 1 }] }),
      ],
    })
    const p = proj([m, bus])
    expect(E.snapTime(p, 0.6, 'beat')).toBeCloseTo(0.5)
    expect(E.snapTime(p, 1.2, 'bar')).toBeCloseTo(2)
    const q = E.setTempo(p, 60).tracks[0]!.regions[0]!
    expect([q.start, q.duration, q.notes![0]!.time]).toEqual([4, 4, 2])
    const d = E.deleteTrack(p, bus.id).tracks[0]!
    expect([d.output, d.sends.length]).toEqual(['master', 0])
  })
  it('duplicated tracks get their own effects and automation links', () => {
    const fx = makeEffect('delay')
    const t = makeTrack('a', 'audio', 'other', 0, {
      effects: [fx],
      automation: [{ target: `fx:${fx.id}:mix`, enabled: true, points: [] }],
    })
    const c = E.duplicateTrack(proj([t]), t.id, '2').tracks[1]!
    expect(c.effects[0]!.id).not.toBe(fx.id)
    expect(c.automation[0]!.target).toBe(`fx:${c.effects[0]!.id}:mix`)
  })
})

describe('project format', () => {
  it('round-trips every template unchanged', () => {
    for (const t of TEMPLATES) {
      const p = makeProject('x', t, NAMES)
      expect(parseProject(JSON.parse(JSON.stringify(p)))).toEqual(p)
    }
  })
  it('migrates version 1', () => {
    const p = parseProject({
      formatVersion: 1,
      name: 'old',
      tracks: [{ name: 'gtr', regions: [{ start: 1, duration: 2, assetId: 'q' }] }],
    })
    expect(p.formatVersion).toBe(2)
    expect(p.tracks[0]!.sends).toEqual([])
    expect(p.tracks[0]!.output).toBe('master')
    expect(p.tracks[0]!.regions[0]!.assetId).toBe('q')
  })
  it('coerces damaged input and rejects foreign or newer files', () => {
    const p = parseProject({
      formatVersion: 2,
      bpm: 'fast',
      tracks: [
        null,
        { effects: [{ type: 'rm -rf' }, { type: 'delay', params: { mix: 1e9, time: NaN } }], volumeDb: 900 },
      ],
    })
    expect(p.bpm).toBe(120)
    expect(p.tracks[1]!.volumeDb).toBe(12)
    expect(p.tracks[1]!.effects).toHaveLength(1)
    expect(p.tracks[1]!.effects[0]!.params.mix).toBe(100)
    expect(() => parseProject({ hello: 1 })).toThrow('not-a-project')
    expect(() => parseProject({ formatVersion: 99 })).toThrow('newer-version')
  })
})

describe('storage', () => {
  it('stores long audio in chunks and reads it back exactly', async () => {
    const x = [noise(12, 0.5), noise(12, 0.5, SR, 3)]
    const a = await saveAsset(x, { name: 'n', sampleRate: SR, kind: 'import' })
    expect(await loadPcm(a.id)).toEqual(x)
  })
  it('recovers a recording that was never finished', async () => {
    const w = new RecordingWriter({
      name: 'take',
      sampleRate: SR,
      channels: 1,
      recordedAt: 2,
      projectId: 'p',
      trackId: 't',
    })
    const x = noise(1, 0.4)
    w.append([x.subarray(0, 16384)])
    w.append([x.subarray(16384, 30000)])
    await new Promise((r) => setTimeout(r, 30))
    // no finish(): simulates the tab being killed
    const [lost] = await interruptedRecordings()
    expect(lost!.recordedAt).toBe(2)
    const m = await finalizeRecording(lost!.id)
    expect(m.length).toBe(30000)
    expect((await loadPcm(m.id))[0]).toEqual(x.slice(0, 30000))
    expect(await interruptedRecordings()).toHaveLength(0)
  })
  it('saves snapshots, bundles, restores and garbage-collects', async () => {
    const a = await saveAsset([sine(220, 1)], { name: 'tone', sampleRate: SR, kind: 'import' })
    const p = proj([
      makeTrack('a', 'audio', 'other', 0, {
        regions: [makeRegion({ start: 0, duration: 1, assetId: a.id })],
      }),
    ])
    await saveProject(p, 'manual')
    expect(await listSnapshots(p.id)).toHaveLength(1)
    const zip = await exportBundle(p)
    const q = await importBundle(zip)
    expect(q.id).not.toBe(p.id)
    const id = q.tracks[0]!.regions[0]!.assetId!
    expect(id).not.toBe(a.id)
    expect(await loadPcm(id)).toEqual(await loadPcm(a.id))
    await deleteProject(p.id)
    expect(await loadProject(p.id)).toBeNull()
    expect(await (await db()).get('assets', a.id)).toBeUndefined()
    expect(await (await db()).get('assets', id)).toBeDefined()
    await expect(importBundle(new Uint8Array([1, 2, 3]))).rejects.toThrow('not-a-project')
    await collectGarbage()
  })
})

describe('files', () => {
  it('writes valid WAV headers and samples', () => {
    const x = Float32Array.of(0, 0.5, -0.5, 1)
    for (const d of [16, 24, 32] as const) {
      const w = encodeWav([x, x], 44100, d)
      const v = new DataView(w.buffer)
      expect(new TextDecoder().decode(w.subarray(0, 4))).toBe('RIFF')
      expect(v.getUint32(24, true)).toBe(44100)
      expect(v.getUint32(40, true)).toBe((4 * 2 * d) / 8)
      if (d === 32) expect(v.getFloat32(44 + 8, true)).toBe(0.5)
    }
  })
  it('round-trips MIDI', () => {
    const n = [
      { time: 0, duration: 0.5, midi: 60, velocity: 100 / 127 },
      { time: 0.5, duration: 0.25, midi: 64, velocity: 1 },
    ]
    const m = readMidi(writeMidi(n, 100))
    expect(m.bpm).toBeCloseTo(100, 2)
    m.tracks[0]!.notes.forEach((q, i) => {
      expect(q.midi).toBe(n[i]!.midi)
      expect(q.time).toBeCloseTo(n[i]!.time, 2)
      expect(q.duration).toBeCloseTo(n[i]!.duration, 2)
    })
    expect(() => readMidi(new Uint8Array(20))).toThrow()
  })
})
