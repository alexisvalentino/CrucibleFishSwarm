import { useMemo, useState } from 'react'
import { Slider } from '@/components/ui/slider'
import { DRIVERS } from '@/engine/drivers'
import type { DriverImpact, EffectKey } from '@/engine/types'
import { RotateCcw } from 'lucide-react'
import { cn, signedPts } from '@/lib/utils'

/** Cohort-movement outcomes, and the sign that means "good for adoption". */
const OUTCOMES: Array<{ id: string; label: string; keys: Array<[EffectKey, 1 | -1]> }> = [
  { id: 'aware', label: 'Awareness', keys: [['aware', 1], ['womPositive', 1]] },
  { id: 'trial', label: 'Trial', keys: [['try', 1]] },
  { id: 'activate', label: 'Activation', keys: [['adopt', 1], ['dropTrial', -1]] },
  { id: 'paid', label: 'Paid', keys: [['pay', 1]] },
  { id: 'retain', label: 'Retention', keys: [['lapse', -1], ['churn', -1], ['womFriction', -1]] },
]

const W = 500
const COL = { src: 46, drv: 238, out: 446 }
const NODE_H = 20

/**
 * Offer → driver → cohort movement. Edge width is proportional to
 * |effect × sensitivity|; blue edges help adoption, grey/red edges hurt it.
 */
export function DriverDag({
  drivers,
  onSensitivity,
  onReset,
  disabled,
}: {
  drivers: DriverImpact[]
  onSensitivity: (id: string, v: number) => void
  onReset?: () => void
  disabled?: boolean
}) {
  const changed = drivers.some((d) => d.sensitivity !== 1)
  const [sel, setSel] = useState<string>()
  const [hover, setHover] = useState<string>()
  const focus = hover ?? sel

  const layout = useMemo(() => {
    const n = drivers.length
    const H = Math.max(200, n * (NODE_H + 6) + 24)
    const yDrv = (i: number) => 14 + i * ((H - 28 - NODE_H) / Math.max(1, n - 1))
    const yOut = (i: number) => 22 + i * ((H - 44 - NODE_H) / (OUTCOMES.length - 1))
    const ySrc = [H / 2 - NODE_H / 2]
    const ordered = [...drivers].sort((a, b) => b.impact - a.impact)
    const edges: Array<{ d: string; from: string; to: string; w: number; good: boolean }> = []
    ordered.forEach((dr, i) => {
      const def = DRIVERS.find((x) => x.id === dr.id)!
      // Source → driver edges carry the realised impact.
      ySrc.forEach((sy) => {
        edges.push({
          from: 'offer',
          to: dr.id,
          d: curve(COL.src + 44, sy + NODE_H / 2, COL.drv - 76, yDrv(i) + NODE_H / 2),
          w: 0.6 + Math.min(4, Math.abs(dr.impact) * 40),
          good: dr.impact >= 0,
        })
      })
      OUTCOMES.forEach((o, oi) => {
        let eff = 0
        for (const [k, sign] of o.keys) eff += (def.effects[k] ?? 0) * sign
        if (!eff) return
        const s = dr.sensitivity
        edges.push({
          from: dr.id,
          to: o.id,
          d: curve(COL.drv + 76, yDrv(i) + NODE_H / 2, COL.out - 50, yOut(oi) + NODE_H / 2),
          w: 0.6 + Math.abs(eff) * s * 4,
          good: eff > 0,
        })
      })
    })
    return { H, yDrv, yOut, ySrc, ordered, edges }
  }, [drivers])

  const selected = drivers.find((d) => d.id === sel)
  const lit = (e: { from: string; to: string }) => !focus || e.from === focus || e.to === focus

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto">
        <svg viewBox={`0 0 ${W} ${layout.H}`} className="block w-full" role="img" aria-label="Causal driver graph">
          {layout.edges.map((e, i) => (
            <path
              key={i}
              d={e.d}
              fill="none"
              stroke={e.good ? '#2962FF' : '#F23645'}
              strokeOpacity={lit(e) ? (e.good ? 0.55 : 0.45) : 0.06}
              strokeWidth={e.w}
              className="transition-[stroke-opacity] duration-150"
            />
          ))}
          {layout.ySrc.map((y, i) => (
            <Node key={i} x={COL.src} y={y} w={88} label="Offer" kind="src" dim={!!focus && focus !== 'offer'} />
          ))}
          {layout.ordered.map((d, i) => (
            <g
              key={d.id}
              onMouseEnter={() => setHover(d.id)}
              onMouseLeave={() => setHover(undefined)}
              onClick={() => setSel((s) => (s === d.id ? undefined : d.id))}
              className="cursor-pointer"
              role="button"
              tabIndex={0}
              aria-label={`${d.label}, ${signedPts(d.impact)}`}
              onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && setSel((s) => (s === d.id ? undefined : d.id))}
            >
              <Node
                x={COL.drv}
                y={layout.yDrv(i)}
                w={152}
                label={d.label}
                value={signedPts(d.impact).replace(' pts', '')}
                good={d.impact >= 0}
                kind="drv"
                active={sel === d.id}
                dim={!!focus && focus !== d.id && !layout.edges.some((e) => lit(e) && (e.from === d.id || e.to === d.id))}
              />
            </g>
          ))}
          {OUTCOMES.map((o, i) => (
            <g key={o.id} onMouseEnter={() => setHover(o.id)} onMouseLeave={() => setHover(undefined)}>
              <Node x={COL.out} y={layout.yOut(i)} w={100} label={o.label} kind="out" dim={!!focus && !layout.edges.some((e) => lit(e) && e.to === o.id)} />
            </g>
          ))}
        </svg>
      </div>
      {(selected || (changed && onReset)) && (
      <div className="flex h-9 shrink-0 items-center gap-3 border-t border-tv-border px-3 text-[11px]">
        {selected ? (
          <>
            <span className="w-32 truncate font-semibold text-tv-ink">{selected.label}</span>
            <Slider
              value={[selected.sensitivity]}
              min={0}
              max={2}
              step={0.1}
              disabled={disabled}
              onValueChange={([v]) => onSensitivity(selected.id, v)}
              aria-label={`${selected.label} sensitivity`}
              className="max-w-48 [&_[data-slot=slider-thumb]]:size-3 [&_[data-slot=slider-track]]:h-1"
            />
            <span className="num w-8 text-tv-ink-3">{selected.sensitivity.toFixed(1)}×</span>
            <span className={cn('num ml-auto font-semibold', selected.impact >= 0 ? 'text-tv-up' : 'text-tv-down')}>{signedPts(selected.impact)}</span>
          </>
        ) : null}
        {changed && onReset && (
          <button type="button" onClick={onReset} className="ml-1 flex shrink-0 items-center gap-1 rounded px-1.5 py-1 text-tv-blue hover:bg-tv-blue-tint" aria-label="Reset all sensitivities" title="Reset all sensitivities">
            <RotateCcw className="size-3" /> Reset
          </button>
        )}
      </div>
      )}
    </div>
  )
}

function curve(x1: number, y1: number, x2: number, y2: number) {
  const mx = (x1 + x2) / 2
  return `M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}`
}

function Node({
  x,
  y,
  w,
  label,
  value,
  good,
  kind,
  active,
  dim,
}: {
  x: number
  y: number
  w: number
  label: string
  value?: string
  good?: boolean
  kind: 'src' | 'drv' | 'out'
  active?: boolean
  dim?: boolean
}) {
  const fill = kind === 'src' ? '#131722' : active ? '#EBF2FF' : '#FFFFFF'
  const stroke = active ? '#2962FF' : kind === 'src' ? '#131722' : '#E0E3EB'
  return (
    <g transform={`translate(${x - w / 2},${y})`} opacity={dim ? 0.35 : 1} className="transition-opacity duration-150">
      <rect width={w} height={NODE_H} rx={3} fill={fill} stroke={stroke} strokeWidth={active ? 1.5 : 1} />
      <text x={8} y={13.5} fontSize={11} fontFamily="Inter Variable" fontWeight={kind === 'drv' ? 500 : 600} fill={kind === 'src' ? '#fff' : '#131722'}>
        {label}
      </text>
      {value && (
        <text x={w - 6} y={13.5} textAnchor="end" fontSize={11} fontFamily="JetBrains Mono Variable" fontWeight={600} fill={good ? '#089981' : '#F23645'}>
          {value}
        </text>
      )}
    </g>
  )
}
