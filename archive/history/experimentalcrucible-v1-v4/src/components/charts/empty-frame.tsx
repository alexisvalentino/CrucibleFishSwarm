import { CartesianGrid, ComposedChart, Line, ResponsiveContainer, XAxis, YAxis } from 'recharts'
import { dayLabel, dayTicks } from './day-ticks'

/**
 * Chart frame shown before the first run: the real day axis and gridlines, with no series.
 * Deliberately no zero line, so an empty chart never reads as "0% adoption".
 */
export function EmptyFrame({ window, from = 0, yTicks = [0, 1, 2, 3, 4], yLabel = () => '' }: { window: number; from?: number; yTicks?: number[]; yLabel?: (v: number) => string }) {
  const data = Array.from({ length: window - from + 1 }, (_, i) => ({ day: from + i }))
  return (
    <ResponsiveContainer width="100%" height="100%">
      <ComposedChart data={data} margin={{ top: 6, right: 0, bottom: 0, left: 4 }}>
        <CartesianGrid stroke="#F0F3FA" vertical={false} />
        <XAxis
          dataKey="day"
          type="number"
          domain={[from, window]}
          ticks={dayTicks(from, window)}
          interval={0}
          tickFormatter={dayLabel}
          tick={{ fontSize: 11, fill: '#9598A1', fontFamily: 'JetBrains Mono Variable' }}
          axisLine={{ stroke: '#E0E3EB' }}
          tickLine={false}
          height={20}
        />
        <YAxis
          orientation="right"
          type="number"
          domain={[yTicks[0], yTicks[yTicks.length - 1]]}
          ticks={yTicks}
          tickFormatter={yLabel}
          tick={{ fontSize: 11, fill: '#9598A1', fontFamily: 'JetBrains Mono Variable' }}
          axisLine={{ stroke: '#E0E3EB' }}
          tickLine={false}
          width={36}
          allowDataOverflow
        />
        {/* No values: Recharts only builds the y scale when a series uses the axis. Draws nothing. */}
        <Line dataKey="none" stroke="transparent" dot={false} activeDot={false} isAnimationActive={false} />
      </ComposedChart>
    </ResponsiveContainer>
  )
}
