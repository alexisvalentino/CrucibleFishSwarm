import { it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { computeValidation } from './validation'
it('reproduces the repo score on the same 158 cases', () => {
  const cases = JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, '../../data/reference/cases.json'), 'utf8').replace(/^\uFEFF/, ''))
  const v = computeValidation(cases, 10)
  console.log('AUC', v.cv.auc.toFixed(3), v.cv.interval.map((x) => x.toFixed(3)).join('-'), 'Brier', v.cv.brier.toFixed(3), 'base', v.cv.baseRateBrier.toFixed(3))
  console.log('OOT', JSON.stringify(v.outOfTime))
  console.log('domains', v.byDomain.map((d) => `${d.domain}:${d.n}:${d.auc?.toFixed(2)}`).join(' '))
  console.log('PCA var', v.mapAxes.varianceShare.map((x) => x.toFixed(2)).join(' '))
  expect(v.cases).toBe(158)
  expect(Math.abs(v.cv.auc - 0.671)).toBeLessThan(0.03)
})
