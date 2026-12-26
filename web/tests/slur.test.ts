import { expect, it } from 'vitest'
import { analyzePerformance } from '@/dsp/performance'
import { pluck } from '@/dsp/synth'
import { midiToHz } from '@/dsp/util'
import { SR } from './signals'

/** One string: a plucked note whose pitch jumps half-way without a second attack. */
function hammerOn(from: number, to: number): Float32Array {
  const x = new Float32Array(SR)
  let phase = 0
  for (let i = 0; i < x.length; i++) {
    phase += midiToHz(i < SR / 2 ? from : to) / SR
    const env = Math.min(1, i / 200) * Math.exp(-i / SR)
    for (let h = 1; h < 5; h++) x[i]! += (0.2 / h) * env * Math.sin(2 * Math.PI * h * phase)
  }
  return x
}
const take = (second: number) => {
  const x = new Float32Array(SR * 4)
  ;[60, 62, 64].forEach((m, i) => x.set(pluck(m, 0.45, SR), Math.round((0.1 + i * 0.5) * SR)))
  x.set(hammerOn(67, second), Math.round(1.6 * SR))
  return x
}
const expected = [60, 62, 64, 67, 69].map((m, i) => ({ time: 0.1 + i * 0.5, duration: 0.45, midis: [m] }))

it('a hammer-on counts as played, without a timing error, because it has no attack to time', () => {
  const r = analyzePerformance(take(69), SR, { expected, startAt: 0 })
  expect(r.notes.map((n) => n.status)).toEqual(['hit', 'hit', 'hit', 'hit', 'hit'])
  expect(r.notes[4]!.errorMs).toBeNull()
  expect(r.metrics.missed!.value).toBe(0)
})
it('the wrong fret after a hammer-on is still not accepted', () => {
  const r = analyzePerformance(take(70), SR, { expected, startAt: 0 })
  expect(r.notes[4]!.status).not.toBe('hit')
})
