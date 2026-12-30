import { describe, expect, it } from 'vitest'
import { assumptionsFor, DRIVER_EVIDENCE, headlineEvidence, rangeText, RISK_POINTS, riskRegister, TEST_DAYS, testFirst, type Risk } from './assumptions'
import { breakEvenRule, modelPassRule, passRuleFor, plan } from './advice'
import { experimentIdFor } from './experiment'

import { defaultSensitivity } from './drivers'
import { actionChanges, thresholdNotes } from './levers'
import { DEFAULT_MARKET, withPricing } from './market'
import { ASSUMPTION_DRAWS, runEnsemble, seedRange, signalOf, VERDICT_RULES } from './simulate'
import { customerStories, findings } from './stories'
import { TRANSITIONS, type RunConfig, type SavedRun, type Transition } from './types'


const cfg = (over: Partial<RunConfig> = {}): RunConfig => ({
  mode: 'rule',
  depth: 10,
  seeds: 5,
  profiles: 100,
  days: 30,
  baseSeed: 42,
  sensitivity: defaultSensitivity(),
  market: DEFAULT_MARKET,
  ...over,
})
const brief = { ideaName: 'Idea', targetUsers: 'u', coreOffer: 'o', currentWorkaround: 'w' }
const r = runEnsemble(cfg())

const saved = (id: string, name = 'Idea'): SavedRun => ({ id, createdAt: '2026-12-05T00:00:00Z', brief: { ...brief, ideaName: name }, result: r })

describe('noise labels', () => {
  it('reports per-seed pairs for the AI effect and calls tiny or split moves noise', () => {
    const b = runEnsemble(cfg({ mode: 'ai', segmentAdjust: { 'Core Urban': { aware: -1 }, 'Power User': { aware: -1 }, Budget: { aware: -1 }, 'Late Majority': { aware: -1 } } })).aiWhatIf!
    expect(b.pairs!.n).toBe(5)
    expect(signalOf(b.pairs!)).toBe('consistent')
    expect(signalOf(seedRange([0.001, -0.002, 0.003]))).toBe('noise')
    expect(signalOf(seedRange([0.05, -0.02, 0.04]))).toBe('mixed')
  })

  it('gives each segment a low and high across seeds', () => {
    for (const c of r.cohorts) {
      expect(c.low).toBeLessThanOrEqual(c.activeShare)
      expect(c.high).toBeGreaterThanOrEqual(c.activeShare)
    }
  })
})

describe('assumptions table', () => {
  it('lists every base rate as an assumption and marks inputs and AI', () => {
    const rows = assumptionsFor({ ...r.config, segmentAdjust: { Budget: { pay: -0.5 } } })
    // 9 daily rates plus the margin used for the "if the rates are off" range.
    expect(rows.filter((x) => x.group === 'Daily base rates' && x.source === 'assumption')).toHaveLength(10)
    expect(rows.some((x) => x.source === 'input' && x.name === 'Price')).toBe(true)
    expect(rows.some((x) => x.source === 'ai' && x.name.includes('Budget'))).toBe(true)
  })
})

describe('pass rule', () => {
  it('uses the founder marks when set, else the model', () => {
    expect(passRuleFor(brief, r).source).toBe('model')
    const own = passRuleFor({ ...brief, passRule: { goAt: 10, stopBelow: 4 } }, r)
    expect(own).toMatchObject({ goAt: 10, stopBelow: 4, source: 'founder' })
    expect(plan({ ...brief, passRule: { goAt: 10, stopBelow: 4 } }, r).test.go).toMatch(/your own/)
    // An invalid rule falls back to the model's marks.
    expect(passRuleFor({ ...brief, passRule: { goAt: 3, stopBelow: 9 } }, r).source).toBe('model')
  })

  it('sets break-even marks from cost per person and price, before the model', () => {
    const m = withPricing(DEFAULT_MARKET, { model: 'subscription', amount: 20, period: 'month' })
    // S$20 a month for 6 months is 120 per customer; reaching one person costs 6, so 5% must pay: 2 of 40.
    expect(breakEvenRule(m, 6)).toMatchObject({ lifetimeRevenue: 120, rate: 0.05, rule: { goAt: 2, stopBelow: 1 } })
    // A dearer channel needs more payers: 30 per person is 25%, 10 of 40, stop below 5.
    expect(breakEvenRule(m, 30)!.rule).toEqual({ goAt: 10, stopBelow: 5 })
    expect(breakEvenRule(m, 30, 12)!.rule).toEqual({ goAt: 5, stopBelow: 3 })
    // One-time revenue is not multiplied by months.
    expect(breakEvenRule(withPricing(DEFAULT_MARKET, { model: 'one_time', amount: 100 }), 10)!.lifetimeRevenue).toBe(100)
    // Commission counts the take, not the order value: 15% of 2 × 50 a month, over 6 months, is 90.
    expect(breakEvenRule(withPricing(DEFAULT_MARKET, { model: 'commission', amount: 0, orderValue: 50, perMonth: 2, takeRate: 15, feePaidBy: 'provider' }), 9)!.lifetimeRevenue).toBeCloseTo(90, 9)
    // Costs more than a customer brings: no marks, the UI says so.
    expect(breakEvenRule(m, 500)!.rule).toBeUndefined()
    expect(breakEvenRule(withPricing(DEFAULT_MARKET, { model: 'free', amount: 0 }), 5)).toBeUndefined()
    // Free with ad revenue uses revenue per active user.
    expect(breakEvenRule(withPricing(DEFAULT_MARKET, { model: 'free', amount: 0, revenuePerUser: 1 }), 0.5)!.rule).toEqual({ goAt: 4, stopBelow: 2 })
    expect(breakEvenRule(m, 0)).toBeUndefined()

    const b = { ...brief, market: m, economics: { costPerPerson: 30 } }
    expect(passRuleFor(b, r)).toMatchObject({ goAt: 10, stopBelow: 5, source: 'breakeven' })
    expect(plan(b, r).test.go).toMatch(/cover what reaching them costs/)
    expect(plan(b, r).test.model).toEqual(modelPassRule(r)) // the model's guess is still shown beside it
    // The founder's own marks still win.
    expect(passRuleFor({ ...b, passRule: { goAt: 6, stopBelow: 2 } }, r).source).toBe('founder')
    // No usable break-even falls back to the model.
    expect(passRuleFor({ ...b, economics: { costPerPerson: 500 } }, r).source).toBe('model')
    expect(passRuleFor({ ...brief, passRule: { goAt: 3, stopBelow: 9 } }, r).source).toBe('model')
  })
})

describe('experiment IDs', () => {
  it('reuses an experiment ID from a saved run with the same name, else makes a new one', () => {
    const runs = [{ ...saved('run_1'), brief: { ...brief, ideaName: 'Idea', experimentId: 'exp_old' } }]
    expect(experimentIdFor({ ...brief, ideaName: 'idea' }, runs, () => 'exp_new')).toBe('exp_old')
    expect(experimentIdFor({ ...brief, ideaName: 'Other' }, runs, () => 'exp_new')).toBe('exp_new')
    expect(experimentIdFor({ ...brief, experimentId: 'exp_mine' }, runs, () => 'exp_new')).toBe('exp_mine')
  })

  it('leaves the plan without a log step', () => {
    const p = plan(brief, r)
    expect(p.test.steps.some((s) => /Log result|day 7|check-in/i.test(s))).toBe(false)
  })
})

describe('customer stories and findings', () => {
  it('picks example paths from the rule log and cites profiles for every finding', () => {
    const big = runEnsemble(cfg({ profiles: 200 }))
    const st = customerStories(big)
    expect(st.length).toBeGreaterThan(0)
    expect(new Set(st.map((x) => x.id)).size).toBe(st.length)
    for (const x of st) expect(x.steps.every((s) => /^Day \d+:/.test(s))).toBe(true)
    expect(customerStories(big)).toEqual(st) // deterministic
    for (const f of findings(big)) expect(f.profiles.length).toBeGreaterThan(0)
  })
})

describe('what would change the action', () => {
  const rules = VERDICT_RULES

  it('reads the distance to each threshold from the rule that picked the action', () => {
    const trim = thresholdNotes({ p10: 0.04, p50: 0.06, p90: 0.08, day7: 0, slope: 0 }, 'TRIM')
    expect(trim[0]).toContain(`${(rules.trimP50 * 100).toFixed(1)}%`)
    expect(trim[0]).toContain('4.0 pts short')
    const proto = thresholdNotes({ p10: 0.27, p50: 0.3, p90: 0.33, day7: 0, slope: 0 }, 'PROTOTYPE')
    expect(proto[0]).toContain('5.0 pts above')
    expect(proto[1]).toContain('“Just test”')
    expect(thresholdNotes({ p10: 0.12, p50: 0.15, p90: 0.18, day7: 0, slope: 0 }, 'HOLD')[1]).toContain('“Test as it is”')
  })

  it('finds price and channel changes that give another action, and each one reproduces on a real run', () => {
    // A $60 consumer subscription: price is the lever most likely to change the action.
    const c = cfg({ market: { ...DEFAULT_MARKET, pricePerMonth: 60 } })
    const res = runEnsemble(c)
    const ch = actionChanges(c, res)
    expect(ch.thresholds.length).toBeGreaterThan(0)
    expect(ch.levers.length).toBeGreaterThan(0)
    for (const l of ch.levers) expect(l.action).not.toBe(res.verdict.action)
    // The lever's action is the action a full run gives at that input.
    const price = ch.levers.find((l) => l.input === 'price')!
    const amount = Number(price.to.replace(/[^\d.]/g, ''))
    const again = runEnsemble({ ...c, market: withPricing(c.market!, { model: 'subscription', amount, period: 'month' }) })
    expect(again.verdict.action).toBe(price.action)
    expect(again.final.p50).toBeCloseTo(price.p50, 9)
  })

  it('tries nothing when there are no market inputs, and never changes the result it explains', () => {
    const c = cfg({ market: undefined })
    const res = runEnsemble(c)
    expect(actionChanges(c, res).levers).toEqual([])
    const withMarket = cfg()
    const a = runEnsemble(withMarket)
    actionChanges(withMarket, a)
    expect(runEnsemble(withMarket).final).toEqual(a.final)
  })

  it('lists the best change of each kind a founder can act on, best first, each reproducible', () => {
    const c = cfg({ market: { ...DEFAULT_MARKET, pricePerMonth: 15, trustKinds: ['home'], switching: 'hard', pain: 'medium', channel: 'community' } })
    const res = runEnsemble(c)
    const opts = actionChanges(c, res).options!
    expect(new Set(opts.map((o) => o.input)).size).toBe(opts.length) // one per kind
    expect(opts.map((o) => o.input)).toEqual(expect.arrayContaining(['switching', 'trust', 'pain']))
    for (const o of opts) expect(o.p50).toBeGreaterThan(res.final.p50)
    // Sorted by action, then by share.
    const rank = { TRIM: 0, 'TEST FIRST': 1, HOLD: 2, 'WAIT BEFORE PIVOT': 3, PROTOTYPE: 4 } as const
    for (let i = 1; i < opts.length; i++) expect(rank[opts[i - 1].action] * 10 + opts[i - 1].p50).toBeGreaterThanOrEqual(rank[opts[i].action] * 10 + opts[i].p50)
    // Easy switching reproduces on a full run of the same seeds.
    const sw = opts.find((o) => o.input === 'switching')!
    expect(runEnsemble({ ...c, market: { ...c.market!, switching: 'easy' } }).final.p50).toBeCloseTo(sw.p50, 6)
    // A lower price says what it gives up.
    const price = opts.find((o) => o.input === 'price')
    if (price && /less from each/.test(price.what)) expect(price.what).toMatch(/^Charge .+ instead \(more users, but \d+% less from each\)$/)
    // Nothing to offer for a change that is already in place.
    const done = cfg({ market: { ...c.market!, switching: 'easy', trustKinds: [], trustRisk: false, pain: 'high' } })
    expect(actionChanges(done, runEnsemble(done)).options!.map((o) => o.input)).not.toEqual(expect.arrayContaining(['switching']))
  })
})

describe('evidence labels', () => {
  it('names the strongest source behind the headline number, and says the rest is hand-set', () => {
    expect(headlineEvidence({})).toMatchObject({ source: 'assumption', label: 'Hand-set rules' })
    expect(headlineEvidence({ segmentAdjust: { Budget: { aware: 0 } } }).source).toBe('assumption')
    expect(headlineEvidence({ segmentAdjust: { Budget: { aware: 0.5 } } })).toMatchObject({ source: 'ai', label: 'Hand-set + AI review' })
    expect(DRIVER_EVIDENCE.source).toBe('assumption')
  })
})

describe('assumption risk register', () => {
  const r = runEnsemble(cfg())
  it('ranks every hand-set rate by how far its margin moves this run, with a test for each', () => {
    const rows = riskRegister(r)!
    expect(rows).toHaveLength(TRANSITIONS.length)
    expect(new Set(rows.map((x) => x.rate)).size).toBe(TRANSITIONS.length)
    const order = { high: 0, medium: 1, low: 2 }
    rows.slice(1).forEach((x, i) => expect(order[x.risk]).toBeGreaterThanOrEqual(order[rows[i].risk]))
    for (const x of rows) {
      expect(x.test.length).toBeGreaterThan(20)
      expect(x.evidence).toMatch(/Hand-set/)
      if (x.swing >= RISK_POINTS.high) expect(x.risk).toBe('high')
      if (x.risk === 'low') expect(x.flipsTo).toBeUndefined()
    }
    expect(riskRegister({ ...r, rateSwing: undefined })).toBeUndefined()
  })
  it('scores a flip from a tiny move as medium, not high', () => {
    const at = (p50: number, action: string) => ({ p50, action })
    const one = (low: number, high: number, la = 'TRIM', ha = 'TRIM') => riskRegister({ ...r, verdict: { action: 'TRIM' }, final: { p50: 0.1 }, rateSwing: [{ rate: 'aware', low: at(low, la), high: at(high, ha) }] })![0].risk
    expect(one(0.1, 0.105, 'TRIM', 'HOLD')).toBe('medium')
    expect(one(0.1, 0.125, 'TRIM', 'HOLD')).toBe('high')
    expect(one(0.04, 0.1)).toBe('high')
    expect(one(0.09, 0.11)).toBe('low')
    // 0.24 − 0.19 is 0.0499… in floating point; an exact 5-point move is still high.
    expect(riskRegister({ ...r, verdict: { action: 'TRIM' }, final: { p50: 0.19 }, rateSwing: [{ rate: 'aware', low: at(0.15, 'TRIM'), high: at(0.24, 'TRIM') }] })![0].risk).toBe('high')
  })
})

describe('what to test first', () => {
  const row = (rate: Transition, swing: number, flipsTo?: string) => ({ rate, name: rate, low: 0, high: 0, swing, flipsTo, risk: (swing >= 0.05 ? 'high' : swing >= 0.02 || flipsTo ? 'medium' : 'low') as Risk, evidence: '', test: `test ${rate}` })
  it('ranks by swing per day of testing, counts a change of call double, and leaves out low-risk rates', () => {
    // churn moves most but its test takes 30 days; dropTrial moves less but takes a day.
    const rows = [row('churn', 0.08), row('dropTrial', 0.03), row('adopt', 0.06), row('aware', 0.01)]
    expect(testFirst(rows).map((x) => x.rate)).toEqual(['dropTrial', 'adopt', 'churn'])
    // The same 3 points over 7 days ranks above 4 points over 7 days once it can change the call.
    const flip = testFirst([row('pay', 0.04), row('winback', 0.03, 'HOLD')])
    expect(flip.map((x) => x.rate)).toEqual(['winback', 'pay'])
    expect(flip[0].reason).toMatch(/^Can change the call to “.+” and moves day-30 active by up to 3\.0 points\. The test takes about 7 days\.$/)
    expect(testFirst([row('dropTrial', 0.03)])[0].reason).toMatch(/about a day\.$/)
    expect(testFirst([row('aware', 0.01)])).toEqual([])
    expect(testFirst(undefined)).toEqual([])
  })
  it('gives every rate a test length and keeps at most three', () => {
    for (const x of TRANSITIONS) expect(TEST_DAYS[x]).toBeGreaterThan(0)
    const r = runEnsemble(cfg())
    const first = testFirst(riskRegister(r))
    expect(first.length).toBeLessThanOrEqual(3)
    first.slice(1).forEach((x, i) => expect(x.score).toBeLessThanOrEqual(first[i].score))
  })
})
describe('assumption range', () => {
  const r = runEnsemble(cfg())
  it('redraws the hand-set rates, reproducibly, and leaves the main result alone', () => {
    const a = r.assumptionRange!
    expect(a.draws).toBe(ASSUMPTION_DRAWS)
    expect(Object.values(a.actions).reduce((x, y) => x + (y ?? 0), 0)).toBe(ASSUMPTION_DRAWS)
    expect(a.p10).toBeLessThanOrEqual(a.p50)
    expect(a.p50).toBeLessThanOrEqual(a.p90)
    // Not knowing the rates adds spread on top of the seeds.
    expect(a.p90 - a.p10).toBeGreaterThan(r.final.p90 - r.final.p10)
    expect(runEnsemble(cfg()).assumptionRange).toEqual(a)
    expect(rangeText(r)).toMatch(/^If the hand-set rates are each off by up to about ×1\.5, day-30 active lands between [\d.]+% and [\d.]+% across 24 redraws, and the action stays/)
    expect(rangeText({ verdict: r.verdict })).toBeUndefined()
  })
})