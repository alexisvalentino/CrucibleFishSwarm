export type SourceKind = 'rules' | 'journeys' | 'written' | 'historical' | 'experiment' | 'real'

export const SOURCES: Record<SourceKind, { label: string; short: string; question: string; meaning: string }> = {
  rules: { label: 'Rules simulation', short: 'Rules', question: 'How do generic behavior rules play out?', meaning: 'A synthetic population moves through hand-set states over time. Active means using or paying at the stated day. Rates and ranges depend on the rules.' },
  journeys: { label: 'Customer journeys', short: 'Journeys', question: 'Where might eligible customers go?', meaning: 'Synthetic profiles follow the idea-specific journey and its assumed weights. Each outcome uses its stated eligible group and time window.' },
  written: { label: 'Written stories', short: 'Stories', question: 'What might individual experiences look like?', meaning: 'Fictional, written customer stories illustrate possible reactions and friction. Their counts describe the stories, and cannot establish demand.' },
  historical: { label: 'Historical reference', short: 'History', question: 'How does the idea compare with past launches?', meaning: 'A fitted model ranks coded ideas against a reference set of past launches. Nearby cases are a separate comparison and may be absent. Scores are not success probabilities.' },
  experiment: { label: 'Synthetic A/B', short: 'A/B', question: 'What changes when one assumption changes?', meaning: 'Paired synthetic profiles compare two sets of assumptions. Differences are in percentage points and depend on the chosen weights.' },
  real: { label: 'Real-world evidence', short: 'Evidence', question: 'What have people actually done or reported?', meaning: 'Confirmed user-supplied records can describe observed behavior, survey intent or qualitative feedback. Each is labeled separately and remains unverified by the app.' },
}

export function chartSource(chart: { type: string; badge: string }): SourceKind {
  if (chart.type.startsWith('study_')) return 'journeys'
  if (chart.badge === 'WRITTEN') return 'written'
  if (chart.badge === 'FITTED' || chart.badge === 'MEASURED') return 'historical'
  return 'rules'
}
