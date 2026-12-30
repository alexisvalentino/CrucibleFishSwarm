import { Bar, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import type { EnsembleResult } from '@/engine/types'
import { dayLabel, dayTicks, visibleDays } from './day-ticks'

export function FlowHistogram({ result, window, zoom }: { result: EnsembleResult; window: number; zoom?: [number, number] }) {
  const [lo, hi] = visibleDays(window, zoom)
  const from = Math.max(1, lo)
  const data = result.series
    .filter((p) => p.day >= from && p.day <= hi)
    .map((p) => ({ day: p.day, conv: p.conversions, churn: -p.churn, ma: p.netFlowMA }))
  return (
    <ResponsiveContainer width="100%" height="100%">
      <ComposedChart data={data} margin={{ top: 6, right: 0, bottom: 0, left: 4 }} stackOffset="sign">
        <CartesianGrid stroke="#F0F3FA" vertical={false} />
        <XAxis
          dataKey="day"
          type="number"
          domain={[from - 0.5, hi + 0.5]}
          ticks={dayTicks(from, hi)}
          interval={0}
          tickFormatter={dayLabel}
          tick={{ fontSize: 11, fill: '#6A6D78', fontFamily: 'JetBrains Mono Variable' }}
          axisLine={{ stroke: '#E0E3EB' }}
          tickLine={false}
          height={20}
        />
        <YAxis
          orientation="right"
          tick={{ fontSize: 11, fill: '#6A6D78', fontFamily: 'JetBrains Mono Variable' }}
          axisLine={{ stroke: '#E0E3EB' }}
          tickLine={false}
          width={36}
          allowDecimals={false}
        />
        <Tooltip
          isAnimationActive={false}
          cursor={{ fill: 'rgba(41,98,255,0.06)' }}
          contentStyle={{ fontSize: 11, border: '1px solid #E0E3EB', borderRadius: 2, fontFamily: 'JetBrains Mono Variable' }}
          labelFormatter={(d) => `Day ${String(d).padStart(2, '0')}`}
          formatter={(v, name) => [Math.abs(Number(v)).toFixed(1), name === 'conv' ? 'New active' : name === 'churn' ? 'Stopped' : 'Net 5D MA']}
        />
        <Bar dataKey="conv" stackId="f" fill="#2962FF" isAnimationActive={false} maxBarSize={10} />
        <Bar dataKey="churn" stackId="f" fill="#F23645" fillOpacity={0.85} isAnimationActive={false} maxBarSize={10} />
        <Line dataKey="ma" stroke="#131722" strokeWidth={1.25} dot={false} type="monotone" isAnimationActive={false} />
      </ComposedChart>
    </ResponsiveContainer>
  )
}
