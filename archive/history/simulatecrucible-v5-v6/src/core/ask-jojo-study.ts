import { StudyPlanZ, type StudyPlan } from './adaptive-study'
import { askJojoPopulation } from './ask-jojo-population'

/** Customer-support study for the saved Ask Jojo brief. Transition weights are assumptions. */
export function askJojoStudyPlan(context: { target?: string; region?: string; days?: number; profiles?: number; scope?: StudyPlan['geography']['scope']; locations?: StudyPlan['geography']['locations'] } = {}) {
  const edge = (to: string, weight: number, when?: { field: string; equals: string | boolean }, reason?: string) => ({ to, weight, ...(when ? { when } : {}), ...(reason ? { reason } : {}) })
  const node = (id: string, label: string, edges: ReturnType<typeof edge>[], delayDays = 0, captureTopic = false) => ({ id, label, edges, terminal: !edges.length, delayDays, captureTopic })
  const intent = (value: string) => ({ field: 'requestType', equals: value })
  const region = context.region === undefined ? 'Philippines' : context.region.trim()
  const population = askJojoPopulation(region, context.scope, context.locations)
  const sourced = population.populationBasis.mode === 'source_informed'
  const topics = [
    { label: 'Repair status', exampleQuestion: 'What is the status of my repair and what happens next?' },
    { label: 'New repair', exampleQuestion: 'How do I arrange help for a product that needs repair?' },
    { label: 'Warranty', exampleQuestion: 'What is the next step for a repair under warranty?' },
    { label: 'Product inquiry', exampleQuestion: 'Who can help me learn more about this product?' },
  ]
  return StudyPlanZ.parse({
    ideaName: 'Ask Jojo', target: context.target || 'Existing customers, especially homeowners who bought products such as air conditioners',
    ...population,
    populationMixes: [
      ...(population.populationMixes ?? []),
      { field: 'requestType', when: { field: 'relationship', equals: 'Existing customer' }, values: [
        { value: 'Repair status', weight: 40 }, { value: 'New repair', weight: 30 },
        { value: 'Warranty', weight: 20 }, { value: 'Product inquiry', weight: 10 },
      ] },
      ...([['Repair status', 25], ['New repair', 55], ['Warranty', 45], ['Product inquiry', 15]] as const).map(([request, human]) => ({
        field: 'needsHuman', when: { field: 'requestType', equals: request },
        values: [{ value: true, weight: human }, { value: false, weight: 100 - human }],
      })),
    ],
    profileSize: Math.max(100, Math.min(500, context.profiles || 100)),
    window: { label: `${context.days ?? 30}-day support window`, days: context.days ?? 30 },
    segments: [{ field: 'relationship', label: 'Customer relationship' }, { field: 'requestType', label: 'Reason for contact' }, { field: 'needsHuman', label: 'Human help needed' },
      { field: 'propertyType', label: 'Building type' }, { field: 'sex', label: 'Contact sex' }, { field: 'ageBand', label: 'Contact age' },
      { field: 'homeowner', label: 'Homeownership' }, { field: 'productGroup', label: 'Product group' }],
    fields: [
      { key: 'relationship', label: 'Relationship', kind: 'category', options: [{ value: 'Existing customer', weight: 90 }, { value: 'Prospective customer', weight: 10 }] },
      { key: 'productGroup', label: 'Product owned or considered', kind: 'category', options: [{ value: 'Air conditioner', weight: 80 }, { value: 'Other appliance', weight: 20 }] },
      { key: 'propertyType', label: 'Building type', kind: 'category', options: (sourced ? [['Single house', 90.3], ['Apartment or rowhouse', 6], ['Other building', 3.7]] as const : [['Single house', 4], ['Apartment or rowhouse', 3], ['Other building', 1]] as const).map(([value, weight]) => ({ value, weight })) },
      { key: 'tenure', label: 'Housing tenure', kind: 'category', options: [{ value: 'Own house and lot', weight: 70 }, { value: 'Own house on other land', weight: 15 }, { value: 'Rent house or room', weight: 10 }, { value: 'Other tenure', weight: 5 }] },
      { key: 'homeowner', label: 'Homeowner', kind: 'boolean', probability: 0 },
      { key: 'householdSize', label: 'People in household', kind: 'number', min: 1, max: 8, step: 1 },
      { key: 'sleepingRooms', label: 'Rooms used for sleeping', kind: 'number', min: 1, max: 5, step: 1 },
      { key: 'otherRooms', label: 'Other living rooms (assumed)', kind: 'number', min: 1, max: 3, step: 1 },
      { key: 'totalRooms', label: 'Living and sleeping rooms', kind: 'number', min: 2, max: 8, step: 1 },
      { key: 'sex', label: 'Modeled contact sex', kind: 'category', options: [{ value: 'Male', weight: sourced ? 50.5 : 1 }, { value: 'Female', weight: sourced ? 49.5 : 1 }] },
      { key: 'ageBand', label: 'Contact age band', kind: 'category', options: [{ value: '18–24', weight: 12 }, { value: '25–34', weight: 27 }, { value: '35–44', weight: 28 }, { value: '45–54', weight: 18 }, { value: '55–64', weight: 10 }, { value: '65+', weight: 5 }] },
      { key: 'requestType', label: 'Reason for contact', kind: 'category', options: topics.map(t => ({ value: t.label, weight: 1 })) },
      { key: 'needsHuman', label: 'Needs human assistance', kind: 'boolean', probability: 0.3 },
      { key: 'nextNeed', label: 'Another support need arises', kind: 'boolean', probability: 0.3 },
    ],
    profileRules: [
      { when: { field: 'relationship', equals: 'Prospective customer' }, field: 'requestType', value: 'Product inquiry' },
      { when: { field: 'tenure', equals: 'Own house and lot' }, field: 'homeowner', value: true },
      { when: { field: 'tenure', equals: 'Own house on other land' }, field: 'homeowner', value: true },
    ],
    derivedSums: [{ field: 'totalRooms', inputs: ['sleepingRooms', 'otherRooms'] }],
    channels: ['Existing customer network', 'Service center', 'Hotline', 'Email', 'Viber'].map(value => ({ value, weight: 1 })),
    surface: { type: 'other', description: 'Ask Jojo support across the proposed app, web, Viber and email touchpoints, with human service handoff.' },
    start: 'eligibleOpportunity', topicField: 'requestType', topics,
    nodes: [
      node('eligibleOpportunity', 'Eligible for a support touchpoint', [edge('reached', 60), edge('notReached', 40, undefined, 'The customer may not encounter the support entry point.')]),
      node('notReached', 'Did not encounter the support touchpoint', []),
      node('reached', 'Reached through a support touchpoint', [edge('opened', 55), edge('ignored', 45, undefined, 'The customer may stay with the current support channel.')]),
      node('ignored', 'Did not open Ask Jojo', []),
      node('opened', 'Opened Ask Jojo', [edge('support', 1, intent('Repair status')), edge('support', 1, intent('New repair')), edge('support', 1, intent('Warranty')), edge('productInquiry', 1, intent('Product inquiry'))]),
      node('support', 'Started a support request', [edge('status', 1, intent('Repair status')), edge('repair', 1, intent('New repair')), edge('warranty', 1, intent('Warranty'))]),
      node('status', 'Requested repair status', [edge('review', 1)], 0, true),
      node('repair', 'Requested repair assistance', [edge('review', 1)], 0, true),
      node('warranty', 'Asked about warranty', [edge('review', 1)], 0, true),
      node('review', 'Evaluated the support response', [edge('resolved', 65, { field: 'needsHuman', equals: false }), edge('handoff', 60, { field: 'needsHuman', equals: true }, 'The request may need a service specialist.'), edge('unresolved', 15, undefined, 'The response may leave the next step unclear.')]),
      node('handoff', 'Referred to a human service channel', [edge('resolved', 7), edge('unresolved', 3, undefined, 'The handoff may leave the issue unresolved.')], 1),
      node('resolved', 'Obtained a useful support outcome', [edge('returned', 1, { field: 'nextNeed', equals: true }), edge('finished', 1, { field: 'nextNeed', equals: false })], 2),
      node('returned', 'Returned for another support need', [], 14),
      node('finished', 'Finished this contact', []),
      node('unresolved', 'Support outcome unresolved', [], 2),
      node('productInquiry', 'Made a product inquiry', [edge('qualified', 4), edge('finished', 6)], 0, true),
      node('qualified', 'Potential follow-up identified', []),
    ],
    metrics: [
      { id: 'openedShare', label: 'Opened Ask Jojo', event: 'opened', denominator: 'all' },
      { id: 'resolvedShare', label: 'Useful outcome among support requests', event: 'resolved', denominator: 'support' },
      { id: 'handoffShare', label: 'Human handoff among support requests', event: 'handoff', denominator: 'support' },
      { id: 'returnShare', label: 'Returned among resolved requests', event: 'returned', denominator: 'resolved' },
      { id: 'inquiryShare', label: 'Product inquiries among eligible customers', event: 'productInquiry', denominator: 'all' },
      { id: 'followupShare', label: 'Potential follow-ups among inquiries', event: 'qualified', denominator: 'productInquiry' },
      { id: 'reachedShare', label: 'Reached among eligible customers', event: 'reached', denominator: 'all' },
    ],
  })
}
