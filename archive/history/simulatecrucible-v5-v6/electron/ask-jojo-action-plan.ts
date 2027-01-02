import type { FounderPlanKey, FounderPlanSection } from '../src/core/founder-plan'
import type { RunRecord } from '../src/core/types'

/** Recommendations for the saved Ask Jojo support study. All thresholds remain open for review. */
export function askJojoActionPlan(run: RunRecord): FounderPlanSection[] {
  if (run.brief.ideaName !== 'Ask Jojo' || run.adaptiveStudy?.status !== 'complete')
    throw new Error('A completed Ask Jojo study is required')
  const place = run.brief.region || 'the selected market'
  const days = run.adaptiveStudy.plan.window.days
  const section = (key: FounderPlanKey, title: string, summary: string, steps: string[], basis: string[]): FounderPlanSection =>
    ({ key, title, summary, steps, basis, status: 'ready' })
  return [
    section('interpretation', 'Interpretation',
      'The modeled support journey provides a starting point for a limited pilot. Actual use and resolution still need measurement.',
      ['Review the journey outcomes with their eligible denominators.', 'Keep the rules simulation and historical ranking separate from support outcomes.'],
      ['study.metric.openedShare', 'study.metric.resolvedShare', 'sim.p50']),
    section('customer', 'Customer',
      'Start with existing homeowners in ' + place + ' who have an air-conditioner repair or warranty need.',
      ['Ask the service team to identify eligible customers through its existing channels.', 'Record the type of support need and current contact route before offering the pilot.', 'Keep customers without a current need separate from the support cohort.'],
      ['study.population', 'study.metric.resolvedShare']),
    section('offer', 'Offer',
      'Make repair status, the next step and the route to a human service agent clear in the pilot.',
      ['Show the customer the current repair or warranty status when it is available.', 'Explain what happens next and who owns an unresolved request.', 'Record cases where status is missing or a handoff is needed.'],
      ['study.metric.resolvedShare', 'study.metric.handoffShare']),
    section('marketing', 'Marketing',
      'Invite eligible customers through an existing service channel when they have a support need.',
      ['Draft an invitation such as “Have a repair update to check? Try Ask Jojo to follow your request or reach the service team.”', 'Use one invitation and record how many eligible customers receive it.', 'Record why customers choose their current support channel.'],
      ['coding.channel', 'study.metric.openedShare']),
    section('sales', 'Sales',
      'Agree on pilot ownership with the service team and the person approving the rollout.',
      ['Name the service owner and the person who approves the pilot.', 'Agree who maintains status updates and receives escalations.', 'Review unresolved cases with the service owner before expanding.'],
      ['coding.buyer', 'study.metric.handoffShare']),
    section('pricing', 'Pricing',
      'Confirm who pays and estimate service costs before setting a price.',
      ['Record the cost of handling a request and a human handoff.', 'Confirm whether the recorded one-time pricing model applies to the company or customer.', 'Compare the proposed price with delivery costs before quoting.'],
      ['coding.pricing', 'coding.unitEconomics']),
    section('risks', 'Risks',
      'Watch for unclear handoffs and customers who prefer the hotline, email or service center.',
      ['Review requests that end without a useful outcome.', 'Ask customers which support route they chose and why.', 'Record cases where service status was unavailable.'],
      ['study.metric.handoffShare', 'study.metric.resolvedShare']),
    section('experiment', 'Experiment',
      'Run a limited repair-status and warranty pilot with existing customers in ' + place + ' before expanding.',
      ['Offer the same Ask Jojo support task to eligible customers and record their current support route.', 'Compare the observed outcome with the customer’s usual hotline, email or service-center process using matching definitions.', 'Set pass and stop criteria with the service owner before collecting results.'],
      ['study.population', 'study.metric.openedShare', 'study.metric.resolvedShare']),
    section('execution', 'Execution',
      'Track invitations, opens, useful outcomes and handoffs through the proposed ' + days + '-day support window.',
      ['Confirm the pilot window and define an eligible customer and useful resolution.', 'Count invitations and opens, then record resolutions, handoffs and repeat support needs with their denominators.', 'Review product inquiries separately from support resolution.'],
      ['study.settings', 'study.metric.openedShare', 'study.metric.returnShare', 'study.metric.inquiryShare']),
    section('decision', 'Decision',
      'Expand only after observed support outcomes meet the criteria agreed before the pilot.',
      ['Compare observed useful outcomes and handoffs with the precommitted criteria.', 'Review unresolved requests and customer reasons for choosing another channel.', 'Choose whether to expand, revise the handoff or stop the pilot.'],
      ['study.metric.resolvedShare', 'study.metric.handoffShare', 'study.metric.returnShare']),
    section('followup', 'Follow-up',
      'Revise the largest observed obstacle and retest it with the same outcome definitions.',
      ['Assign the service owner to review unresolved and repeated requests.', 'Update the affected status or handoff step after reviewing the cases.', 'Run a linked scenario only for assumptions supported by the new evidence.'],
      ['study.metric.returnShare', 'study.metric.handoffShare']),
    section('limitations', 'Limitations',
      'The customer profiles and outcomes are synthetic. Local customer behavior and costs remain unverified.',
      ['Keep modeled counts separate from observed pilot results.', 'Treat repeated seeds as simulation variation under the same assumptions.', 'Record the source and scope of any real customer evidence.'],
      ['study.population', 'study.metric.resolvedShare', 'quant.idea']),
  ]
}
