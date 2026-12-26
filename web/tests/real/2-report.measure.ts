import { expect, it } from 'vitest'
import type { ExpectedNote } from '@/dsp/performance'
import { analyzePerformance } from '@/dsp/performance'
import { mean } from '@/dsp/util'
import { add, pct, report, solos, wavOf } from './common'

report('2-report')

// every third solo keeps the run near a minute; the analysis runs twice per take
const takes = solos.filter((_, i) => i % 3 === Number(process.env.WG_REAL_SET ?? 0))

it('a report on a correct and on a wrong performance', () => {
  const count = (up: number) => {
    const c = { hit: 0, wrongPitch: 0, missed: 0, unverified: 0, n: 0, extra: 0 }
    const timing: number[] = []
    for (const { id, a } of takes) {
      const { x, sr } = wavOf(id)
      const expected: ExpectedNote[] = []
      for (const [t, d, m] of a.notes) {
        const last = expected[expected.length - 1]
        if (last && t - last.time < 0.04) last.midis.push(Math.round(m) + up)
        else expected.push({ time: t, duration: d, midis: [Math.round(m) + up] })
      }
      const single = new Set(expected.filter((e) => e.midis.length === 1).map((e) => e.midis))
      const r = analyzePerformance(x, sr, { expected, startAt: 0, bpm: a.tempo })
      for (const n of r.notes)
        if (single.has(n.midis)) {
          c[n.status]++
          c.n++
        }
      c.extra += r.metrics.extra!.value
      timing.push(r.metrics.timingError!.value)
    }
    return { ...c, extra: c.extra / takes.length, timing: mean(timing) }
  }
  const good = count(0)
  const bad = count(1)
  const checked = good.hit + good.wrongPitch
  add(
    'Correct notes the report accepts',
    pct(good.hit, checked),
    `${checked} single notes compared with their own transcription`,
  )
  add('Played notes the report calls missed', pct(good.missed, good.n), `${good.n} single notes`)
  add('Extra notes reported', `${good.extra.toFixed(1)}%`, 'mean per take')
  add(
    'Timing error charged to an exact performance',
    `${good.timing.toFixed(1)} ms`,
    'mean per take; ideally 0',
  )
  add(
    'Notes one semitone off that the report catches',
    pct(bad.wrongPitch, bad.hit + bad.wrongPitch),
    'same takes, score shifted by one semitone',
  )
  expect(good.hit / checked).toBeGreaterThan(0.85)
  expect(bad.wrongPitch / (bad.hit + bad.wrongPitch)).toBeGreaterThan(0.85)
})
