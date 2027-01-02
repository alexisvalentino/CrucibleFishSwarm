import { describe, expect, it } from 'vitest'
import { DEFAULT_MARKET, type MarketInputs } from './market'
import { CHECK_FEATURES, CHECK_IGNORES, labelHinges, referenceFeatures, referenceModelInfo, referenceResult, verdictRecords, withAiAnswers } from './reference'

describe('idea check', () => {
  const md = referenceModelInfo()
  const rank = { weak: 0, tossup: 1, promising: 2 }

  it('ships a model that passed the held-out gate and beats the base rate', () => {
    expect(md.version).toBe(2)
    expect(md.heldOutAuc90[0]).toBeGreaterThan(0.5)
    expect(md.heldOutBrier).toBeLessThan(md.baseRateBrier)
    expect(md.bands.reduce((a, b) => a + b.cases, 0)).toBe(md.cases)
    expect(md.features).toEqual(CHECK_FEATURES.map((f) => f.name))
    expect(md.w).toHaveLength(md.features.length)
  })

  it('verdict bands are ordered by their real record', () => {
    const share = md.bands.map((b) => b.good / b.cases)
    expect(share[0]).toBeLessThan(share[1])
    expect(share[1]).toBeLessThan(share[2])
  })

  it('builds the features the model was fitted with', () => {
    const x = referenceFeatures({ ...DEFAULT_MARKET, pain: 'high', reference: { competition: 'strong', subsidy: true, unitEconomics: 'thin' } })
    expect(Object.keys(x).sort()).toEqual([...md.features].sort())
    expect(x.pain).toBe(1)
    expect(x.unitEconomics).toBe(-1)
    expect(x['competition=strong']).toBe(1)
    expect(x.subsidy).toBe(1)
  })

  it('calls a costly problem with sound margins promising and a thin, subsidised one weak', () => {
    const good = referenceResult({ ...DEFAULT_MARKET, pain: 'high', reference: { unitEconomics: 'good', competition: 'weak' } })
    const bad = referenceResult({ ...DEFAULT_MARKET, pain: 'low', reference: { unitEconomics: 'thin', subsidy: true, competition: 'strong' } })
    expect(good.verdict).toBe('promising')
    expect(bad.verdict).toBe('weak')
    expect(rank[good.verdict]).toBeGreaterThan(rank[bad.verdict])
    expect(good.up.length).toBeGreaterThan(0)
    expect(bad.down.join(' ')).toMatch(/thin margins|subsidies|mild/)
  })

  it('lists the questions left at the default', () => {
    expect(referenceResult(DEFAULT_MARKET).unanswered).toContain('competition')
    expect(referenceResult({ ...DEFAULT_MARKET, pain: 'medium', reference: { competition: 'weak', unitEconomics: 'thin' } }).unanswered).toEqual([])
  })

  it('AI answers fill only what the founder left empty', () => {
    const m = { ...DEFAULT_MARKET, pain: 'high' as const, reference: { unitEconomics: 'good' as const } }
    const merged = withAiAnswers(m, { pain: 'low', competition: 'strong', unitEconomics: 'thin', regulation: 'some', subsidy: false })
    expect(merged.pain).toBe('high')
    expect(merged.reference?.unitEconomics).toBe('good')
    expect(merged.reference?.competition).toBe('strong')
    expect(merged.reference?.regulation).toBe('some')
    expect(merged.reference?.subsidy).toBeUndefined()
  })

  it('what the card says it ignores really does not move the score, and what it reads does', () => {
    const base: MarketInputs = { ...DEFAULT_MARKET, pain: 'medium', switching: 'some', reference: { competition: 'weak', unitEconomics: 'good', regulation: 'none' } }
    const p = (m: MarketInputs) => referenceResult(m).p
    const same = (m: object) => expect(p({ ...base, ...m } as never)).toBe(p(base))
    // The founder-facing list: regulation, trust, switching, price, supply, what they pay today.
    same({ reference: { ...base.reference, regulation: 'heavy' } })
    same({ trustKinds: ['home', 'money'], trustRisk: true })
    same({ switching: 'hard' })
    same({ currentSpend: 500 })
    same({ supply: { needed: 10, atStart: 5, readiness: 'keen' } })
    same({ pricing: { model: 'commission', amount: 0, takeRate: 40, feePaidBy: 'buyer', orderValue: 20, perMonth: 2 } })
    // And what it does read moves it.
    expect(p({ ...base, pain: 'high' })).toBeGreaterThan(p(base))
    expect(p({ ...base, reference: { ...base.reference, unitEconomics: 'thin' } })).toBeLessThan(p(base))
    expect(p({ ...base, reference: { ...base.reference, competition: 'strong' } })).toBeLessThan(p(base))
    expect(p({ ...base, buyer: 'developer' })).toBeLessThan(p(base))
    expect(p({ ...base, channel: 'paid' })).toBeGreaterThan(p(base))
    expect(CHECK_IGNORES.join(' ')).toMatch(/rules you must follow.*trust.*switch.*charge.*supply.*pay today/)
  })

  it('says how often you use it the way the model was fitted: rarer use is not praised as frequent', () => {
    const monthly = referenceResult({ ...DEFAULT_MARKET, pain: 'medium', frequency: 'monthly' })
    const daily = referenceResult({ ...DEFAULT_MARKET, pain: 'medium', frequency: 'daily' })
    // The fitted weight is negative, so the less frequent idea scores higher and is the one that is "helped".
    expect(monthly.p).toBeGreaterThan(daily.p)
    expect(monthly.up.join(' ')).not.toMatch(/^frequent use|\bfrequent use\b(?! \()/)
    expect([...monthly.up, ...daily.down].join(' ')).toMatch(/less frequent use|frequent use \(those scaled slightly less often\)/)
    expect(monthly.up.join(' ') + monthly.down.join(' ')).not.toContain('infrequent use')
  })

  it('names the single answers that would change the label, nearest first', () => {
    // Quibi as saved: mild pain, thin margins, strong competition -> Likely to struggle.
    const quibi: MarketInputs = { ...DEFAULT_MARKET, pain: 'low', reference: { unitEconomics: 'thin', competition: 'strong' } }
    expect(referenceResult(quibi).verdict).toBe('weak')
    const h = labelHinges(quibi)
    expect(h.length).toBeGreaterThan(0)
    expect(h.every((x) => x.verdict !== 'weak')).toBe(true)
    // Each hint is real: setting that one answer gives the verdict it names.
    const set = (input: string, to: string) => {
      if (input.startsWith('how painful')) return { ...quibi, pain: ({ Mild: 'low', Real: 'medium', Urgent: 'high' } as const)[to as 'Mild' | 'Real' | 'Urgent'] }
      if (input.startsWith('whether the fee')) return { ...quibi, reference: { ...quibi.reference, unitEconomics: ({ 'Covers the cost': 'good', Thin: 'thin', 'Not sure': 'unknown' } as const)[to as 'Thin'] } }
      return { ...quibi, reference: { ...quibi.reference, competition: ({ None: 'none', 'Weak or local': 'weak', Strong: 'strong' } as const)[to as 'None'] } }
    }
    for (const x of h) expect(referenceResult(set(x.input, x.to)).verdict).toBe(x.verdict)
    const gaps = h.map((x) => Math.abs(x.p - referenceResult(quibi).p))
    expect(gaps).toEqual([...gaps].sort((a, b) => a - b))
    // A label no single answer can move says so by returning nothing.
    const solid: MarketInputs = { ...DEFAULT_MARKET, pain: 'high', reference: { unitEconomics: 'good', competition: 'none' } }
    expect(labelHinges(solid).every((x) => x.verdict !== 'promising')).toBe(true)
  })

  it('reports each verdict\'s real record and whether neighbouring verdicts really differ', () => {
    const rec = verdictRecords()
    expect(rec.rows.map((r) => r.verdict)).toEqual(['promising', 'tossup', 'weak'])
    expect(rec.rows.reduce((a, r) => a + r.cases, 0)).toBe(md.cases)
    expect(rec.rows.map((r) => r.good)).toEqual([39, 27, 16])
    // 64% against 59% on 61 and 46 launches is within chance; 59% against 31% is not.
    expect(rec.promisingVsTossup).toBe(false)
    expect(rec.tossupVsWeak).toBe(true)
    // The test itself: a clear gap on enough cases counts, a tiny one does not.
    expect(verdictRecords({ bands: [{ cases: 100, good: 20 }, { cases: 100, good: 50 }, { cases: 100, good: 80 }] }).promisingVsTossup).toBe(true)
    expect(verdictRecords({ bands: [{ cases: 100, good: 49 }, { cases: 100, good: 50 }, { cases: 100, good: 51 }] }).promisingVsTossup).toBe(false)
  })
})
