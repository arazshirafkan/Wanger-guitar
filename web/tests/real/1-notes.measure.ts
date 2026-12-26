import { expect, it } from 'vitest'
import { trackPitch } from '@/dsp/pitch'
import { detectOnsets } from '@/dsp/rhythm'
import { hzToMidi, median } from '@/dsp/util'
import { add, match, onsetsOf, pct, report, solos, wavOf } from './common'

report('1-notes')

it('onsets and pitch in solos', () => {
  let ref = 0
  let est = 0
  const err: number[] = []
  let frames = 0
  let ok = 0
  let octave = 0
  let voiced = 0
  for (const { id, a } of solos) {
    const { x, sr } = wavOf(id)
    const r = onsetsOf(a)
    const e = detectOnsets(x, sr, 0.55)
    ref += r.length
    est += e.length
    err.push(...match(r, e, 0.05))
    for (const f of trackPitch(x, sr, { minHz: 60, maxHz: 1400, hop: Math.round(sr * 0.008) })) {
      const on = a.notes.filter(([t, d]) => f.time > t - 0.02 && f.time < t + d + 0.02)
      if (on.length !== 1) continue
      const [t, d, m] = on[0]!
      if (f.time < t + 0.04 || f.time > t + d - 0.02) continue
      frames++
      if (!f.hz) continue
      voiced++
      const diff = Math.abs(hzToMidi(f.hz) - m)
      if (diff < 0.5) ok++
      else if (Math.abs(diff - 12) < 0.5) octave++
    }
  }
  const p = err.length / est
  const q = err.length / ref
  add('Note starts found (recall)', pct(err.length, ref), `${ref} note starts, within 50 ms`)
  add('Reported starts that are real (precision)', pct(err.length, est), `${est} reported`)
  add('Timing error of found starts, median', `${(median(err.map(Math.abs)) * 1000).toFixed(1)} ms`, 'solos')
  add('Constant offset', `${(median(err) * 1000).toFixed(1)} ms`, 'solos; the app removes it before scoring')
  add('Pitch right within half a semitone', pct(ok, voiced), `${voiced} frames reported as pitched`)
  add('Pitch off by an octave', pct(octave, voiced), 'same frames')
  add(
    'Frames left without a pitch',
    pct(frames - voiced, frames),
    `${frames} frames with one string sounding`,
  )
  expect((2 * p * q) / (p + q)).toBeGreaterThan(0.75)
  expect(ok / voiced).toBeGreaterThan(0.9)
})
