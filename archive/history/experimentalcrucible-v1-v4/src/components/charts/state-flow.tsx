import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { STATES, type EnsembleResult } from '@/engine/types'
import { dayLabel, dayTicks, visibleDays } from './day-ticks'

/** Blue-to-slate ramp from engaged to gone. Order matches stacking (bottom first). */
export const STATE_COLOR: Record<(typeof STATES)[number], string> = {
  paying: '#1E3FCC',
  using: '#2962FF',
  trying: '#7EA2FF',
  heard: '#C7D6FF',
  unaware: '#EEF1F7',
  stopped: '#B2B5BE',
  left: '#787B86',
}
const ORDER = ['paying', 'using', 'trying', 'heard', 'unaware', 'stopped', 'left'] as const

export function StateFlow({ result, window, zoom }: { result: EnsembleResult; window: number; zoom?: [number, number] }) {
  const [lo, hi] = visibleDays(window, zoom)
  const data = result.series.filter((p) => p.day >= lo && p.day <= hi).map((p) => ({ day: p.day, ...p.shares }))
  return (
    <div className="flex h-full flex-col">
      <div className="flex shrink-0 flex-wrap gap-x-2.5 gap-y-0.5 px-2 pb-1 text-[11px] text-tv-ink-2">
        {ORDER.map((s) => (
          <span key={s} className="flex items-center gap-1">
            <span className="size-2 rounded-[1px] border border-black/5" style={{ background: STATE_COLOR[s] }} />
            {s}
          </span>
        ))}
      </div>
      <div className="min-h-0 flex-1">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={data} margin={{ top: 2, right: 0, bottom: 0, left: 4 }} stackOffset="expand">
            <CartesianGrid stroke="#F0F3FA" vertical={false} />
            <XAxis
              dataKey="day"
              type="number"
              domain={[lo, hi]}
              ticks={dayTicks(lo, hi)}
              interval={0}
              tickFormatter={dayLabel}
              tick={{ fontSize: 11, fill: '#6A6D78', fontFamily: 'JetBrains Mono Variable' }}
              axisLine={{ stroke: '#E0E3EB' }}
              tickLine={false}
              height={20}
            />
            <YAxis
              orientation="right"
              tickFormatter={(v: number) => `${Math.round(v * 100)}%`}
              tick={{ fontSize: 11, fill: '#6A6D78', fontFamily: 'JetBrains Mono Variable' }}
              axisLine={{ stroke: '#E0E3EB' }}
              tickLine={false}
              width={36}
              ticks={[0, 0.25, 0.5, 0.75, 1]}
            />
            <Tooltip
              isAnimationActive={false}
              contentStyle={{ fontSize: 11, border: '1px solid #E0E3EB', borderRadius: 2, fontFamily: 'JetBrains Mono Variable', padding: '6px 8px' }}
              labelFormatter={(d) => `Day ${String(d).padStart(2, '0')}`}
              formatter={(v, name) => [`${(Number(v) * 100).toFixed(1)}%`, name]}
              itemSorter={() => 0}
            />
            {ORDER.map((s) => (
              <Area key={s} dataKey={s} stackId="1" type="monotone" stroke="none" fill={STATE_COLOR[s]} fillOpacity={1} isAnimationActive={false} />
            ))}
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </div>
  )
}
