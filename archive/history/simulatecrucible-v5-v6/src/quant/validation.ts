// Validation of the idea check against the reference set: cross-validated ROC and reliability, an out-of-time
// check (train on earlier launches, test on later ones), and a 2D map of past cases. Pure, deterministic.
import { CHECK_FEATURES, checkVector } from '../engine/reference'
import { ANSWERS, CV, auc, bootstrapAuc, brier, fitLogistic, folds, predictLogistic, toCheck } from './calibrate'
import type { RefCase } from './quant'

export interface Validation {
  cases: number
  positives: number
  cv: { auc: number; interval: [number, number]; brier: number; baseRateBrier: number; repeats: number }
  roc: Array<[number, number]>
  reliability: Array<{ range: string; n: number; meanPredicted: number | null; shareGood: number | null }>
  heldOut: Array<{ caseId: string; name: string; p: number; y: 0 | 1; year: number }>
  outOfTime: Array<{ trainBefore: number; train: number; test: number; auc: number | null; testYears: string }>
  byDomain: Array<{ domain: string; n: number; positives: number; auc: number | null }>
  map: Array<{ caseId: string; name: string; x: number; y: number; direction: 'positive' | 'negative' }>
  mapAxes: { xName: string; yName: string; varianceShare: [number, number] }
  features: Array<{ name: string; weight: number }>
  /** Serializable projection, so a new idea can be placed on the map. */
  pca: { mean: number[]; sd: number[]; axes: number[][] }
}

const yearOf = (c: RefCase) => Number(String(c.launch).slice(0, 4)) || 0

/** Receiver operating curve from scores, thresholds taken at every distinct score. */
export function rocCurve(scores: number[], y: number[]): Array<[number, number]> {
  const P = y.filter((v) => v === 1).length
  const N = y.length - P
  const idx = scores.map((_, i) => i).sort((a, b) => scores[b] - scores[a])
  const out: Array<[number, number]> = [[0, 0]]
  let tp = 0
  let fp = 0
  for (let k = 0; k < idx.length; k++) {
    if (y[idx[k]] === 1) tp++
    else fp++
    if (k === idx.length - 1 || scores[idx[k + 1]] !== scores[idx[k]]) out.push([fp / N, tp / P])
  }
  return out
}

/** Top two principal components by power iteration with deflation. Deterministic start vector. */
export function pca2(X: number[][]): { coords: number[][]; varianceShare: [number, number]; mean: number[]; sd: number[]; axes: number[][] } {
  const n = X.length
  const d = X[0].length
  const mean = Array.from({ length: d }, (_, j) => X.reduce((a, r) => a + r[j], 0) / n)
  const sd = Array.from({ length: d }, (_, j) => {
    const v = X.reduce((a, r) => a + (r[j] - mean[j]) ** 2, 0) / n
    return v > 1e-12 ? Math.sqrt(v) : 1
  })
  const Z = X.map((r) => r.map((v, j) => (v - mean[j]) / sd[j]))
  const C = Array.from({ length: d }, (_, a) => Array.from({ length: d }, (_, b) => Z.reduce((s, r) => s + r[a] * r[b], 0) / n))
  const total = C.reduce((s, r, i) => s + r[i], 0)
  const axes: number[][] = []
  const vals: number[] = []
  const M = C.map((r) => [...r])
  for (let comp = 0; comp < 2; comp++) {
    let v = Array.from({ length: d }, (_, j) => 1 + (j + comp) * 0.01)
    let lambda = 0
    for (let it = 0; it < 300; it++) {
      const w = M.map((r) => r.reduce((s, x, j) => s + x * v[j], 0))
      const norm = Math.sqrt(w.reduce((s, x) => s + x * x, 0)) || 1
      v = w.map((x) => x / norm)
      lambda = norm
    }
    // sign convention: largest absolute loading positive, so the map does not flip between runs
    const big = v.reduce((m, x, j) => (Math.abs(x) > Math.abs(v[m]) ? j : m), 0)
    if (v[big] < 0) v = v.map((x) => -x)
    axes.push(v)
    vals.push(lambda)
    for (let a = 0; a < d; a++) for (let b = 0; b < d; b++) M[a][b] -= lambda * v[a] * v[b]
  }
  return { coords: Z.map((r) => axes.map((ax) => r.reduce((s, x, j) => s + x * ax[j], 0))), varianceShare: [vals[0] / total, vals[1] / total], mean, sd, axes }
}

export function project(answers: number[], p: ReturnType<typeof pca2>): [number, number] {
  const z = answers.map((v, j) => (v - p.mean[j]) / p.sd[j])
  return [z.reduce((s, x, j) => s + x * p.axes[0][j], 0), z.reduce((s, x, j) => s + x * p.axes[1][j], 0)]
}

export function computeValidation(cases: RefCase[], repeats = 20): Validation {
  const X = cases.map((c) => checkVector(toCheck(c.inputs)))
  const y: number[] = cases.map((c) => (c.direction === 'positive' ? 1 : 0))
  const n = cases.length
  const sum = new Array(n).fill(0)
  const aucs: number[] = []
  const briers: number[] = []
  const baseB: number[] = []
  for (let rep = 0; rep < repeats; rep++) {
    const f = folds(y, CV.k, CV.seed + rep)
    const p = new Array(n).fill(0)
    const base = new Array(n).fill(0)
    for (let k = 0; k < CV.k; k++) {
      const tr = X.map((_, i) => i).filter((i) => f[i] !== k)
      const rate = tr.reduce((a, i) => a + y[i], 0) / tr.length
      const m = fitLogistic(tr.map((i) => X[i]), tr.map((i) => y[i]), ANSWERS.lambda)
      for (let i = 0; i < n; i++) if (f[i] === k) { p[i] = predictLogistic(m, X[i]); base[i] = rate }
    }
    aucs.push(auc(p, y) ?? 0.5)
    briers.push(brier(p, y))
    baseB.push(brier(base, y))
    p.forEach((v, i) => (sum[i] += v))
  }
  const mean = (a: number[]) => a.reduce((s, v) => s + v, 0) / a.length
  const held = sum.map((v) => v / repeats)
  const edges = [0, 0.3, 0.45, 0.55, 0.7, 1.0001]
  const reliability = edges.slice(0, -1).map((lo, i) => {
    const idx = held.map((v, j) => (v >= lo && v < edges[i + 1] ? j : -1)).filter((j) => j >= 0)
    return { range: `${Math.round(lo * 100)}-${Math.min(100, Math.round(edges[i + 1] * 100))}%`, n: idx.length, meanPredicted: idx.length ? mean(idx.map((j) => held[j])) : null, shareGood: idx.length ? mean(idx.map((j) => y[j])) : null }
  })
  // out of time: expanding window, test on each launch year group that has both outcomes
  const years = cases.map(yearOf)
  const oot: Validation['outOfTime'] = []
  for (const cut of [2017, 2019, 2021]) {
    const tr = cases.map((_, i) => i).filter((i) => years[i] < cut && years[i] > 0)
    const te = cases.map((_, i) => i).filter((i) => years[i] >= cut)
    if (tr.length < 30 || te.length < 15) continue
    const m = fitLogistic(tr.map((i) => X[i]), tr.map((i) => y[i]), ANSWERS.lambda)
    const sc = te.map((i) => predictLogistic(m, X[i]))
    const ys = te.map((i) => y[i])
    oot.push({ trainBefore: cut, train: tr.length, test: te.length, auc: auc(sc, ys), testYears: `${Math.min(...te.map((i) => years[i]))}-${Math.max(...te.map((i) => years[i]))}` })
  }
  const domains = [...new Set(cases.map((c) => c.domain ?? 'other'))]
  const byDomain = domains.map((d) => {
    const idx = cases.map((c, i) => ((c.domain ?? 'other') === d ? i : -1)).filter((i) => i >= 0)
    return { domain: d, n: idx.length, positives: idx.filter((i) => y[i] === 1).length, auc: idx.length >= 8 ? auc(idx.map((i) => held[i]), idx.map((i) => y[i])) : null }
  })
  const pc = pca2(X)
  const full = fitLogistic(X, y, ANSWERS.lambda)
  return {
    cases: n,
    positives: y.reduce((a, b) => a + b, 0),
    cv: { auc: mean(aucs), interval: bootstrapAuc(held, y), brier: mean(briers), baseRateBrier: mean(baseB), repeats },
    roc: rocCurve(held, y),
    reliability,
    heldOut: cases.map((c, i) => ({ caseId: c.caseId, name: c.name, p: held[i], y: (y[i] === 1 ? 1 : 0) as 0 | 1, year: years[i] })),
    outOfTime: oot,
    byDomain,
    map: cases.map((c, i) => ({ caseId: c.caseId, name: c.name, x: pc.coords[i][0], y: pc.coords[i][1], direction: c.direction })),
    mapAxes: { xName: 'Main pattern in the answers', yName: 'Second pattern', varianceShare: pc.varianceShare },
    features: full.w.map((w, j) => ({ name: CHECK_FEATURES[j].name, weight: w })),
    pca: { mean: pc.mean, sd: pc.sd, axes: pc.axes },
  }
}



