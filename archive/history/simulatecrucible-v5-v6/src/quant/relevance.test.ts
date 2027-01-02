import { describe, expect, it } from 'vitest'
import type { Brief } from '../engine/types'
import type { RefCase } from './quant'
import { scoreRelevance } from './relevance'

const identity = (over: Record<string, string> = {}) => ({
  jobToBeDone: 'help people discover games', productCategory: 'gaming', userProblem: 'finding a game',
  userMoment: 'when choosing what to play', behaviorReplaced: 'browsing game stores', valueMechanism: 'recommendations',
  deliverySurface: 'mobile app', acquisitionContext: 'social', monetizationMechanism: 'subscription', geography: 'US', ...over,
})
const brief = (over: Record<string, unknown> = {}) => ({ ideaName: 'Idea', targetUsers: 'players', coreOffer: 'recommend games', currentWorkaround: 'search', identity: identity(), ...over }) as Brief
const candidate = (over: Record<string, unknown> = {}) => ({ caseId: '1', name: 'Leaky name', market: 'US', launch: 'US', inputs: {}, direction: 'positive', outcomeSummary: 'won', brief: { identity: identity() }, ...over }) as unknown as RefCase

describe('scoreRelevance', () => {
  it('recognizes an explicit direct identity match', () => expect(scoreRelevance(brief(), candidate()).matchType).toBe('direct'))
  it('does not let structural similarity override a category mismatch', () => {
    const result = scoreRelevance(brief(), candidate({ brief: { identity: identity({ productCategory: 'personal finance', jobToBeDone: 'manage savings' }) } }))
    expect(result.matchType).not.toBe('direct')
  })
  it('abstains structurally when identity metadata is incomplete', () => {
    expect(scoreRelevance(brief({ identity: {} }), candidate()).matchType).toBe('structural')
  })
  it('allows cautious adjacent matches without all ten identity fields', () => {
    expect(scoreRelevance(brief({ identity: { productCategory: 'gaming', jobToBeDone: 'discover games' } }), candidate()).matchType).toBe('adjacent')
  })
  it('blocks direct matches across buyers using reference coded inputs', () => {
    const b = brief({ market: { buyer: 'consumer' } })
    expect(scoreRelevance(b, candidate({ inputs: { buyer: 'enterprise' } })).matchType).not.toBe('direct')
  })
  it('does not turn generic shared problem words into a cross-category match', () => {
    expect(scoreRelevance(brief(), candidate({ brief: { identity: identity({ productCategory: 'finance', jobToBeDone: 'manage savings' }) } })).matchType).toBe('structural')
  })
  it('does not use outcome direction as relevance evidence', () => {
    const a = scoreRelevance(brief(), candidate({ direction: 'positive' }))
    const b = scoreRelevance(brief(), candidate({ direction: 'negative' }))
    expect(b).toEqual(a)
  })
})

  it('does not equate broad entertainment, video or music with gaming', () => {
    for (const productCategory of ['entertainment', 'video entertainment', 'music entertainment']) {
      expect(scoreRelevance(brief(), candidate({ brief: { identity: identity({ productCategory }) } })).matchType).not.toBe('direct')
    }
  })
  it('ignores names and outcome text and reports source availability separately', () => {
    expect(scoreRelevance(brief(), candidate({ name: 'gaming', outcomeSummary: 'gaming success' }))).toEqual(scoreRelevance(brief(), candidate({ name: 'finance', outcomeSummary: 'finance failure' })))
    expect(scoreRelevance(brief(), candidate()).components.sourceUrl).toBe(0)
    expect(scoreRelevance(brief(), candidate({ outcomeSource: { url: 'https://example.com' } })).components.sourceUrl).toBe(1)
  })
