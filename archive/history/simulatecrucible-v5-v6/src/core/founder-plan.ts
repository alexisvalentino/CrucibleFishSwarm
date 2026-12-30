import { z } from 'zod'
import type { RunRecord } from './types'
import { buildFacts } from './facts'
import { studyReport } from './adaptive-study'

export const FOUNDER_PLAN_KEYS = ['interpretation','customer','offer','marketing','sales','pricing','risks','experiment','execution','decision','followup','limitations'] as const
export type FounderPlanKey = typeof FOUNDER_PLAN_KEYS[number]
export const FounderPlanSectionZ = z.object({
  key: z.string(), title: z.string().min(1).max(200), summary: z.string().min(1).max(2000),
  steps: z.array(z.string().min(1).max(600)).min(1).max(6),
  basis: z.array(z.string().min(1)).min(1), status: z.enum(['ready','unavailable']), unavailableReason: z.string().min(1).max(500).optional(),
}).strict().superRefine((s, ctx) => {
  if (s.status === 'ready' && s.steps.join(' ').trim().length < 20) ctx.addIssue({ code: 'custom', message: 'ready section needs substantive steps' })
  if (s.status === 'unavailable' && !s.unavailableReason) ctx.addIssue({ code: 'custom', message: 'unavailable section needs unavailableReason' })
})
export const FounderPlanZ = z.array(FounderPlanSectionZ).min(5).max(12)
const REQUIRED_ACTION_KEYS: readonly FounderPlanKey[] = ['customer', 'offer', 'experiment', 'execution', 'decision']
export type FounderPlanSection = z.infer<typeof FounderPlanSectionZ>
export interface FounderPlan { writtenAt: string; writer: 'Harness'; sections: FounderPlanSection[] }
export type SpecialRequestResolutionStatus = 'fulfilled' | 'partial' | 'unsupported'

export function validateFounderPlan(input: unknown, r: RunRecord): FounderPlanSection[] {
  const sections = FounderPlanZ.parse(input)
  const keys = sections.map(s => s.key)
  if (new Set(keys).size !== keys.length || keys.some(k => !(FOUNDER_PLAN_KEYS as readonly string[]).includes(k))) throw new Error('sections must contain each required key exactly once')
  if (REQUIRED_ACTION_KEYS.some(k => !keys.includes(k))) throw new Error('Action plan needs customer, offer, experiment, execution and decision sections')
  const known = new Set(buildFacts(r).map(f => f.id))
  const seenSteps = new Set<string>()
  const seenSummaries = new Set<string>()
  for (const s of sections.filter(s => s.status === 'ready')) {
    const fingerprint = s.steps.join(' ').toLowerCase().replace(/\s+/g, ' ').trim()
    if (seenSteps.has(fingerprint)) throw new Error('Repeated action steps across sections: tailor each recommendation to its decision')
    seenSteps.add(fingerprint)
    const summary = s.summary.toLowerCase().replace(/\s+/g, ' ').trim()
    if (/^advice for .+ based on the stored run facts\.?$/.test(summary) || seenSummaries.has(summary))
      throw new Error('Use distinct, run-specific action summaries')
    seenSummaries.add(summary)
  }
  for (const s of sections) for (const id of s.basis) {
    if (!known.has(id)) throw new Error(`Unknown fact id: ${id}`)
  }
  return sections
}

export function founderCompletion(r: RunRecord) {
  const missingRequest = r.brief.specialRequests?.trim() && !r.specialRequestResolution
    ? ['special request resolution'] : []
  if (r.reviewDepth === 'deep') {
    const missing: string[] = []
    const study = r.adaptiveStudy
    if (study?.status !== 'complete' || !study.approval) missing.push('approved and completed customer study')
    else {
      for (const check of studyReport(study).checks) if (!check.passed) missing.push(check.label)
      if (!study.repeatability?.matchesPrimary) missing.push('reproducible study (study_repeat)')
    }
    const outcomes = new Set(study?.plan.metrics.map(m => `study.metric.${m.id}`))
    if (!r.audit?.headline.trim()) missing.push('audit')
    if (!r.audit?.findings.some(f => f.text.trim() && f.basis.split(/[,;\s]+/).some(id => outcomes.has(id)))) missing.push('journey finding')
    if (!r.audit?.risks.some(risk => risk.trim())) missing.push('risk or evidence gap')
    if (!r.audit?.nextSteps.some(s => s.action.trim() && s.why.trim() && s.basis.trim())) missing.push('next test and rationale')
    if (!r.founderPlan) missing.push('action plan')
    else {
      const ready = r.founderPlan.sections.filter(s => s.status === 'ready' && s.summary.trim())
      if (!['experiment', 'execution', 'decision'].every(key => ready.some(s => s.key === key))) missing.push('experiment, execution and decision')
      if (!ready.some(s => s.basis.some(id => outcomes.has(id)))) missing.push('journey-based action plan')
      try { validateFounderPlan(r.founderPlan.sections, r) } catch { missing.push('valid, distinct plan sections with current citations') }
    }
    missing.push(...missingRequest)
    return { ready: !missing.length, missing, explicitlyUnavailable: [], reportSummaryAvailable: !missing.length,
      writtenCustomers: { count: r.personas.length, complete: r.personas.length >= 100 },
      specialRequest: r.brief.specialRequests ? { request: r.brief.specialRequests, resolution: r.specialRequestResolution ?? null } : null,
      note: 'Deep review checks study consistency and cited recommendations. It does not verify market demand.' }
  }
  if (r.adaptiveStudy) {
    const study = r.adaptiveStudy
    const missing: string[] = []
    if (study.status !== 'complete') missing.push('completed customer behavior study')
    if (study.status === 'complete' && study.journeys.length !== study.profiles.length) missing.push('complete journey coverage')
    if (!r.audit) missing.push('audit')
    if (!r.founderPlan) missing.push('action plan')
    missing.push(...missingRequest)
    return { ready: missing.length === 0, missing, explicitlyUnavailable: [], reportSummaryAvailable: study.status === 'complete',
      writtenCustomers: { count: r.personas.length, complete: r.personas.length >= 100 },
      specialRequest: r.brief.specialRequests ? { request: r.brief.specialRequests, resolution: r.specialRequestResolution ?? null } : null,
      note: 'The action plan is advice based on the run. Study results are simulated and require real-world validation.' }
  }
  const missing: string[] = []
  // The Run summary is a deterministic UI report built from the saved run. It is
  // intentionally not stored in chat or audit, but every completed run must expose it.
  const reportSummaryAvailable = Boolean(r.result && r.quant && r.brief)
  if (!r.settings.profiles) missing.push('simulation profiles')
  if (!r.quant.analogs?.length) missing.push('historical baseline')
  if (!r.personas.length) missing.push('authored customers')
  if (!r.audit) missing.push('audit')
  if (!r.founderPlan) missing.push('action plan')
  missing.push(...missingRequest)
  const explicitUnavailable = new Set((r.founderPlan?.sections ?? []).filter(s => s.status === 'unavailable').map(s => s.key))
  const covered = missing.filter(x => !((x === 'authored customers' && explicitUnavailable.has('customer')) || (x === 'historical baseline' && explicitUnavailable.has('limitations'))))
  return { ready: covered.length === 0, missing: covered, explicitlyUnavailable: missing.filter(x => !covered.includes(x)), reportSummaryAvailable,
    specialRequest: r.brief.specialRequests ? { request: r.brief.specialRequests, resolution: r.specialRequestResolution ?? null } : null,
    note: 'The workspace is shown only after the saved run is complete. The Run summary and action plan are separate print/PDF-friendly report surfaces and are not added to the Audit or Harness chat tabs. No numeric hallucination guarantee is implied—facts and limitations must be disclosed.' }
}
