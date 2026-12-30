import { useEffect, useMemo, useRef } from 'react'
import { SEGMENTS, STATES, type EnsembleResult, type Segment, type State } from '@/engine/types'
import { stateAt } from '@/engine/replay'
import { STATE_COLOR } from './state-flow'

const ORDER: State[] = ['paying', 'using', 'trying', 'heard', 'unaware', 'stopped', 'left']
const DOT = 9
const GAP = 3

/**
 * Every simulated customer of the first seed as one dot, in rows by group. Each dot is coloured by where that
 * customer was on `day`, rebuilt from the run's own move log, so this shows the run and adds nothing to it.
 * Drawn on a canvas: 100 to 400 dots redrawn on every playback frame would be slow as separate elements.
 */
export function CustomerGrid({ result, day }: { result: EnsembleResult; day: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const rows = useMemo(
    () =>
      SEGMENTS.map((seg) => ({ seg, people: result.profiles.filter((p) => p.segment === seg) })).filter((r) => r.people.length > 0) as Array<{
        seg: Segment
        people: EnsembleResult['profiles']
      }>,
    [result.profiles],
  )
  const perRow = 25
  const counts = useMemo(() => {
    const out = Object.fromEntries(STATES.map((s) => [s, 0])) as Record<State, number>
    for (const { people } of rows) for (const p of people) out[stateAt(p, day)]++
    return out
  }, [rows, day])

  const width = perRow * (DOT + GAP)
  const height = rows.reduce((h, r) => h + Math.ceil(r.people.length / perRow), 0) * (DOT + GAP) + rows.length * 14

  useEffect(() => {
    const c = ref.current
    if (!c) return
    const dpr = globalThis.devicePixelRatio || 1
    c.width = width * dpr
    c.height = height * dpr
    const g = c.getContext('2d')
    if (!g) return
    g.setTransform(dpr, 0, 0, dpr, 0, 0)
    g.clearRect(0, 0, width, height)
    g.font = '10px Inter Variable, sans-serif'
    g.textBaseline = 'top'
    let y = 0
    for (const { seg, people } of rows) {
      g.fillStyle = '#6A6D78'
      g.fillText(seg, 0, y)
      y += 14
      people.forEach((p, i) => {
        const s = stateAt(p, day)
        const x = (i % perRow) * (DOT + GAP)
        const yy = y + Math.floor(i / perRow) * (DOT + GAP)
        g.fillStyle = STATE_COLOR[s]
        g.beginPath()
        g.arc(x + DOT / 2, yy + DOT / 2, DOT / 2, 0, Math.PI * 2)
        g.fill()
        if (s === 'unaware') {
          g.strokeStyle = '#D5DAE6'
          g.lineWidth = 1
          g.stroke()
        }
      })
      y += Math.ceil(people.length / perRow) * (DOT + GAP)
    }
  }, [rows, day, width, height])

  const summary = ORDER.filter((s) => counts[s] > 0)
    .map((s) => `${counts[s]} ${s}`)
    .join(', ')

  return (
    <div className="flex h-full min-h-0 flex-col gap-1.5 overflow-auto px-2 pb-2" data-testid="customer-grid">
      <canvas ref={ref} style={{ width, height, maxWidth: '100%' }} role="img" aria-label={`Day ${day}: ${summary}`} className="shrink-0" />
      <div className="flex flex-wrap gap-x-2.5 gap-y-0.5 text-[11px] text-tv-ink-2">
        {ORDER.map((s) => (
          <span key={s} className="flex items-center gap-1">
            <span className="size-2 rounded-full border border-black/10" style={{ background: STATE_COLOR[s] }} />
            {s} <span className="num text-tv-ink-3">{counts[s]}</span>
          </span>
        ))}
      </div>
      <p className="text-[11px] text-tv-ink-3">One of the {result.config.seeds} repeats, shown customer by customer. The chart above uses all of them.</p>
    </div>
  )
}
