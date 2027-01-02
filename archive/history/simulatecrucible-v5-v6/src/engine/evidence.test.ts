import { describe, expect, it } from 'vitest'
import { acceptBest, acceptFact, alreadySet, changeLine, competitor, describeSuggestion, middlePrice, rejectFact, resetFact, type EvidenceInputs } from './evidence'
import { defaultSensitivity } from './drivers'
import type { EvidenceFact, MarketEvidence } from './types'

const f = (id: string, suggestion: EvidenceFact['suggestion']): EvidenceFact => ({
  id,
  kind: 'price',
  claim: 'c',
  quote: 'q',
  url: 'https://e.com',
  title: 't',
  suggestion,
  status: 'pending',
})

const ev: MarketEvidence = {
  searchedAt: '',
  queries: [],
  readPages: false,
  dropped: 0,
  facts: [
    f('F1', { target: 'currentSpend', value: 45, note: '' }),
    f('F2', { target: 'currentSpend', value: 60, note: '' }),
    f('F3', { target: 'sensitivity', driver: 'trust_blocker', value: 1.4, note: '' }),
    f('F4', { target: 'trustRisk', value: true, note: '' }),
  ],
}
const inp: EvidenceInputs = { market: { buyer: 'consumer', pricePerMonth: 15, frequency: 'monthly', trustRisk: false }, sensitivity: defaultSensitivity() }

describe('evidence decisions', () => {
  it('accepting sets the input and undo restores the founder value', () => {
    const a = acceptFact(ev, 'F1', inp)
    expect(a.inputs.market.currentSpend).toBe(45)
    expect(a.evidence.facts[0]).toMatchObject({ status: 'accepted', previous: null })
    const u = resetFact(a.evidence, 'F1', a.inputs)
    expect(u.inputs.market.currentSpend).toBeUndefined()
    expect(u.evidence.facts[0].status).toBe('pending')
  })

  it('undo keeps a manual edit made after accepting', () => {
    const a = acceptFact(ev, 'F1', inp)
    const edited = { ...a.inputs, market: { ...a.inputs.market, currentSpend: 30 } }
    expect(resetFact(a.evidence, 'F1', edited).inputs.market.currentSpend).toBe(30)
    expect(rejectFact(a.evidence, 'F1', edited).inputs.market.currentSpend).toBe(30)
  })

  it('two facts for one input replace each other, and undo still returns to the original', () => {
    const a = acceptFact(ev, 'F1', { ...inp, market: { ...inp.market, currentSpend: 20 } })
    const b = acceptFact(a.evidence, 'F2', a.inputs)
    expect(b.inputs.market.currentSpend).toBe(60)
    expect(b.evidence.facts[0].status).toBe('pending')
    expect(b.evidence.facts[1]).toMatchObject({ status: 'accepted', previous: 20 })
    expect(rejectFact(b.evidence, 'F2', b.inputs).inputs.market.currentSpend).toBe(20)
  })

  it('changes a driver strength and leaves the rest alone', () => {
    const a = acceptFact(ev, 'F3', inp)
    expect(a.inputs.sensitivity.trust_blocker).toBe(1.4)
    expect(a.inputs.sensitivity.core_value).toBe(1)
    expect(resetFact(a.evidence, 'F3', a.inputs).inputs.sensitivity.trust_blocker).toBe(1)
  })

  it('rejecting a pending fact changes no inputs', () => {
    const r = rejectFact(ev, 'F4', inp)
    expect(r.inputs).toBe(inp)
    expect(r.evidence.facts[3].status).toBe('rejected')
  })

  it('describes changes in plain words and spots no-ops', () => {
    expect(describeSuggestion(ev.facts[0].suggestion!)).toBe('Set "what they pay today" to $45/month')
    expect(describeSuggestion(ev.facts[2].suggestion!)).toBe('Raise Trust Blocker to 1.4×')
    expect(alreadySet(ev.facts[3].suggestion!, { ...inp, market: { ...inp.market, trustRisk: true } })).toBe(true)
  })
})

const mk = (facts: EvidenceFact[]): MarketEvidence => ({ searchedAt: '', queries: [], readPages: false, dropped: 0, facts })
const spend = (id: string, v: number) => f(id, { target: 'currentSpend', value: v, note: '' })
const driver = (id: string, v: number) => f(id, { target: 'sensitivity', driver: 'competitor_pressure', value: v, note: '' })

describe('middle price', () => {
  it('picks the middle of three, the lower of two, and nothing for one', () => {
    expect(middlePrice(mk([spend('A', 60), spend('B', 30), spend('C', 45)]))?.id).toBe('C')
    expect(middlePrice(mk([spend('A', 60), spend('B', 30)]))?.id).toBe('B')
    expect(middlePrice(mk([spend('A', 60)]))).toBeUndefined()
  })

  it('ignores prices the founder ignored', () => {
    const e = mk([spend('A', 60), { ...spend('B', 30), status: 'rejected' }, spend('C', 45)])
    expect(middlePrice(e)?.id).toBe('C')
    expect(middlePrice(mk([spend('A', 60), { ...spend('B', 30), status: 'rejected' }]))).toBeUndefined()
  })
})

describe('use all that apply', () => {
  it('takes the middle price and one fact per other input', () => {
    const e = mk([spend('A', 60), spend('B', 30), spend('C', 45), driver('D', 1.4), f('E', { target: 'trustRisk', value: true, note: '' })])
    const out = acceptBest(e, inp)
    expect(out.used.sort()).toEqual(['C', 'D', 'E'])
    expect(out.conflicts).toBe(0)
    expect(out.inputs.market.currentSpend).toBe(45)
    expect(out.inputs.sensitivity.competitor_pressure).toBe(1.4)
    expect(out.inputs.market.trustRisk).toBe(true)
  })

  it('leaves facts that disagree for the founder', () => {
    const e = mk([driver('A', 1.4), driver('B', 0.6), f('C', { target: 'frequency', value: 'daily', note: '' }), f('D', { target: 'frequency', value: 'weekly', note: '' })])
    const out = acceptBest(e, inp)
    expect(out.used).toEqual([])
    expect(out.conflicts).toBe(2)
    expect(out.inputs).toBe(inp)
  })

  it('uses drivers that agree in direction by their middle value', () => {
    const out = acceptBest(mk([driver('A', 1.2), driver('B', 1.5), driver('C', 1.3)]), inp)
    expect(out.used).toEqual(['C'])
    expect(out.inputs.sensitivity.competitor_pressure).toBe(1.3)
  })

  it('does not override an input the founder already has a fact in use for, or one that already holds the value', () => {
    const a = acceptFact(mk([spend('A', 60), spend('B', 30)]), 'A', inp)
    const out = acceptBest(a.evidence, a.inputs)
    expect(out.used).toEqual([])
    expect(out.inputs.market.currentSpend).toBe(60)
    const held = acceptBest(mk([f('T', { target: 'trustRisk', value: true, note: '' })]), { ...inp, market: { ...inp.market, trustRisk: true } })
    expect(held.used).toEqual([])
  })

  it('is undone one fact at a time and restores the founder value', () => {
    const e = mk([spend('A', 60), spend('B', 30), spend('C', 45)])
    const out = acceptBest(e, { ...inp, market: { ...inp.market, currentSpend: 20 } })
    expect(out.inputs.market.currentSpend).toBe(45)
    expect(resetFact(out.evidence, 'C', out.inputs).inputs.market.currentSpend).toBe(20)
  })
})

describe('competing facts and what changed', () => {
  const e = mk([spend('A', 60), spend('B', 30), driver('D', 1.4)])
  it('names the fact a pending one competes with, and whether it is in use', () => {
    expect(competitor(e, e.facts[0])?.fact.id).toBe('B')
    expect(competitor(e, e.facts[0])?.inUse).toBe(false)
    expect(competitor(e, e.facts[2])).toBeUndefined()
    const a = acceptFact(e, 'B', inp)
    expect(competitor(a.evidence, a.evidence.facts[0])).toEqual({ fact: expect.objectContaining({ id: 'B' }), inUse: true })
    expect(competitor(a.evidence, a.evidence.facts[1])).toBeUndefined()
  })

  it('ignores ignored facts when looking for a rival', () => {
    const r = rejectFact(e, 'B', inp)
    expect(competitor(r.evidence, r.evidence.facts[0])).toBeUndefined()
  })

  it('says what a used fact changed, from the value it replaced', () => {
    const a = acceptFact(e, 'A', inp)
    expect(changeLine(a.evidence.facts[0], a.inputs)).toMatch(/Price reference: \$\d+(\.\d+)? \(a typical consumer price\) → \$60(\.\d+)? \(what they pay today\)/)
    const d = acceptFact(e, 'D', inp)
    expect(changeLine(d.evidence.facts[2], d.inputs)).toBe('Competitor Pressure: 1.0× → 1.4×')
    expect(changeLine(e.facts[0], inp)).toBeUndefined()
  })
})