import { z } from 'zod'
import { hash } from './market-evidence'
import type { RunRecord } from './types'

const text = z.string().trim().min(1).max(10000)
const id = z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/)
const definitions = {
 metric: z.enum(['support_resolution', 'booking_completion', 'human_escalation', 'unsafe_answer', 'active_share']),
 populationDescription: text, eligibleDefinition: text, successDefinition: text,
 horizonDays: z.number().int().positive().max(36500),
}
export const ExperimentPlanZ = z.object({ ...definitions, id, minSample: z.number().int().positive().safe(), goAtRate: z.number().min(0).max(1), stopBelowRate: z.number().min(0).max(1), comparisonDirection: z.enum(['higher', 'lower']) }).strict()
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(v => { const d = new Date(v); return Number.isFinite(+d) && d.toISOString().slice(0, 10) === v }, 'Invalid date')
export const ExperimentObserveZ = z.object({ ...definitions, id, planId: id, numerator: z.number().int().nonnegative().safe(), denominator: z.number().int().nonnegative().safe(), source: z.object({ locator: text, quote: z.string().min(1).max(20000), extractedText: z.string().min(1).max(200000) }).strict(), observedAt: date }).strict()
type PlanInput = z.infer<typeof ExperimentPlanZ>
type ObservationInput = z.infer<typeof ExperimentObserveZ>
export type ExperimentPlan = PlanInput & { createdAt: string; frozen: true; baseline: { inputHash: string; resultHash: string; result: RunRecord['result']; input: unknown }; prediction: number | null }
export type ExperimentObservation = ObservationInput & { rate: number | null; status: 'insufficient' | 'go' | 'stop' | 'fix' }
export interface ExperimentRecords { plans: ExperimentPlan[]; observations: ExperimentObservation[] }
const same = (a: unknown, b: unknown) => hash(a) === hash(b)
function freeze<T>(v: T): T { if (v && typeof v === 'object') { Object.values(v).forEach(freeze); Object.freeze(v) }; return v }
export function planExperiment(r: RunRecord, input: unknown): ExperimentPlan {
 const p = ExperimentPlanZ.parse(input)
 if (p.stopBelowRate >= p.goAtRate) throw new Error('stopBelowRate must be below goAtRate')
 if (['unsafe_answer', 'human_escalation'].includes(p.metric) && p.comparisonDirection !== 'lower') throw new Error('Unsafe answer and escalation require lower direction')
 const existing = r.experiments?.plans.find(x => x.id === p.id)
 if (existing) { const supplied = Object.fromEntries(Object.keys(p).map(k => [k, existing[k as keyof ExperimentPlan]])); if (!same(supplied, p)) throw new Error('Plan conflict'); return existing }
 const point = r.result.series.find(x => x.day === p.horizonDays)
  const comparable = p.metric === 'active_share' && p.populationDescription === 'all simulated profiles' && p.eligibleDefinition === 'all simulated profiles' && p.successDefinition === 'using or paying'
  const plan: ExperimentPlan = freeze(structuredClone({ ...p, createdAt: new Date().toISOString(), frozen: true as const, baseline: { inputHash: hash(r.input), resultHash: hash(r.result), input: r.input, result: r.result }, prediction: comparable && point ? point.p50 : null }))
 const records = r.experiments ??= { plans: [], observations: [] }
 records.plans.push(plan); return plan
}
export function observeExperiment(r: RunRecord, input: unknown): ExperimentObservation {
 const o = ExperimentObserveZ.parse(input)
 const plan = r.experiments?.plans.find(p => p.id === o.planId)
 if (!plan) throw new Error('Precommitted plan required')
 for (const key of Object.keys(definitions) as (keyof typeof definitions)[]) if (o[key] !== plan[key]) throw new Error('Observation definitions differ from frozen plan')
 if (o.numerator > o.denominator) throw new Error('Numerator exceeds denominator')
 if (!o.source.extractedText.includes(o.source.quote)) throw new Error('Quote must exactly match extractedText')
 const existing = r.experiments!.observations.find(x => x.id === o.id || x.planId === o.planId && same(Object.fromEntries(Object.keys(o).map(k => [k, x[k as keyof ExperimentObservation]])), o))
 if (existing) { const prior = Object.fromEntries(Object.keys(o).map(k => [k, existing[k as keyof ExperimentObservation]])); if (!same(prior, o)) throw new Error('Observation conflict'); return existing }
 const rate = o.denominator ? o.numerator / o.denominator : null
 const status: ExperimentObservation['status'] = rate === null || o.denominator < plan.minSample ? 'insufficient' : plan.comparisonDirection === 'higher' ? rate >= plan.goAtRate ? 'go' : rate < plan.stopBelowRate ? 'stop' : 'fix' : rate <= plan.stopBelowRate ? 'go' : rate > plan.goAtRate ? 'stop' : 'fix'
 const observation = freeze(structuredClone({ ...o, rate, status })); r.experiments!.observations.push(observation); return observation
}
export function experimentSummary(r: RunRecord) { return { ...structuredClone(r.experiments ?? { plans: [], observations: [] }), note: 'Descriptive comparison to precommitted decision thresholds only. Not statistical power, confidence intervals, causal validation or automatic scientific validation. Supplied source text is not independently verified. Observations are not fitted training data.' } }
