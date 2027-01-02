// Calibration against the reference set. Pure functions: the caller loads cases, coded inputs,
// engine predictions and outcomes, and this file fits and scores models on held-out folds only.
// The model choices are fixed in CODING.md section 5 before any score is seen.

import { checkVector, type CheckAnswers } from '../src/engine/reference'

export type Direction = 'positive' | 'negative'

/** The inputs a blind coder writes for one case. Engine inputs plus the candidate inputs. */
export interface CodedInputs {
  buyer: 'consumer' | 'smb' | 'enterprise' | 'developer'
  frequency: 'daily' | 'weekly' | 'monthly' | 'rarely'
  pain: 'low' | 'medium' | 'high'
  switching: 'easy' | 'some' | 'hard'
  channel: 'unsure' | 'warm' | 'community' | 'paid' | 'sales'
  trustKinds: string[]
  free: boolean
  competition: 'none' | 'weak' | 'strong'
  regulation: 'none' | 'some' | 'heavy'
  subsidy: boolean
  unitEconomics: 'good' | 'thin' | 'unknown'
}

export interface Row {
  caseId: string
  /** The engine's day-30 median active share, frozen before scoring. */
  p50: number
  inputs: CodedInputs
  y: 0 | 1
}

/* --------------------------------------------------------------- features */

const LEVELS = {
  buyer: ['smb', 'enterprise', 'developer'],
  frequency: ['daily', 'monthly', 'rarely'],
  pain: ['low', 'high'],
  switching: ['easy', 'hard'],
  channel: ['warm', 'community', 'paid', 'sales'],
  competition: ['none', 'strong'],
  regulation: ['some', 'heavy'],
  unitEconomics: ['good', 'thin'],
} as const

const logit = (p: number) => {
  const q = Math.min(1 - 1e-4, Math.max(1e-4, p))
  return Math.log(q / (1 - q))
}

/** One-hot with the default level left out, as fixed in CODING.md. */
export function featureNames(): string[] {
  const out = ['engine']
  for (const [k, ls] of Object.entries(LEVELS)) for (const l of ls) out.push(`${k}=${l}`)
  out.push('trustKinds', 'free', 'subsidy')
  return out
}

export function features(r: Row, kind: 'engine' | 'inputs'): number[] {
  const x = [logit(r.p50)]
  if (kind === 'engine') return x
  const inp = r.inputs as unknown as Record<string, string>
  for (const [k, ls] of Object.entries(LEVELS)) for (const l of ls) x.push(inp[k] === l ? 1 : 0)
  x.push(r.inputs.trustKinds.length, r.inputs.free ? 1 : 0, r.inputs.subsidy ? 1 : 0)
  return x
}

/* ------------------------------------------------------- logistic, ridge */

export interface Fitted {
  w: number[]
  b: number
  mean: number[]
  sd: number[]
}

const sigmoid = (z: number) => 1 / (1 + Math.exp(-z))

/**
 * Ridge logistic regression by Newton's method on standardised features. The intercept is not
 * penalised. Constant columns get sd 1, so they contribute nothing after centring.
 */
export function fitLogistic(X: number[][], y: number[], lambda: number): Fitted {
  const n = X.length
  const d = X[0]?.length ?? 0
  const mean = Array.from({ length: d }, (_, j) => X.reduce((a, r) => a + r[j], 0) / n)
  const sd = Array.from({ length: d }, (_, j) => {
    const v = X.reduce((a, r) => a + (r[j] - mean[j]) ** 2, 0) / n
    return v > 1e-12 ? Math.sqrt(v) : 1
  })
  const Z = X.map((r) => r.map((v, j) => (v - mean[j]) / sd[j]))
  // Parameters: [b, w...]
  let theta = new Array(d + 1).fill(0)
  for (let it = 0; it < 100; it++) {
    const g = new Array(d + 1).fill(0)
    const H = Array.from({ length: d + 1 }, () => new Array(d + 1).fill(0))
    for (let i = 0; i < n; i++) {
      const zi = [1, ...Z[i]]
      const p = sigmoid(zi.reduce((a, v, j) => a + v * theta[j], 0))
      const wt = p * (1 - p)
      for (let j = 0; j <= d; j++) {
        g[j] += (p - y[i]) * zi[j]
        for (let k = 0; k <= d; k++) H[j][k] += wt * zi[j] * zi[k]
      }
    }
    for (let j = 1; j <= d; j++) {
      g[j] += lambda * theta[j]
      H[j][j] += lambda
    }
    H[0][0] += 1e-9
    const step = solve(H, g)
    theta = theta.map((t, j) => t - step[j])
    if (Math.max(...step.map(Math.abs)) < 1e-8) break
  }
  return { b: theta[0], w: theta.slice(1), mean, sd }
}

export const predictLogistic = (m: Fitted, x: number[]) => sigmoid(m.b + x.reduce((a, v, j) => a + m.w[j] * ((v - m.mean[j]) / m.sd[j]), 0))

/** Gaussian elimination with partial pivoting. */
function solve(A: number[][], b: number[]): number[] {
  const n = b.length
  const M = A.map((r, i) => [...r, b[i]])
  for (let c = 0; c < n; c++) {
    let p = c
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r
    ;[M[c], M[p]] = [M[p], M[c]]
    const piv = M[c][c] || 1e-12
    for (let r = 0; r < n; r++) {
      if (r === c) continue
      const f = M[r][c] / piv
      if (f) for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]
    }
  }
  return M.map((r, i) => r[n] / (M[i][i] || 1e-12))
}

/* ---------------------------------------------------------------- scores */

/** Share of positive/negative pairs ranked the right way round. Ties count 0.5. */
export function auc(scores: number[], y: number[]): number | null {
  const pos = scores.filter((_, i) => y[i] === 1)
  const neg = scores.filter((_, i) => y[i] === 0)
  if (!pos.length || !neg.length) return null
  let s = 0
  for (const p of pos) for (const q of neg) s += p > q ? 1 : p === q ? 0.5 : 0
  return s / (pos.length * neg.length)
}

export const brier = (p: number[], y: number[]) => p.reduce((a, v, i) => a + (v - y[i]) ** 2, 0) / p.length

/** Small seeded generator, so folds and bootstraps repeat exactly. */
export function rng(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Stratified folds: each fold gets its share of positives and negatives. */
export function folds(y: number[], k: number, seed: number): number[] {
  const r = rng(seed)
  const fold = new Array(y.length).fill(0)
  for (const cls of [0, 1]) {
    const idx = y.map((v, i) => (v === cls ? i : -1)).filter((i) => i >= 0)
    for (let i = idx.length - 1; i > 0; i--) {
      const j = Math.floor(r() * (i + 1))
      ;[idx[i], idx[j]] = [idx[j], idx[i]]
    }
    idx.forEach((i, n) => (fold[i] = n % k))
  }
  return fold
}

/** The coded inputs in the shape the app's idea check reads (src/engine/reference.ts). */
export const toCheck = (i: CodedInputs): CheckAnswers => ({
  buyer: i.buyer,
  frequency: i.frequency,
  pain: i.pain,
  switching: i.switching,
  channel: i.channel,
  competition: i.competition,
  regulation: i.regulation,
  unitEconomics: i.unitEconomics,
  trustKinds: i.trustKinds.length,
  free: i.free,
  subsidy: i.subsidy,
})

/** Section 7: the answers-only model behind the idea check. Penalty and cut-offs fixed there. */
export const ANSWERS = { lambda: 5, cuts: [0.4, 0.6] as [number, number] } as const

export type ModelName = 'engine-raw' | 'engine-calibrated' | 'inputs' | 'answers'

export interface CvResult {
  model: ModelName
  /** Mean held-out probability (or score, for engine-raw) per case, averaged over repeats. */
  heldOut: number[]
  auc: number
  aucByRepeat: number[]
  brier: number | null
  baseRateBrier: number
}

export const CV = { k: 5, repeats: 20, lambda: 1, seed: 20261213, bootstrap: 2000 } as const

export function crossValidate(rows: Row[], model: ModelName, cv = CV): CvResult {
  const y = rows.map((r) => r.y)
  const n = rows.length
  const sum = new Array(n).fill(0)
  const aucs: number[] = []
  const briers: number[] = []
  const baseBriers: number[] = []
  for (let rep = 0; rep < cv.repeats; rep++) {
    const f = folds(y, cv.k, cv.seed + rep)
    const p = new Array(n).fill(0)
    const base = new Array(n).fill(0)
    for (let k = 0; k < cv.k; k++) {
      const train = rows.filter((_, i) => f[i] !== k)
      const rate = train.reduce((a, r) => a + r.y, 0) / train.length
      for (let i = 0; i < n; i++) if (f[i] === k) base[i] = rate
      if (model === 'engine-raw') {
        for (let i = 0; i < n; i++) if (f[i] === k) p[i] = rows[i].p50
        continue
      }
      if (model === 'answers') {
        const m = fitLogistic(train.map((r) => checkVector(toCheck(r.inputs))), train.map((r) => r.y), ANSWERS.lambda)
        for (let i = 0; i < n; i++) if (f[i] === k) p[i] = predictLogistic(m, checkVector(toCheck(rows[i].inputs)))
        continue
      }
      const kind = model === 'inputs' ? 'inputs' : 'engine'
      // The calibrated engine has one feature, so it gets almost no penalty.
      const m = fitLogistic(train.map((r) => features(r, kind)), train.map((r) => r.y), model === 'inputs' ? cv.lambda : 1e-6)
      for (let i = 0; i < n; i++) if (f[i] === k) p[i] = predictLogistic(m, features(rows[i], kind))
    }
    aucs.push(auc(p, y) ?? 0.5)
    if (model !== 'engine-raw') briers.push(brier(p, y))
    baseBriers.push(brier(base, y))
    p.forEach((v, i) => (sum[i] += v))
  }
  const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length
  return {
    model,
    heldOut: sum.map((v) => v / cv.repeats),
    auc: mean(aucs),
    aucByRepeat: aucs,
    brier: briers.length ? mean(briers) : null,
    baseRateBrier: mean(baseBriers),
  }
}

/** Bootstrap interval for AUC over cases, on fixed scores. */
export function bootstrapAuc(scores: number[], y: number[], times: number = CV.bootstrap, seed: number = CV.seed, level = 0.9): [number, number] {
  const r = rng(seed)
  const out: number[] = []
  for (let t = 0; t < times; t++) {
    const idx = Array.from({ length: y.length }, () => Math.floor(r() * y.length))
    const a = auc(idx.map((i) => scores[i]), idx.map((i) => y[i]))
    if (a !== null) out.push(a)
  }
  out.sort((a, b) => a - b)
  const lo = out[Math.floor(((1 - level) / 2) * out.length)]
  const hi = out[Math.min(out.length - 1, Math.floor((1 - (1 - level) / 2) * out.length))]
  return [lo, hi]
}

/** Cases grouped by held-out probability, with the share that turned out positive. */
export function calibrationTable(p: number[], y: number[], edges = [0, 0.3, 0.45, 0.55, 0.7, 1.0001]) {
  return edges.slice(0, -1).map((lo, i) => {
    const hi = edges[i + 1]
    const idx = p.map((v, j) => (v >= lo && v < hi ? j : -1)).filter((j) => j >= 0)
    return {
      range: `${Math.round(lo * 100)}–${Math.min(100, Math.round(hi * 100))}%`,
      cases: idx.length,
      meanPredicted: idx.length ? idx.reduce((a, j) => a + p[j], 0) / idx.length : null,
      shareGood: idx.length ? idx.reduce((a, j) => a + y[j], 0) / idx.length : null,
    }
  })
}

/** The gate in CODING.md: show a number only if the primary model's AUC interval is above 0.5. */
export const passesGate = (interval: [number, number]) => interval[0] > 0.5
