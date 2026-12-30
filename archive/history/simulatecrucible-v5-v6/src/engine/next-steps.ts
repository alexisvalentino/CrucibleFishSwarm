import { plainDriver } from './drivers'
import type { Brief, EnsembleResult } from './types'

export interface NextStep {
  test: string
  signal: string
  threshold: string
}

/** Concrete real-world experiments derived from the verdict, top drivers and the current workaround. */
export function nextSteps(brief: Brief, r: EnsembleResult): NextStep[] {
  const wk = brief.currentWorkaround.trim() || 'their current workaround'
  const who = brief.targetUsers.trim() || 'target users'
  const worst = [...r.drivers].sort((a, b) => a.impact - b.impact)[0]
  const best = [...r.drivers].sort((a, b) => b.impact - a.impact)[0]
  const target = Math.max(5, Math.round(r.final.p10 * 100))
  const steps: NextStep[] = [
    {
      test: `7-day concierge test: deliver the offer by hand to 20–40 ${who} who currently use ${wk}.`,
      signal: 'Share who come back unprompted on day 3+ and ask to keep going',
      threshold: `≥ ${target}% (the model's low case)`,
    },
    {
      test: `Switch interview: ask 10 people using ${wk} what would make them stop using it this week.`,
      signal: `How many of the 10 raise “${best ? plainDriver(best.id, best.label) : 'The offer is worth paying for'}” without being asked`,
      threshold: '≥ 4 of 10',
    },
  ]
  if (worst && worst.impact < 0) {
    steps.push({
      test: `Friction test on “${plainDriver(worst.id, worst.label)}”: run the same landing or onboarding flow with that friction removed for half of visitors.`,
      signal: 'Step-completion gap between the two halves',
      threshold: `≥ ${Math.max(3, Math.round(Math.abs(worst.impact) * 100 * 0.5))} pts`,
    })
  }
  return steps
}
