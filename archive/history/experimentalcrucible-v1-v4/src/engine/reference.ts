// The idea check: how ideas with answers like these did in the reference set of real launches
// (backtest/, CODING.md). The model is fitted by `npm run calibrate` and shipped as
// reference-model.json only when it beats chance on held-out launches. It reads the market answers
// only, never the simulation, because the simulation did not separate launches that scaled from
// ones that failed (CODING.md sections 6 and 7).
import modelJson from './reference-model.json'
import { COMPETITION_LABEL, PAIN_LABEL, UNIT_ECONOMICS_LABEL, isFree, type MarketInputs } from './market'

/** The answers the idea check reads, in the shape both the app and the backtest can build. */
export interface CheckAnswers {
  buyer: 'consumer' | 'smb' | 'enterprise' | 'developer'
  frequency: 'daily' | 'weekly' | 'monthly' | 'rarely'
  pain: 'low' | 'medium' | 'high'
  switching: 'easy' | 'some' | 'hard'
  channel: 'unsure' | 'warm' | 'community' | 'paid' | 'sales'
  competition: 'none' | 'weak' | 'strong'
  regulation: 'none' | 'some' | 'heavy'
  unitEconomics: 'good' | 'thin' | 'unknown'
  trustKinds: number
  free: boolean
  subsidy: boolean
}

/**
 * Features of the answers model, fixed in CODING.md section 7. Ordered answers are scored as one
 * number each (low −1, medium 0, high 1), so the model needs fewer weights than one-hot coding.
 */
export const CHECK_FEATURES: Array<{ name: string; of: (a: CheckAnswers) => number }> = [
  { name: 'pain', of: (a) => ({ low: -1, medium: 0, high: 1 })[a.pain] },
  { name: 'unitEconomics', of: (a) => ({ thin: -1, unknown: 0, good: 1 })[a.unitEconomics] },
  { name: 'subsidy', of: (a) => (a.subsidy ? 1 : 0) },
  { name: 'competition=strong', of: (a) => (a.competition === 'strong' ? 1 : 0) },
  { name: 'buyer=smb', of: (a) => (a.buyer === 'smb' ? 1 : 0) },
  { name: 'buyer=enterprise', of: (a) => (a.buyer === 'enterprise' ? 1 : 0) },
  { name: 'buyer=developer', of: (a) => (a.buyer === 'developer' ? 1 : 0) },
  { name: 'frequency', of: (a) => ({ rarely: 0, monthly: 1, weekly: 2, daily: 3 })[a.frequency] },
  { name: 'free', of: (a) => (a.free ? 1 : 0) },
  { name: 'channel=paid', of: (a) => (a.channel === 'paid' ? 1 : 0) },
  { name: 'channel=sales', of: (a) => (a.channel === 'sales' ? 1 : 0) },
]

export const checkVector = (a: CheckAnswers) => CHECK_FEATURES.map((f) => f.of(a))

export type CheckVerdict = 'weak' | 'tossup' | 'promising'

/** The idea check's verdict in the words the screen shows. The AI is given the same words. */
export const VERDICT_WORD: Record<CheckVerdict, string> = { weak: 'Likely to struggle', tossup: 'Toss-up', promising: 'Promising' }

export interface ReferenceModel {
  version: 2
  cases: number
  positives: number
  heldOutAuc: number
  heldOutAuc90: [number, number]
  heldOutBrier: number
  baseRateBrier: number
  features: string[]
  b: number
  w: number[]
  mean: number[]
  sd: number[]
  /** Probability cut-offs between weak, toss-up and promising. Fixed before scoring. */
  cuts: [number, number]
  /** Held-out record of each verdict: reference-set cases it covered and how many scaled. */
  bands: Array<{ cases: number; good: number }>
}

export interface ReferenceResult {
  verdict: CheckVerdict
  /** Reference-set cases with this verdict on held-out folds, and how many of them scaled. */
  cases: number
  good: number
  total: number
  auc: number
  /** Inputs answered with the default because nobody answered them. */
  unanswered: string[]
  /** The answers pushing this idea down or up the most, in plain words. */
  down: string[]
  up: string[]
  /** Model probability for this idea, relative to the balanced reference set. */
  p: number
}

const model = modelJson as unknown as ReferenceModel

/** Plain words for each feature at the value the idea has, split by direction. */
const WORDS: Record<string, { up: string; down: string }> = {
  pain: { up: 'an urgent, costly problem', down: 'a mild, nice-to-have problem' },
  unitEconomics: { up: 'a fee that covers the cost of serving each customer', down: 'thin margins per order' },
  subsidy: { up: 'no reliance on subsidies', down: 'relying on discounts or subsidies' },
  'competition=strong': { up: 'no strong competitor', down: 'a strong competitor doing the same job' },
  'buyer=smb': { up: 'selling to small businesses', down: 'selling to small businesses' },
  'buyer=enterprise': { up: 'selling to large companies', down: 'selling to large companies' },
  'buyer=developer': { up: 'selling to developers', down: 'selling to developers' },
  // The fitted weight is negative: in the reference set, ideas people use less often scaled slightly more.
  // So the helping side is rare use, and the words say so instead of praising frequent use.
  frequency: { up: 'less frequent use (those scaled slightly more often)', down: 'frequent use (those scaled slightly less often)' },
  free: { up: 'being free to use', down: 'being free to use' },
  'channel=paid': { up: 'paid ads', down: 'paid ads' },
  'channel=sales': { up: 'direct sales', down: 'direct sales' },
}

/** The answers the idea check reads, from the founder's market inputs. Empty means the default. */
export function checkAnswers(m: MarketInputs): CheckAnswers {
  const r = m.reference ?? {}
  return {
    buyer: m.buyer,
    frequency: m.frequency,
    pain: m.pain ?? 'medium',
    switching: m.switching ?? 'some',
    channel: m.channel ?? 'unsure',
    competition: r.competition ?? 'weak',
    regulation: r.regulation ?? 'none',
    unitEconomics: r.unitEconomics ?? 'unknown',
    trustKinds: m.trustKinds ? m.trustKinds.length : m.trustRisk ? 1 : 0,
    free: isFree(m),
    subsidy: !!r.subsidy,
  }
}

/** The feature vector by name, in the order the model was fitted with. */
export function referenceFeatures(m: MarketInputs): Record<string, number> {
  const a = checkAnswers(m)
  return Object.fromEntries(CHECK_FEATURES.map((f) => [f.name, f.of(a)]))
}

/** Which answers the idea check reads that nobody gave. */
export function unansweredOf(m: MarketInputs): string[] {
  const r = m.reference ?? {}
  return [
    m.pain ? undefined : 'how painful the problem is',
    r.competition ? undefined : 'competition',
    r.unitEconomics && r.unitEconomics !== 'unknown' ? undefined : 'whether the fee covers the cost',
  ].filter((s): s is string => !!s)
}

export function referenceResult(m: MarketInputs, md: ReferenceModel = model): ReferenceResult {
  const x = referenceFeatures(m)
  const contrib = md.features.map((f, j) => ({ f, v: x[f] ?? 0, c: md.w[j] * (((x[f] ?? 0) - md.mean[j]) / md.sd[j]) }))
  const z = md.b + contrib.reduce((a, t) => a + t.c, 0)
  const p = 1 / (1 + Math.exp(-z))
  const i = p < md.cuts[0] ? 0 : p < md.cuts[1] ? 1 : 2
  const verdict = (['weak', 'tossup', 'promising'] as const)[i]
  // An answer is named only when it is set away from the middle; how often is always set.
  const named = contrib.filter((t) => Math.abs(t.c) >= 0.1 && (t.f === 'frequency' || t.v !== 0))
  const word = (t: { f: string; c: number }) => (t.c > 0 ? WORDS[t.f]?.up : WORDS[t.f]?.down) ?? t.f
  const down = named.filter((t) => t.c < 0).sort((a, b) => a.c - b.c).slice(0, 3).map(word)
  const up = named.filter((t) => t.c > 0 && t.f !== 'subsidy').sort((a, b) => b.c - a.c).slice(0, 3).map(word)
  return { verdict, cases: md.bands[i].cases, good: md.bands[i].good, total: md.cases, auc: md.heldOutAuc, unanswered: unansweredOf(m), down, up, p }
}

/**
 * The single answers that, set differently, would move the label. The label follows what the founder
 * entered, so this says which of their own answers it hangs on: "Mild pain would make it Likely to
 * struggle". Each answer is tried alone against the current market, and only the ones that change the
 * verdict are returned, the nearest to the current score first.
 */
export interface LabelHinge { input: string; from: string; to: string; verdict: CheckVerdict; p: number }
export function labelHinges(m: MarketInputs): LabelHinge[] {
  const now = referenceResult(m)
  const r = m.reference ?? {}
  const out: LabelHinge[] = []
  const ref = (over: Partial<NonNullable<MarketInputs['reference']>>): MarketInputs => ({ ...m, reference: { ...r, ...over } })
  const tryOne = (input: string, from: string, to: string, alt: MarketInputs) => {
    const res = referenceResult(alt)
    if (res.verdict !== now.verdict) out.push({ input, from, to, verdict: res.verdict, p: res.p })
  }
  const pain = m.pain ?? 'medium'
  for (const v of ['low', 'medium', 'high'] as const) if (v !== pain) tryOne('how painful the problem is', PAIN_LABEL[pain], PAIN_LABEL[v], { ...m, pain: v })
  const ue = r.unitEconomics ?? 'unknown'
  for (const v of ['good', 'thin', 'unknown'] as const) if (v !== ue) tryOne('whether the fee covers the cost', UNIT_ECONOMICS_LABEL[ue], UNIT_ECONOMICS_LABEL[v], ref({ unitEconomics: v }))
  const comp = r.competition ?? 'weak'
  for (const v of ['none', 'weak', 'strong'] as const) if (v !== comp) tryOne('competition', COMPETITION_LABEL[comp], COMPETITION_LABEL[v], ref({ competition: v }))
  // Nearest to the current score first, so the most likely flip leads.
  return out.sort((a, b) => Math.abs(a.p - now.p) - Math.abs(b.p - now.p))
}

/**
 * The founder's market inputs with the AI's reading filling only the answers the founder left
 * empty. The founder's own answers always win.
 */
export function withAiAnswers(m: MarketInputs, ai: Partial<Pick<CheckAnswers, 'pain' | 'competition' | 'unitEconomics' | 'regulation' | 'subsidy'>>): MarketInputs {
  const r = m.reference ?? {}
  return {
    ...m,
    pain: m.pain ?? ai.pain,
    reference: {
      ...r,
      competition: r.competition ?? ai.competition,
      unitEconomics: r.unitEconomics && r.unitEconomics !== 'unknown' ? r.unitEconomics : ai.unitEconomics,
      regulation: r.regulation ?? ai.regulation,
      subsidy: r.subsidy || ai.subsidy || undefined,
    },
  }
}

export const referenceModelInfo = () => model

/**
 * What the idea check reads and what it does not, in the founder's words. A test changes each ignored
 * answer and checks the score stays put, so this list cannot drift from CHECK_FEATURES.
 */
export const CHECK_READS = ['how painful the problem is', 'whether the fee covers the cost', 'discounts or subsidies', 'competition', 'buyer type', 'how often it is used', 'free or paid', 'a paid-ads or direct-sales channel']
export const CHECK_IGNORES = ['the rules you must follow', 'what customers trust you with', 'effort to switch', 'how much you charge', 'the supply side', 'what they pay today', 'your description']

/** True when two verdicts' real records differ by more than chance would (two-proportion test at 95%). */
function recordsDiffer(a: { cases: number; good: number }, b: { cases: number; good: number }): boolean {
  const p = (a.good + b.good) / (a.cases + b.cases)
  const se = Math.sqrt(p * (1 - p) * (1 / a.cases + 1 / b.cases))
  return se > 0 && Math.abs(a.good / a.cases - b.good / b.cases) / se >= 1.96
}

/**
 * How each verdict did on the reference set, best first, and whether neighbouring verdicts really differ.
 * Founders read three labels as three levels; if two of them scaled about equally often, they should know.
 */
export function verdictRecords(md: Pick<ReferenceModel, 'bands'> = model) {
  const [weak, tossup, promising] = md.bands
  const row = (verdict: CheckVerdict, b: { cases: number; good: number }) => ({ verdict, cases: b.cases, good: b.good, share: b.good / b.cases })
  return {
    rows: [row('promising', promising), row('tossup', tossup), row('weak', weak)],
    promisingVsTossup: recordsDiffer(promising, tossup),
    tossupVsWeak: recordsDiffer(tossup, weak),
  }
}
