// Chart builders for the quant layer: past-launch validation, nearest analogs and the Monte Carlo spread.
import type { RunRecord } from '../core/types'
import { checkVector } from '../engine/reference'
import type { Validation } from '../quant/validation'
import { project } from '../quant/validation'
import type { ChartResult, ChartSpec } from './spec'
import { C, CAVEAT, baseOption, catAxis, pct, result, valueAxis, xValueAxis } from './common'

export function roc(v: Validation): ChartResult {
  const option = baseOption({
    tooltip: { trigger: 'axis', confine: true },
    legend: { show: false },
    xAxis: { ...xValueAxis('false positive rate'), min: 0, max: 1 },
    yAxis: { ...valueAxis('true positive rate'), min: 0, max: 1 },
    series: [
      { name: 'idea check', type: 'line', data: v.roc.map(([x, y]) => [Number(x.toFixed(3)), Number(y.toFixed(3))]), symbol: 'none', lineStyle: { color: C.blue, width: 3 }, areaStyle: { color: C.blueFaint, opacity: 0.6 } },
      { name: 'coin flip', type: 'line', data: [[0, 0], [1, 1]], symbol: 'none', lineStyle: { color: C.gray, type: 'dashed' } },
    ],
    graphic: [{ type: 'text', right: 30, bottom: 70, style: { text: `AUC ${v.cv.auc.toFixed(2)} (90%: ${v.cv.interval[0].toFixed(2)} to ${v.cv.interval[1].toFixed(2)})`, fill: C.ink, font: '600 13px sans-serif' } }],
  })
  return result('roc', { option, source: ['validation.roc', 'validation.cv'], caveat: CAVEAT.fitted + ' Scores come from held-out folds, but the answer coding was chosen on these same cases, so it is optimistic.', columns: ['false positive rate', 'true positive rate'], rows: v.roc.map(([x, y]) => [Number(x.toFixed(3)), Number(y.toFixed(3))]) })
}

export function reliability(v: Validation): ChartResult {
  const rows = v.reliability.filter((b) => b.n > 0 && b.meanPredicted !== null && b.shareGood !== null)
  const option = baseOption({
    tooltip: { trigger: 'item', confine: true },
    legend: { show: false },
    xAxis: { ...xValueAxis('predicted', '%'), min: 0, max: 100 },
    yAxis: { ...valueAxis('share that scaled', '%'), min: 0, max: 100 },
    series: [
      { type: 'line', data: [[0, 0], [100, 100]], symbol: 'none', lineStyle: { color: C.gray, type: 'dashed' } },
      { type: 'scatter', data: rows.map((b) => ({ value: [pct(b.meanPredicted as number, 0), pct(b.shareGood as number, 0), b.n], name: b.range, symbolSize: Number((10 + Math.sqrt(b.n) * 3).toFixed(1)) })), itemStyle: { color: C.blue } },
    ],
  })
  return result('reliability', { option, source: ['validation.reliability'], caveat: CAVEAT.fitted + ' Dot size is the number of past launches in the group. Points on the dashed line mean the stated probability matches what happened.', columns: ['group', 'launches', 'mean predicted %', 'share that scaled %'], rows: rows.map((b) => [b.range, b.n, pct(b.meanPredicted as number, 0), pct(b.shareGood as number, 0)]) })
}

export function caseMap(r: RunRecord, v: Validation): ChartResult {
  const me = project(checkVector(r.answers), { ...v.pca, coords: [], varianceShare: [0, 0] })
  const dot = (d: 'positive' | 'negative') => v.map.filter((m) => m.direction === d).map((m) => ({ value: [Number(m.x.toFixed(2)), Number(m.y.toFixed(2))], name: m.name }))
  const option = baseOption({
    tooltip: { trigger: 'item', confine: true, formatter: '{b}' },
    xAxis: { ...xValueAxis(`${v.mapAxes.xName} (${Math.round(v.mapAxes.varianceShare[0] * 100)}%)`), splitLine: { show: false } },
    yAxis: { ...valueAxis(`${v.mapAxes.yName} (${Math.round(v.mapAxes.varianceShare[1] * 100)}%)`), splitLine: { show: false } },
    series: [
      { name: 'scaled', type: 'scatter', data: dot('positive'), symbolSize: 9, itemStyle: { color: C.blue, opacity: 0.7 } },
      { name: 'did not scale', type: 'scatter', data: dot('negative'), symbolSize: 9, itemStyle: { color: C.amber, opacity: 0.7 } },
      { name: 'this idea', type: 'scatter', data: [{ value: [Number(me[0].toFixed(2)), Number(me[1].toFixed(2))], name: r.title }], symbol: 'diamond', symbolSize: 22, itemStyle: { color: C.red, borderColor: '#fff', borderWidth: 2 }, z: 10 },
    ],
  })
  return result('case_map', { option, source: ['validation.map', 'validation.pca', 'answers'], caveat: CAVEAT.fitted + ' The two axes are the main patterns in the answers (a PCA); together they explain only part of the differences, so distance on the map is a rough guide.', columns: ['launch', 'x', 'y', 'outcome'], rows: v.map.map((m) => [m.name, Number(m.x.toFixed(2)), Number(m.y.toFixed(2)), m.direction]) })
}

export function analogBars(r: RunRecord): ChartResult {
  const a = [...r.quant.analogs].reverse()
  const option = baseOption({
    tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' }, confine: true },
    legend: { show: false },
    grid: { left: 8, right: 30, top: 16, bottom: 28, containLabel: true },
    xAxis: { ...xValueAxis('how alike (100 = same answers)'), min: 0, max: 100 },
    yAxis: catAxis(a.map((x) => `${x.name} (${x.market})`)),
    series: [{ type: 'bar', data: a.map((x) => ({ value: pct(1 - x.distance, 0), itemStyle: { color: x.direction === 'positive' ? C.blue : C.amber } })), label: { show: true, position: 'right', color: C.muted } }],
  })
  return result('analog_bars', { option, source: ['quant.analogs'], caveat: 'Blue launches scaled or were acquired; amber ones shut down or left. Five cases is a small sample, and these are purposively chosen Southeast Asian launches.', columns: ['launch', 'market', 'alike %', 'outcome'], rows: [...r.quant.analogs].map((x) => [x.name, x.market, pct(1 - x.distance, 0), x.direction]) })
}

export function mcHist(r: RunRecord): ChartResult {
  const mc = r.quant.monteCarlo
  const bins = 12
  const lo = Math.min(...mc.samples)
  const hi = Math.max(...mc.samples)
  const w = (hi - lo) / bins || 0.01
  const counts = new Array(bins).fill(0)
  for (const s of mc.samples) counts[Math.min(bins - 1, Math.floor((s - lo) / w))]++
  const labels = counts.map((_, i) => `${pct(lo + i * w, 1)}`)
  const option = baseOption({
    legend: { show: false },
    xAxis: catAxis(labels, { name: 'day-30 active %', nameLocation: 'middle', nameGap: 28 }),
    yAxis: valueAxis('reruns'),
    series: [{ type: 'bar', barCategoryGap: '4%', data: counts, itemStyle: { color: C.blue } }],
  })
  return result('mc_hist', { option, source: ['quant.monteCarlo.samples'], caveat: `${mc.draws} short reruns with different random seeds. This is chance alone; it does not vary the hand-set rates.`, columns: ['bin start %', 'reruns'], rows: labels.map((l, i) => [l, counts[i]]) })
}

export function ideaWeights(v: Validation): ChartResult {
  const f = [...v.features].sort((a, b) => Math.abs(a.weight) - Math.abs(b.weight))
  const option = baseOption({
    tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' }, confine: true },
    legend: { show: false },
    grid: { left: 8, right: 30, top: 16, bottom: 28, containLabel: true },
    xAxis: xValueAxis('weight (standardized)'),
    yAxis: catAxis(f.map((x) => x.name)),
    series: [{ type: 'bar', data: f.map((x) => ({ value: Number(x.weight.toFixed(3)), itemStyle: { color: x.weight >= 0 ? C.blue : C.red } })), label: { show: true, position: 'right', color: C.muted } }],
  })
  return result('idea_weights', { option, source: ['validation.features'], caveat: CAVEAT.fitted + ' Weights show association in these cases, not cause.', columns: ['answer', 'weight'], rows: [...f].reverse().map((x) => [x.name, Number(x.weight.toFixed(3))]) })
}

export function domainAuc(v: Validation): ChartResult {
  const d = v.byDomain.filter((x) => x.auc !== null && x.n >= 10).sort((a, b) => (a.auc as number) - (b.auc as number))
  const option = baseOption({
    tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' }, confine: true },
    legend: { show: false },
    grid: { left: 8, right: 30, top: 16, bottom: 28, containLabel: true },
    xAxis: { ...xValueAxis('AUC (0.5 = coin flip)'), min: 0, max: 1 },
    yAxis: catAxis(d.map((x) => `${x.domain} (${x.n})`)),
    series: [{ type: 'bar', data: d.map((x) => ({ value: Number((x.auc as number).toFixed(2)), itemStyle: { color: (x.auc as number) >= 0.6 ? C.blue : (x.auc as number) >= 0.5 ? C.amber : C.red } })), label: { show: true, position: 'right', color: C.muted }, markLine: { symbol: 'none', silent: true, lineStyle: { color: C.gray, type: 'dashed' }, label: { formatter: 'coin flip', color: C.muted }, data: [{ xAxis: 0.5 }] } }],
  })
  return result('domain_auc', { option, source: ['validation.byDomain'], caveat: 'Each score uses 10 to 30 launches, so it is noisy. Business software scores below a coin flip: the idea check should not be trusted there.', columns: ['domain', 'launches', 'AUC'], rows: d.map((x) => [x.domain, x.n, Number((x.auc as number).toFixed(2))]) })
}

export function ootBars(v: Validation): ChartResult {
  if (!v.outOfTime.length) throw new Error('Not enough launches on each side of a date for an out-of-time check.')
  const o = v.outOfTime
  const option = baseOption({
    legend: { show: false },
    xAxis: catAxis(o.map((x) => `train before ${x.trainBefore} (${x.train}), test ${x.testYears} (${x.test})`), { axisLabel: { interval: 0, color: C.muted, width: 150, overflow: 'break' } }),
    yAxis: { ...valueAxis('AUC'), min: 0, max: 1 },
    series: [{ type: 'bar', data: o.map((x) => Number((x.auc ?? 0.5).toFixed(2))), itemStyle: { color: C.blue }, label: { show: true, position: 'top', color: C.muted }, markLine: { symbol: 'none', silent: true, lineStyle: { color: C.gray, type: 'dashed' }, data: [{ yAxis: 0.5 }] } }],
  })
  return result('oot_bars', { option, source: ['validation.outOfTime'], caveat: 'Trained only on earlier launches and tested on later ones. The test side is small, so the score has a wide margin of error.', columns: ['train before', 'train n', 'test n', 'AUC'], rows: o.map((x) => [x.trainBefore, x.train, x.test, x.auc === null ? 'n/a' : Number(x.auc.toFixed(2))]) })
}

export type ValidationSpec = ChartSpec

