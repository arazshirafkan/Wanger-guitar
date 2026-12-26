import { expect, it } from 'vitest'
import { chroma, detectChords, estimateKey } from '@/dsp/harmony'
import { estimateTempo } from '@/dsp/rhythm'
import { add, comps, guitar, pct, report, wavOf } from './common'
const PC: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }
const pcOf = (s: string) =>
  ((((PC[s[0]!] ?? 0) + (s.match(/#/g)?.length ?? 0) - (s.slice(1).match(/b/g)?.length ?? 0)) % 12) + 12) % 12

report('3-harmony')

it('tempo, key and chords', () => {
  let exact = 0
  let octave = 0
  let key = 0
  let related = 0
  let time = 0
  let right = 0
  let root = 0
  for (const { id, a } of guitar) {
    const { x, sr } = wavOf(id)
    const t = estimateTempo(x, sr).bpm
    const near = (b: number) => Math.abs(t / b - 1) < 0.04
    if (near(a.tempo)) exact++
    else if (near(a.tempo * 2) || near(a.tempo / 2)) octave++
    const c = chroma(x, sr)
    const k = estimateKey(c)
    const [tonic, mode] = a.key.split(':') as [string, string]
    const m = mode.startsWith('min') ? 'minor' : 'major'
    if (k.root === pcOf(tonic) && k.mode === m) key++
    else if (
      (k.mode !== m && k.root === (pcOf(tonic) + (m === 'major' ? 9 : 3)) % 12) ||
      (k.mode === m && [5, 7].includes((k.root - pcOf(tonic) + 12) % 12))
    )
      related++
    if (a.kind !== 'comp') continue
    const got = detectChords(c)
    const ref = a.chords[0]!
    for (let s = 0.05; s < x.length / sr; s += 0.1) {
      const r = ref.find(([b, d]) => s >= b && s < b + d)
      if (!r || r[2] === 'N') continue
      time++
      const g = got.find((q) => s >= q.start && s < q.end)
      if (!g) continue
      const [rr, q = ''] = r[2].split(':') as [string, string?]
      if (g.root !== pcOf(rr)) continue
      root++
      const minor = /^(min|hdim|dim)/.test(q)
      if (/^(min|dim|hdim|m7b5)/.test(g.type) === minor) right++
    }
  }
  const n = guitar.length
  add('Tempo within 4%', pct(exact, n), `${n} takes without drums`)
  add('Tempo at half or double', pct(octave, n), 'the app offers both as alternatives')
  add('Key exactly right', pct(key, n), `${n} takes`)
  add('Key a close relative', pct(related, n), 'relative minor or major, or a fifth away')
  add('Chord root right', pct(root, time), `${comps.length} accompaniments, share of time`)
  add(
    'Chord root and major or minor right',
    pct(right, time),
    'against the chord sheet the players were given',
  )
  expect((exact + octave) / n).toBeGreaterThan(0.6)
})
