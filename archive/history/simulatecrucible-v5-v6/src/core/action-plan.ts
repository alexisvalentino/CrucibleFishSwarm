import { studyReport } from './adaptive-study'
import type { FounderPlanKey, FounderPlanSection } from './founder-plan'
import type { RunRecord } from './types'

const phases: Array<{ title: string; keys: FounderPlanKey[] }> = [
  { title: 'Prepare the pilot', keys: ['customer', 'offer', 'marketing', 'sales', 'pricing'] },
  { title: 'Run the test', keys: ['experiment', 'execution'] },
  { title: 'Review and decide', keys: ['risks', 'decision'] },
  { title: 'Follow up', keys: ['followup'] },
]
const labels: Record<FounderPlanKey, string> = {
  interpretation: 'Interpretation', customer: 'Customer', offer: 'Offer', marketing: 'Marketing',
  sales: 'Sales', pricing: 'Pricing', risks: 'Risks', experiment: 'Experiment',
  execution: 'Execution', decision: 'Decision', followup: 'Follow-up', limitations: 'Limitations',
}
const placeholder = (s: string) => /^Advice for .+ based on the stored run facts\.?$/i.test(s.trim())
const unique = (values: string[]) => [...new Set(values.map(v => v.trim()).filter(Boolean))]

/** Present one plan from the saved recommendations and the run's actual inputs. */
export function buildActionPlan(run: RunRecord) {
  const study = run.adaptiveStudy
  const report = study?.status === 'complete' ? studyReport(study) : null
  const target = study?.plan.target || run.brief.targetUsers
  const place = study?.plan.geography.place || run.brief.region || 'the selected market'
  const idea = run.brief.ideaName
  const offer = run.brief.coreOffer
  const workaround = run.brief.currentWorkaround
  const window = study?.plan.window.label || run.settings.days + '-day window'
  const metrics = report?.results?.metrics ?? []
  const mainMetric = metrics.find(m => m.id === 'resolvedShare') ?? metrics[0]
  const channel = run.brief.market?.channel
  const saved = new Map((run.founderPlan?.sections ?? []).map(s => [s.key, s]))
  const hasSavedPlan = [...saved.values()].some(s => s.status === 'ready' && !placeholder(s.summary))
  const fallback: Record<FounderPlanKey, string> = {
    interpretation: 'Use the modeled results to choose a real test for ' + idea + '.',
    customer: 'Recruit from ' + target + ' in ' + place + '.',
    offer: 'Show the same offer to each participant. ' + offer,
    marketing: 'Invite participants through ' + (channel ? 'the recorded ' + channel + ' channel' : 'a channel they already use') + ' and record who receives the invitation.',
    sales: 'Identify who uses, approves and pays for the offer before asking for a commitment.',
    pricing: 'Record the proposed price and delivery costs before testing willingness to pay.',
    experiment: 'Compare the first useful task in ' + idea + (workaround ? ' with the current approach, ' + workaround : ' with the current approach') + '.',
    execution: 'Track ' + (mainMetric ? mainMetric.label : 'the agreed customer outcome') + ' over the ' + window + ' with its eligible denominator.',
    risks: 'Record where participants stop, need help or choose their current approach.',
    decision: 'Agree on pass, revise and stop criteria before collecting results.',
    followup: 'Revise the most common observed obstacle and test the revised offer with the same definitions.',
    limitations: 'Treat simulated outcomes as assumptions until observed customer results are available.',
  }
  const section = (key: FounderPlanKey) => {
    const s: FounderPlanSection | undefined = saved.get(key)
    const usable = !!s && s.status === 'ready' && !placeholder(s.summary)
    const action = usable ? s.summary : fallback[key]
    return { key, label: labels[key], action, steps: usable ? unique(s.steps).filter(x => x !== action) : [],
      basis: usable ? s.basis : [], unavailable: s?.status === 'unavailable' ? s.unavailableReason : undefined }
  }
  const experiment = saved.get('experiment')
  const recommendation = experiment?.status === 'ready' && !placeholder(experiment.summary)
    ? experiment.summary
    : 'Run a focused ' + idea + ' test with the target customers in ' + place + ' before expanding.'
  const evidence = metrics.length
    ? unique([...(mainMetric ? [mainMetric.id] : []), 'openedShare', 'handoffShare', ...metrics.map(m => m.id)])
      .map(id => metrics.find(m => m.id === id)).filter((m): m is NonNullable<typeof m> => !!m).slice(0, 3)
      .map(m => ({ label: m.label, value: m.count + ' of ' + m.denominator + ' eligible synthetic profiles', source: 'Customer journeys' }))
    : [{ label: 'Active at day ' + run.settings.days, value: (run.result.final.p50 * 100).toFixed(1) + '% median', source: 'Rules simulation' }]
  const observed = (run.realworld?.extractions ?? []).filter(e => run.realworld?.confirmations.some(c => c.evidenceId === e.id))
    .flatMap(e => e.items.filter(i => i.kind === 'observed').map(i => ({ label: i.metric,
      value: i.numerator !== undefined && i.denominator !== undefined ? i.numerator + ' of ' + i.denominator + ' reported' : 'Count not supplied',
      source: e.document.name + ' · ' + i.locator })))
  const limits = saved.get('limitations')
  const interpretation = saved.get('interpretation')
  return {
    recommendation, target, place, window,
    interpretation: interpretation?.status === 'ready' && !placeholder(interpretation.summary) ? interpretation.summary : null,
    phases: phases.map(p => ({ title: p.title, topics: p.keys.filter(key => {
      if (hasSavedPlan) return saved.has(key)
      if (key === 'marketing') return !!channel
      if (key === 'sales') return ['smb', 'enterprise', 'developer'].includes(run.brief.market?.buyer ?? '')
      if (key === 'pricing') return !!run.brief.market?.pricing && run.brief.market.pricing.model !== 'free'
      return true
    }).map(section) })).filter(p => p.topics.length),
    evidence: [...observed.slice(0, 2), ...evidence],
    limitation: limits?.status === 'ready' && !placeholder(limits.summary) ? limits.summary : 'The model uses assumptions. Validate the proposed actions with observed customer behavior.',
  }
}

export function actionBasisLabel(id: string, run: RunRecord) {
  if (id.startsWith('study.metric.')) return run.adaptiveStudy?.plan.metrics.find(m => m.id === id.slice('study.metric.'.length))?.label ?? 'Customer journey outcome'
  if (id.startsWith('study.')) return 'Customer journey study'
  if (id.startsWith('sim.')) return 'Rules simulation'
  if (id.startsWith('quant.') || id.startsWith('analog.')) return 'Historical idea check'
  if (id.startsWith('suggestion.')) return 'Suggested test'
  if (id.startsWith('realworld.')) return 'Reported real-world evidence'
  if (id.startsWith('persona.') || id.startsWith('churn.') || id.startsWith('crowd.')) return 'Fictional customer stories'
  if (id.startsWith('coding.') || id.startsWith('brief.')) return 'Saved brief'
  return 'Saved run fact'
}
