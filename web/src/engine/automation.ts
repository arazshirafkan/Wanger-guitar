import type { AutomationPoint } from './types'

/** Linear interpolation between points sorted by time; holds the end values outside. */
export function valueAt(points: AutomationPoint[], t: number): number {
  const n = points.length
  if (!n) return 0
  if (t <= points[0]!.time) return points[0]!.value
  if (t >= points[n - 1]!.time) return points[n - 1]!.value
  let lo = 0
  let hi = n - 1
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1
    if (points[m]!.time <= t) lo = m
    else hi = m
  }
  const a = points[lo]!
  const b = points[hi]!
  return b.time === a.time ? b.value : a.value + ((b.value - a.value) * (t - a.time)) / (b.time - a.time)
}
