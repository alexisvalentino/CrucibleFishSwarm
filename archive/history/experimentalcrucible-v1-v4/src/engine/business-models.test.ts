import { describe, expect, it } from 'vitest'
import { defaultSensitivity } from './drivers'
import {
  BASE_SEED, DEFAULT_MARKET, buyerMonthly, isFree, marketOffsets, monthlyUsd, priceText, referencePrice, revenuePerBuyer, stepSupply,
  feeOf, priceMissing, priceOffsets, simMarket, supplyCoverage, spendMismatch, supplyOffsets, trialDaysOf, trustOffsets, withPricing, type MarketInputs,
} from './market'
import { candidatePrices, priceSweep } from './pricing'
import { assumptionsFor } from './assumptions'
import { acceptFact, rejectFact } from './evidence'
import { runEnsemble } from './simulate'
import type { MarketEvidence, RunConfig } from './types'

const cfg = (market: MarketInputs): RunConfig => ({
  mode: 'rule',
  depth: 10,
  seeds: 5,
  profiles: 100,
  days: 30,
  baseSeed: BASE_SEED,
  sensitivity: defaultSensitivity(),
  market,
})
const run = (m: MarketInputs) => runEnsemble(cfg(m))
const p50 = (m: MarketInputs) => run(m).final.p50

describe('regulated products', () => {
  it('are display only: the same run with or without them', () => {
    const m = { ...DEFAULT_MARKET, pricePerMonth: 15 }
    expect(run({ ...m, regulated: ['tobacco', 'alcohol'] }).final).toEqual(run(m).final)
    expect(simMarket({ ...m, regulated: ['tobacco'] })).toEqual(m)
  })
})

describe('pricing models', () => {
  it('a monthly USD subscription gives exactly the same run as a saved run from before pricing models', () => {
    const old = { ...DEFAULT_MARKET, pricePerMonth: 15 }
    const now = withPricing(old, { model: 'subscription', amount: 15, period: 'month' })
    expect(now.pricePerMonth).toBe(15)
    expect(marketOffsets(now)).toEqual(marketOffsets(old))
    expect(run(now).series).toEqual(run(old).series)
  })

  it('turns each model into one monthly figure', () => {
    expect(buyerMonthly({ model: 'subscription', amount: 120, period: 'year' })).toBe(10)
    expect(buyerMonthly({ model: 'one_time', amount: 120 })).toBe(10)
    expect(buyerMonthly({ model: 'per_use', amount: 2, perMonth: 5 })).toBe(10)
    expect(buyerMonthly({ model: 'per_seat', amount: 4, seats: 5 })).toBe(20)
    // The buyer feels a commission only when they pay it on top of the order.
    expect(buyerMonthly({ model: 'commission', amount: 0, takeRate: 10, orderValue: 100, perMonth: 1, feePaidBy: 'provider' })).toBe(100)
    expect(buyerMonthly({ model: 'commission', amount: 0, takeRate: 10, orderValue: 100, perMonth: 1, feePaidBy: 'buyer' })).toBeCloseTo(110)
    expect(buyerMonthly({ model: 'free', amount: 0 })).toBe(0)
  })

  it('computes your revenue per paying buyer the right way for each model', () => {
    expect(revenuePerBuyer({ model: 'commission', amount: 0, takeRate: 15, orderValue: 80, perMonth: 2 })).toBeCloseTo(24)
    expect(revenuePerBuyer({ model: 'one_time', amount: 300 })).toBe(300)
    expect(revenuePerBuyer({ model: 'free', amount: 0, revenuePerUser: 0.5 })).toBe(0.5)
    expect(revenuePerBuyer({ model: 'subscription', amount: 120, period: 'year' })).toBe(10)
  })

  it('converts local currency with the fixed rate before judging the price', () => {
    const usd = withPricing(DEFAULT_MARKET, { model: 'subscription', amount: 20, period: 'month' })
    const sgd = withPricing({ ...DEFAULT_MARKET, currency: 'SGD' }, { model: 'subscription', amount: 20, period: 'month' })
    expect(monthlyUsd(sgd)).toBeCloseTo(15)
    expect(marketOffsets(sgd).pay!).toBeGreaterThan(marketOffsets(usd).pay!)
    // What they pay today is typed in the same currency.
    expect(referencePrice({ ...sgd, currentSpend: 40 })).toBeCloseTo(30)
    expect(priceText(sgd)).toBe('S$20/month')
  })

  it('judges a commission against the order spend, so a provider-paid fee does not look like a huge price', () => {
    const m = withPricing({ ...DEFAULT_MARKET, frequency: 'monthly' }, { model: 'commission', amount: 0, takeRate: 15, orderValue: 120, perMonth: 1, feePaidBy: 'provider' })
    expect(referencePrice(m)).toBe(120)
    expect(marketOffsets(m).pay ?? 0).toBeCloseTo(marketOffsets({ ...DEFAULT_MARKET, frequency: 'monthly' }).pay ?? 0)
    // The same order with a buyer-paid 30% fee scores lower.
    const buyerPays = withPricing(m, { ...m.pricing!, takeRate: 30, feePaidBy: 'buyer' })
    expect(marketOffsets(buyerPays).pay!).toBeLessThan(marketOffsets(m).pay ?? 0)
    // No order value yet is not "free": the price rule just stays neutral.
    const empty = withPricing(DEFAULT_MARKET, { model: 'commission', amount: 0, takeRate: 15 })
    expect(isFree(empty)).toBe(false)
    expect(marketOffsets(empty).pay).toBeUndefined()
  })

  it('a paid model with no price yet is not run as free: the price rule stays neutral', () => {
    for (const model of ['subscription', 'per_use', 'one_time', 'per_seat', 'freemium'] as const) {
      const blank = withPricing(DEFAULT_MARKET, { model, amount: 0 })
      expect(isFree(blank)).toBe(false)
      expect(priceMissing(blank)).toBe(true)
      expect(priceOffsets(blank)).toEqual({})
    }
    expect(isFree(withPricing(DEFAULT_MARKET, { model: 'free', amount: 0 }))).toBe(true)
    // Runs saved before pricing models: no price still means free.
    expect(isFree({ ...DEFAULT_MARKET, pricePerMonth: 0 })).toBe(true)
  })

  it('keeps a typed 0% fee and uses the usual 15% only when the field is empty', () => {
    const order = { model: 'commission', amount: 0, orderValue: 100, perMonth: 1, feePaidBy: 'provider' } as const
    expect(feeOf({ ...order, takeRate: 0 })).toBe(0)
    expect(feeOf({ ...order })).toBe(15)
    expect(revenuePerBuyer({ ...order, takeRate: 0 })).toBe(0)
  })

  it('defaults uses a month from how often the problem comes up', () => {
    const perUse = (frequency: MarketInputs['frequency'], perMonth?: number) => monthlyUsd(withPricing({ ...DEFAULT_MARKET, frequency }, { model: 'per_use', amount: 2, perMonth }))
    expect(perUse('daily')).toBe(40)
    expect(perUse('weekly')).toBe(8)
    expect(perUse('monthly')).toBe(2)
    // A typed number always wins.
    expect(perUse('daily', 3)).toBe(6)
  })

  it('freemium lets some people pay, unlike free', () => {
    const free = withPricing(DEFAULT_MARKET, { model: 'free', amount: 0 })
    const tier = withPricing(DEFAULT_MARKET, { model: 'freemium', amount: 10, freeKind: 'tier' })
    const trial = withPricing(DEFAULT_MARKET, { model: 'freemium', amount: 10, freeKind: 'trial' })
    const paying = (m: MarketInputs) => run(m).series.at(-1)!.shares.paying
    expect(paying(free)).toBeLessThan(0.01)
    expect(paying(tier)).toBeGreaterThan(paying(free))
    expect(paying(trial)).toBeGreaterThan(paying(tier))
  })
})

describe('price check per model', () => {
  it('sweeps take rates for commission and earns the fee, not the order', () => {
    const m = withPricing(DEFAULT_MARKET, { model: 'commission', amount: 0, takeRate: 12, orderValue: 100, perMonth: 1, feePaidBy: 'buyer' })
    const values = candidatePrices(m)
    expect(values).toContain(12)
    expect(values.every((v) => v > 0 && v <= 100)).toBe(true)
    const rows = priceSweep(cfg(m), [10, 20])
    expect(rows[0].revenuePer1000).toBeCloseTo(rows[0].payingShare * 10 * 1000)
    expect(rows[1].revenuePer1000).toBeCloseTo(rows[1].payingShare * 20 * 1000)
  })

  it('sweeps yearly prices in yearly units and counts a one-time price once', () => {
    const yearly = withPricing(DEFAULT_MARKET, { model: 'subscription', amount: 120, period: 'year' })
    const v = candidatePrices(yearly)
    // Around the $10/month reference, so roughly $30 to $480 a year.
    expect(v[0]).toBeGreaterThanOrEqual(25)
    expect(v.at(-1)!).toBeLessThanOrEqual(500)
    expect(v).toContain(120)
    const once = withPricing(DEFAULT_MARKET, { model: 'one_time', amount: 60 })
    const [row] = priceSweep(cfg(once), [60])
    expect(row.revenuePer1000).toBeCloseTo(row.payingShare * 60 * 1000)
  })

  it('earns from active users when free with ads, and offers no sweep', () => {
    const m = withPricing(DEFAULT_MARKET, { model: 'free', amount: 0, revenuePerUser: 0.5 })
    expect(candidatePrices(m)).toEqual([])
  })
})

describe('extra inputs', () => {
  it('left empty, they change nothing', () => {
    const base = { ...DEFAULT_MARKET }
    const mid: MarketInputs = { ...base, pain: 'medium', switching: 'some', channel: 'unsure' }
    expect(marketOffsets(mid)).toEqual(marketOffsets(base))
  })

  it('move the result in the expected direction', () => {
    const base = DEFAULT_MARKET
    expect(p50({ ...base, pain: 'high' })).toBeGreaterThan(p50(base))
    expect(p50({ ...base, pain: 'low' })).toBeLessThan(p50(base))
    expect(p50({ ...base, switching: 'hard' })).toBeLessThan(p50(base))
    expect(run({ ...base, channel: 'paid' }).series.at(-1)!.shares.unaware).toBeLessThan(run(base).series.at(-1)!.shares.unaware)
  })

  it('trust kinds add up within a cap, and an empty list means no trust risk', () => {
    expect(trustOffsets({ ...DEFAULT_MARKET, trustKinds: [] })).toEqual({})
    const one = trustOffsets({ ...DEFAULT_MARKET, trustKinds: ['data'] }).try!
    const many = trustOffsets({ ...DEFAULT_MARKET, trustKinds: ['money', 'home', 'children', 'health', 'data'] })
    expect(many.try!).toBeLessThan(one)
    expect(many.try!).toBeGreaterThanOrEqual(-1)
    expect(many.dropTrial!).toBeLessThanOrEqual(0.6)
    // The old single tickbox still works for saved runs.
    expect(trustOffsets({ ...DEFAULT_MARKET, trustRisk: true })).toEqual({ try: -0.5, dropTrial: 0.3 })
  })
})

describe('two-sided marketplace', () => {
  it('thin supply holds demand back, and full coverage changes nothing', () => {
    expect(supplyOffsets(1)).toEqual({ try: 0, adopt: -0, dropTrial: 0 })
    expect(supplyOffsets(0.2).try!).toBeLessThan(0)
    expect(supplyCoverage({ needed: 10, atStart: 0, readiness: 'some' }, 0)).toBe(0.05)
    const covered = run({ ...DEFAULT_MARKET, supply: { needed: 10, atStart: 10, readiness: 'keen' } })
    const thin = run({ ...DEFAULT_MARKET, supply: { needed: 50, atStart: 2, readiness: 'hard' } })
    expect(thin.final.p50).toBeLessThan(covered.final.p50)
    expect(thin.series.at(-1)!.providers!).toBeGreaterThan(2)
    expect(run(DEFAULT_MARKET).series[0].providers).toBeUndefined()
  })

  it('providers join faster when easy to sign up, and a high provider fee slows them', () => {
    const s = { needed: 20, atStart: 0, readiness: 'keen' as const }
    expect(stepSupply(s, 0, 0.1)).toBeGreaterThan(stepSupply({ ...s, readiness: 'hard' }, 0, 0.1))
    expect(stepSupply(s, 0, 0.1, 35)).toBeLessThan(stepSupply(s, 0, 0.1, 15))
  })
})

describe('assumptions and evidence with the new inputs', () => {
  it('lists every new rule and the founder answers', () => {
    const m: MarketInputs = withPricing(
      { ...DEFAULT_MARKET, currency: 'SGD', pain: 'high', switching: 'hard', channel: 'warm', trustKinds: ['home'], supply: { needed: 20, atStart: 5, readiness: 'some' } },
      { model: 'commission', amount: 0, takeRate: 15, orderValue: 80, perMonth: 1 },
    )
    const names = assumptionsFor(cfg(m)).map((a) => a.name)
    for (const n of ['Price', 'Currency', 'Trust risk', 'How painful the problem is', 'Switching effort', 'How you reach people', 'Providers (supply side)', 'Pricing models', 'Trust risk by kind', 'Pain, switching, reach', 'Supply side']) {
      expect(names).toContain(n)
    }
  })

  it('a USD spend fact is converted to the founder currency, and undo restores the old value', () => {
    const ev: MarketEvidence = {
      searchedAt: '',
      queries: [],
      readPages: false,
      dropped: 0,
      facts: [{ id: 'F1', kind: 'price', claim: '', quote: '', url: '', title: '', status: 'pending', suggestion: { target: 'currentSpend', value: 45, note: '' } }],
    }
    const inp = { market: { ...DEFAULT_MARKET, currency: 'SGD' as const, currentSpend: 20 }, sensitivity: defaultSensitivity() }
    const a = acceptFact(ev, 'F1', inp)
    expect(a.inputs.market.currentSpend).toBe(60)
    expect(rejectFact(a.evidence, 'F1', a.inputs).inputs.market.currentSpend).toBe(20)
  })

  it('a trust fact turns on a kind when kinds are in use', () => {
    const ev: MarketEvidence = {
      searchedAt: '',
      queries: [],
      readPages: false,
      dropped: 0,
      facts: [{ id: 'F1', kind: 'complaint', claim: '', quote: '', url: '', title: '', status: 'pending', suggestion: { target: 'trustRisk', value: true, note: '' } }],
    }
    const inp = { market: { ...DEFAULT_MARKET, trustKinds: [] }, sensitivity: defaultSensitivity() }
    const a = acceptFact(ev, 'F1', inp)
    expect(a.inputs.market.trustKinds).toEqual(['data'])
    expect(rejectFact(a.evidence, 'F1', a.inputs).inputs.market.trustKinds).toEqual([])
  })
})

describe('free trial on a subscription', () => {
  const sub = (trialDays?: number) => withPricing({ ...DEFAULT_MARKET, frequency: 'weekly' }, { model: 'subscription', amount: 10, trialDays })
  const day30 = (m: MarketInputs) => run(m).series.at(-1)!.shares
  it('leaves a run with no trial exactly as it was', () => {
    expect(run(sub(undefined)).final).toEqual(run(sub(0)).final)
    expect(run(sub(undefined)).series.at(-1)!.shares).toEqual(run(sub(0)).series.at(-1)!.shares)
  })
  it('holds payers back while the trial lasts, and a trial past the window shows none', () => {
    expect(day30(sub(14)).paying).toBeLessThan(day30(sub(undefined)).paying)
    expect(day30(sub(30)).paying).toBe(0)
    expect(day30(sub(90)).paying).toBe(0)
    // Free use is still use: the trial does not make people stop.
    expect(day30(sub(90)).using).toBeGreaterThan(0)
  })
  it('only applies to subscription and per seat, is capped, and shows in the price text', () => {
    expect(trialDaysOf({ model: 'subscription', amount: 10, trialDays: 500 })).toBe(365)
    expect(trialDaysOf({ model: 'per_seat', amount: 10, trialDays: 14 })).toBe(14)
    expect(trialDaysOf({ model: 'one_time', amount: 10, trialDays: 14 })).toBe(0)
    expect(trialDaysOf({ model: 'subscription', amount: 10, trialDays: -3 })).toBe(0)
    expect(priceText(sub(90))).toContain('90-day free trial')
    expect(priceText(sub(undefined))).not.toContain('trial')
  })
})

describe('"they pay today" against a commission', () => {
  const tm = (currentSpend?: number) => ({ ...withPricing({ ...DEFAULT_MARKET, frequency: 'monthly' }, { model: 'commission', amount: 0, takeRate: 15, orderValue: 20, perMonth: 2, feePaidBy: 'buyer' }), currentSpend })
  it('flags a figure far from order value x orders a month, as in the saved TrustMop run ($11 against $40)', () => {
    expect(spendMismatch(tm(11))).toMatchObject({ entered: 11, orders: 40 })
    expect(spendMismatch(tm(150))).toBeDefined()
  })
  it('stays quiet when the figure fits, is empty, or the model is not commission', () => {
    expect(spendMismatch(tm(undefined))).toBeUndefined()
    expect(spendMismatch(tm(40))).toBeUndefined()
    expect(spendMismatch(tm(25))).toBeUndefined()
    expect(spendMismatch({ ...withPricing(DEFAULT_MARKET, { model: 'subscription', amount: 10 }), currentSpend: 500 })).toBeUndefined()
    expect(spendMismatch({ ...withPricing(DEFAULT_MARKET, { model: 'commission', amount: 0 }), currentSpend: 500 })).toBeUndefined()
  })
})