import type { StudyPlan } from './adaptive-study'
import { getRetrieval } from './research'

/** Check cited excerpts when a study uses an app-read source. */
export function checkStudySources(plan: StudyPlan, previous?: StudyPlan) {
  for (const source of plan.populationBasis.sources) {
    if (!source.retrievalId) continue
    if (previous?.populationBasis.sources.some(s => JSON.stringify(s) === JSON.stringify(source))) continue
    const receipt = getRetrieval(source.retrievalId)
    if (source.url !== receipt.url || source.accessedAt.slice(0, 10) !== receipt.retrievedAt ||
        !source.quote || !source.locator || !receipt.extractedText.includes(source.quote))
      throw new Error('Study source must match its retrieval URL, date and quoted text, and include a locator.')
  }
}
