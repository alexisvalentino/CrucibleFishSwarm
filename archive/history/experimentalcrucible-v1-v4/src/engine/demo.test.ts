import { describe, expect, it } from 'vitest'
import { breakEvenRule, plan } from './advice'
import { defaultSensitivity } from './drivers'
import { BASE_SEED, buyerMonthly, pricingOf, revenuePerBuyer } from './market'
import { referenceResult } from './reference'
import { runEnsemble } from './simulate'
import { SAMPLE_BRIEF } from '@/hooks/use-workbench'

// The demo is what "Try the example" loads, so its docs quote its numbers. If a rule change moves them, update docs/test-results.md.
const m = SAMPLE_BRIEF.market!
const r = runEnsemble({ mode: 'rule', depth: 10, seeds: 5, profiles: 100, days: 30, baseSeed: BASE_SEED, sensitivity: defaultSensitivity(), market: m })
const p = plan(SAMPLE_BRIEF, r)

describe('the FixFinder demo', () => {
  it('fills every input, so nothing is left to the middle answer', () => {
    expect(referenceResult(m).unanswered).toEqual([])
    expect(m).toMatchObject({ buyer: 'consumer', frequency: 'weekly', currency: 'SGD', currentSpend: 180, pain: 'medium', switching: 'some', channel: 'community' })
    expect(m.trustKinds).toEqual(['home', 'money'])
    expect(m.supply).toEqual({ needed: 40, atStart: 12, readiness: 'some' })
    expect(m.reference).toEqual({ competition: 'strong', unitEconomics: 'thin', regulation: 'some', subsidy: false })
    expect(SAMPLE_BRIEF.economics).toEqual({ costPerPerson: 12, monthsKept: 6 })
  })

  it('charges a 15% commission on a S$90 job, twice a month, paid by the provider', () => {
    expect(pricingOf(m)).toMatchObject({ model: 'commission', takeRate: 15, orderValue: 90, perMonth: 2, feePaidBy: 'provider' })
    expect(buyerMonthly(pricingOf(m), m.frequency)).toBe(180) // the buyer sees the job price only
    expect(revenuePerBuyer(pricingOf(m), m.frequency)).toBeCloseTo(27, 6) // 90 x 2 x 15%
  })

  it('works out break-even from the founder numbers: S$12 to reach one person, S$27 a month, 6 months', () => {
    const be = breakEvenRule(m, 12, 6, 70)!
    expect(be.lifetimeRevenue).toBeCloseTo(162, 6)
    expect(be.rate).toBeCloseTo(12 / 162, 6)
    expect(p.test).toMatchObject({ people: 70, goAt: 6, stopBelow: 3, source: 'breakeven' })
  })

  it('says the true break-even share in the size reason, not the go mark over the test size', () => {
    expect(p.sizeReason).toMatch(/at break-even \(7\.4% must pay\)/)
    expect(p.sizeReason).toMatch(/40 people would give a go mark of only 3/)
    expect(p.sizeReason).toMatch(/Reaching them costs about S\$840 at S\$12 each/)
  })

  it('offers the job and the fee, not "pay 15%"', () => {
    expect(p.headline).toMatch(/whether people will book at S\$90 a job, with 15% as your fee, paid by the provider\.$/)
    expect(p.test.steps[0]).toContain('the price (S$90 a job, with 15% as your fee, paid by the provider)')
    expect(p.test.steps[3]).toContain('Offer them the service at S$90 a job')
    expect(p.headline + p.test.steps.join(' ')).not.toMatch(/pay 15%/)
  })

  it('gives the documented result at the default run settings (5 seeds x 100 profiles)', () => {
    expect(Math.round(r.final.p50 * 100)).toBe(10)
    expect(r.verdict.action).toBe('WAIT BEFORE PIVOT')
  })

  it('shows the guess-aware range as the headline, wider than the seed band', () => {
    const a = r.assumptionRange!
    const lo = Math.round(Math.min(a.p10, r.final.p10) * 100)
    const hi = Math.round(Math.max(a.p90, r.final.p90) * 100)
    expect([lo, hi]).toEqual([5, 18]) // the strip reads 'likely 5 to 18', not the seed band's 6 to 13
    expect(hi - lo).toBeGreaterThan(Math.round((r.final.p90 - r.final.p10) * 100))
    expect(a.actions[r.verdict.action]).toBe(13) // 13 of 24 redraws keep the action
  })
})
