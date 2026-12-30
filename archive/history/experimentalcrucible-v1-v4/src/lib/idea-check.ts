import { DEFAULT_MARKET } from '@/engine/market'
import { referenceResult, withAiAnswers, type ReferenceResult } from '@/engine/reference'
import type { Brief } from '@/engine/types'
import type { Judge } from '@/lib/api'
import { judgeKey } from '@/hooks/use-workbench'

/** The AI's coded answers in the shape the idea check reads. */
export const aiAnswersOf = (j: Judge) => ({
  pain: j.answers.pain.value,
  competition: j.answers.competition.value,
  unitEconomics: j.answers.unitEconomics.value,
  regulation: j.answers.regulation.value,
  subsidy: j.answers.subsidy.value,
})

/**
 * The idea check for the brief as it is now. `own` uses only the founder's answers; `shown` also
 * fills the empty ones from the AI check when one was made for this exact brief. `judge` is that
 * check, or undefined when none exists or the idea has changed since.
 */
export function ideaCheckFor(brief: Brief, judge?: (Judge & { key: string }) | Judge): { own: ReferenceResult; shown: ReferenceResult; judge?: Judge } {
  const market = brief.market ?? DEFAULT_MARKET
  const own = referenceResult(market)
  const current = judge && 'key' in judge && judge.key === judgeKey(brief) ? judge : undefined
  return { own, shown: current ? referenceResult(withAiAnswers(market, aiAnswersOf(current))) : own, judge: current }
}
