import { expect, it } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { trackPitch } from '@/dsp/pitch'
import {
  analyzePitch,
  assignTargets,
  defaultCorrection,
  MODE_PRESETS,
  renderCorrection,
} from '@/dsp/pitchcorrect'
import { hzToMidi, mean, median } from '@/dsp/util'
import { add, load, pct, report, V } from './common'

report('4-voice')

const songs = readdirSync(V)
  .filter((f) => /^vocadito_\d+\.wav$/.test(f))
  .map((f) => f.slice(0, -4))
const f0 = (id: string) =>
  readFileSync(`${V}/${id}_f0.csv`, 'utf8')
    .trim()
    .split('\n')
    .map((l) => l.split(',').map(Number) as [number, number])

it('pitch and voicing', () => {
  let v = 0
  let ok = 0
  let oct = 0
  let missing = 0
  let quiet = 0
  let ghost = 0
  for (const id of songs) {
    const { x, sr } = load(`${V}/${id}.wav`)
    const fr = trackPitch(x, sr)
    const hop = fr[1]!.time
    for (const [t, hz] of f0(id)) {
      const f = fr[Math.round(t / hop)]
      if (!f) continue
      if (!hz) {
        quiet++
        if (f.hz) ghost++
        continue
      }
      v++
      if (!f.hz) {
        missing++
        continue
      }
      const d = Math.abs(hzToMidi(f.hz) - hzToMidi(hz))
      if (d < 0.5) ok++
      else if (Math.abs(d - 12) < 0.5) oct++
    }
  }
  add(
    'Sung pitch right within half a semitone',
    pct(ok, v - missing),
    `${songs.length} singing excerpts, ${v - missing} frames`,
  )
  add('Sung pitch off by an octave', pct(oct, v - missing), 'same frames')
  add('Sung frames left without a pitch', pct(missing, v), `${v} frames`)
  add('Silence or breath reported as pitch', pct(ghost, quiet), `${quiet} frames`)
  expect(ok / (v - missing)).toBeGreaterThan(0.93)
})

it('correction brings real singing to the scale', () => {
  const before: number[] = []
  const after: number[] = []
  for (const id of songs.filter((_, i) => i % 4 === 0)) {
    const w = load(`${V}/${id}.wav`)
    const x = w.x.slice(0, w.sr * 12)
    const s = {
      ...defaultCorrection(),
      ...MODE_PRESETS.hard,
      mode: 'hard' as const,
      root: 0,
      scaleId: 'chromatic',
    }
    const a = analyzePitch(x, w.sr)
    const notes = assignTargets(a.notes, s)
    const y = renderCorrection(x, w.sr, a.frames, notes, s)
    const off = (z: Float32Array) => {
      const fr = trackPitch(z, w.sr).filter((f) => f.hz)
      return notes
        .filter((n) => n.end - n.start > 0.15)
        .flatMap((n) => {
          const c = fr
            .filter((f) => f.time > n.start + 0.04 && f.time < n.end - 0.04)
            .map((f) => hzToMidi(f.hz))
          return c.length ? [Math.abs(median(c) - n.target) * 100] : []
        })
    }
    before.push(...off(x))
    after.push(...off(y))
    expect(y.every(Number.isFinite)).toBe(true)
  }
  add(
    'Distance of sung notes from the scale before correction',
    `${mean(before).toFixed(1)} cents`,
    `${before.length} notes`,
  )
  add('After hard correction', `${mean(after).toFixed(1)} cents`, 'same notes')
  expect(mean(after)).toBeLessThan(mean(before) / 2)
})
