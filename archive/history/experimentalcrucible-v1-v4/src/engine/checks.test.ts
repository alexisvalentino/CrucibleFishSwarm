import { describe, expect, it } from 'vitest'
import { GUIDE_LIMITS } from '../../server/handlers'
import { runChecks } from './checks'
import { defaultSensitivity } from './drivers'
import { actionChanges } from './levers'
import { BASE_SEED, simMarket, withPricing, type MarketInputs } from './market'
import { VERDICT_WORD, referenceResult } from './reference'
import { runContext } from './run-context'
import { runEnsemble } from './simulate'
import type { Brief, RunConfig } from './types'

const programs: MarketInputs = withPricing(
  { buyer: 'smb', pricePerMonth: 0, frequency: 'weekly', trustRisk: true, currency: 'SGD', currentSpend: 100, pain: 'medium', switching: 'some', channel: 'sales', trustKinds: ['data'] },
  { model: 'per_seat', amount: 50, seats: 25 },
)
const brief: Brief = {
  ideaName: 'CrucibleFish for Programs',
  targetUsers: 'Program managers at startup accelerators in Singapore',
  coreOffer: 'A cohort dashboard of each startup’s published prediction, pass mark and real result',
  currentWorkaround: 'Weekly check-ins and Notion trackers',
  region: 'Singapore and Southeast Asia',
  market: programs,
}
const cfg = (market: MarketInputs): RunConfig => ({ mode: 'rule', depth: 10, seeds: 5, profiles: 100, days: 30, baseSeed: BASE_SEED, sensitivity: defaultSensitivity(), market: simMarket(market) })
const run = (market: MarketInputs) => {
  const r = runEnsemble(cfg(market))
  return { ...r, changes: actionChanges(cfg(market), r) }
}

describe('run checks', () => {
  const r = run(programs)
  const c = runChecks(brief, r)

  it('separates paying from using', () => {
    expect(c.day30.activePct).toBe(14)
    expect(c.day30.payingPct).toBeLessThan(2)
    // The state shares are means over seeds; active is the median seed, so they differ a little.
    expect(Math.abs(c.day30.usingPct + c.day30.payingPct - 14)).toBeLessThan(1.5)
  })

  it('finds the guessed answers the result hangs on, on the same seeds', () => {
    const enterprise = c.inputSwings!.find((s) => s.to === 'Enterprise')!
    expect(enterprise).toMatchObject({ input: 'buyer', from: 'Small biz', day30ActivePct: 6, recommendation: 'Narrow, then test', changesRecommendation: true })
    const monthly = c.inputSwings!.find((s) => s.to === 'Monthly')!
    expect(monthly).toMatchObject({ recommendation: 'Narrow, then test', changesRecommendation: true })
    // Swings that change the recommendation come first.
    const flips = c.inputSwings!.map((s) => s.changesRecommendation)
    expect(flips).toEqual([...flips].sort((a, b) => Number(b) - Number(a)))
  })

  it('says how stable the call is and how the price compares', () => {
    expect(c.stability).toMatchObject({ redraws: 24, sameRecommendation: 13 })
    expect(c.stability!.otherRecommendations).toMatchObject({ 'Narrow, then test': 10 })
    expect(c.price!.perBuyerPerMonth).toMatch(/1,?250/)
    expect(c.price!.timesThat).toBe(12.5)
  })

  it('flags a business test and a backtest that does not cover it', () => {
    expect(c.suggestedTest.fitNote).toMatch(/Business buyer/)
    expect(c.backtest).toMatchObject({ coversThisKind: false, businessBuyers: 0, auc: 0.42 })
    const app = runChecks({ ...brief, market: { buyer: 'consumer', pricePerMonth: 0, frequency: 'daily', trustRisk: false } }, run({ buyer: 'consumer', pricePerMonth: 0, frequency: 'daily', trustRisk: false }))
    expect(app.backtest.coversThisKind).toBe(true)
    expect(app.suggestedTest.fitNote).toBeUndefined()
    expect(app.price).toBeUndefined()
  })

  it('is in the run context and keeps it under the server limit', () => {
    const ctx = runContext(brief, r)
    expect(ctx.checks.inputSwings?.length).toBeGreaterThan(0)
    expect(JSON.stringify(ctx).length).toBeLessThan(12_000)
    // A near-worst case the browser can send: every brief field at its form limit, 6 long market
    // facts and AI notes for each group. Too large a context makes "Get a second opinion" fail.
    const long = { ...brief, ideaName: 'n'.repeat(120), targetUsers: 'u'.repeat(400), coreOffer: 'o'.repeat(800), currentWorkaround: 'w'.repeat(400), region: 'g'.repeat(120) }
    const fact = { claim: 'x'.repeat(200), quote: 'y'.repeat(240), sourceUrl: 'https://example.com/a/long/path', sourceTitle: 'A source title', kind: 'price' }
    const notes = Object.fromEntries((r.cohorts ?? []).map((c) => [c.segment, 'z'.repeat(300)]))
    const big = runContext(long, r, { query: 'q', facts: Array(6).fill(fact), suggestions: [], fetchedAt: '2026-12-10' } as never, notes)
    expect(JSON.stringify(big).length).toBeLessThan(GUIDE_LIMITS.contextChars * 0.85)
  })

  it('gives the AI the idea check the screen shows, and the range the screen leads with', () => {
    const check = referenceResult(programs)
    const ctx = runContext(brief, r, undefined, undefined, check)
    expect(ctx.ideaCheck).toMatchObject({ verdict: VERDICT_WORD[check.verdict], launchesWithThisVerdict: check.cases, ofThemScaled: check.good })
    expect(ctx.ideaCheck?.holdingItBack).toEqual(check.down)
    // Without one, the context says nothing about an idea check, so the AI is told not to mention it.
    expect(runContext(brief, r).ideaCheck).toBeUndefined()
    // The headline range is the wide one: never narrower than the seed band, and equal to the stability range when that is wider.
    const wide = ctx.result.day30RangeIfRatesOffPct!
    expect(wide.low).toBeLessThanOrEqual(ctx.result.day30ActivePct.p10)
    expect(wide.high).toBeGreaterThanOrEqual(ctx.result.day30ActivePct.p90)
    expect(wide.low).toBe(Math.min(ctx.checks.stability!.rangePct.low, ctx.result.day30ActivePct.p10))
    // Its numbers are in the text the server checks quotes against.
    expect(JSON.stringify(ctx)).toContain(String(wide.high))
  })

  it('tells the AI when the simulation and the idea check disagree', () => {
    const weak = referenceResult({ ...programs, pain: 'low', reference: { unitEconomics: 'thin', subsidy: true, competition: 'strong' } })
    expect(weak.verdict).toBe('weak')
    const build = { ...r, verdict: { ...r.verdict, action: 'PROTOTYPE' as const } }
    expect(runContext(brief, build, undefined, undefined, weak).ideaCheck?.disagreesWithSimulation).toMatch(/untested/)
    expect(runContext(brief, { ...r, verdict: { ...r.verdict, action: 'HOLD' as const } }, undefined, undefined, weak).ideaCheck?.disagreesWithSimulation).toBeUndefined()
  })

  it('works on runs saved before swings existed', () => {
    const old = runChecks(brief, { ...r, changes: undefined })
    expect(old.inputSwings).toBeUndefined()
    expect(old.day30.sameSeedsActivePct).toBe(14)
  })
})
