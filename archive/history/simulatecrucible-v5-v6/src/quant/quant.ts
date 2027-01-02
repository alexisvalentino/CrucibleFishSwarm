// Quant layer: reference-class probability, nearest past cases, and a Monte Carlo over random seeds.
// Pure functions. The reference data is loaded by the caller (file in Node, bundled import in the UI).
import { checkAnswers, checkVector, referenceResult, referenceModelInfo, type CheckAnswers } from '../engine/reference'
import type { MarketInputs } from '../engine/market'
import type { Analog, QuantSummary } from '../core/types'
import { fitLogistic, predictLogistic, rng, ANSWERS, toCheck, type CodedInputs } from './calibrate'
import { mulberry32, quantile } from '../engine/rng'
import { runEnsemble } from '../engine/simulate'
import type { Brief, RunConfig } from '../engine/types'
import { scoreRelevance, type RelevanceScore } from './relevance'

export interface RefCase {
  caseId: string
  name: string
  market: string
  launch: string
  domain?: string
  inputs: CodedInputs & { pricePerMonth: number }
  direction: 'positive' | 'negative'
  outcomeSummary: string
  brief?: Partial<Brief>
  outcomeSource?: { url?: string }
}

export type ValidationScope = {
  requested: string
  kind: 'global' | 'region' | 'country'
  eligible: number
  total: number
  status: 'scoped' | 'insufficient' | 'unrecognized' | 'global'
  note: string
}

const SEA_COUNTRIES = ['brunei', 'cambodia', 'indonesia', 'laos', 'malaysia', 'myanmar', 'philippines', 'singapore', 'thailand', 'timor-leste', 'vietnam']
const COUNTRY_ALIASES: Record<string, string> = { ph: 'philippines', sg: 'singapore', id: 'indonesia', vn: 'vietnam', la: 'laos', mm: 'myanmar', my: 'malaysia', th: 'thailand', kh: 'cambodia', bn: 'brunei', tl: 'timor-leste' }
const cleanScope = (value: string) => value.trim().toLowerCase().replace(/[.,]/g, ' ').replace(/\\s+/g, ' ')
const hasCountryToken = (market: string, country: string) => new RegExp(`(^|[^a-z])${country.replace('-', '[ -]')}($|[^a-z])`, 'i').test(cleanScope(market))

/** Select only eligible references. Never turn an unknown or under-covered scope into a global sample. */
export function selectRegionCases(region: string | undefined, cases: RefCase[] = []): { cases: RefCase[]; scope: ValidationScope } {
  const raw = (region ?? '').trim()
  const normalized = cleanScope(raw)
  if (!normalized || /^(global|worldwide)$/.test(normalized)) return { cases, scope: { requested: raw, kind: 'global', eligible: cases.length, total: cases.length, status: 'global', note: 'Global reference baseline.' } }
  const isSea = /^(sea|southeast asia|asean)$/.test(normalized)
  const requestedCountry = COUNTRY_ALIASES[normalized] ?? normalized
  const knownCountry = SEA_COUNTRIES.includes(requestedCountry)
  if (!isSea && !knownCountry) return { cases: [], scope: { requested: raw, kind: 'region', eligible: 0, total: cases.length, status: 'unrecognized', note: `No recognized geography for “${raw}”.` } }
  const eligible = isSea ? cases.filter(c => SEA_COUNTRIES.some(country => hasCountryToken(c.market, country))) : cases.filter(c => hasCountryToken(c.market, requestedCountry))
  const kind = isSea ? 'region' : 'country'
  const status = eligible.length >= 5 ? 'scoped' : 'insufficient'
  return { cases: eligible, scope: { requested: raw, kind, eligible: eligible.length, total: cases.length, status, note: status === 'scoped' ? 'Scoped references only.' : 'Too few scoped references; global baseline retained for probability.' } }
}
function scopeFor(region?: string, cases: RefCase[] = []) { return selectRegionCases(region, cases) }

/** Answers that make two ideas "alike". Each is one coded field; frequency and pain are ordinal. */
const FIELDS: Array<{ key: keyof CheckAnswers; label: string; weight: number; ordinal?: string[] }> = [
  { key: 'buyer', label: 'who pays', weight: 2 },
  { key: 'frequency', label: 'how often', weight: 1.5, ordinal: ['daily', 'weekly', 'monthly', 'rarely'] },
  { key: 'pain', label: 'pain', weight: 1.5, ordinal: ['low', 'medium', 'high'] },
  { key: 'switching', label: 'switching effort', weight: 1, ordinal: ['easy', 'some', 'hard'] },
  { key: 'channel', label: 'how users are reached', weight: 1 },
  { key: 'competition', label: 'competition', weight: 1.5, ordinal: ['none', 'weak', 'strong'] },
  { key: 'regulation', label: 'regulation', weight: 1, ordinal: ['none', 'some', 'heavy'] },
  { key: 'unitEconomics', label: 'unit economics', weight: 1, ordinal: ['good', 'thin', 'unknown'] },
  { key: 'free', label: 'free to use', weight: 1.5 },
  { key: 'subsidy', label: 'subsidised pricing', weight: 0.5 },
  { key: 'trustKinds', label: 'trust worries', weight: 1 },
]
const TOTAL_WEIGHT = FIELDS.reduce((a, f) => a + f.weight, 0)

function fieldDistance(f: (typeof FIELDS)[number], a: CheckAnswers, b: CheckAnswers): number {
  const x = a[f.key]
  const y = b[f.key]
  if (f.ordinal) {
    const ix = f.ordinal.indexOf(String(x))
    const iy = f.ordinal.indexOf(String(y))
    return Math.abs(ix - iy) / (f.ordinal.length - 1)
  }
  if (typeof x === 'number' && typeof y === 'number') return Math.min(1, Math.abs(x - y) / 3)
  return x === y ? 0 : 1
}

/** Weighted mismatch from 0 (same answers) to 1 (nothing alike). */
export function distance(a: CheckAnswers, b: CheckAnswers): number {
  return FIELDS.reduce((s, f) => s + f.weight * fieldDistance(f, a, b), 0) / TOTAL_WEIGHT
}

// Only literal known category tokens and existing text are used as fallbacks.
function scoringBrief<T extends Partial<Brief>>(brief: T): T & { identity: NonNullable<Brief['identity']> } {
  const text = `${brief.coreOffer ?? ''}`
  const token = text.toLowerCase().match(/\b(gaming|game|games|video|streaming|film|tv|music|audio|podcast|finance|banking|savings|investing|health|medical|fitness|wellness|education|learning|school|commerce|shopping|retail)\b/)?.[0]
  const identity = { ...brief.identity }
  if (!identity.jobToBeDone?.trim()) identity.jobToBeDone = brief.coreOffer
  if (!identity.userProblem?.trim()) identity.userProblem = brief.coreOffer
  if (!identity.behaviorReplaced?.trim()) identity.behaviorReplaced = brief.currentWorkaround
  if (!identity.productCategory?.trim()) identity.productCategory = token
  return { ...brief, identity }
}
const matchOrder = { direct: 0, adjacent: 1, structural: 2 }
const semantic = (r: RelevanceScore) => Object.entries(r.components).filter(([k]) => !["sourceUrl", "buyer"].includes(k)).reduce((sum, [, v]) => sum + (v ?? 0), 0)

export function nearestAnalogs(answers: CheckAnswers, cases: RefCase[], k = 5, brief?: Brief, includeStructural = false): Analog[] {
  const scored = cases
    .map((c) => ({ c, d: distance(answers, toCheck(c.inputs)), relevance: brief ? scoreRelevance(scoringBrief(brief), { ...c, brief: c.brief ? scoringBrief(c.brief) : undefined }) : undefined }))
    .filter((p) => includeStructural || !p.relevance || p.relevance.matchType !== 'structural')
    .sort((p, q) => (p.relevance && q.relevance ? matchOrder[p.relevance.matchType] - matchOrder[q.relevance.matchType] || semantic(q.relevance) - semantic(p.relevance) : 0) || p.d - q.d || p.c.caseId.localeCompare(q.c.caseId))
  return scored.slice(0, k)
    .map(({ c, d, relevance }) => {
      const ca = toCheck(c.inputs)
      return {
        ...(relevance ? { ...relevance, relevance } : {}),
        caseId: c.caseId,
        name: c.name,
        market: c.market,
        launch: c.launch,
        direction: c.direction,
        distance: Number(d.toFixed(3)),
        sharedAnswers: FIELDS.filter((f) => fieldDistance(f, answers, ca) === 0).map((f) => f.label),
        outcomeSummary: c.outcomeSummary,
        outcomeSourceUrl: c.outcomeSource?.url,
      }
    })
}

/**
 * Probability relative to the balanced reference set, with an interval from refitting on bootstrap resamples
 * of the reference cases. The interval covers sampling noise in the 158 cases only, not coding errors.
 */
export function bootstrapProbability(answers: CheckAnswers, cases: RefCase[], times = 200, seed = 20261216): { p: number; low: number; high: number } {
  const X = cases.map((c) => checkVector(toCheck(c.inputs)))
  const y = cases.map((c) => (c.direction === 'positive' ? 1 : 0))
  const x0 = checkVector(answers)
  const full = predictLogistic(fitLogistic(X, y, ANSWERS.lambda), x0)
  const r = rng(seed)
  const ps: number[] = []
  for (let t = 0; t < times; t++) {
    const idx = Array.from({ length: cases.length }, () => Math.floor(r() * cases.length))
    const yy = idx.map((i) => y[i])
    if (!yy.includes(0) || !yy.includes(1)) continue
    ps.push(predictLogistic(fitLogistic(idx.map((i) => X[i]), yy, ANSWERS.lambda), x0))
  }
  ps.sort((a, b) => a - b)
  return { p: full, low: ps[Math.floor(ps.length * 0.05)] ?? full, high: ps[Math.min(ps.length - 1, Math.floor(ps.length * 0.95))] ?? full }
}

/**
 * Monte Carlo over random draws: many short reruns (3 repeats each, up to 100 customers) with different random seeds.
 * It shows how much chance alone moves the day-30 active share, and gives the share of draws above 5% and 15%.
 * It does NOT vary the hand-set rates. That range comes from the full run (result.assumptionRange) and is shown separately.
 */
export function monteCarlo(config: RunConfig, draws = 40, seed = 20261216): QuantSummary['monteCarlo'] {
  const r = mulberry32(seed)
  const samples: number[] = []
  for (let i = 0; i < draws; i++) {
    const baseSeed = Math.floor(r() * 2 ** 31)
    const res = runEnsemble({ ...config, seeds: 3, profiles: Math.min(config.profiles, 100), baseSeed }, undefined, { quick: true })
    samples.push(res.final.p50)
  }
  const sorted = [...samples].sort((a, b) => a - b)
  return {
    draws,
    p10: quantile(sorted, 0.1),
    p50: quantile(sorted, 0.5),
    p90: quantile(sorted, 0.9),
    probAbove5: samples.filter((s) => s > 0.05).length / draws,
    probAbove15: samples.filter((s) => s > 0.15).length / draws,


    samples: sorted.map((s) => Number(s.toFixed(4))),
  }
}

export function buildEvidence(answers: CheckAnswers, cases: RefCase[], brief?: Brief): Pick<QuantSummary, 'evidence' | 'suggestions'> {
  const all = nearestAnalogs(answers, cases, cases.length, brief, true).map(a => ({ ...a, matchType: a.matchType ?? "structural" as const }))
  const groups = (['direct', 'adjacent', 'structural'] as const).reduce((out, type) => {
    const analogs = all.filter(a => a.matchType === type)
    out[type] = { count: analogs.length, positive: analogs.filter(a => a.direction === 'positive').length, analogs }
    return out
  }, {} as Record<'direct' | 'adjacent' | 'structural', { count: number; positive: number; analogs: Analog[] }>)
  const scope: 'direct' | 'adjacent' | 'structural' = groups.direct.count ? 'direct' : groups.adjacent.count ? 'adjacent' : 'structural'
  const refs = groups[scope].analogs
  const basis = { scope, caseIds: refs.map(a => a.caseId), sourceUrls: [...new Set(refs.flatMap(a => a.outcomeSourceUrl ? [a.outcomeSourceUrl] : []))] }
  const suggestions: NonNullable<QuantSummary['suggestions']> = []
  if (!brief?.coreOffer?.trim() || /^(unknown|na|n\/a|not sure)$/i.test(brief.coreOffer.trim())) suggestions.push({ risk: 'The core offer or intended job is not specific enough to test.', test: 'Write one concrete promise, buyer, trigger and current workaround before recruiting or building more.', stopCondition: 'Do not scale the test while a real person cannot explain what job the offer replaces.', basis })
  if (brief?.coreOffer?.trim() && !groups.direct.count) suggestions.push({ risk: 'The offer is clear, but there are no directly comparable references in the selected scope.', test: 'Run a focused customer test for the stated job; treat historical evidence as a broad baseline rather than direct validation.', stopCondition: 'Do not claim local validation from unrelated launches.', basis })
  if (answers.pain !== 'high' || answers.competition === 'strong') suggestions.push({ risk: 'Mild pain or strong competition may limit switching.', test: 'Test differentiation against the current workaround with target users; observe why they would switch.', stopCondition: 'Reconsider the offer if users cannot identify a meaningful reason to switch.', basis })
  if (!suggestions.length) suggestions.push({ risk: 'Reference similarity does not validate demand.', test: 'Observe target users trying the core offer against their current workaround.', stopCondition: 'Reconsider if observed use does not support the claimed value.', basis })
  return { evidence: { groups, coverageNote: 'Counts include all candidates; selected analogs are a ranked subset.', broadBaselineWarning: 'Reference outcomes are a broad baseline, not evidence of causal success.' }, suggestions }
}

export function buildQuant(market: MarketInputs, config: RunConfig, cases: RefCase[], draws = 40, brief?: Brief): QuantSummary & { validationScope: ValidationScope } {
  const allCases = cases
  const scoped = scopeFor(brief?.region, allCases)
  cases = scoped.cases
  const answers = checkAnswers(market)
  const idea = referenceResult(market)
  const analogs = nearestAnalogs(answers, cases, 5, brief)
  // Small or unknown scopes never retrain the model: probability remains the GLOBAL baseline.
  const probabilityCases = scoped.scope.status === 'scoped' || scoped.scope.status === 'global' ? cases : allCases
  const boot = bootstrapProbability(answers, probabilityCases)
  const info = referenceModelInfo()
  return {
    ...buildEvidence(answers, cases, brief),
    idea,
    validationScope: scoped.scope,
    probability: {
      p: boot.p,
      low: boot.low,
      high: boot.high,
      note: `${scoped.scope.note} Classification and bootstrap are the GLOBAL baseline; this ranks ideas, not chance of success. The interval covers sampling noise in the global reference cases only.`,
    },
    analogs,
    analogShare: { positive: analogs.filter((a) => a.direction === 'positive').length, total: analogs.length },
    calibration: { cases: info.cases, positives: info.positives, heldOutAuc: info.heldOutAuc, heldOutAuc90: info.heldOutAuc90, heldOutBrier: info.heldOutBrier, baseRateBrier: info.baseRateBrier },
    monteCarlo: monteCarlo(config, draws),
  }
}


