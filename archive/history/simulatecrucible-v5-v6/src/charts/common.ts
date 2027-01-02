// Shared semantic chart styling. Color carries data meaning; the surrounding workspace stays restrained.
import type { ChartResult, ChartType } from './spec'
import { CHART_INFO } from './spec'

export type Opt = Record<string, unknown>

export const C = {
  blue: '#1f77b4',
  blueSoft: '#6baed6',
  blueFaint: '#c6dbef',
  teal: '#17becf',
  navy: '#0b3d5c',
  amber: '#ff7f0e',
  red: '#d62728',
  green: '#2ca02c',
  gray: '#7f7f7f',
  ink: '#1f2937',
  muted: '#536174',
}

export const STATE_COLOR: Record<string, string> = {
  unaware: '#c7c7c7', heard: '#9ecae1', trying: '#6baed6', using: '#17becf', paying: '#2ca02c', stopped: '#ff7f0e', left: '#d62728',
}

export const ARCH_COLOR = ['#1f77b4', '#2ca02c', '#ff7f0e', '#9467bd', '#e377c2']
export const SERIES_COLOR = ['#1f77b4', '#ff7f0e', '#2ca02c', '#d62728', '#9467bd', '#8c564b', '#e377c2', '#7f7f7f', '#bcbd22', '#17becf']

export const pct = (x: number, d = 1) => Number((x * 100).toFixed(d))

export const baseOption = (extra: Opt = {}): Opt => ({
  animation: false,
  color: SERIES_COLOR,
  textStyle: { fontFamily: '"Space Grotesk", "Chakra Petch", "JetBrains Mono", monospace', color: C.ink },
  grid: { left: 52, right: 24, top: 60, bottom: 44, containLabel: true },
  tooltip: { trigger: 'axis', confine: true },
  legend: { top: 4, textStyle: { color: C.muted, fontFamily: '"Share Tech Mono", "JetBrains Mono", monospace' }, itemWidth: 14, itemHeight: 8 },
  ...extra,
})

export const valueAxis = (name?: string, suffix = ''): Opt => ({
  type: 'value', name, nameTextStyle: { color: C.muted, fontFamily: '"Chakra Petch", "Share Tech Mono", monospace' }, axisLabel: { color: C.muted, fontFamily: '"JetBrains Mono", "Share Tech Mono", monospace', formatter: `{value}${suffix}` },
  splitLine: { lineStyle: { color: '#eef2f7' } },
})

/** Horizontal value axis: the name sits under the axis so it is never cut off at the right edge. */
export const xValueAxis = (name?: string, suffix = ''): Opt => ({ ...valueAxis(name, suffix), nameLocation: 'middle', nameGap: 30 })

export const catAxis = (data: Array<string | number>, extra: Opt = {}): Opt => ({
  type: 'category', data, axisLabel: { color: C.muted, fontFamily: '"Space Grotesk", "Share Tech Mono", monospace', ...(extra.axisLabel as Opt | undefined) }, axisLine: { lineStyle: { color: C.gray } }, ...extra,
})

/** JSON turns -0 into 0, so a chart would change in transit. Replace -0 everywhere; leave everything else (including any function) untouched. */
const noNegZero = <T,>(v: T): T => {
  if (typeof v === 'number') return (Object.is(v, -0) ? 0 : v) as T
  if (Array.isArray(v)) return v.map(noNegZero) as T
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v as object).map(([k, x]) => [k, noNegZero(x)])) as T
  return v
}

export function result(type: ChartType, over: { title?: string; option: Opt; source: string[]; caveat: string; columns: string[]; rows: Array<Array<string | number>> }): ChartResult {
  const info = CHART_INFO[type]
  return { type, title: over.title ?? info.title, question: info.question, badge: info.badge, option: noNegZero(over.option), source: over.source, caveat: over.caveat, table: { columns: over.columns, rows: noNegZero(over.rows) } }
}

export const CAVEAT = {
  sim: 'A simulation with hand-set rates. It shows what the model does, not what customers will do.',
  written: 'Written by a language model from the brief. It tends to land near the same share whatever the idea; read the stories, not the percentages.',
  fitted: 'Fitted on 158 purposively chosen Southeast Asian launches. It ranks ideas against that set; it is not the chance of success.',
}

