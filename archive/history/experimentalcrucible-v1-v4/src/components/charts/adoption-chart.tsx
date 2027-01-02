import { useMemo, useState } from 'react'
import {
  Area,
  ReferenceArea,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceDot,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  type TooltipContentProps,
} from 'recharts'
import type { NameType, ValueType } from 'recharts/types/component/DefaultTooltipContent'
import type { EnsembleResult } from '@/engine/types'
import { pct } from '@/lib/utils'
import { dayLabel, dayTicks } from './day-ticks'

const C = {
  blue: '#2962FF',
  indigo: '#5B6EF5',
  grid: '#F0F3FA',
  axis: '#6A6D78',
  border: '#E0E3EB',
}

type Row = { day: number; p50?: number; band?: [number, number]; alt?: number; ghost?: number; pin?: number }

/** A line from another run drawn behind the main one: the last full Run, or a pinned scenario. */
export type RefLine = Array<{ day: number; p50: number }>

/** A what-if drawn over the run: median per day, from the day the change starts. */
export interface ChartWhatIf {
  fromDay: number
  label: string
  series: Array<{ day: number; p50: number }>
}

export function AdoptionChart({
  result,
  window,
  showBands,
  zoom,
  onZoom,
  whatIf,
  ghost,
  pinned,
  playDay,
}: {
  result: EnsembleResult
  window: number
  showBands: boolean
  zoom?: [number, number]
  onZoom?: (z: [number, number]) => void
  whatIf?: ChartWhatIf
  /** The last full Run, drawn faintly so a change shows what it moved. */
  ghost?: RefLine
  /** Scenario A, pinned by the founder. */
  pinned?: RefLine
  /** During playback: the line is drawn only up to this day. The axis stays fixed. */
  playDay?: number
}) {
  const [lo, hi] = zoom ?? [0, window]
  const full: Row[] = useMemo(
    () =>
      result.series
        .filter((p) => p.day >= lo && p.day <= Math.min(hi, window))
        .map((p) => {
          const alt = whatIf && p.day >= whatIf.fromDay ? whatIf.series.find((x) => x.day === p.day)?.p50 : undefined
          const g = ghost?.find((x) => x.day === p.day)?.p50
          const pn = pinned?.find((x) => x.day === p.day)?.p50
          return {
            day: p.day,
            p50: p.p50,
            band: [p.p10, p.p90] as [number, number],
            ...(alt !== undefined ? { alt } : {}),
            ...(g !== undefined ? { ghost: g } : {}),
            ...(pn !== undefined ? { pin: pn } : {}),
          }
        }),
    [result, window, lo, hi, whatIf, ghost, pinned],
  )
  // While playing, the lines stop at the playhead; the rows after it stay empty so the axis never moves.
  const data: Row[] = useMemo(
    () => (playDay === undefined ? full : full.map((d) => (d.day <= playDay ? d : { day: d.day, ...(d.ghost !== undefined ? { ghost: d.ghost } : {}), ...(d.pin !== undefined ? { pin: d.pin } : {}) }))),
    [full, playDay],
  )
  const shown = data.filter((d) => d.p50 !== undefined)
  const last = shown[shown.length - 1] as (Row & { p50: number }) | undefined
  // Fit the whole run (7D, 14D and zoomed views would otherwise sit flat at the bottom), not just what is drawn so far.
  const peak = Math.max(0, ...full.map((d) => Math.max(d.band?.[1] ?? 0, d.alt ?? 0, d.ghost ?? 0, d.pin ?? 0)))
  const yStep = peak <= 0.04 ? 0.01 : peak <= 0.09 ? 0.02 : peak <= 0.3 ? 0.05 : 0.1
  const yMax = Math.max(yStep * 2, Math.ceil((peak * 1.15) / yStep) * yStep)
  // Leave out axis labels the end-value tags would cover.
  const near = (v: number, at?: number) => at !== undefined && Math.abs(v - at) < yMax * 0.05
  const yTicks = Array.from({ length: Math.round(yMax / yStep) + 1 }, (_, i) => Math.round(i * yStep * 1000) / 1000).filter(
    (v) => !near(v, last?.p50),
  )
  const markers = result.markers.filter((m) => m.day >= lo && m.day <= Math.min(hi, window))

  // Drag across days to zoom.
  const [drag, setDrag] = useState<{ a: number; b: number }>()
  const dayOf = (st: { activeTooltipIndex?: number | string | null; activeLabel?: number | string } | null | undefined) => {
    const i = st?.activeTooltipIndex
    if (i !== undefined && i !== null && data[Number(i)]) return data[Number(i)].day
    // A first tap on a touch screen may arrive before the tooltip index is set.
    const l = Number(st?.activeLabel)
    return Number.isFinite(l) ? l : undefined
  }


  return (
    <div className="relative h-full cursor-crosshair touch-pan-y">
    <ResponsiveContainer width="100%" height="100%">
      <ComposedChart
        data={data}
        margin={{ top: 12, right: 0, bottom: 4, left: 18 }}
        onMouseDown={(st) => {
          const d = dayOf(st)
          if (d === undefined) return
          setDrag({ a: d, b: d })
        }}
        onMouseMove={(st) => {
          const d = dayOf(st)
          if (d !== undefined && drag) setDrag({ ...drag, b: d })
        }}
        onMouseLeave={() => {
          setDrag(undefined)
        }}
        onMouseUp={() => {
          if (drag && Math.abs(drag.b - drag.a) >= 2) onZoom?.([Math.min(drag.a, drag.b), Math.max(drag.a, drag.b)])
          setDrag(undefined)
        }}
      >
        <defs>
          <linearGradient id="band" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={C.blue} stopOpacity={0.16} />
            <stop offset="100%" stopColor={C.blue} stopOpacity={0.06} />
          </linearGradient>
        </defs>
        <CartesianGrid stroke={C.grid} vertical horizontal />
        <XAxis
          dataKey="day"
          type="number"
          domain={[lo, Math.min(hi, window)]}
          allowDataOverflow
          ticks={dayTicks(lo, Math.min(hi, window))}
          interval={0}
          tickFormatter={dayLabel}
          tick={{ fontSize: 11, fill: C.axis, fontFamily: 'JetBrains Mono Variable' }}
          axisLine={{ stroke: C.border }}
          tickLine={false}
          height={24}
        />
        <YAxis
          orientation="right"
          domain={[0, yMax]}
          ticks={yTicks}
          interval={0}
          tickFormatter={(v: number) => `${Math.round(v * 100)}%`}
          tick={{ fontSize: 11, fill: C.axis, fontFamily: 'JetBrains Mono Variable' }}
          axisLine={{ stroke: C.border }}
          tickLine={false}
          width={56}
        />
        <Tooltip
          content={(props) => <Crosshair {...props} />}
          cursor={{ stroke: '#9598A1', strokeDasharray: '4 4', strokeWidth: 1 }}
          isAnimationActive={false}
        />
        {showBands && (
          <Area
            dataKey="band"
            stroke="none"
            fill="url(#band)"
            type="monotone"
            isAnimationActive={false}
            activeDot={false}
          />
        )}
        <Line
          dataKey="p50"
          stroke={C.blue}
          strokeWidth={2.5}
          dot={false}
          type="monotone"
          isAnimationActive={false}
          activeDot={{ r: 4, fill: C.blue, stroke: '#fff', strokeWidth: 2 }}
        />
        {ghost && (
          <Line
            dataKey="ghost"
            name="Last full run"
            stroke={C.axis}
            strokeOpacity={0.55}
            strokeWidth={1.5}
            strokeDasharray="2 3"
            dot={false}
            type="monotone"
            connectNulls={false}
            isAnimationActive={false}
            activeDot={false}
          />
        )}
        {pinned && (
          <Line
            dataKey="pin"
            name="Pinned A"
            stroke="#B26A00"
            strokeWidth={2}
            dot={false}
            type="monotone"
            connectNulls={false}
            isAnimationActive={false}
            activeDot={{ r: 3, fill: '#B26A00', stroke: '#fff', strokeWidth: 2 }}
          />
        )}
        {playDay !== undefined && <ReferenceLine x={playDay} stroke={C.blue} strokeWidth={1.5} strokeOpacity={0.8} />}
        {whatIf && (
          <Line
            dataKey="alt"
            name={whatIf.label}
            stroke={C.indigo}
            strokeWidth={2}
            strokeDasharray="5 4"
            dot={false}
            type="monotone"
            connectNulls={false}
            isAnimationActive={false}
            activeDot={{ r: 3, fill: C.indigo, stroke: '#fff', strokeWidth: 2 }}
          />
        )}
        {markers.map((m) => (
          <ReferenceLine key={`${m.kind}${m.day}`} x={m.day} stroke={m.kind === 'S' ? C.blue : C.indigo} strokeOpacity={0.35} />
        ))}
        {markers.map((m) => (
          <ReferenceDot
            key={`d${m.kind}${m.day}`}
            x={m.day}
            y={0}
            r={0}
            label={(p: { viewBox?: { x?: number; y?: number } }) => <EventFlag {...p} kind={m.kind} title={m.label} />}
          />
        ))}
        {last && (
          <ReferenceLine
            y={last.p50}
            stroke={C.blue}
            strokeDasharray="2 3"
            strokeOpacity={0.6}
            label={(p: { viewBox?: { x?: number; y?: number; width?: number } }) => (
              <AxisTag {...p} value={last.p50} color={C.blue} />
            )}
          />
        )}
        {drag && drag.a !== drag.b && (
          <ReferenceArea x1={Math.min(drag.a, drag.b)} x2={Math.max(drag.a, drag.b)} fill={C.blue} fillOpacity={0.08} stroke={C.blue} strokeOpacity={0.3} />
        )}
      </ComposedChart>
    </ResponsiveContainer>
    </div>
  )
}

function AxisTag({ viewBox, value, color, dy = 0 }: { viewBox?: { x?: number; y?: number; width?: number }; value: number; color: string; dy?: number }) {
  const x = (viewBox?.x ?? 0) + (viewBox?.width ?? 0)
  const y = (viewBox?.y ?? 0) + dy
  return (
    <g transform={`translate(${x + 2},${y - 9})`}>
      <rect width={50} height={18} rx={2} fill={color} />
      <text x={25} y={12.5} textAnchor="middle" fill="#fff" fontSize={11} fontFamily="JetBrains Mono Variable" fontWeight={600}>
        {pct(value, 0)}
      </text>
    </g>
  )
}

function EventFlag({ viewBox, kind, title }: { viewBox?: { x?: number; y?: number }; kind: 'S' | 'W'; title: string }) {
  const x = viewBox?.x ?? 0
  const y = (viewBox?.y ?? 0) - 12
  const fill = kind === 'S' ? C.blue : '#fff'
  const ink = kind === 'S' ? '#fff' : C.indigo
  return (
    <g transform={`translate(${x},${y})`} style={{ cursor: 'help' }}>
      <title>{title}</title>
      <circle r={9} fill={fill} stroke={kind === 'S' ? C.blue : C.indigo} strokeWidth={1.5} />
      <text y={4} textAnchor="middle" fontSize={11} fontWeight={700} fill={ink} fontFamily="Inter Variable">
        {kind}
      </text>
    </g>
  )
}

function Crosshair({ active, payload, label }: Partial<Pick<TooltipContentProps<ValueType, NameType>, 'active' | 'payload' | 'label'>>) {
  if (!active || !payload?.length) return null
  const row = payload[0].payload as Row
  if (row.p50 === undefined || !row.band) return null
  return (
    <div className="rounded-sm border border-tv-border bg-white px-2.5 py-2 text-[11px] shadow-[0_4px_12px_rgba(19,23,34,0.08)]">
      <div className="num mb-1 font-semibold text-tv-ink">Day {String(label).padStart(2, '0')}</div>
      <dl className="num grid grid-cols-[auto_auto] gap-x-3 gap-y-0.5 text-tv-ink-2">
        <dt>P50</dt>
        <dd className="text-right font-semibold text-tv-blue">{pct(row.p50, 0)}</dd>
        <dt>P10–P90</dt>
        <dd className="text-right">
          {pct(row.band[0], 0)} – {pct(row.band[1], 0)}
        </dd>
        {row.ghost !== undefined && (
          <>
            <dt>Last full run</dt>
            <dd className="text-right">{pct(row.ghost, 0)}</dd>
          </>
        )}
        {row.pin !== undefined && (
          <>
            <dt>Pinned A</dt>
            <dd className="text-right font-semibold text-[#B26A00]">{pct(row.pin, 0)}</dd>
          </>
        )}
        {row.alt !== undefined && (
          <>
            <dt>What if</dt>
            <dd className="text-right font-semibold text-tv-indigo">{pct(row.alt, 0)}</dd>
          </>
        )}
      </dl>
    </div>
  )
}
