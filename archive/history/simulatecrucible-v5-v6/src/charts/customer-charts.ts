// Chart builders that read the written customers (RunRecord.personas).
import type { Persona, RunRecord } from '../core/types'
import { ARCHETYPES, ARCHETYPE_LABEL } from '../core/types'
import { byArchetype, churnReasons, crowdVsRules, isActive, telemetry } from '../core/personas'
import type { ChartResult, ChartSpec } from './spec'
import { ARCH_COLOR, C, CAVEAT, baseOption, catAxis, pct, result, valueAxis, xValueAxis } from './common'

function need(r: RunRecord, spec?: ChartSpec): Persona[] {
  if (!r.personas.length) throw new Error('This run has no written customers yet. Ask the agent to write them (add_personas) first.')
  const list = spec?.options.archetype ? r.personas.filter((p) => p.archetype === spec.options.archetype) : r.personas
  if (!list.length) throw new Error('No written customers match that archetype.')
  return list
}

const stayed = (p: Persona) => p.finalLifecycleStatus !== 'CHURNED_PERMANENTLY'
const activeAt = (p: Persona, day: 1 | 14 | 30) => (day === 1 ? isActive(p.round1Day1Action) : day === 14 ? isActive(p.round2Day14Action) : stayed(p))

export function dotGrid(r: RunRecord, spec: ChartSpec): ChartResult {
  const list = need(r, spec)
  const day = spec.options.day ?? 30
  const cols = 10
  const data = list.map((p, i) => ({
    value: [i % cols, Math.floor(i / cols), p.id],
    name: `#${p.id} ${p.name}`,
    itemStyle: { color: activeAt(p, day) ? ARCH_COLOR[ARCHETYPES.indexOf(p.archetype)] : '#e2e8f0', borderColor: activeAt(p, day) ? '#fff' : '#cbd5e1', borderWidth: 1 },
  }))
  const rows = Math.ceil(list.length / cols)
  const option = baseOption({
    tooltip: { trigger: 'item', confine: true },
    legend: { show: false },
    grid: { left: 10, right: 10, top: 10, bottom: 10 },
    xAxis: { type: 'value', min: -0.6, max: cols - 0.4, show: false },
    yAxis: { type: 'value', min: -0.6, max: rows - 0.4, inverse: true, show: false },
    series: [{ type: 'scatter', symbolSize: 26, data }],
  })
  return result('dot_grid', { title: `Written customers active on day ${day}`, option, source: ['personas[].round1Day1Action', 'personas[].round2Day14Action', 'personas[].finalLifecycleStatus'], caveat: CAVEAT.written + ' Colour means active; grey means not active. Hover a dot for the customer.', columns: ['id', 'name', 'archetype', `active day ${day}`], rows: list.map((p) => [p.id, p.name, ARCHETYPE_LABEL[p.archetype], activeAt(p, day) ? 'yes' : 'no']) })
}

export function personaSankey(r: RunRecord, spec: ChartSpec): ChartResult {
  const list = need(r, spec)
  const key = (p: Persona) => [activeAt(p, 1) ? 'A' : 'I', activeAt(p, 14) ? 'A' : 'I', activeAt(p, 30) ? 'A' : 'I']
  const name = (d: number, a: string) => `Day ${d}: ${a === 'A' ? (d === 30 ? 'stayed' : 'active') : d === 30 ? 'left' : 'not active'}`
  const links = new Map<string, number>()
  const add = (s: string, t: string) => links.set(`${s}|${t}`, (links.get(`${s}|${t}`) ?? 0) + 1)
  for (const p of list) {
    const [a, b, c] = key(p)
    add(name(1, a), name(14, b))
    add(name(14, b), name(30, c))
  }
  const nodes = [1, 14, 30].flatMap((d) => ['A', 'I'].map((a) => ({ name: name(d, a), itemStyle: { color: a === 'A' ? C.blue : C.gray } })))
  const option = baseOption({
    tooltip: { trigger: 'item', confine: true },
    legend: { show: false },
    series: [{ type: 'sankey', left: 10, right: 90, top: 10, bottom: 10, nodeGap: 14, emphasis: { focus: 'adjacency' }, lineStyle: { color: 'gradient', opacity: 0.35 }, label: { color: C.ink }, data: nodes, links: [...links.entries()].map(([k, value]) => { const [source, target] = k.split('|'); return { source, target, value } }) }],
  })
  return result('persona_sankey', { option, source: ['personas[].round1Day1Action', 'personas[].round2Day14Action', 'personas[].finalLifecycleStatus'], caveat: CAVEAT.written, columns: ['from', 'to', 'customers'], rows: [...links.entries()].map(([k, v]) => [...k.split('|'), v]) })
}

export function archetypeRetention(r: RunRecord): ChartResult {
  need(r)
  const rows = byArchetype(r.personas).filter((a) => a.n > 0)
  const share = (n: number, d: number) => pct(n / d, 0)
  const option = baseOption({
    xAxis: catAxis(rows.map((a) => ARCHETYPE_LABEL[a.archetype]), { axisLabel: { interval: 0, color: C.muted } }),
    yAxis: { ...valueAxis('% of the archetype', '%'), max: 100 },
    series: [
      { name: 'Day 1', type: 'bar', data: rows.map((a) => share(a.day1, a.n)), itemStyle: { color: C.blueSoft }, label: { show: true, position: 'top', color: C.muted } },
      { name: 'Day 14', type: 'bar', data: rows.map((a) => share(a.day14, a.n)), itemStyle: { color: C.blue }, label: { show: true, position: 'top', color: C.muted } },
      { name: 'Day 30', type: 'bar', data: rows.map((a) => share(a.day30, a.n)), itemStyle: { color: C.navy }, label: { show: true, position: 'top', color: C.muted } },
    ],
  })
  return result('archetype_retention', { option, source: ['personas[].archetype', 'personas[].round*Action'], caveat: CAVEAT.written + ' Archetype sizes are fixed by the plan (15, 35, 20, 20, 10), so small groups swing a lot.', columns: ['archetype', 'customers', 'day 1 %', 'day 14 %', 'day 30 %'], rows: rows.map((a) => [ARCHETYPE_LABEL[a.archetype], a.n, share(a.day1, a.n), share(a.day14, a.n), share(a.day30, a.n)]) })
}

export function archetypeSunburst(r: RunRecord): ChartResult {
  need(r)
  const data = ARCHETYPES.map((a, i) => {
    const g = r.personas.filter((p) => p.archetype === a)
    return { name: ARCHETYPE_LABEL[a], itemStyle: { color: ARCH_COLOR[i] }, children: [{ name: 'Stayed', value: g.filter(stayed).length, itemStyle: { color: ARCH_COLOR[i], opacity: 0.8 } }, { name: 'Left', value: g.filter((p) => !stayed(p)).length, itemStyle: { color: C.gray } }] }
  }).filter((d) => d.children.some((c) => c.value > 0))
  const option = baseOption({ tooltip: { trigger: 'item', confine: true }, legend: { show: false }, series: [{ type: 'sunburst', radius: ['12%', '88%'], data, label: { color: '#0f172a', fontSize: 11 }, itemStyle: { borderColor: '#fff', borderWidth: 2 } }] })
  return result('archetype_sunburst', { option, source: ['personas[].archetype', 'personas[].finalLifecycleStatus'], caveat: CAVEAT.written, columns: ['archetype', 'stayed', 'left'], rows: data.map((d) => [d.name, d.children[0].value, d.children[1].value]) })
}

export function churnReasonsChart(r: RunRecord, spec: ChartSpec): ChartResult {
  const list = need(r, spec)
  const top = spec.options.top ?? 10
  const rows = churnReasons(list).slice(0, top).reverse()
  const option = baseOption({
    tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' }, confine: true }, legend: { show: false },
    grid: { left: 8, right: 30, top: 16, bottom: 28, containLabel: true },
    xAxis: xValueAxis('customers'), yAxis: catAxis(rows.map((x) => x.reason)),
    series: [{ type: 'bar', data: rows.map((x) => x.count), itemStyle: { color: C.amber }, label: { show: true, position: 'right', color: C.muted } }],
  })
  return result('churn_reasons', { option, source: ['personas[].mostHatedFeature'], caveat: CAVEAT.written + ' Wording is the model\'s; similar phrases are counted separately.', columns: ['feature or step', 'customers'], rows: [...rows].reverse().map((x) => [x.reason, x.count]) })
}

export function churnHeatmap(r: RunRecord, spec: ChartSpec): ChartResult {
  need(r)
  const top = Math.min(spec.options.top ?? 8, 12)
  const reasons = churnReasons(r.personas).slice(0, top).map((x) => x.reason)
  const archs = ARCHETYPES.filter((a) => r.personas.some((p) => p.archetype === a))
  const cell = archs.flatMap((a, i) => reasons.map((re, j) => [j, i, r.personas.filter((p) => p.archetype === a && (p.mostHatedFeature || 'Unspecified') === re).length]))
  const max = Math.max(1, ...cell.map((c) => c[2]))
  const option = baseOption({
    tooltip: { trigger: 'item', confine: true }, legend: { show: false },
    grid: { left: 8, right: 16, top: 16, bottom: 70, containLabel: true },
    xAxis: catAxis(reasons, { axisLabel: { interval: 0, rotate: 28, color: C.muted, width: 110, overflow: 'truncate' } }),
    yAxis: catAxis(archs.map((a) => ARCHETYPE_LABEL[a])),
    visualMap: { min: 0, max, show: false, inRange: { color: ['#eff6ff', '#2563eb'] } },
    series: [{ type: 'heatmap', data: cell, label: { show: true, color: C.ink }, itemStyle: { borderColor: '#fff', borderWidth: 2 } }],
  })
  return result('churn_heatmap', { option, source: ['personas[].archetype', 'personas[].mostHatedFeature'], caveat: CAVEAT.written, columns: ['archetype', ...reasons], rows: archs.map((a, i) => [ARCHETYPE_LABEL[a], ...reasons.map((_, j) => cell.find((c) => c[0] === j && c[1] === i)![2])]) })
}

export function ageStrip(r: RunRecord, spec: ChartSpec): ChartResult {
  const list = need(r, spec)
  const bands = [['Under 25', 0, 24], ['25-34', 25, 34], ['35-44', 35, 44], ['45-54', 45, 54], ['55-64', 55, 64], ['65+', 65, 200]] as const
  const rows = bands.map(([label, lo, hi]) => { const g = list.filter((p) => p.age >= lo && p.age <= hi); return { label, n: g.length, s: g.filter(stayed).length } })
  const option = baseOption({
    xAxis: catAxis(rows.map((x) => `${x.label} (${x.n})`)), yAxis: valueAxis('customers'),
    series: [
      { name: 'Stayed', type: 'bar', stack: 'a', data: rows.map((x) => x.s), itemStyle: { color: C.blue } },
      { name: 'Left', type: 'bar', stack: 'a', data: rows.map((x) => x.n - x.s), itemStyle: { color: C.gray } },
    ],
  })
  return result('age_strip', { option, source: ['personas[].age', 'personas[].finalLifecycleStatus'], caveat: CAVEAT.written + ' Age bands are small; do not read a trend into one band.', columns: ['age band', 'customers', 'stayed', 'left'], rows: rows.map((x) => [x.label, x.n, x.s, x.n - x.s]) })
}

const place = (c: string) => c.split(/[,(]/)[0].trim() || c

export function cityBars(r: RunRecord, spec: ChartSpec): ChartResult {
  const list = need(r, spec)
  const m = new Map<string, { n: number; s: number }>()
  for (const p of list) { const k = place(p.locationCity); const v = m.get(k) ?? { n: 0, s: 0 }; v.n++; if (stayed(p)) v.s++; m.set(k, v) }
  const top = spec.options.top ?? 12
  const rows = [...m.entries()].sort((a, b) => b[1].n - a[1].n).slice(0, top).reverse()
  const option = baseOption({
    tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' }, confine: true },
    grid: { left: 8, right: 30, top: 30, bottom: 28, containLabel: true },
    xAxis: xValueAxis('customers'), yAxis: catAxis(rows.map(([k]) => k)),
    series: [
      { name: 'Stayed', type: 'bar', stack: 'c', data: rows.map(([, v]) => v.s), itemStyle: { color: C.blue } },
      { name: 'Left', type: 'bar', stack: 'c', data: rows.map(([, v]) => v.n - v.s), itemStyle: { color: C.gray } },
    ],
  })
  return result('city_bars', { option, source: ['personas[].locationCity', 'personas[].finalLifecycleStatus'], caveat: CAVEAT.written + ' The places are what the model chose to write, shaped by the brief; they are not a sample of the real market.', columns: ['place', 'customers', 'stayed', 'left'], rows: [...rows].reverse().map(([k, v]) => [k, v.n, v.s, v.n - v.s]) })
}

export function crowdVsRulesChart(r: RunRecord): ChartResult {
  need(r)
  const t = telemetry(r.personas)
  const cmp = crowdVsRules(r.personas, r.result.final.p50)
  const rulesDay14 = r.result.series[Math.min(14, r.result.series.length - 1)].p50
  const rows: Array<[string, number, number]> = [['Day 14', t.day14Active, pct(rulesDay14, 0)], ['Day 30', t.day30Active, pct(r.result.final.p50, 0)]]
  const option = baseOption({
    xAxis: catAxis(rows.map((x) => x[0])), yAxis: { ...valueAxis('% active', '%'), max: 100 },
    series: [
      { name: 'Written customers', type: 'bar', data: rows.map((x) => x[1]), itemStyle: { color: C.blueSoft }, label: { show: true, position: 'top', color: C.muted } },
      { name: 'Rules simulation', type: 'bar', data: rows.map((x) => x[2]), itemStyle: { color: C.navy }, label: { show: true, position: 'top', color: C.muted } },
    ],
  })
  return result('crowd_vs_rules', { option, source: ['personas', 'result.series', 'result.final'], caveat: cmp.note, columns: ['day', 'written customers %', 'rules %'], rows })
}

