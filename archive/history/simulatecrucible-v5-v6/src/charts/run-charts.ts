// Chart builders that read the rules simulation (RunRecord.result and quant). Values are copied from the run.
import { STATES, SEGMENTS } from '../engine/types'
import type { RunRecord } from '../core/types'
import type { ChartResult, ChartSpec } from './spec'
import { C, CAVEAT, STATE_COLOR, baseOption, catAxis, pct, result, valueAxis, xValueAxis } from './common'

const days = (r: RunRecord) => r.result.series.map((s) => s.day)

export function fan(r: RunRecord): ChartResult {
  const s = r.result.series
  const d = days(r)
  const lo = s.map((p) => pct(p.p10))
  const mid = s.map((p) => pct(p.p50))
  const hi = s.map((p) => pct(p.p90))
  const ar = r.result.assumptionRange
  // The band is two overlapping areas (p90 filled, p10 painted white over it), so the tooltip shows the real
  // p10, median and p90 values instead of a stacked difference.
  const option = baseOption({
    legend: { top: 4, textStyle: { color: C.muted }, itemWidth: 14, itemHeight: 8, data: ['high end (p90)', 'median', 'low end (p10)'] },
    xAxis: catAxis(d, { name: 'day', nameLocation: 'middle', nameGap: 28 }),
    yAxis: valueAxis('active', '%'),
    series: [
      { name: 'high end (p90)', type: 'line', data: hi, symbol: 'none', z: 1, lineStyle: { width: 1, color: C.blueSoft }, itemStyle: { color: C.blueSoft }, areaStyle: { color: C.blueFaint, opacity: 1 } },
      { name: 'low end (p10)', type: 'line', data: lo, symbol: 'none', z: 2, lineStyle: { width: 1, color: C.blueSoft }, itemStyle: { color: C.blueSoft }, areaStyle: { color: '#ffffff', opacity: 1 } },
      { name: 'median', type: 'line', data: mid, symbol: 'none', smooth: true, z: 3, lineStyle: { width: 3, color: C.blue }, itemStyle: { color: C.blue },
        markLine: ar ? { symbol: 'none', silent: true, lineStyle: { color: C.amber, type: 'dashed' }, label: { position: 'insideStartTop', formatter: 'high end if the rates are off', color: C.muted }, data: [{ yAxis: pct(ar.p90) }] } : undefined },
    ],
  })
  return result('fan', { option, source: ['result.series[].p10/p50/p90', 'result.assumptionRange'], caveat: CAVEAT.sim + ' The band shows random variation only; the dashed line is the high end if the hand-set rates are off.', columns: ['day', 'p10 %', 'p50 %', 'p90 %'], rows: s.map((p) => [p.day, pct(p.p10), pct(p.p50), pct(p.p90)]) })
}

export function statesArea(r: RunRecord, spec: ChartSpec): ChartResult {
  const s = r.result.series
  const percent = !!spec.options.percent
  const rows = s.map((p) => {
    const reached = percent ? Math.max(1e-9, 1 - p.shares.unaware) : 1
    return STATES.map((st) => (percent && st === 'unaware' ? 0 : pct(p.shares[st] / reached)))
  })
  const option = baseOption({
    xAxis: catAxis(days(r), { name: 'day', nameLocation: 'middle', nameGap: 28, boundaryGap: false }),
    yAxis: { ...valueAxis(undefined, '%'), max: 100 },
    series: STATES.map((st, j) => ({ name: st, type: 'line', stack: 'all', symbol: 'none', areaStyle: { opacity: 0.9 }, lineStyle: { width: 0 }, itemStyle: { color: STATE_COLOR[st] }, data: rows.map((x) => x[j]) })),
  })
  return result('states_area', { option, source: ['result.series[].shares'], caveat: CAVEAT.sim + (percent ? ' Shown as a share of customers who have heard of it.' : ''), columns: ['day', ...STATES], rows: s.map((p, i) => [p.day, ...rows[i]]) })
}

export function netFlow(r: RunRecord): ChartResult {
  const s = r.result.series.slice(1)
  const option = baseOption({
    xAxis: catAxis(s.map((p) => p.day), { name: 'day', nameLocation: 'middle', nameGap: 28 }),
    yAxis: valueAxis('customers per day'),
    series: [
      { name: 'started', type: 'bar', stack: 'f', data: s.map((p) => Number(p.conversions.toFixed(2))), itemStyle: { color: C.blue } },
      { name: 'stopped', type: 'bar', stack: 'f', data: s.map((p) => -Number(p.churn.toFixed(2))), itemStyle: { color: C.red } },
      { name: 'net (smoothed)', type: 'line', data: s.map((p) => Number(p.netFlowMA.toFixed(2))), symbol: 'none', lineStyle: { color: C.navy, width: 2 } },
    ],
  })
  return result('net_flow', { option, source: ['result.series[].conversions', 'result.series[].churn', 'result.series[].netFlowMA'], caveat: CAVEAT.sim, columns: ['day', 'started', 'stopped', 'net'], rows: s.map((p) => [p.day, Number(p.conversions.toFixed(2)), Number(p.churn.toFixed(2)), Number(p.netFlowMA.toFixed(2))]) })
}

export function stateFunnel(r: RunRecord): ChartResult {
  const ps = r.result.profiles
  const n = ps.length
  const reach = (st: string) => ps.filter((p) => p.initial === st || p.log.some((l) => l.to === st)).length
  const rows: Array<[string, number]> = [
    ['Everyone', n],
    ['Heard of it', ps.filter((p) => p.initial !== 'unaware' || p.log.length > 0).length],
    ['Tried it', reach('trying')],
    ['Used it', reach('using')],
    ['Paid', reach('paying')],
  ]
  const option = baseOption({
    tooltip: { trigger: 'item', confine: true },
    series: [{ type: 'funnel', left: '12%', width: '76%', top: 20, bottom: 10, sort: 'none', gap: 3, label: { show: true, position: 'inside', formatter: '{b}: {c}', color: '#fff' }, itemStyle: { borderWidth: 0 }, data: rows.map(([name, value], i) => ({ name, value, itemStyle: { color: [C.navy, C.blue, C.blueSoft, C.teal, C.gray][i] } })) }],
  })
  return result('state_funnel', { option, source: ['result.profiles[].initial', 'result.profiles[].log'], caveat: CAVEAT.sim + ` Counts customers in one simulated run of ${n}. A free product shows 0 who paid.`, columns: ['stage', 'customers'], rows })
}

export function driverBars(r: RunRecord, spec: ChartSpec): ChartResult {
  const top = spec.options.top ?? 12
  const d = [...r.result.drivers].sort((a, b) => Math.abs(b.impact) - Math.abs(a.impact)).slice(0, top).reverse()
  const option = baseOption({
    tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' }, confine: true },
    grid: { left: 8, right: 30, top: 16, bottom: 28, containLabel: true },
    xAxis: xValueAxis('points of day-30 active'),
    yAxis: catAxis(d.map((x) => x.label)),
    series: [{ type: 'bar', data: d.map((x) => ({ value: pct(x.impact), itemStyle: { color: x.impact >= 0 ? C.blue : C.red } })), label: { show: true, position: 'right', color: C.muted } }],
    legend: { show: false },
  })
  return result('driver_bars', { option, source: ['result.drivers'], caveat: CAVEAT.sim + ' Each bar is the change when that driver is switched off, on the same seeds.', columns: ['driver', 'points'], rows: [...d].reverse().map((x) => [x.label, pct(x.impact)]) })
}

export function rateTornado(r: RunRecord, spec: ChartSpec): ChartResult {
  const sw = r.result.rateSwing
  if (!sw?.length) throw new Error('This run has no rate swings (a quick run). Run it in full.')
  const base = r.result.final.p50
  const rows = sw.map((x) => ({ rate: x.rate, lo: pct(x.low.p50 - base), hi: pct(x.high.p50 - base) })).sort((a, b) => Math.max(Math.abs(b.lo), Math.abs(b.hi)) - Math.max(Math.abs(a.lo), Math.abs(a.hi))).slice(0, spec.options.top ?? 9).reverse()
  const option = baseOption({
    tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' }, confine: true },
    grid: { left: 8, right: 30, top: 34, bottom: 28, containLabel: true },
    xAxis: xValueAxis('change in day-30 active, points'),
    yAxis: catAxis(rows.map((x) => x.rate)),
    series: [
      { name: 'rate lower', type: 'bar', data: rows.map((x) => x.lo), itemStyle: { color: C.blueSoft }, barGap: '-100%' },
      { name: 'rate higher', type: 'bar', data: rows.map((x) => x.hi), itemStyle: { color: C.navy } },
    ],
  })
  return result('rate_tornado', { option, source: ['result.rateSwing', 'result.final.p50'], caveat: CAVEAT.sim + ' Each rate is moved on its own by the same guessed margin; two rates wrong together are not shown.', columns: ['rate', 'lower, points', 'higher, points'], rows: [...rows].reverse().map((x) => [x.rate, x.lo, x.hi]) })
}

export function segmentBars(r: RunRecord): ChartResult {
  const c = r.result.cohorts
  const option = baseOption({
    xAxis: catAxis(c.map((x) => x.segment)),
    yAxis: valueAxis('active at end', '%'),
    series: [
      { name: 'median', type: 'bar', data: c.map((x) => pct(x.activeShare)), itemStyle: { color: C.blue }, barWidth: '45%' },
      { name: 'lowest seed', type: 'scatter', data: c.map((x) => pct(x.low)), symbol: 'diamond', symbolSize: 10, itemStyle: { color: C.amber } },
      { name: 'highest seed', type: 'scatter', data: c.map((x) => pct(x.high)), symbol: 'diamond', symbolSize: 10, itemStyle: { color: C.navy } },
    ],
  })
  return result('segment_bars', { option, source: ['result.cohorts'], caveat: CAVEAT.sim + ' The four groups are the same for every idea.', columns: ['group', 'customers', 'median %', 'low %', 'high %'], rows: c.map((x) => [x.segment, Number(x.profiles.toFixed(1)), pct(x.activeShare), pct(x.low), pct(x.high)]) })
}

export function leverBars(r: RunRecord): ChartResult {
  const ch = r.result.changes
  if (!ch) throw new Error('This run has no change options (a quick run). Run it in full.')
  const base = ch.base ?? r.result.final.p50
  const opts = (ch.options?.length ? ch.options.map((o) => ({ label: o.what, p: o.p50 })) : ch.levers.map((l) => ({ label: `${l.input}: ${l.to}`, p: l.p50 }))).sort((a, b) => a.p - b.p)
  const option = baseOption({
    tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' }, confine: true },
    grid: { left: 8, right: 30, top: 16, bottom: 28, containLabel: true },
    legend: { show: false },
    xAxis: xValueAxis('day-30 active', '%'),
    yAxis: catAxis(opts.map((o) => o.label)),
    series: [{ type: 'bar', data: opts.map((o) => ({ value: pct(o.p), itemStyle: { color: o.p >= base ? C.blue : C.red } })), label: { show: true, position: 'right', color: C.muted }, markLine: { symbol: 'none', silent: true, lineStyle: { color: C.amber, type: 'dashed' }, label: { formatter: 'as it is', color: C.muted }, data: [{ xAxis: pct(base) }] } }],
  })
  return result('lever_bars', { option, source: ['result.changes.options', 'result.changes.levers', 'result.changes.base'], caveat: CAVEAT.sim + ' Each change is tried alone on the same seeds.', columns: ['change', 'day-30 active %'], rows: [...opts].reverse().map((o) => [o.label, pct(o.p)]) })
}

export function traitRadar(r: RunRecord): ChartResult {
  const keys = ['need', 'priceSensitivity', 'trustNeed', 'connectedness', 'engagement'] as const
  const label: Record<(typeof keys)[number], string> = { need: 'Need', priceSensitivity: 'Price sensitivity', trustNeed: 'Trust needed', connectedness: 'Reach', engagement: 'Engagement' }
  const rows = SEGMENTS.map((sg) => {
    const g = r.result.profiles.filter((p) => p.segment === sg)
    return { sg, v: keys.map((k) => (g.length ? Number((g.reduce((a, p) => a + p[k], 0) / g.length).toFixed(1)) : 0)) }
  })
  const option = baseOption({
    tooltip: { trigger: 'item', confine: true },
    radar: { indicator: keys.map((k) => ({ name: label[k], max: 100 })), radius: '62%', axisName: { color: C.muted } },
      series: [{ type: 'radar', data: rows.map((x, i) => ({ name: x.sg, value: x.v, lineStyle: { color: [C.blue, C.amber, '#7c3aed', C.green][i] }, itemStyle: { color: [C.blue, C.amber, '#7c3aed', C.green][i] }, areaStyle: { opacity: 0.08 } })) }],
  })
  return result('trait_radar', { option, source: ['result.profiles[].need/priceSensitivity/trustNeed/connectedness/engagement'], caveat: CAVEAT.sim + ' Traits are generated from the idea\'s answers, not measured from real people.', columns: ['group', ...keys.map((k) => label[k])], rows: rows.map((x) => [x.sg, ...x.v]) })
}

export function womNetwork(r: RunRecord): ChartResult {
  const ps = r.result.profiles.slice(0, 120)
  const ids = new Set(ps.map((p) => p.id))
  const edges: Array<{ source: string; target: string }> = []
  for (const p of ps) for (const c of p.contacts ?? []) if (ids.has(c) && c !== p.id) edges.push({ source: p.id, target: c })
  const option = baseOption({
    tooltip: { trigger: 'item', confine: true },
    legend: { show: false },
    series: [{ type: 'graph', layout: 'force', roam: true, force: { repulsion: 60, edgeLength: 30, gravity: 0.08 }, lineStyle: { color: '#cbd5e1', opacity: 0.5, width: 1 }, emphasis: { focus: 'adjacency' },
      data: ps.map((p) => ({ id: p.id, name: p.id, symbolSize: 6 + p.connectedness / 12, itemStyle: { color: STATE_COLOR[p.final] ?? C.gray }, value: `${p.segment}, ended ${p.final}` })), links: edges }],
  })
  return result('wom_network', { option, source: ['result.profiles[].contacts', 'result.profiles[].final'], caveat: CAVEAT.sim + ` Shows the first ${ps.length} customers and the contacts among them.`, columns: ['customer', 'group', 'ended as', 'contacts shown'], rows: ps.map((p) => [p.id, p.segment, p.final, edges.filter((e) => e.source === p.id).length]) })
}


