// Backtest harness: frozen predictions from case inputs, scored separately against an outcome key.
// predict() never imports or reads outcomes.json.
import { runEnsemble, VERDICT_RULES } from '../src/engine/simulate'
import { defaultSensitivity } from '../src/engine/drivers'
import { BASE_SEED, type MarketInputs } from '../src/engine/market'

export type Direction = 'positive' | 'negative'
export type Call = Direction | 'abstain'

export interface BacktestCase {
  id: string
  name: string
  inputs: MarketInputs
}

export interface Prediction {
  caseId: string
  action: string
  p10: number
  p50: number
  p90: number
  /** Set on cases added after the first freeze. */
  frozenAt?: string
}

export interface FrozenPredictions {
  schemaVersion: 1
  frozenAt: string
  engine: { seeds: number; profiles: number; depth: number; days: number; baseSeed: number; verdictRules: Record<string, number> }
  predictions: Prediction[]
}

export interface Outcome {
  caseId: string
  direction: Direction
}

export const ENGINE = { mode: 'rule', depth: 10, seeds: 5, profiles: 100, days: 30, baseSeed: BASE_SEED } as const

export function predict(cases: BacktestCase[], now: Date = new Date()): FrozenPredictions {
  const predictions = cases.map((c) => {
    const r = runEnsemble({ ...ENGINE, market: { ...c.inputs }, sensitivity: defaultSensitivity() })
    return { caseId: c.id, action: r.verdict.action, p10: r.final.p10, p50: r.final.p50, p90: r.final.p90 }
  })
  return {
    schemaVersion: 1,
    frozenAt: now.toISOString(),
    engine: { seeds: ENGINE.seeds, profiles: ENGINE.profiles, depth: ENGINE.depth, days: ENGINE.days, baseSeed: ENGINE.baseSeed, verdictRules: { ...VERDICT_RULES } },
    predictions,
  }
}

/** PROTOTYPE is a positive call, TRIM a negative call; the other verdicts abstain. */
export function callFor(action: string): Call {
  if (action === 'PROTOTYPE') return 'positive'
  if (action === 'TRIM') return 'negative'
  return 'abstain'
}

export interface ScoreRow {
  caseId: string
  action: string
  call: Call
  outcome: Direction
  p50: number
  hit: boolean | null
}

export interface Score {
  n: number
  committed: number
  coverage: number
  hits: number
  accuracy: number | null
  baseline: { direction: Direction; accuracy: number; note: string }
  rank: { meanP50Positive: number | null; meanP50Negative: number | null; pairs: number; auc: number | null }
  rows: ScoreRow[]
  summary: string
}

function uniqueById<T>(items: T[], key: (t: T) => string, label: string) {
  const map = new Map<string, T>()
  for (const it of items) {
    const k = key(it)
    if (map.has(k)) throw new Error(`Duplicate ${label} for case "${k}"`)
    map.set(k, it)
  }
  return map
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null)
const pct = (x: number) => `${Math.round(x * 100)}%`

/** Share of (positive, negative) pairs where the positive case has the higher p50. Ties count 0.5. */
export function rankAuc(pos: number[], neg: number[]): number | null {
  if (!pos.length || !neg.length) return null
  let s = 0
  for (const p of pos) for (const q of neg) s += p > q ? 1 : p === q ? 0.5 : 0
  return s / (pos.length * neg.length)
}

export function score(frozen: Pick<FrozenPredictions, 'predictions'>, outcomes: Outcome[]): Score {
  const preds = uniqueById(frozen.predictions, (p) => p.caseId, 'prediction')
  const outs = uniqueById(outcomes, (o) => o.caseId, 'outcome')
  for (const id of outs.keys()) if (!preds.has(id)) throw new Error(`Missing prediction for case "${id}"`)
  for (const id of preds.keys()) if (!outs.has(id)) throw new Error(`Missing outcome for case "${id}"`)
  if (!outs.size) throw new Error('No cases to score')

  const rows: ScoreRow[] = [...outs.values()].map((o) => {
    const p = preds.get(o.caseId)!
    const call = callFor(p.action)
    return { caseId: o.caseId, action: p.action, call, outcome: o.direction, p50: p.p50, hit: call === 'abstain' ? null : call === o.direction }
  })
  const n = rows.length
  const committedRows = rows.filter((r) => r.hit !== null)
  const committed = committedRows.length
  const hits = committedRows.filter((r) => r.hit).length
  const accuracy = committed ? hits / committed : null

  const nPos = rows.filter((r) => r.outcome === 'positive').length
  const majority: Direction = nPos >= n - nPos ? 'positive' : 'negative'
  const baseAcc = Math.max(nPos, n - nPos) / n

  const posP50 = rows.filter((r) => r.outcome === 'positive').map((r) => r.p50)
  const negP50 = rows.filter((r) => r.outcome === 'negative').map((r) => r.p50)
  const auc = rankAuc(posP50, negP50)
  const rank = { meanP50Positive: mean(posP50), meanP50Negative: mean(negP50), pairs: posP50.length * negP50.length, auc }

  const parts = [
    `${committed} of ${n} cases got a directional call (coverage ${pct(committed / n)}).`,
    accuracy === null ? 'With no committed calls there is no accuracy to report.' : `${hits} of ${committed} committed calls were right (${pct(accuracy)}).`,
    `Always predicting "${majority}" scores ${pct(baseAcc)} on this set.`,
    auc === null ? '' : `Ranking by median active share puts the positive case higher in ${pct(auc)} of positive/negative pairs (50% is chance).`,
  ]
  return {
    n,
    committed,
    coverage: committed / n,
    hits,
    accuracy,
    baseline: { direction: majority, accuracy: baseAcc, note: 'Always predict the majority direction of the outcome set.' },
    rank,
    rows,
    summary: parts.filter(Boolean).join(' '),
  }
}

export function formatTable(s: Score): string {
  const head = ['case', 'action', 'call', 'outcome', 'p50', 'hit']
  const body = s.rows.map((r) => [r.caseId, r.action, r.call, r.outcome, (r.p50 * 100).toFixed(1) + '%', r.hit === null ? '-' : r.hit ? 'yes' : 'no'])
  const w = head.map((h, i) => Math.max(h.length, ...body.map((b) => b[i].length)))
  const line = (cells: string[]) => cells.map((c, i) => c.padEnd(w[i])).join('  ')
  return [line(head), line(w.map((x) => '-'.repeat(x))), ...body.map(line)].join('\n')
}
