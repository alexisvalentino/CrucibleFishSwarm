// Backtest run: npm run backtest  (vitest run --config backtest/vitest.config.ts --silent=false)
// Set BACKTEST_REFREEZE=1 to overwrite an existing results/predictions.json.
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { formatTable, predict, rankAuc, score, type BacktestCase, type FrozenPredictions, type Outcome } from './backtest'

const DIR = path.resolve(import.meta.dirname)
const RESULTS = path.join(DIR, 'results')
const readJson = (f: string) => JSON.parse(fs.readFileSync(f, 'utf8'))

describe('scorer', () => {
  const p = (caseId: string, action: string, p50 = 0.1) => ({ caseId, action, p10: p50, p50, p90: p50 })
  const outcomes: Outcome[] = [
    { caseId: 'a', direction: 'positive' },
    { caseId: 'b', direction: 'negative' },
    { caseId: 'c', direction: 'negative' },
  ]

  it('reports abstentions as coverage, not as negative calls', () => {
    const s = score({ predictions: [p('a', 'PROTOTYPE'), p('b', 'HOLD'), p('c', 'TEST FIRST')] }, outcomes)
    expect(s.committed).toBe(1)
    expect(s.coverage).toBeCloseTo(1 / 3)
    expect(s.hits).toBe(1)
    expect(s.accuracy).toBe(1)
    expect(s.rows.filter((r) => r.call === 'abstain').every((r) => r.hit === null)).toBe(true)
    expect(s.baseline).toMatchObject({ direction: 'negative', accuracy: 2 / 3 })
  })

  it('gives null accuracy when every case abstains', () => {
    const s = score({ predictions: [p('a', 'WAIT BEFORE PIVOT'), p('b', 'HOLD'), p('c', 'TEST FIRST')] }, outcomes)
    expect(s.committed).toBe(0)
    expect(s.accuracy).toBeNull()
  })

  it('maps TRIM to a negative call', () => {
    const s = score({ predictions: [p('a', 'TRIM'), p('b', 'TRIM'), p('c', 'PROTOTYPE')] }, outcomes)
    expect(s.rows.map((r) => r.hit)).toEqual([false, true, false])
  })

  it('throws on missing or duplicate cases', () => {
    expect(() => score({ predictions: [p('a', 'HOLD'), p('b', 'HOLD')] }, outcomes)).toThrow(/Missing prediction/)
    expect(() => score({ predictions: [p('a', 'HOLD'), p('b', 'HOLD'), p('c', 'HOLD'), p('d', 'HOLD')] }, outcomes)).toThrow(/Missing outcome/)
    expect(() => score({ predictions: [p('a', 'HOLD'), p('a', 'HOLD'), p('b', 'HOLD'), p('c', 'HOLD')] }, outcomes)).toThrow(/Duplicate prediction/)
    expect(() => score({ predictions: [p('a', 'HOLD'), p('b', 'HOLD'), p('c', 'HOLD')] }, [...outcomes, outcomes[0]])).toThrow(/Duplicate outcome/)
  })

  it('computes pairwise AUC with ties as 0.5', () => {
    expect(rankAuc([0.3, 0.2], [0.1, 0.2])).toBeCloseTo((1 + 1 + 1 + 0.5) / 4)
    expect(rankAuc([0.1], [0.1])).toBe(0.5)
    expect(rankAuc([0.1], [0.3])).toBe(0)
    expect(rankAuc([], [0.3])).toBeNull()
    const s = score({ predictions: [p('a', 'HOLD', 0.3), p('b', 'HOLD', 0.1), p('c', 'HOLD', 0.3)] }, outcomes)
    expect(s.rank.auc).toBeCloseTo(0.75)
    expect(s.rank.meanP50Positive).toBeCloseTo(0.3)
    expect(s.rank.meanP50Negative).toBeCloseTo(0.2)
  })
})

describe('backtest run', () => {
  it('predicts, freezes, then scores the SEA cases', () => {
    const cases: BacktestCase[] = readJson(path.join(DIR, 'cases.json')).cases
    fs.mkdirSync(RESULTS, { recursive: true })
    const predFile = path.join(RESULTS, 'predictions.json')

    let frozen: FrozenPredictions
    if (fs.existsSync(predFile) && process.env.BACKTEST_REFREEZE !== '1') {
      frozen = readJson(predFile)
      // Cases added since the last freeze are predicted and appended before the outcome key is opened.
      // Frozen cases are never re-predicted, so adding cases can't change old predictions.
      const added = cases.filter((c) => !frozen.predictions.some((p) => p.caseId === c.id))
      if (added.length) {
        const fresh = predict(added)
        frozen = { ...frozen, predictions: [...frozen.predictions, ...fresh.predictions.map((p) => ({ ...p, frozenAt: fresh.frozenAt }))] }
        fs.writeFileSync(predFile, JSON.stringify(frozen, null, 2) + '\n')
        console.log(`Froze predictions for ${added.length} new case(s): ${added.map((c) => c.id).join(', ')}.`)
      }
      console.log(`predictions.json first frozen at ${frozen.frozenAt}; scoring it unchanged (set BACKTEST_REFREEZE=1 to re-freeze).`)
      const current = predict(cases)
      const drift = current.predictions.filter((f) => {
        const old = frozen.predictions.find((o) => o.caseId === f.caseId)
        return !old || old.action !== f.action || Math.abs(old.p50 - f.p50) > 1e-9
      })
      if (drift.length) console.log(`Note: the current engine would now predict differently for ${drift.map((d) => d.caseId).join(', ')}.`)
    } else {
      // Predictions are written before the outcome key is opened.
      frozen = predict(cases)
      fs.writeFileSync(predFile, JSON.stringify(frozen, null, 2) + '\n')
    }

    const outcomes: Outcome[] = readJson(path.join(DIR, 'outcomes.json')).outcomes
    const s = score(frozen, outcomes)
    fs.writeFileSync(path.join(RESULTS, 'score.json'), JSON.stringify({ scoredAt: new Date().toISOString(), predictionsFrozenAt: frozen.frozenAt, ...s }, null, 2) + '\n')

    const f = (x: number | null) => (x === null ? 'n/a' : `${(x * 100).toFixed(1)}%`)
    console.log('\n' + formatTable(s))
    console.log(`\ncoverage ${f(s.coverage)} (${s.committed}/${s.n}) | committed accuracy ${f(s.accuracy)} | baseline (always ${s.baseline.direction}) ${f(s.baseline.accuracy)}`)
    console.log(`mean p50: positive ${f(s.rank.meanP50Positive)}, negative ${f(s.rank.meanP50Negative)} | AUC ${s.rank.auc === null ? 'n/a' : s.rank.auc.toFixed(2)} over ${s.rank.pairs} pairs`)
    console.log(s.summary + '\n')

    expect(s.n).toBe(cases.length)
  })
})
