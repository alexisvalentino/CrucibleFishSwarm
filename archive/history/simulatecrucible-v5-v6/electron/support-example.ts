// Scripted, fictional fixture; never observational customer evidence.
import { buildFacts } from '../src/core/facts'
import { RunService } from '../src/core/service'
import { ARCHETYPE_PLAN } from '../src/core/personas'
import type { Persona } from '../src/core/types'
import { ASK_JOJO_COMMUNITIES } from '../src/core/traction'

export function seedSupportExample(svc: RunService) {
const assumption = (text: string) => `Example assumption: ${text}`
const run = svc.create({
  title: 'Ask Jojo',
  mode: 'existing_initiative',
  brief: {
    ideaName: 'Ask Jojo', targetUsers: 'Power Customers: residential homeowners and condo dwellers with frequent, varied or complex home-care needs in selected Metro Manila communities',
    coreOffer: 'Hypothetical trusted home-care guide that helps people understand a concern, compare fixes and providers, and see the job through across the home.',
    currentWorkaround: 'Assumed family referrals, Viber and Facebook groups, technicians, service hotlines and building staff', region: 'Philippines',
    notes: 'Scripted fixture: Ask Jojo is the default V5 workspace example. All personas and outcomes are fictional templates, not observations or real-world evidence. The run demonstrates the adaptive Idea traction study, synthetic Power Customer population review, behavior-first Simulation, separate Idea check, optional founder Plan, source-linked evidence workflow and deletable run workspace. Target communities come from the Ask Jojo prototype. No demographic ratio is claimed as measured.',
    identity: {
      jobToBeDone: assumption('Get a trusted ally to help with any home concern from first question through a job done right.'),
      productCategory: assumption('AI-led whole-home care guidance and provider comparison.'),
      userProblem: assumption('Power Customers carry the burden of fragmented know-how, trust, provider access, coordination and records.'),
      userMoment: assumption('A breakdown, repeat repair, preventive need, home purchase, renovation or remote family-home issue.'),
      behaviorReplaced: assumption('Family referrals, Viber and Facebook groups, technicians, hotlines and building staff.'),
      valueMechanism: assumption('Continuity helps diagnose, weigh fixes, choose providers and see the job through.'),
      deliverySurface: assumption('Ask Jojo website preview with case studies and guided conversation; no live booking in this fixture.'),
      acquisitionContext: assumption('Village and condo communities, referrals and trusted Concepcion brand context introduce homeowners.'),
      monetizationMechanism: assumption('Not included in this traction study; this phase measures engagement and questions only.'),
      geography: assumption('Selected Metro Manila villages and condo clusters listed in the Ask Jojo prototype.'),
    },
  },
  answers: { buyer: 'consumer', frequency: 'monthly', pain: 'medium', switching: 'some', channel: 'community', trustKinds: ['home', 'data'], competition: 'strong', regulation: 'some', unitEconomics: 'unknown', subsidy: false, pricing: { model: 'commission', amount: 0, takeRate: 10 }, currency: 'PHP', currentSpend: 0, regulated: [] },
  because: Object.fromEntries(Object.entries({
    buyer: 'Residential homeowner and condo-dweller engagement is modeled, not provider procurement.', frequency: 'Home-care needs are episodic and varied; this study does not use daily retention as its outcome.',
    pricing: 'A hypothetical 10% marketplace take rate is used; customer and provider prices are unknown.', currency: 'Local pricing is in PHP.', currentSpend: 'Current spend is unknown; no market price is fabricated.',
    pain: 'A repair can be urgent, but incident severity varies.', unitEconomics: 'Provider acquisition and service costs are unknown.', competition: 'Facebook groups, referrals and informal providers are assumed strong alternatives.',
    regulation: 'Privacy, consumer protection and home-service obligations need review.', subsidy: 'No adoption subsidy is assumed.', switching: 'Households can try Ask Jojo without abandoning current referrals.',
    channel: 'Community groups and condo networks are a synthetic acquisition hypothesis.', trustKinds: 'Home access, addresses and contact data require trust.', supply: 'Provider readiness is not modeled in this consumer-demand fixture.', regulated: 'No regulated goods are sold by this marketplace.',
  }).map(([key, text]) => [key, assumption(text)])),
  settings: { seeds: 12, profiles: 400, days: 30 },
})

const CITIES = ASK_JOJO_COMMUNITIES
const JOBS = ['Teacher', 'Nurse', 'Call-centre agent', 'Sari-sari store owner', 'Technician', 'Dealer staff', 'Office clerk', 'Freelancer']
const HATE = ['Serial number asked up front', 'Slow replies at night', 'Wrong answer about warranty', 'Asks for address and phone', 'No Tagalog option']
const LOVE = ['Booking a visit', 'Ticket tracking', 'Warranty check', 'Instant answers']
const roleOf = (i: number) => (i % 11 === 0 ? 'VOCAL_KOL' : i % 4 === 0 ? 'ACTIVE_COMMENTER' : 'SILENT_LURKER')

const personas: Persona[] = []
for (const plan of ARCHETYPE_PLAN) {
  const n = plan.to - plan.from + 1
  const keep = { HAIR_ON_FIRE_POWER_USER: 0.8, PRAGMATIC_URBAN_MAINSTREAM: 0.55, SKEPTICAL_INCUMBENT_LOYALIST: 0.3, PRICE_SENSITIVE_FREE_RIDER: 0.35, B2B_SUPPLY_SIDE_PARTNER: 0.7 }[plan.archetype]
  for (let k = 0; k < n; k++) {
    const id = plan.from + k
    const d1 = (k * 7 + id) % 10 < 9
    const d14 = d1 && k / n < keep + 0.15
    const d30 = d14 && k / n < keep
    personas.push({
      id, name: `Customer ${id}`, age: 22 + ((id * 7) % 38), locationCity: CITIES[id % CITIES.length], occupation: JOBS[(id * 3) % JOBS.length], monthlyDisposableBudgetLocal: `PHP ${(6 + (id % 9)) * 1000}`,
      archetype: plan.archetype, socialInfluenceRole: roleOf(id), specificIdentityContext: `Scripted fictional persona, not an observation: ${plan.archetype.toLowerCase().replace(/_/g, ' ')}; household appliance owner with scenario ${id}. Partner archetype represents an owner who also works around service, not a procurement buyer.`, incumbentToolsUsed: ['Hotline'],
      round1Day1Action: d1 ? 'ADOPT_PASSIVELY' : 'BOUNCE_IMMEDIATELY', round1ReactionNote: d1 ? `Scripted day 1: tries ${LOVE[id % LOVE.length]} during an appliance issue.` : 'Scripted day 1: returns to the hotline rather than share a serial number.',
      round2Day14Action: d14 ? 'ADOPT_PASSIVELY' : d1 ? 'POST_FRICTION_COMPLAINT' : 'BOUNCE_IMMEDIATELY', round2SocialContagionNote: d14 ? 'Scripted day 14: checks an open service ticket; mentions the booking shortcut to a relative.' : d1 ? 'Scripted day 14: complains about unclear human escalation after a warranty question.' : 'Scripted day 14: ignores a shared chat link because no support episode is open.',
      round3Day30Action: d30 ? 'ADOPT_PASSIVELY' : 'INFLUENCED_TO_CHURN', round3Day30ReactionNote: d30 ? 'Scripted day 30: follows up on service completion; this is episodic use, not a daily habit.' : 'Scripted day 30: no further support need; the forced lifecycle label is not evidence of permanent rejection.', episodicMemoryLog: [`Scripted day 1: scenario ${id}, initial support attempt.`, `Scripted day 14: ${d14 ? 'ticket follow-up' : 'no active ticket interaction'}.`, `Scripted day 30: ${d30 ? 'service follow-up' : 'support episode inactive'}.`],
      favoriteFeature: LOVE[id % LOVE.length], mostHatedFeature: HATE[(id + plan.from) % HATE.length], willingnessToPayMonthlyUsdDay14: 0, willingnessToPayMonthlyUsdDay30: 0,
      finalLifecycleStatus: d30 ? 'FREE_ACTIVE_DATA_CONTRIBUTOR' : 'CHURNED_PERMANENTLY',
    })
  }
}
const out = svc.addPersonas(run.id, personas)
if (out.errors.length || out.total !== 100 || out.added !== 100) {
  throw new Error(`Support fixture persona validation failed: ${out.added} added, ${out.total} total; ${out.errors.join('; ')}`)
}
const facts = buildFacts(out.run)
const basis = (id: string) => {
  const fact = facts.find(f => f.id === id)
  if (!fact) throw new Error(`Missing audit fact ${id}`)
  return fact.source
}
return svc.setAudit(run.id, {
  headline: 'Hypothetical support scenario: scripted outcomes are not customer evidence.',
  findings: [
    { text: 'Example assumption: owner adoption is consumer behavior, not enterprise procurement.', basis: basis('coding.buyer'), severity: 'info' },
    { text: 'Example assumption: infrequent support episodes make daily retention an unsuitable success criterion.', basis: basis('coding.frequency'), severity: 'risk' },
    { text: 'Reference matching is limited; launch comparisons do not validate this support product.', basis: basis('evidence.coverage'), severity: 'watch' },
    { text: 'All persona outcomes are scripted fictional templates, not observed adoption.', basis: basis('crowd.summary'), severity: 'info' },
    { text: 'Example assumption: home access and contact data require safety and privacy controls.', basis: basis('coding.trustKinds'), severity: 'risk' },
  ],
  risks: [
    'Infrequent episodic use can look like churn; measure resolution and return at the next support need rather than daily retention.',
    'Unsafe instructions or wrong warranty answers need verified knowledge and human escalation.',
    'Service booking and ticket tracking can expose addresses, phone numbers and private ticket data.',
    'Scripted personas and reference matches are not real-world evidence of demand or safe resolution.',
    'This fixture demonstrates the optional Plan tab; it is derived advice, not an LLM market verdict or calibrated output.',
  ],
  nextSteps: [
    { action: 'Test episode resolution, booking completion and time to human escalation with consented owners.', why: 'Proposed research, not an observed result; measure the support job rather than a daily habit.', basis: basis('coding.frequency') },
    { action: 'Review unsafe advice, warranty uncertainty, escalation and data minimization before any pilot.', why: 'Hypothetical home and privacy risks require safeguards.', basis: basis('coding.trustKinds') },
    { action: 'Review the optional Plan tab as derived advice, then use human judgment before a real test.', why: 'The Plan organizes stored facts but cannot establish product-specific outcomes.', basis: basis('suggestion.0') },
  ],
})
}
