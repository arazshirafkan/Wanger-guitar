/** Band-limited resampling with a Kaiser-windowed sinc read from an oversampled table. */
const ZEROS = 24
const TABLE_RES = 512
let table: Float32Array | null = null

function bessel0(x: number): number {
  let sum = 1
  let term = 1
  for (let k = 1; k < 30; k++) {
    term *= (x / (2 * k)) ** 2
    sum += term
  }
  return sum
}

function sincTable(): Float32Array {
  if (table) return table
  table = new Float32Array(ZEROS * TABLE_RES + 2)
  const beta = 9
  for (let i = 0; i <= ZEROS * TABLE_RES; i++) {
    const t = i / TABLE_RES
    const s = t === 0 ? 1 : Math.sin(Math.PI * t) / (Math.PI * t)
    table[i] = (s * bessel0(beta * Math.sqrt(Math.max(0, 1 - (t / ZEROS) ** 2)))) / bessel0(beta)
  }
  return table
}

/** Resample by reading the input at `1/ratio` steps; ratio = output rate / input rate. */
export function resampleRatio(
  x: Float32Array,
  ratio: number,
  outLength = Math.round(x.length * ratio),
): Float32Array {
  if (ratio === 1 && outLength === x.length) return x.slice()
  const tab = sincTable()
  const cutoff = Math.min(1, ratio) * (ratio < 1 ? 0.97 : 1)
  const reach = ZEROS / cutoff
  const out = new Float32Array(outLength)
  const step = 1 / ratio
  for (let i = 0; i < outLength; i++) {
    const pos = i * step
    const from = Math.max(0, Math.ceil(pos - reach))
    const to = Math.min(x.length - 1, Math.floor(pos + reach))
    let acc = 0
    for (let j = from; j <= to; j++) {
      const t = Math.abs(j - pos) * cutoff * TABLE_RES
      const k = t | 0
      const f = t - k
      acc += x[j]! * (tab[k]! + (tab[k + 1]! - tab[k]!) * f)
    }
    out[i] = acc * cutoff
  }
  return out
}

export function resample(x: Float32Array, from: number, to: number): Float32Array {
  return from === to ? x : resampleRatio(x, to / from)
}
