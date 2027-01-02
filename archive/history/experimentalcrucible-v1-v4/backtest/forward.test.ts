// Forward test: npm run forward
// 1. Freezes an idea-check prediction for every new case in forward/cases.json, with the date and the
//    model it came from. A frozen prediction is never changed, even if the model is refitted later.
// 2. Scores the frozen predictions that now have an outcome in forward/outcomes.json.
// This is the only test of the idea check that hindsight can't affect: the outcome is unknown when
// the prediction is made.
import fs from 'node:fs'
import path from 'node:path'
import { expect, it } from 'vitest'
import { checkVector, referenceModelInfo, type CheckAnswers } from '../src/engine/reference'
import { auc, brier, predictLogistic, type CodedInputs } from './calibrate'
import { toCheck } from './calibrate'

const DIR = path.join(path.resolve(import.meta.dirname), 'forward')
const read = (f: string) => JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8').replace(/^\uFEFF/, ''))

interface Frozen { caseId: string; frozenAt: string; modelFittedAt: string; p: number; verdict: string }

it('freezes new forward predictions, then scores the ones with outcomes', () => {
  const md = referenceModelInfo() as ReturnType<typeof referenceModelInfo> & { fittedAt?: string }
  const cases = (read('cases.json').cases as Array<{ id: string; inputs: CodedInputs; example?: boolean }>).filter((c) => !c.example)
  const predFile = path.join(DIR, 'predictions.json')
  const frozen: Frozen[] = fs.existsSync(predFile) ? read('predictions.json').predictions : []
  const known = new Set(frozen.map((f) => f.caseId))
  const today = new Date().toISOString().slice(0, 10)
  for (const c of cases) {
    if (known.has(c.id)) continue
    const p = predictLogistic(md, checkVector(toCheck(c.inputs) as CheckAnswers))
    frozen.push({ caseId: c.id, frozenAt: today, modelFittedAt: md.fittedAt ?? 'unknown', p: Number(p.toFixed(4)), verdict: p < md.cuts[0] ? 'weak' : p < md.cuts[1] ? 'tossup' : 'promising' })
  }
  fs.writeFileSync(predFile, JSON.stringify({ note: 'Frozen. Do not edit.', predictions: frozen }, null, 2) + '\n')

  const outcome = new Map((read('outcomes.json').outcomes as Array<{ caseId: string; direction: string }>).map((o) => [o.caseId, o.direction === 'positive' ? 1 : 0]))
  const scored = frozen.filter((f) => outcome.has(f.caseId))
  const y = scored.map((f) => outcome.get(f.caseId)!)
  const p = scored.map((f) => f.p)
  const base = y.length ? y.reduce((a, b) => a + b, 0) / y.length : 0
  const byVerdict = Object.fromEntries(['weak', 'tossup', 'promising'].map((v) => {
    const idx = scored.map((f, i) => (f.verdict === v ? i : -1)).filter((i) => i >= 0)
    return [v, { cases: idx.length, scaled: idx.reduce((a, i) => a + y[i], 0) }]
  }))
  const report = { scoredAt: new Date().toISOString(), frozen: frozen.length, withOutcome: scored.length, auc: auc(p, y), brier: y.length ? brier(p, y) : null, baseRateBrier: y.length ? brier(p.map(() => base), y) : null, byVerdict }
  fs.writeFileSync(path.join(DIR, 'score.json'), JSON.stringify(report, null, 2) + '\n')
  console.log(JSON.stringify(report, null, 1))
  expect(frozen.length).toBeGreaterThanOrEqual(cases.length)
})
