import type { Brief, SavedRun } from './types'

const normName = (s: string) => s.trim().toLowerCase()

/**
 * Whether a saved run belongs to the same idea as `brief`. Two runs that both have an experiment ID
 * match on it, so renaming an idea keeps its runs together and a new idea that reuses a name does
 * not join them. Runs saved before IDs existed fall back to the name.
 */
export function sameExperiment(r: SavedRun, brief: Pick<Brief, 'ideaName' | 'experimentId'>): boolean {
  if (r.brief.experimentId && brief.experimentId) return r.brief.experimentId === brief.experimentId
  return normName(r.brief.ideaName) === normName(brief.ideaName)
}

/**
 * The experiment ID to save `brief` under: its own, else one already used by a saved run with the
 * same name (so ideas saved before IDs existed stay together), else a new one.
 */
export function experimentIdFor(brief: Brief, runs: SavedRun[], fresh: () => string): string {
  if (brief.experimentId) return brief.experimentId
  const named = runs.filter((r) => r.brief.experimentId && normName(r.brief.ideaName) === normName(brief.ideaName)).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  return named[0]?.brief.experimentId ?? fresh()
}