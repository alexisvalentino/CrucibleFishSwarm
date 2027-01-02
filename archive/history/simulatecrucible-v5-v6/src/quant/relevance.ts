import type { Brief } from '../engine/types'
import type { RefCase } from './quant'

export type MatchType = 'direct' | 'adjacent' | 'structural'
export interface RelevanceScore {
  matchType: MatchType
  components: Record<string, number | null>
  reasons: string[]
  differences: string[]
  missing: string[]
}

type Identity = Record<string, string | undefined>
const FIELDS = ['jobToBeDone', 'productCategory', 'userProblem', 'userMoment', 'behaviorReplaced', 'valueMechanism', 'deliverySurface', 'acquisitionContext', 'monetizationMechanism', 'geography'] as const
const STOP = new Set(['the', 'and', 'for', 'with', 'when', 'what', 'from', 'that', 'this', 'into', 'people', 'app'])
const groups: Record<string, string[]> = { gaming: ['gaming', 'game', 'games'], video: ['video', 'streaming', 'film', 'tv'], music: ['music', 'audio', 'podcast'], finance: ['finance', 'banking', 'savings', 'investing'], health: ['health', 'medical', 'fitness', 'wellness'], education: ['education', 'learning', 'school'], commerce: ['commerce', 'shopping', 'retail'] }
function tokens(value?: string) { return new Set((value ?? '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(x => x && !STOP.has(x))) }
function overlap(a?: string, b?: string) { const x = tokens(a), y = tokens(b); return x.size && y.size ? [...x].filter(t => y.has(t)).length / Math.max(x.size, y.size) : 0 }
function category(value?: string) { const s = tokens(value); return Object.entries(groups).find(([, words]) => words.some(w => s.has(w)))?.[0] }
type IdentityBrief = Partial<Brief> & { identity?: Identity }
// References contribute identity only through their brief, not the case record.
function getIdentity(value?: IdentityBrief): Identity {
  return value?.identity ?? {}
}

export function scoreRelevance(brief: Brief, candidate: RefCase): RelevanceScore {
  const a = getIdentity(brief), b = getIdentity((candidate as RefCase & { brief?: IdentityBrief }).brief), missing = FIELDS.filter(f => !a[f]?.trim() || !b[f]?.trim())
  const catA = category(a.productCategory), catB = category(b.productCategory), job = overlap(a.jobToBeDone, b.jobToBeDone), problem = overlap(a.userProblem, b.userProblem)
  const components: Record<string, number | null> = { category: catA && catB ? (catA === catB ? 1 : 0) : null, job, problem, buyer: null, sourceUrl: candidate.outcomeSource?.url ? 1 : 0 }
  const reasons: string[] = [], differences: string[] = []
  if (catA && catB && catA === catB) reasons.push(`same concrete category: ${catA}`); else if (catA && catB) differences.push('different concrete categories')
  if (job > 0) reasons.push('job-to-be-done tokens overlap'); if (problem > 0) reasons.push('user-problem tokens overlap')
  components.job = a.jobToBeDone?.trim() && b.jobToBeDone?.trim() ? job : null
  components.problem = a.userProblem?.trim() && b.userProblem?.trim() ? problem : null
  const referenceBrief = (candidate as RefCase & { brief?: Partial<Brief> }).brief
   const buyerA = brief.market?.buyer, buyerB = candidate.inputs.buyer ?? referenceBrief?.market?.buyer
  const buyerMatches = !buyerA || !buyerB || buyerA === buyerB
  if (buyerA && buyerB) {
    components.buyer = buyerMatches ? 1 : 0
    if (!buyerMatches) differences.push('different buyers')
  }
  for (const field of FIELDS) {
    components[field] = a[field]?.trim() && b[field]?.trim() ? overlap(a[field], b[field]) : null
  }
  reasons.push(candidate.outcomeSource?.url?.trim() ? 'source URL available; not independently verified' : 'unsourced reference')
   if (missing.length) reasons.push('incomplete identity metadata; direct comparison unavailable')
  const direct = missing.length === 0 && catA === catB && catA !== undefined && job > 0 && buyerMatches
   const adjacent = !direct && buyerMatches && catA !== undefined && catA === catB && job >= 0.15
  return { matchType: direct ? 'direct' : adjacent ? 'adjacent' : 'structural', components, reasons, differences, missing }
}
