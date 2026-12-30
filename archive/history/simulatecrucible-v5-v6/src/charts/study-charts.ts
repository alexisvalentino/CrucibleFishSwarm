import { studyReport, type AdaptiveStudy } from '../core/adaptive-study'
import type { RunRecord } from '../core/types'
import type { ChartResult, ChartSpec, ChartType } from './spec'
import { baseOption, C, SERIES_COLOR, catAxis, pct, result, xValueAxis } from './common'

export const STUDY_CHARTS = ['study_metrics', 'study_paths', 'study_locations', 'study_segments', 'study_channels', 'study_timing', 'study_topics'] as const
export type StudyChartType = typeof STUDY_CHARTS[number]
export const isStudyChart = (type: string): type is StudyChartType => (STUDY_CHARTS as readonly string[]).includes(type)
const caveat = 'Synthetic journeys use the study assumptions. Counts and shares describe the simulation and do not measure real customers.'
const colors = SERIES_COLOR

export function studyChartReason(r: RunRecord, type: StudyChartType): string | undefined {
  const s = r.adaptiveStudy
  if (!s || s.status !== 'complete') return 'Complete the customer behavior study first.'
  if (type === 'study_segments' && !s.plan.segments.length) return 'The study has no customer groups.'
  if (type === 'study_topics' && !s.plan.topics.length) return 'The study has no contact topics.'
  return undefined
}

function selectedMetric(s: AdaptiveStudy, spec: ChartSpec) {
  const id = spec.options.metric ?? (s.plan.metrics.some(m => m.id === 'resolvedShare') ? 'resolvedShare' : s.plan.metrics[0].id)
  const metric = s.plan.metrics.find(m => m.id === id)
  if (!metric) throw new Error(`Unknown study metric ${id}`)
  return metric
}

export function studyChart(r: RunRecord, spec: ChartSpec & { type: StudyChartType }): ChartResult {
  const reason = studyChartReason(r, spec.type)
  if (reason) throw new Error(reason)
  const s = r.adaptiveStudy!, report = studyReport(s).results!
  const source = ['adaptiveStudy.plan', 'adaptiveStudy.profiles', 'adaptiveStudy.journeys']
  const horizontal = (type: ChartType, labels: string[], values: Array<number | null>, columns: string[], rows: Array<Array<string | number>>, axis: string, title?: string): ChartResult => {
    const option = baseOption({
      grid: { left: 12, right: 35, top: 16, bottom: 28, containLabel: true },
      legend: { show: false },
      tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' }, confine: true },
      xAxis: xValueAxis(axis, axis.includes('%') ? '%' : ''),
      yAxis: catAxis(labels, { inverse: true }),
      series: [{ type: 'bar', barMaxWidth: 24, data: values.map((value, i) => ({ value, itemStyle: { color: colors[i % colors.length], borderRadius: [0, 5, 5, 0] } })) }],
    })
    return result(type, { title, option, source, caveat, columns, rows })
  }
  if (spec.type === 'study_metrics') {
    return horizontal(spec.type, report.metrics.map(m => m.label), report.metrics.map(m => m.share === null ? null : pct(m.share)),
      ['Outcome', 'Count', 'Eligible', 'Share %'], report.metrics.map(m => [m.label, m.count, m.denominator, m.share === null ? '—' : pct(m.share)]), 'Share %')
  }
  if (spec.type === 'study_paths') {
    const labels = new Map(s.plan.nodes.map(n => [n.id, n.label]))
    const shortLabels: Record<string, string> = s.plan.ideaName.toLowerCase() === 'ask jojo' ? {
      reached: 'Reached', opened: 'Opened', ignored: 'Did not open', support: 'Support request', status: 'Repair status',
      repair: 'New repair', warranty: 'Warranty', review: 'Response reviewed', handoff: 'Human handoff',
      resolved: 'Useful outcome', returned: 'Returned', finished: 'Finished', unresolved: 'Unresolved',
      productInquiry: 'Product inquiry', qualified: 'Follow-up',
    } : {}
    const short = (id: string) => {
      const label = shortLabels[id] ?? labels.get(id) ?? id
      return label.length > 22 ? label.slice(0, 20).replace(/\s+\S*$/, '') + '…' : label
    }
    const used = new Set<string>(), links = new Map<string, { source: string; target: string; value: number }>()
    for (const j of s.journeys) {
      j.events.forEach(id => used.add(id))
      for (let i = 1; i < j.events.length; i++) {
        const from = j.events[i - 1], to = j.events[i], key = `${from}/${to}`
        const link = links.get(key) ?? { source: from, target: to, value: 0 }
        link.value++; links.set(key, link)
      }
    }
    const edges = [...links.values()]
    const depth = new Map<string, number>([[s.plan.start, 0]])
    for (let i = 0; i < s.plan.nodes.length; i++) for (const e of edges) {
      const from = depth.get(e.source)
      if (from !== undefined) depth.set(e.target, Math.max(depth.get(e.target) ?? 0, from + 1))
    }
    return result(spec.type, { option: baseOption({ legend: { show: false }, tooltip: { trigger: 'item', confine: true },
      series: [{ type: 'sankey', top: 18, bottom: 18, left: 24, right: 120, nodeWidth: 11, nodeGap: 22, layoutIterations: 32,
        label: { color: C.ink, fontSize: 11, distance: 5 }, lineStyle: { color: 'source', opacity: 0.32, curveness: 0.5 },
        data: [...used].map((id, i) => ({ name: id, depth: depth.get(id) ?? 0,
          label: { formatter: short(id), position: 'right' },
          itemStyle: { color: colors[i % colors.length] } })), links: edges }] }),
      source, caveat, columns: ['From', 'To', 'Journeys'], rows: edges.map(e => [labels.get(e.source) ?? e.source, labels.get(e.target) ?? e.target, e.value]) })
  }
  if (spec.type === 'study_timing') {
    const days = [...new Set(s.journeys.map(j => j.elapsedDays))].sort((a, b) => a - b)
    const rows = days.map(day => [day, s.journeys.filter(j => j.elapsedDays === day).length] as [number, number])
    return horizontal(spec.type, days.map(d => `Day ${d}`), rows.map(r => r[1]), ['End day', 'Journeys'], rows, 'Journeys')
  }
  if (spec.type === 'study_topics') {
    return horizontal(spec.type, report.topics.map(t => t.label), report.topics.map(t => t.count), ['Topic', 'Journeys'], report.topics.map(t => [t.label, t.count]), 'Journeys')
  }
  const metric = selectedMetric(s, spec)
  let groups: typeof report.byLocation
  let fieldLabel: string
  if (spec.type === 'study_locations') { groups = report.byLocation; fieldLabel = 'Location' }
  else if (spec.type === 'study_channels') { groups = report.byChannel; fieldLabel = 'Channel' }
  else {
    const field = spec.options.field ?? s.plan.segments[0].field
    const segment = report.bySegment.find(x => x.field === field)
    if (!segment) throw new Error(`Unknown study segment ${field}`)
    groups = segment.groups; fieldLabel = segment.label
  }
  const rows = groups.map(g => ({ label: g.label, metric: g.metrics.find(m => m.id === metric.id)! }))
  return horizontal(spec.type, rows.map(g => g.label), rows.map(g => g.metric.share === null ? null : pct(g.metric.share)),
    [fieldLabel, 'Count', 'Eligible', 'Share %'], rows.map(g => [g.label, g.metric.count, g.metric.denominator, g.metric.share === null ? '—' : pct(g.metric.share)]), 'Share %',
    `${fieldLabel} · ${metric.label}`)
}
