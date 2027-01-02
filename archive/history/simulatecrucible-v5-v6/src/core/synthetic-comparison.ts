import { z } from 'zod'
import { mulberry32 } from '../engine/rng'
import { approveStudy, matchesStudyCondition, prepareStudy, runStudy, StudyPlanZ, studyReport, type StudyPlan } from './adaptive-study'
import type { RunRecord } from './types'

export const SyntheticComparisonInputZ = z.object({
  plan: StudyPlanZ,
  seed: z.number().int().min(0).max(0xffffffff),
  label: z.string().trim().min(2).max(120),
  variantLabel: z.string().trim().min(2).max(120),
  nodeId: z.string().min(1).max(40),
  edgeIndex: z.number().int().min(0).max(19),
  multiplier: z.number().finite().min(0.1).max(5),
  primaryMetric: z.string().min(1).max(40),
}).strict()
export type SyntheticComparisonInput = z.infer<typeof SyntheticComparisonInputZ>

/** Editable assumptions for a first-use comparison. Existing run data remains unchanged. */
export function comparisonTemplate(run: RunRecord): SyntheticComparisonInput {
  let plan: StudyPlan
  if (run.adaptiveStudy) {
    plan = structuredClone(run.adaptiveStudy.plan)
  } else {
    const launchRegion = run.brief.region?.trim() || 'Unspecified market'
    // An explicitly named launch scope wins. A narrower target can clarify a broad legacy brief.
    const region = !run.brief.geographyScope && ['Philippines', 'Unspecified market'].includes(launchRegion)
      && /\b(?:in|within|across)\s+Metro Manila\b/i.test(run.brief.targetUsers) ? 'Metro Manila' : launchRegion
    plan = StudyPlanZ.parse({
      ideaName: run.brief.ideaName.slice(0, 180), target: run.brief.targetUsers.slice(0, 180),
      geography: { scope: run.brief.geographyScope ?? (region === 'Unspecified market' ? 'unspecified' : region === 'Philippines' ? 'country' : /\bcity\b/i.test(region) ? 'city' : /\btown\b/i.test(region) ? 'town' : /\bbarangay|neighborhood\b/i.test(region) ? 'hyperlocal' : 'region'), ...(region !== 'Unspecified market' ? { place: region } : {}), locations: [{ name: region, weight: 1 }] },
      populationBasis: { mode: 'user_supplied', note: 'Target and location come from the saved brief. All journey weights and customer attributes are illustrative assumptions.', sources: [] },
      profileSize: Math.max(100, Math.min(500, run.settings.profiles)),
      fields: [{ key: 'nextNeed', label: 'Another need arises', kind: 'boolean', probability: 0.3 }],
      segments: [], channels: [{ value: 'Unspecified channel', weight: 1 }],
      surface: { type: 'other', description: 'First-use journey for the offer in the saved brief.' },
      window: { label: `${run.settings.days}-day window`, days: run.settings.days },
      start: 'reached',
      nodes: [
        { id: 'reached', label: 'Encountered the offer', edges: [{ to: 'considered', weight: 55 }, { to: 'declined', weight: 45 }] },
        { id: 'declined', label: 'Did not consider the offer', terminal: true },
        { id: 'considered', label: 'Considered the offer', edges: [{ to: 'firstUse', weight: 55 }, { to: 'didNotTry', weight: 45 }] },
        { id: 'didNotTry', label: 'Kept the current approach', terminal: true },
        { id: 'firstUse', label: 'Tried the offer', edges: [{ to: 'value', weight: 70 }, { to: 'failed', weight: 30 }] },
        { id: 'failed', label: 'Did not get a useful outcome', terminal: true },
        { id: 'value', label: 'Got a useful outcome', edges: [{ to: 'returned', weight: 1, when: { field: 'nextNeed', equals: true } }, { to: 'finished', weight: 1 }], delayDays: 1 },
        { id: 'returned', label: 'Returned for another need', terminal: true, delayDays: 7 },
        { id: 'finished', label: 'Finished the interaction', terminal: true },
      ],
      metrics: [
        { id: 'firstUseShare', label: 'Tried among eligible customers', event: 'firstUse', denominator: 'all' },
        { id: 'valueShare', label: 'Useful outcome among triers', event: 'value', denominator: 'firstUse' },
        { id: 'returnShare', label: 'Returned among useful outcomes', event: 'returned', denominator: 'value' },
      ],
    })
    if (run.brief.ideaName.toLowerCase() === 'metrofix home services') {
      plan = StudyPlanZ.parse({
        ...plan,
        populationBasis: { ...plan.populationBasis, note: 'The brief describes Metro Manila households and landlords. Trust, service needs, provider availability and all weights are assumptions.' },
        fields: [
          { key: 'serviceType', label: 'Repair or cleaning need', kind: 'category', options: ['Plumbing', 'Electrical', 'Aircon', 'Cleaning'].map(value => ({ value, weight: 1 })) },
          { key: 'trustConcern', label: 'Concern about provider trust', kind: 'boolean', probability: 0.5 },
          { key: 'providerAvailable', label: 'Suitable provider available', kind: 'boolean', probability: 0.7 },
          { key: 'nextNeed', label: 'Another service need arises', kind: 'boolean', probability: 0.3 },
        ],
        segments: [{ field: 'serviceType', label: 'Service type' }, { field: 'trustConcern', label: 'Trust concern' }, { field: 'providerAvailable', label: 'Provider availability' }],
        channels: [{ value: 'Community and referrals', weight: 1 }],
        surface: { type: 'other', description: 'Home-service booking through mobile or chat, with estimates and appointment tracking.' },
        nodes: [
          { id: 'reached', label: 'Encountered MetroFix', edges: [{ to: 'considered', weight: 55 }, { to: 'declined', weight: 45 }] },
          { id: 'declined', label: 'Kept the current provider', terminal: true },
          { id: 'considered', label: 'Considered booking', edges: [{ to: 'trustReview', weight: 1, when: { field: 'trustConcern', equals: true } }, { to: 'request', weight: 1, when: { field: 'trustConcern', equals: false } }] },
          { id: 'trustReview', label: 'Reviewed provider trust and estimates', edges: [{ to: 'request', weight: 65 }, { to: 'declined', weight: 35 }] },
          { id: 'request', label: 'Requested a service', edges: [{ to: 'matched', weight: 1, when: { field: 'providerAvailable', equals: true } }, { to: 'unmatched', weight: 1, when: { field: 'providerAvailable', equals: false } }] },
          { id: 'unmatched', label: 'No suitable provider available', terminal: true },
          { id: 'matched', label: 'Matched with a provider', edges: [{ to: 'completed', weight: 8 }, { to: 'cancelled', weight: 2 }], delayDays: 1 },
          { id: 'cancelled', label: 'Booking cancelled', terminal: true },
          { id: 'completed', label: 'Completed a useful service', edges: [{ to: 'returned', weight: 1, when: { field: 'nextNeed', equals: true } }, { to: 'finished', weight: 1, when: { field: 'nextNeed', equals: false } }], delayDays: 2 },
          { id: 'returned', label: 'Returned for another service', terminal: true, delayDays: 7 },
          { id: 'finished', label: 'Finished this service need', terminal: true },
        ],
        metrics: [
          { id: 'firstUseShare', label: 'Requested service among eligible customers', event: 'request', denominator: 'all' },
          { id: 'matchShare', label: 'Matched among requests', event: 'matched', denominator: 'request' },
          { id: 'valueShare', label: 'Completed among matches', event: 'completed', denominator: 'matched' },
          { id: 'returnShare', label: 'Returned among completed services', event: 'returned', denominator: 'completed' },
        ],
      })
    }
  }
  // Existing studies may begin after exposure. Add an explicit opportunity before that step.
  if (!plan.nodes.some(n => n.id === 'eligibleOpportunity') && plan.nodes.length <= 28) {
    const previousStart = plan.start
    if (!plan.nodes.some(n => n.id === 'notReached')) {
      plan.nodes.unshift(
        { id: 'eligibleOpportunity', label: 'Eligible for the offer', terminal: false, captureTopic: false, delayDays: 0,
          edges: [{ to: previousStart, weight: 60 }, { to: 'notReached', weight: 40 }] },
        { id: 'notReached', label: 'Did not encounter the offer', terminal: true, captureTopic: false, delayDays: 0, edges: [] },
      )
      plan.start = 'eligibleOpportunity'
      if (plan.metrics.length < 20 && !plan.metrics.some(m => m.id === 'reachShare')) plan.metrics.push({ id: 'reachShare', label: 'Reached among eligible customers', event: previousStart, denominator: 'all' })
    }
  }
  plan.populationBasis.note = (plan.populationBasis.note + ' Exposure and transition weights in this comparison are assumptions.').slice(0, 180)
  plan = StudyPlanZ.parse(plan)
  const node = plan.nodes.find(n => n.id === 'eligibleOpportunity') ?? plan.nodes.find(n => n.id === 'reached' && n.edges.length > 1) ?? plan.nodes.find(n => n.edges.length > 1)
  if (!node) throw new Error('The study needs a branching step for a comparison.')
  return {
    plan, seed: 20261219, label: 'First-use comparison', variantLabel: 'More visible entry point',
    nodeId: node.id, edgeIndex: 0, multiplier: 1.5,
    primaryMetric: plan.metrics.find(m => m.id === 'openedShare' || m.id === 'firstUseShare')?.id ?? plan.metrics[0].id,
  }
}

export function runSyntheticComparison(run: RunRecord, input: unknown) {
  const spec = SyntheticComparisonInputZ.parse(input)
  if (spec.plan.ideaName.toLowerCase() !== run.brief.ideaName.toLowerCase()) throw new Error('The plan must match this run’s idea.')
  const metric = spec.plan.metrics.find(m => m.id === spec.primaryMetric)
  if (!metric) throw new Error('Select a metric in the study plan.')
  const node = spec.plan.nodes.find(n => n.id === spec.nodeId)
  if (!node || node.edges.length < 2 || !node.edges[spec.edgeIndex]) throw new Error('Select a branching step and an existing transition.')
  const draft = prepareStudy(spec.plan, spec.seed)
  const variant = structuredClone(spec.plan)
  variant.nodes.find(n => n.id === spec.nodeId)!.edges[spec.edgeIndex].weight *= spec.multiplier
  const variantPlan = StudyPlanZ.parse(variant)
  const a = runStudy(approveStudy(draft), { paired: true })
  const b = runStudy(approveStudy({ ...draft, plan: variantPlan }), { paired: true })
  const eligible = a.journeys.filter(j => {
    if (!j.events.includes(node.id)) return false
    const profile = draft.profiles[j.profileId - 1]
    const chosen = node.edges[spec.edgeIndex]
    return (!chosen.when || matchesStudyCondition(chosen.when, profile)) &&
      node.edges.filter(e => !e.when || matchesStudyCondition(e.when, profile)).length > 1
  }).length
  if (!eligible) throw new Error('The selected transition has no competing eligible paths in this population. Choose another step or transition.')
  const ar = studyReport(a).results!, br = studyReport(b).results!
  const metrics = ar.metrics.map(m => {
    const other = br.metrics.find(x => x.id === m.id)!
    return { id: m.id, label: m.label, a: m, b: other, changePoints: m.share === null || other.share === null ? null : (other.share - m.share) * 100 }
  })
  const pairs = a.journeys.map((j, i) => {
    const k = b.journeys[i]
    const eligibleFor = (events: string[]) => metric.denominator === 'all' || events.includes(metric.denominator)
    const ea = eligibleFor(j.events), eb = eligibleFor(k.events)
    return [Number(ea && j.events.includes(metric.event)), Number(ea), Number(eb && k.events.includes(metric.event)), Number(eb)]
  })
  const random = mulberry32((spec.seed ^ 0x6a09e667) >>> 0), changes: number[] = []
  for (let draw = 0; draw < 300; draw++) {
    let ca = 0, na = 0, cb = 0, nb = 0
    for (let i = 0; i < pairs.length; i++) {
      const p = pairs[Math.floor(random() * pairs.length)]
      ca += p[0]; na += p[1]; cb += p[2]; nb += p[3]
    }
    if (na && nb) changes.push((cb / nb - ca / na) * 100)
  }
  changes.sort((x, y) => x - y)
  const quantile = (p: number) => changes.length ? changes[Math.floor((changes.length - 1) * p)] : null
  return {
    spec, profiles: draft.profiles.length, affectedEligible: eligible, metrics,
    interval: { low: quantile(0.025), high: quantile(0.975), resamples: changes.length },
    transition: { from: node.label, to: spec.plan.nodes.find(n => n.id === node.edges[spec.edgeIndex].to)!.label },
    method: 'Paired synthetic profiles and step-level random draws. The interval resamples paired profiles and excludes uncertainty in the assumed weights.',
  }
}

export type SyntheticComparison = ReturnType<typeof runSyntheticComparison> & { id: string; createdAt: string }
