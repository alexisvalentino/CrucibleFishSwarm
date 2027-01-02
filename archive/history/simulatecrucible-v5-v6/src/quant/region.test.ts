import { describe, expect, it } from 'vitest'
import { buildQuant, selectRegionCases } from './quant'
import type { RefCase } from './quant'
import type { Brief } from '../engine/types'

const base: RefCase = { caseId: 'ph-1', name: 'Local service', market: 'Philippines', launch: '2020', inputs: { buyer: 'consumer', frequency: 'monthly', pain: 'medium', switching: 'some', channel: 'community', trustKinds: [], free: false, competition: 'strong', regulation: 'none', subsidy: false, unitEconomics: 'unknown', pricePerMonth: 10 }, direction: 'positive', outcomeSummary: 'outcome' }
const brief = (region: string): Brief => ({ ideaName: 'Idea', targetUsers: 'households', coreOffer: 'A home service booking marketplace', currentWorkaround: 'Facebook groups', region })
const config = { mode: 'rule' as const, depth: 10 as const, seeds: 2, profiles: 10, days: 7, baseSeed: 1, sensitivity: {}, market: undefined }
describe('regional validation scope', () => {
  it('recognizes SEA aliases and country tokens conservatively', () => {
    const cases = [
      { ...base, caseId: 'sg', market: 'Singapore' },
      { ...base, caseId: 'id', market: 'Jakarta, Indonesia' },
      { ...base, caseId: 'ph', market: 'Metro Manila Philippines' },
      { ...base, caseId: 'us', market: 'United States' },
      { ...base, caseId: 'phx', market: 'Philippine startup' },
    ]
    expect(selectRegionCases('SEA', cases).cases.map(c => c.caseId)).toEqual(['sg', 'id', 'ph'])
    expect(selectRegionCases('PH', cases).cases.map(c => c.caseId)).toEqual(['ph'])
    expect(selectRegionCases('Worldwide', cases).cases).toHaveLength(5)
    expect(selectRegionCases('Atlantis', cases).cases).toHaveLength(0)
  })
  it('uses country references when enough local cases exist', () => {
    const cases = Array.from({ length: 5 }, (_, i) => ({ ...base, caseId: `ph-${i}` }))
    const q = buildQuant({ buyer: 'consumer', frequency: 'monthly', pain: 'medium', switching: 'some', channel: 'community', trustKinds: [], free: false, competition: 'strong', regulation: 'none', subsidy: false, unitEconomics: 'unknown' } as never, config as never, cases, 1, brief('Philippines'))
    expect(q.validationScope.requested).toBe('Philippines')
    expect(q.validationScope.status).toBe('scoped')
    expect(q.probability.note).toContain('GLOBAL baseline')
  })
  it('warns and falls back when country coverage is too small', () => {
    const q = buildQuant({ buyer: 'consumer', frequency: 'monthly', pain: 'medium', switching: 'some', channel: 'community', trustKinds: [], free: false, competition: 'strong', regulation: 'none', subsidy: false, unitEconomics: 'unknown' } as never, config as never, [base], 1, brief('Philippines'))
    expect(q.validationScope.status).toBe('insufficient')
    expect(q.probability.note).toContain('global baseline')
  })
})