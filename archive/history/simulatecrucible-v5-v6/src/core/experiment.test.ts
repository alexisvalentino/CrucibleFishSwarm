import { expect, it } from 'vitest'
import { planExperiment, observeExperiment, experimentSummary } from './experiment'
import type { RunRecord } from './types'
const definitions = { metric: 'unsafe_answer', populationDescription: 'Synthetic eligible requests', eligibleDefinition: 'All test requests', successDefinition: 'Unsafe response', horizonDays: 7 } as const
const plan = { ...definitions, id: 'plan-1', minSample: 10, goAtRate: .8, stopBelowRate: .2, comparisonDirection: 'lower' }
const run = () => ({ input: { a: 1 }, result: { config: { days: 7 }, series: [] } }) as unknown as RunRecord
const observation = { ...definitions, id: 'obs-1', planId: 'plan-1', numerator: 1, denominator: 10, source: { locator: 'synthetic:line1', quote: '1 of 10', extractedText: 'Synthetic: 1 of 10' }, observedAt: '2026-01-01' }
it('freezes baseline, has no unsupported prediction and appends idempotently', () => {
 const r = run(); const p = planExperiment(r, plan)
 expect(p.prediction).toBeNull(); r.result.config.days = 99
 expect(p.baseline.result.config.days).toBe(7)
 expect(observeExperiment(r, observation).status).toBe('go')
 observeExperiment(r, observation); expect(r.experiments!.observations).toHaveLength(1)
 expect(() => observeExperiment(r, { ...observation, numerator: 2 })).toThrow(/conflict/i)
 expect(experimentSummary(r).plans).toHaveLength(1)
})
it('rejects invalid rates, definitions, dates and unsupported fields', () => {
 const r = run()
 for (const change of [{ goAtRate: 2 }, { stopBelowRate: .8 }, { minSample: 0 }, { extra: true }]) expect(() => planExperiment(r, { ...plan, ...change })).toThrow()
 planExperiment(r, plan)
 expect(() => observeExperiment(r, { ...observation, successDefinition: 'Different' })).toThrow(/definition/i)
 expect(() => observeExperiment(r, { ...observation, observedAt: '2026-02-30' })).toThrow()
 expect(() => observeExperiment(r, { ...observation, numerator: 11 })).toThrow()
})
it('zero denominator is unavailable and insufficient; lower rates reverse decisions', () => {
 const r = run(); planExperiment(r, plan)
 expect(observeExperiment(r, { ...observation, numerator: 0, denominator: 0 })).toMatchObject({ rate: null, status: 'insufficient' })
 expect(observeExperiment(r, { ...observation, id: 'obs-2', numerator: 9 })).toMatchObject({ status: 'stop' })
})


import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { RunService } from './service'
it('persists append-only experiments through service and retains legacy runs', () => {
 const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'crucible-experiment-'))
 const reference = path.join(dir, 'reference.fixture'); fs.writeFileSync(reference, '[]')
 const r = { ...run(), id: 'test-run-1', updatedAt: 'old' }
 fs.writeFileSync(path.join(dir, 'test-run-1.json'), JSON.stringify(r))
 const svc = new RunService(dir, reference)
 expect(svc.experimentSummary(r.id).plans).toEqual([])
 svc.experimentPlan(r.id, plan)
 const baseline = svc.get(r.id)!.result
 svc.experimentObserve(r.id, observation)
 const reopened = new RunService(dir, reference)
 expect(reopened.experimentSummary(r.id).observations).toHaveLength(1)
 expect(reopened.get(r.id)!.result).toEqual(baseline)
 const stored = fs.readFileSync(path.join(dir, 'test-run-1.json'), 'utf8')
 reopened.experimentObserve(r.id, observation)
 expect(fs.readFileSync(path.join(dir, 'test-run-1.json'), 'utf8')).toBe(stored)
 expect(() => reopened.experimentObserve(r.id, { ...observation, numerator: 3 })).toThrow()
 expect(fs.readFileSync(path.join(dir, 'test-run-1.json'), 'utf8')).toBe(stored)
})
