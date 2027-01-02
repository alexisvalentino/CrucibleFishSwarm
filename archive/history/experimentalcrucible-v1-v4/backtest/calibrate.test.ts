import { describe, expect, it } from 'vitest'
import { auc, bootstrapAuc, brier, calibrationTable, crossValidate, featureNames, features, fitLogistic, folds, passesGate, predictLogistic, rng, type CodedInputs, type Row } from './calibrate'

const base: CodedInputs = { buyer: 'consumer', frequency: 'weekly', pain: 'medium', switching: 'some', channel: 'unsure', trustKinds: [], free: false, competition: 'weak', regulation: 'none', subsidy: false, unitEconomics: 'unknown' }

/** Synthetic set where pain decides the outcome with some noise, and the engine score is noise. */
function synthetic(n: number, seed: number): Row[] {
  const r = rng(seed)
  return Array.from({ length: n }, (_, i) => {
    const high = r() < 0.5
    const y = (r() < (high ? 0.85 : 0.15) ? 1 : 0) as 0 | 1
    return { caseId: `c${i}`, p50: 0.05 + r() * 0.3, inputs: { ...base, pain: high ? 'high' : 'low' }, y }
  })
}

describe('calibration harness', () => {
  it('computes AUC with ties as half', () => {
    expect(auc([0.9, 0.8, 0.1], [1, 1, 0])).toBe(1)
    expect(auc([0.5, 0.5], [1, 0])).toBe(0.5)
    expect(auc([0.1, 0.9], [1, 0])).toBe(0)
    expect(auc([0.3], [1])).toBeNull()
  })

  it('scores Brier as mean squared error', () => {
    expect(brier([1, 0], [1, 0])).toBe(0)
    expect(brier([0.5, 0.5], [1, 0])).toBe(0.25)
  })

  it('makes stratified folds that repeat with the seed', () => {
    const y = [1, 1, 1, 1, 1, 0, 0, 0, 0, 0]
    const f = folds(y, 5, 7)
    expect(folds(y, 5, 7)).toEqual(f)
    for (let k = 0; k < 5; k++) {
      expect(f.filter((v, i) => v === k && y[i] === 1)).toHaveLength(1)
      expect(f.filter((v, i) => v === k && y[i] === 0)).toHaveLength(1)
    }
  })

  it('fits a logistic model that recovers a clear signal', () => {
    const X = [[0], [0], [0], [1], [1], [1], [0], [1]]
    const y = [0, 0, 1, 1, 1, 0, 0, 1]
    const m = fitLogistic(X, y, 1e-6)
    expect(predictLogistic(m, [1])).toBeGreaterThan(predictLogistic(m, [0]))
    // Two of four at 0 and three of four at 1 with almost no penalty.
    expect(predictLogistic(m, [0])).toBeCloseTo(0.25, 2)
    expect(predictLogistic(m, [1])).toBeCloseTo(0.75, 2)
  })

  it('keeps feature names and vectors the same length', () => {
    const row: Row = { caseId: 'a', p50: 0.2, inputs: { ...base, trustKinds: ['money', 'data'], free: true }, y: 1 }
    expect(features(row, 'inputs')).toHaveLength(featureNames().length)
    expect(features(row, 'engine')).toHaveLength(1)
  })

  it('finds a real signal on held-out folds and none in pure noise', () => {
    const rows = synthetic(120, 3)
    const cv = { k: 5, repeats: 4, lambda: 1, seed: 11, bootstrap: 300 }
    const inputs = crossValidate(rows, 'inputs', cv)
    const engine = crossValidate(rows, 'engine-calibrated', cv)
    expect(inputs.auc).toBeGreaterThan(0.75)
    expect(engine.auc).toBeLessThan(0.65)
    expect(passesGate(bootstrapAuc(inputs.heldOut, rows.map((r) => r.y), 300, 5))).toBe(true)
    expect(passesGate(bootstrapAuc(engine.heldOut, rows.map((r) => r.y), 300, 5))).toBe(false)
    expect(inputs.brier!).toBeLessThan(inputs.baseRateBrier)
  })

  it('groups held-out probabilities into a calibration table', () => {
    const t = calibrationTable([0.1, 0.2, 0.5, 0.8, 0.9], [0, 1, 1, 1, 1])
    expect(t.reduce((a, b) => a + b.cases, 0)).toBe(5)
    expect(t[0]).toMatchObject({ cases: 2, shareGood: 0.5 })
    expect(t.at(-1)).toMatchObject({ cases: 2, shareGood: 1 })
  })
})
