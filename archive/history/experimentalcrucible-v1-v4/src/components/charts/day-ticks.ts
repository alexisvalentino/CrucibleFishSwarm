/**
 * Day ticks shared by the three charts so they line up: evenly spaced, and always
 * including the first and last visible day (D07 at 7D, D14 at 14D).
 */
export function dayTicks(lo: number, hi: number): number[] {
  const span = hi - lo
  const step = span > 14 ? 5 : span > 6 ? 2 : 1
  const ticks: number[] = []
  for (let d = lo; d <= hi; d += step) ticks.push(d)
  // Always end on the last day; drop the regular tick before it when the two would crowd.
  if (ticks[ticks.length - 1] !== hi) {
    if (ticks.length > 1 && hi - ticks[ticks.length - 1] < Math.max(2, step * 0.6)) ticks.pop()
    ticks.push(hi)
  }
  return ticks
}

export const dayLabel = (d: number) => `D${String(d).padStart(2, '0')}`

/** Visible day range for a chart: the zoom if set, else 0 to the window. */
export const visibleDays = (window: number, zoom?: [number, number]): [number, number] => {
  const [lo, hi] = zoom ?? [0, window]
  return [lo, Math.min(hi, window)]
}
