import { describe, expect, it } from 'vitest'
import { buildBehaviorTelemetry, buildFrozenExperimentRecord } from './workbench'
import { DEFAULT_MARKET } from './market'
import type { EnsembleResult, ProfileRecord, RunConfig, State } from './types'
const profile = (initial: State, moves: [number, State][]): ProfileRecord => {
  let from = initial
  const log = moves.map(([day, to]) => { const e = { day, from, to, peers: { positive: 0, friction: 0 } }; from = to; return e })
  return { id: '', initial, final: from, log, segment: 'Budget', need: .5, priceSensitivity: .5, trustNeed: .5, connectedness: .5, engagement: .5 }
}
const result = (): EnsembleResult => ({
 config: { mode: 'rule', depth: 10, seeds: 3, profiles: 6, days: 4, baseSeed: 7, sensitivity: {}, hasPriors: false },
 series: [0, 1, 2, 4].map(day => ({ day, p10: day/10, p50: day/10, p90: day/10, conversions: 0, churn: 0, netFlowMA: 0, reached: { p10: 0, p50: 0, p90: 0 }, shares: { unaware: 1-day/10, heard: 0, trying: 0, using: day/10, paying: 0, stopped: 0, left: 0 } })),
 final: { p10: 0, p50: 0, p90: 0, day7: 0, slope: 0 }, drivers: [], cohorts: [], events: [], markers: [], verdict: { action: 'PROTOTYPE', reason: 'test' },
 profiles: [profile('using', [[2,'paying'],[4,'stopped']]), profile('paying', [[1,'stopped'],[2,'trying'],[4,'using']]), profile('trying', [[1,'stopped'],[2,'left']]), profile('heard', [[2,'trying'],[4,'using']]), profile('trying', [[1,'using'],[2,'paying']]), profile('heard', [[4,'trying']])],
})
const rate = (numerator: number, denominator: number) => ({ numerator, denominator, rate: denominator ? numerator/denominator : null })
describe('simulation workbench telemetry', () => {
 it('counts representative seed events and preserves checkpoint cohort identities', () => {
  const t = buildBehaviorTelemetry(result())
  expect(t.representativeSeed).toEqual({ seed: 7, profiles: 6, everTried: rate(6,6), everUsed: rate(4,6), everPaid: rate(3,6), activeCheckpointCohort: rate(2,3), payingCheckpointCohort: rate(0,1), payerChurnEvents: rate(2,3) })
  expect(t.checkpoint).toBe(1)
  for (const key of ['day1Retention','trialConversion','payerConversion','payerChurn','repeatUseProxy']) expect(t).not.toHaveProperty(key)
  expect(t.note).toMatch(/not observed/)
 })
 it('cuts off future transitions and reports matched-horizon means', () => {
  const t = buildBehaviorTelemetry(result(), 3, 0)
  expect(t.horizon).toBe(2)
  expect(t.stateShareMeans.using).toBe(.2)
  expect(t.active).toEqual({ p10: .2, p50: .2, p90: .2 })
  expect(t.representativeSeed.everUsed).toEqual(rate(3,6))
  expect(t.representativeSeed.activeCheckpointCohort).toEqual(rate(1,2))
  expect(t.representativeSeed.payingCheckpointCohort).toEqual(rate(0,1))
  expect(t.representativeSeed.payerChurnEvents).toEqual(rate(1,1))
 })
 it('handles empty data, day zero and checkpoint clamping', () => {
  const r = result(); r.series = []; r.profiles = []
  const t = buildBehaviorTelemetry(r)
  expect(t.horizon).toBe(0); expect(t.checkpoint).toBe(0)
  expect(t.active).toEqual({ p10: 0, p50: 0, p90: 0 })
  expect(Object.values(t.stateShareMeans)).toEqual([0,0,0,0,0,0,0])
  expect(t.representativeSeed.everPaid).toEqual(rate(0,0))
  expect(t.representativeSeed.payerChurnEvents).toEqual(rate(0,0))
  expect(buildBehaviorTelemetry(result(),0).representativeSeed.everUsed).toEqual(rate(2,6))
 })
 it('detaches and deeply freezes the complete deterministic config snapshot', () => {
  const r = result()
  const config: RunConfig = { ...r.config }
  config.market = { ...DEFAULT_MARKET, pricing: { model: 'subscription', amount: 12 }, trustKinds: ['data'] }
  config.priors = { rowCount: 6, stateShares: { ...r.series[0].shares }, joint3: [{ status: 'using', activity: '1-7', features: '1-2', count: 6 }], suppressedRows: 0 }
  config.segmentAdjust = { Budget: { adopt: .2 } }
  const assumptions = ['rates']
  const a = buildFrozenExperimentRecord(config,r,assumptions,'fixed')
  expect(a).toEqual(buildFrozenExperimentRecord(config,r,assumptions,'fixed'))
  expect(a.config).toEqual(config)
  expect(Object.isFrozen(a.config.market!.pricing)).toBe(true)
  expect(Object.isFrozen(a.telemetry.representativeSeed.everUsed)).toBe(true)
  config.market!.pricing!.amount = 99; config.priors.joint3[0].count = 99; config.segmentAdjust.Budget!.adopt = 99
  assumptions.push('changed'); r.verdict.reason = 'changed'
  expect(a.config.market!.pricing!.amount).toBe(12)
  expect(a.config.priors!.joint3[0].count).toBe(6)
  expect(a.config.segmentAdjust!.Budget!.adopt).toBe(.2)
  expect(a.assumptions).toEqual(['rates']); expect(a.verdict.reason).toBe('test')
  expect(Object.isFrozen(r.config)).toBe(false)
 })
})



