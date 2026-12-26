import { makeRegion, uid } from './factory'
import type { Project, Region, Track } from './types'

/** Pure project edits. Regions only ever change which part of the source they show; PCM is never written. */
const EPS = 1e-6

export const mapTrack = (p: Project, id: string, fn: (t: Track) => Track): Project => ({
  ...p,
  tracks: p.tracks.map((t) => (t.id === id ? fn(t) : t)),
})
export const mapRegions = (
  p: Project,
  ids: Iterable<string>,
  fn: (r: Region, t: Track) => Region,
): Project => {
  const set = new Set(ids)
  return {
    ...p,
    tracks: p.tracks.map((t) =>
      t.regions.some((r) => set.has(r.id))
        ? { ...t, regions: t.regions.map((r) => (set.has(r.id) ? fn(r, t) : r)) }
        : t,
    ),
  }
}
export const findRegion = (p: Project, id: string): { region: Region; track: Track } | null => {
  for (const track of p.tracks) {
    const region = track.regions.find((r) => r.id === id)
    if (region) return { region, track }
  }
  return null
}

/** Part of a region between two timeline positions, keeping source alignment (also when reversed). */
export function slice(r: Region, from: number, to: number): Region | null {
  const a = Math.max(from, r.start)
  const b = Math.min(to, r.start + r.duration)
  if (b - a < 0.001) return null
  const head = a - r.start
  const tail = r.start + r.duration - b
  const duration = b - a
  const out: Region = {
    ...r,
    start: a,
    duration,
    offset: r.offset + (r.reverse ? tail : head),
    fadeIn: head > EPS ? 0 : Math.min(r.fadeIn, duration),
    fadeOut: tail > EPS ? 0 : Math.min(r.fadeOut, duration),
  }
  if (r.notes) {
    out.offset = 0
    out.notes = r.notes
      .filter((n) => n.time + n.duration > head + EPS && n.time < head + duration - EPS)
      .map((n) => {
        const s = Math.max(0, n.time - head)
        return { ...n, time: s, duration: Math.min(duration, n.time + n.duration - head) - s }
      })
  }
  return out
}

export function splitAt(p: Project, time: number, ids?: Set<string>): Project {
  return {
    ...p,
    tracks: p.tracks.map((t) => ({
      ...t,
      regions: t.regions.flatMap((r) => {
        if ((ids && !ids.has(r.id)) || time <= r.start + 0.002 || time >= r.start + r.duration - 0.002)
          return [r]
        const a = slice(r, r.start, time)
        const b = slice(r, time, r.start + r.duration)
        return a && b ? [a, { ...b, id: uid() }] : [r]
      }),
    })),
  }
}

/** Drag a region edge. `limit` is the source length for audio; MIDI regions may grow freely. */
export function trimRegion(r: Region, edge: 'start' | 'end', to: number, limit = Infinity): Region {
  const end = r.start + r.duration
  const min = 0.01
  if (r.notes) {
    if (edge === 'end') return { ...r, duration: Math.max(min, to - r.start) }
    const s = Math.max(0, Math.min(to, end - min))
    const d = s - r.start
    return {
      ...r,
      start: s,
      duration: end - s,
      notes: r.notes.flatMap((n) =>
        n.time + n.duration - d > 0.01
          ? [{ ...n, time: Math.max(0, n.time - d), duration: n.duration + Math.min(0, n.time - d) }]
          : [],
      ),
    }
  }
  // in reversed regions the left edge is the end of the source
  const before = r.reverse ? limit - (r.offset + r.duration) : r.offset
  const after = r.reverse ? r.offset : limit - (r.offset + r.duration)
  if (edge === 'start') {
    const s = Math.max(0, r.start - before, Math.min(to, end - min))
    const d = s - r.start
    return clampFades({
      ...r,
      start: s,
      duration: r.duration - d,
      offset: r.reverse ? r.offset : r.offset + d,
    })
  }
  const e = Math.min(end + after, Math.max(to, r.start + min))
  const d = e - end
  return clampFades({ ...r, duration: r.duration + d, offset: r.reverse ? r.offset - d : r.offset })
}

const clampFades = (r: Region): Region => ({
  ...r,
  fadeIn: Math.min(r.fadeIn, r.duration),
  fadeOut: Math.min(r.fadeOut, r.duration - Math.min(r.fadeIn, r.duration)),
})

/** Move regions together in time and, for a single source track, to another track of the same kind. */
export function moveRegions(p: Project, ids: Set<string>, dt: number, toTrack?: string): Project {
  const moving = p.tracks.flatMap((t) => t.regions.filter((r) => ids.has(r.id)))
  if (!moving.length) return p
  const shift = Math.max(dt, -Math.min(...moving.map((r) => r.start)))
  const from = p.tracks.filter((t) => t.regions.some((r) => ids.has(r.id)))
  const dest = p.tracks.find((t) => t.id === toTrack)
  const cross = dest && from.length === 1 && from[0]!.id !== dest.id && dest.kind === from[0]!.kind
  const at = (r: Region) => ({ ...r, start: r.start + shift })
  return {
    ...p,
    tracks: p.tracks.map((t) => {
      if (cross && t.id === dest.id) return { ...t, regions: [...t.regions, ...moving.map(at)] }
      if (cross) return { ...t, regions: t.regions.filter((r) => !ids.has(r.id)) }
      return { ...t, regions: t.regions.map((r) => (ids.has(r.id) ? at(r) : r)) }
    }),
  }
}

export const deleteRegions = (p: Project, ids: Set<string>): Project => ({
  ...p,
  tracks: p.tracks.map((t) => ({ ...t, regions: t.regions.filter((r) => !ids.has(r.id)) })),
})

export function duplicateRegions(p: Project, ids: Set<string>): { project: Project; ids: Set<string> } {
  const all = p.tracks.flatMap((t) => t.regions.filter((r) => ids.has(r.id)))
  if (!all.length) return { project: p, ids }
  const span = Math.max(...all.map((r) => r.start + r.duration)) - Math.min(...all.map((r) => r.start))
  const made = new Set<string>()
  const copy = (r: Region) => {
    const id = uid()
    made.add(id)
    return { ...structuredClone(r), id, start: r.start + span }
  }
  return {
    project: {
      ...p,
      tracks: p.tracks.map((t) => ({
        ...t,
        regions: [...t.regions, ...t.regions.filter((r) => ids.has(r.id)).map(copy)],
      })),
    },
    ids: made,
  }
}

export interface ClipboardItem {
  trackId: string
  kind: Track['kind']
  region: Region
}
export interface TimeRange {
  start: number
  end: number
  trackIds: string[]
}

/** Copy whole regions, or just the parts inside a time range. Starts are stored relative to the earliest item. */
export function copyItems(p: Project, ids: Set<string>, range?: TimeRange | null): ClipboardItem[] {
  const items = p.tracks.flatMap((t) =>
    t.regions.flatMap((r) => {
      const part = range
        ? range.trackIds.includes(t.id)
          ? slice(r, range.start, range.end)
          : null
        : ids.has(r.id)
          ? r
          : null
      return part ? [{ trackId: t.id, kind: t.kind, region: part }] : []
    }),
  )
  const base = range ? range.start : Math.min(...items.map((i) => i.region.start))
  return items.map((i) => ({ ...i, region: { ...i.region, start: i.region.start - base } }))
}

export function pasteItems(
  p: Project,
  items: ClipboardItem[],
  at: number,
  target?: string,
): { project: Project; ids: Set<string> } {
  const ids = new Set<string>()
  let out = p
  const single = new Set(items.map((i) => i.trackId)).size === 1
  for (const it of items) {
    const chosen = single ? p.tracks.find((t) => t.id === target && t.kind === it.kind) : undefined
    const dest =
      chosen ?? p.tracks.find((t) => t.id === it.trackId) ?? p.tracks.find((t) => t.kind === it.kind)
    if (!dest) continue
    const id = uid()
    ids.add(id)
    out = mapTrack(out, dest.id, (t) => ({
      ...t,
      regions: [...t.regions, { ...structuredClone(it.region), id, start: at + it.region.start }],
    }))
  }
  return { project: out, ids }
}

/** Remove everything inside the range; what is left on either side stays in place. */
export function silenceRange(p: Project, range: TimeRange): Project {
  return {
    ...p,
    tracks: p.tracks.map((t) =>
      range.trackIds.includes(t.id)
        ? {
            ...t,
            regions: t.regions.flatMap((r) => {
              if (r.start + r.duration <= range.start || r.start >= range.end) return [r]
              const a = slice(r, r.start, range.start)
              const b = slice(r, range.end, r.start + r.duration)
              return [...(a ? [a] : []), ...(b ? [{ ...b, id: a ? uid() : b.id }] : [])]
            }),
          }
        : t,
    ),
  }
}

export function cropToRange(p: Project, range: TimeRange): Project {
  return {
    ...p,
    tracks: p.tracks.map((t) =>
      range.trackIds.includes(t.id)
        ? { ...t, regions: t.regions.flatMap((r) => slice(r, range.start, range.end) ?? []) }
        : t,
    ),
  }
}

/** Point a region at a processed copy of the audio it currently shows, remembering the untouched source. */
export function replaceAudio(r: Region, assetId: string, duration: number, step: string): Region {
  const src = r.processing ?? {
    sourceAssetId: r.assetId!,
    sourceOffset: r.offset,
    sourceDuration: r.duration,
    steps: [],
  }
  return clampFades({
    ...r,
    assetId,
    offset: 0,
    duration,
    processing: { ...src, steps: [...src.steps, step] },
  })
}
export function revertAudio(r: Region): Region {
  if (!r.processing) return r
  const { processing: q, ...rest } = r
  return clampFades({ ...rest, assetId: q.sourceAssetId, offset: q.sourceOffset, duration: q.sourceDuration })
}

/** Swap a stored take with whatever plays over the same time. */
export function chooseTake(t: Track, takeId: string): Track {
  const take = t.takes.find((r) => r.id === takeId)
  if (!take) return t
  const overlaps = (r: Region) =>
    r.start < take.start + take.duration - EPS && r.start + r.duration > take.start + EPS
  return {
    ...t,
    regions: [...t.regions.filter((r) => !overlaps(r)), take],
    takes: [...t.takes.filter((r) => r.id !== takeId), ...t.regions.filter(overlaps)],
  }
}

/** Use part of a take and keep the rest of the current performance: the basis of comping. */
export function compTake(t: Track, takeId: string, from: number, to: number): Track {
  const take = t.takes.find((r) => r.id === takeId)
  const part = take && slice(take, from, to)
  if (!part) return t
  const a = part.start
  const b = part.start + part.duration
  const kept = t.regions.flatMap((r) => {
    if (r.start + r.duration <= a + EPS || r.start >= b - EPS) return [r]
    const left = slice(r, r.start, a)
    const right = slice(r, b, r.start + r.duration)
    return [...(left ? [left] : []), ...(right ? [{ ...right, id: left ? uid() : right.id }] : [])]
  })
  return { ...t, regions: [...kept, { ...part, id: uid() }] }
}

/** A shorter overlap than this is two takes meeting, not one replacing the other. */
const JOIN = 0.1

/** Place a new recording; anything it covers becomes an alternative take. */
export function addRecording(t: Track, r: Region): Track {
  const regions: Region[] = []
  const covered: Region[] = []
  for (const q of t.regions) {
    const over = q.start + q.duration - r.start
    if (over <= EPS || q.start >= r.start + r.duration - EPS) regions.push(q)
    else if (over < JOIN && q.duration > 2 * JOIN) {
      const duration = q.duration - over
      regions.push({ ...q, duration, fadeOut: Math.max(0, Math.min(q.fadeOut, duration - q.fadeIn)) })
    } else covered.push(q)
  }
  return { ...t, regions: [...regions, r], takes: [...t.takes, ...covered] }
}

export type SnapMode = 'off' | 'bar' | 'beat' | '1/8' | '1/16' | 'marker'
export function snapTime(p: Project, t: number, mode: SnapMode): number {
  if (mode === 'off') return Math.max(0, t)
  if (mode === 'marker') {
    const c = [
      0,
      ...p.markers.flatMap((m) => [m.time, ...(m.end ? [m.end] : [])]),
      ...p.tracks.flatMap((k) => k.regions.flatMap((r) => [r.start, r.start + r.duration])),
    ]
    return c.reduce((a, b) => (Math.abs(b - t) < Math.abs(a - t) ? b : a), 0)
  }
  const beat = (60 / p.bpm) * (4 / p.timeSignature[1])
  const g =
    mode === 'bar'
      ? beat * p.timeSignature[0]
      : mode === 'beat'
        ? beat
        : mode === '1/8'
          ? 30 / p.bpm
          : 15 / p.bpm
  return Math.max(0, Math.round(t / g) * g)
}

/** Deleting a bus must not leave tracks pointing at it. */
export function deleteTrack(p: Project, id: string): Project {
  return {
    ...p,
    tracks: p.tracks
      .filter((t) => t.id !== id)
      .map((t) =>
        t.output === id || t.sends.some((s) => s.bus === id)
          ? {
              ...t,
              output: t.output === id ? 'master' : t.output,
              sends: t.sends.filter((s) => s.bus !== id),
            }
          : t,
      ),
  }
}

export function duplicateTrack(p: Project, id: string, suffix: string): Project {
  const i = p.tracks.findIndex((t) => t.id === id)
  if (i < 0) return p
  const src = structuredClone(p.tracks[i]!)
  const fx = new Map(src.effects.map((e) => [e.id, uid()]))
  const copy: Track = {
    ...src,
    id: uid(),
    name: `${src.name} ${suffix}`,
    effects: src.effects.map((e) => ({ ...e, id: fx.get(e.id)! })),
    automation: src.automation.map((a) => ({
      ...a,
      target: a.target.replace(/^fx:([^:]+):/, (_, k: string) => `fx:${fx.get(k)}:`),
    })),
    regions: src.regions.map((r) => ({ ...r, id: uid() })),
    takes: [],
  }
  return { ...p, tracks: [...p.tracks.slice(0, i + 1), copy, ...p.tracks.slice(i + 1)] }
}

export function moveTrack(p: Project, id: string, dir: -1 | 1): Project {
  const i = p.tracks.findIndex((t) => t.id === id)
  const j = i + dir
  if (i < 0 || j < 0 || j >= p.tracks.length) return p
  const tracks = p.tracks.slice()
  ;[tracks[i], tracks[j]] = [tracks[j]!, tracks[i]!]
  return { ...p, tracks }
}

/** Keep every beat-based item on its beat when the tempo changes; audio keeps its real-time length. */
export function setTempo(p: Project, bpm: number): Project {
  const k = p.bpm / bpm
  return {
    ...p,
    bpm,
    loop: { ...p.loop, start: p.loop.start * k, end: p.loop.end * k },
    tracks: p.tracks.map((t) =>
      t.kind !== 'instrument'
        ? t
        : {
            ...t,
            regions: t.regions.map((r) => ({
              ...r,
              start: r.start * k,
              duration: r.duration * k,
              notes: r.notes?.map((n) => ({ ...n, time: n.time * k, duration: n.duration * k })),
            })),
          },
    ),
  }
}

export const newMidiRegion = (start: number, duration: number, name: string): Region =>
  makeRegion({ start, duration, name, notes: [] })
