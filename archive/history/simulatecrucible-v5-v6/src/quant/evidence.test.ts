import { describe, expect, it } from 'vitest'
import { buildEvidence, nearestAnalogs, type RefCase } from './quant'
import type { CheckAnswers } from '../engine/reference'

const answers = { buyer: 'consumer', frequency: 'weekly', pain: 'high', switching: 'easy', channel: 'warm', competition: 'none', regulation: 'none', unitEconomics: 'good', free: false, subsidy: false, trustKinds: 0 } as CheckAnswers
const base = (caseId: string, brief: any): RefCase => ({ caseId, name: caseId, market: 'x', launch: 'x', inputs: { buyer: 'consumer', frequency: 'weekly', pain: 'high', switching: 'easy', channel: 'warm', competition: 'none', regulation: 'none', unitEconomics: 'good', free: false, subsidy: false, trustKinds: [], pricePerMonth: 1 } as any, direction: 'positive', outcomeSummary: '', brief })
const full = (jobToBeDone: string) => ({ productCategory: 'music', jobToBeDone, userProblem: 'listen', userMoment: 'commute', behaviorReplaced: 'radio', valueMechanism: 'stream', deliverySurface: 'mobile', acquisitionContext: 'search', monetizationMechanism: 'subscription', geography: 'US' })
describe('evidence-aware analogs', () => {
  it('does not promote unrelated same-country launches to comparable analogs', () => {
    const brief = { ideaName: 'Home services', targetUsers: 'Households', coreOffer: 'Book plumbers for home repairs', currentWorkaround: 'Referrals' }
    const refs = [base('video', { coreOffer: 'Watch streaming video' })]
    expect(nearestAnalogs(answers, refs, 5, brief)).toEqual([])
    expect(buildEvidence(answers, refs, brief).evidence?.groups.structural.count).toBe(1)
  })
  it('does not call a clear offer unclear merely because historical matches are missing', () => {
    const out = buildEvidence(answers, [], { ideaName: 'Music', targetUsers: 'Commuters', coreOffer: 'Offline music streaming for commuters', currentWorkaround: 'Radio' })
    expect(out.suggestions?.[0].risk).toContain('no directly comparable')
    expect(out.suggestions?.[0].test).not.toContain('Clarify the core offer')
  })
  it('ranks direct before adjacent and exposes evidence groups', () => {
    const brief = { ideaName: 'x', targetUsers: 'users', coreOffer: 'music app', currentWorkaround: 'radio', identity: full('listen') } as any
    const out = nearestAnalogs(answers, [base('adj', { identity: full('different') }), base('direct', { identity: full('listen') })], 5, brief)
    expect(out[0].caseId).toBe('direct')
    expect(out[0].relevance?.matchType).toBe('direct')
  })
})
