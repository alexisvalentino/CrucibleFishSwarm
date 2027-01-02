// The one entry point for charts. Takes a stored run, a parsed spec and the reference cases; returns plain JSON.
import type { RunRecord } from '../core/types'
import { ChartSpecZ, CHART_INFO, CHART_TYPES, type ChartResult, type ChartSpec } from './spec'
import type { Validation } from '../quant/validation'
import * as run from './run-charts'
import * as cust from './customer-charts'
import * as val from './validation-charts'
import { isStudyChart, studyChart, studyChartReason } from './study-charts'

export interface BuildContext {
  /** Needed for validation charts. Compute once with computeValidation and reuse. */
  validation: Validation
}

export function parseSpec(input: unknown): ChartSpec {
  const p = ChartSpecZ.safeParse(input)
  if (!p.success) {
    const msg = p.error.issues.map((i) => `${i.path.join('.') || 'spec'}: ${i.message}`).join('; ')
    throw new Error(`Bad chart spec (${msg}). Chart types: ${CHART_TYPES.join(', ')}.`)
  }
  return p.data
}

export function buildChart(r: RunRecord, input: unknown, ctx: BuildContext): ChartResult {
  const spec = parseSpec(input)
  const t = spec.type
  if (isStudyChart(t)) {
    const out = studyChart(r, { ...spec, type: t })
    if (spec.title) out.title = spec.title
    return out
  }
  let out: ChartResult
  switch (t) {
    case 'fan': out = run.fan(r); break
    case 'states_area': out = run.statesArea(r, spec); break
    case 'net_flow': out = run.netFlow(r); break
    case 'state_funnel': out = run.stateFunnel(r); break
    case 'driver_bars': out = run.driverBars(r, spec); break
    case 'rate_tornado': out = run.rateTornado(r, spec); break
    case 'segment_bars': out = run.segmentBars(r); break
    case 'lever_bars': out = run.leverBars(r); break
    case 'trait_radar': out = run.traitRadar(r); break
    case 'wom_network': out = run.womNetwork(r); break
    case 'dot_grid': out = cust.dotGrid(r, spec); break
    case 'persona_sankey': out = cust.personaSankey(r, spec); break
    case 'archetype_retention': out = cust.archetypeRetention(r); break
    case 'archetype_sunburst': out = cust.archetypeSunburst(r); break
    case 'churn_reasons': out = cust.churnReasonsChart(r, spec); break
    case 'churn_heatmap': out = cust.churnHeatmap(r, spec); break
    case 'age_strip': out = cust.ageStrip(r, spec); break
    case 'city_bars': out = cust.cityBars(r, spec); break
    case 'crowd_vs_rules': out = cust.crowdVsRulesChart(r); break
    case 'roc': out = val.roc(ctx.validation); break
    case 'reliability': out = val.reliability(ctx.validation); break
    case 'case_map': out = val.caseMap(r, ctx.validation); break
    case 'analog_bars': out = val.analogBars(r); break
    case 'mc_hist': out = val.mcHist(r); break
    case 'idea_weights': out = val.ideaWeights(ctx.validation); break
    case 'domain_auc': out = val.domainAuc(ctx.validation); break
    case 'oot_bars': out = val.ootBars(ctx.validation); break
    default: throw new Error(`Unhandled chart type ${t as string}`)
  }
  if (spec.title) out.title = spec.title
  return out
}

/** Which charts a run can show now, and why not for the others. */
export function availableCharts(r: RunRecord): Array<{ type: string; title: string; group: string; badge: string; question: string; ready: boolean; reason?: string }> {
  return CHART_TYPES.filter(t => r.adaptiveStudy || !isStudyChart(t)).map((t) => {
    const i = CHART_INFO[t]
    let ready = true
    let reason: string | undefined
    if (isStudyChart(t)) reason = studyChartReason(r, t)
    if (reason) ready = false
    if (i.needs === 'personas' && !r.personas.length) { ready = false; reason = 'needs written customers (add_personas)' }
    if (t === 'analog_bars' && !r.quant.analogs.length) { ready = false; reason = 'no directly comparable launches selected' }
    if ((t === 'lever_bars' || t === 'rate_tornado') && (r.result.quick || !r.result.changes)) { ready = false; reason = 'needs a full run' }
    return { type: t, title: i.title, group: i.group, badge: i.badge, question: i.question, ready, reason }
  })
}
