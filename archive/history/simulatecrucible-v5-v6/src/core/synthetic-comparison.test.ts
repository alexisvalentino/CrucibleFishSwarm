import { describe, expect, it } from 'vitest'
import { approveStudy, prepareStudy, runStudy } from './adaptive-study'
import { askJojoStudyPlan } from './ask-jojo-study'
import { comparisonTemplate, runSyntheticComparison } from './synthetic-comparison'
import type { RunRecord } from './types'

const legacy = { brief: { ideaName: 'MetroFix Home Services', targetUsers: 'Households in Metro Manila', region: 'Philippines' },
  settings: { profiles: 400, days: 30, seeds: 12 } } as RunRecord
const jojo = { ...legacy, brief: { ...legacy.brief, ideaName: 'Ask Jojo' },
  adaptiveStudy: runStudy(approveStudy(prepareStudy(askJojoStudyPlan({ region: 'Philippines', profiles: 400 }), 42))) }

describe('paired synthetic comparisons', () => {
  it('adds an explicit opportunity and keeps the saved run unchanged', () => {
    const before = JSON.stringify(jojo)
    const spec = comparisonTemplate(jojo)
    expect(spec.plan.start).toBe('eligibleOpportunity')
    expect(spec.primaryMetric).toBe('openedShare')
    const result = runSyntheticComparison(jojo, spec)
    expect(result.profiles).toBe(400)
    expect(result.affectedEligible).toBeGreaterThan(0)
    expect(result.metrics.find(m => m.id === 'openedShare')?.a.denominator).toBe(400)
    expect(JSON.stringify(jojo)).toBe(before)
    expect(runSyntheticComparison(jojo, spec)).toEqual(result)
  })

  it('has zero paired difference when the weights are unchanged', () => {
    const spec = { ...comparisonTemplate(legacy), multiplier: 1 }
    const result = runSyntheticComparison(legacy, spec)
    expect(result.metrics.every(m => m.changePoints === 0 || m.changePoints === null)).toBe(true)
    expect(result.interval.low).toBe(0)
    expect(result.interval.high).toBe(0)
    expect(spec.plan.geography.locations[0].name).toBe('Metro Manila')
  })

  it('supports reviewed city-level geography without changing the baseline', () => {
    const spec = comparisonTemplate(jojo)
    const citySpec = { ...spec, plan: { ...spec.plan, geography: { ...spec.plan.geography, scope: 'city' as const, locations: [{ name: 'Manila', weight: 1 }, { name: 'Cebu City', weight: 1 }] } } }
    const result = runSyntheticComparison(jojo, citySpec)
    expect(result.profiles).toBe(400)
    expect(result.spec.plan.geography.scope).toBe('city')
    expect(result.spec.plan.geography.locations.map(x => x.name)).toEqual(['Manila', 'Cebu City'])
    expect(result.spec.plan.geography.locations.reduce((sum, x) => sum + x.weight, 0)).toBe(2)
  })

  it('rejects mismatched ideas and non-competing transitions', () => {
    const spec = comparisonTemplate(jojo)
    expect(() => runSyntheticComparison(legacy, spec)).toThrow(/match/)
    expect(() => runSyntheticComparison(jojo, { ...spec, nodeId: 'opened', edgeIndex: 0 })).toThrow(/competing/)
  })
})
