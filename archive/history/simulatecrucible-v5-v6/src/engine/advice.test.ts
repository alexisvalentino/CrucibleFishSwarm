import { describe, expect, it } from 'vitest'
import { audienceOf, chanceIn100, driverText, testOutlook, MAX_TEST_PEOPLE, peopleForReadableTest, plan, testSize, VERDICT_ORDER, VERDICT_PLAIN, VERDICT_WHEN } from './advice'
import { ACTION_DO, ACTION_NAME, actionName } from './actions'
import { defaultSensitivity, DRIVERS } from './drivers'
import { BASE_SEED } from './market'
import { runEnsemble } from './simulate'
import { FIXTURE_BRIEF } from './test-brief'

const r = runEnsemble({ mode: 'rule', depth: 15, seeds: 5, profiles: 100, days: 30, baseSeed: BASE_SEED, sensitivity: defaultSensitivity(), market: FIXTURE_BRIEF.market })

describe('plain-language plan', () => {
  it('has wording for every verdict and every driver', () => {
    expect(Object.keys(VERDICT_PLAIN)).toHaveLength(5)
    expect([...VERDICT_ORDER].sort()).toEqual(Object.keys(VERDICT_WHEN).sort())
    expect([...VERDICT_ORDER].sort()).toEqual(Object.keys(VERDICT_PLAIN).sort())
    for (const d of DRIVERS) {
      const p = plan(FIXTURE_BRIEF, { ...r, drivers: [{ id: d.id, label: d.label, impact: -0.05, sensitivity: 1 }] })
      expect(p.blocks[0].fix).not.toMatch(/Look for a cheap way/)
    }
  })

  it('explains each action with the thresholds the verdict rules use', () => {
    expect(VERDICT_WHEN.PROTOTYPE).toMatch(/^25% or more/)
    expect(VERDICT_WHEN.TRIM).toBe('Fewer than 10% are active on day 30.')
    expect(VERDICT_WHEN['TEST FIRST']).toMatch(/more than 16 points apart/)
    expect(VERDICT_WHEN['WAIT BEFORE PIVOT']).toMatch(/Between 10% and 25%.*2\.8 points a week/)
  })

  it('sets its pass marks from the day-14 conversion among people reached', () => {
    const p = plan(FIXTURE_BRIEF, r)
    const d14 = r.series[14].reached
    expect(p.test.goAt).toBe(Math.max(1, Math.round(d14.p50 * p.test.people)))
    expect(p.test.stopBelow).toBeLessThanOrEqual(p.test.goAt)
    expect(p.test.steps[1]).toMatch(new RegExp(`^Find ${p.test.people} people`))
    expect(p.test.times).toHaveLength(p.test.steps.length)
    expect(p.test.steps.at(-1)).toMatch(/^On day 14, count how many are /)
  })

  it('lists helpers and blockers in order, with a fix for each blocker', () => {
    const p = plan(FIXTURE_BRIEF, r)
    expect(p.works.every((w) => w.points > 0)).toBe(true)
    expect(p.blocks.every((b) => b.points < 0 && b.fix)).toBe(true)
    if (p.blocks.length === 2) expect(p.blocks[0].points).toBeLessThanOrEqual(p.blocks[1].points)
  })

  it('sizes the test so the go mark can be read, and says why', () => {
    // Day-14 conversion among people reached at 2.5%: at 40 people the go mark would be 1.
    const low = { ...r, series: r.series.map((d) => (d.day === 14 ? { ...d, reached: { p10: 0.01, p50: 0.025, p90: 0.04 } } : d)) }
    const p = plan(FIXTURE_BRIEF, low)
    expect(p.test.people).toBe(200)
    expect(p.test.goAt).toBe(5)
    expect(p.sizeNote).toBeUndefined()
    expect(p.sizeReason).toBe("The test uses 200 people, not 40: at the model's expected rate (2.5% by day 14), 40 people would give a go mark of only 1, which a person or two more or less can flip. 200 gives a go mark of 5 or more.")
    // A common result keeps the smallest test, with no note.
    const high = { ...r, series: r.series.map((d) => (d.day === 14 ? { ...d, reached: { p10: 0.2, p50: 0.3, p90: 0.4 } } : d)) }
    expect(plan(FIXTURE_BRIEF, high).test.people).toBe(40)
    expect(plan(FIXTURE_BRIEF, high).sizeReason).toBeUndefined()
    // Break-even sizes the test when the founder gave a cost, and the note says what reaching them costs.
    const be = plan({ ...FIXTURE_BRIEF, economics: { costPerPerson: 3, monthsKept: 6 } }, high)
    expect(testSize({ ...FIXTURE_BRIEF, economics: { costPerPerson: 3, monthsKept: 6 } }, high)).toBe(be.test.people)
    expect(be.test.source).toBe('breakeven')
    expect(be.test.goAt).toBeGreaterThanOrEqual(5)
    if (be.test.people > 40) expect(be.sizeReason).toMatch(/^The test uses \d+ people, not 40: at break-even \([\d.]+% must pay\).*Reaching them costs about \$[\d,]+ at \$3 each\.$/)
    // The founder's own marks keep the size they were set at: 40 when older rules didn't store one.
    expect(plan({ ...FIXTURE_BRIEF, passRule: { goAt: 2, stopBelow: 1 } }, low).test.people).toBe(40)
    expect(plan({ ...FIXTURE_BRIEF, passRule: { goAt: 6, stopBelow: 3, people: 200 } }, low).test).toMatchObject({ people: 200, goAt: 6, source: 'founder' })
    expect(peopleForReadableTest(0.025)).toBe(200)
    expect(peopleForReadableTest(0.016)).toBe(320)
    // Too rare to fix with a bigger test.
    expect(peopleForReadableTest(0.001)).toBeUndefined()
    // Even the largest test is too small: it stops at MAX_TEST_PEOPLE and the note says to change the offer.
    const rare = plan(FIXTURE_BRIEF, { ...low, series: low.series.map((d) => (d.day === 14 ? { ...d, reached: { p10: 0, p50: 0.001, p90: 0.01 } } : d)) })
    expect(rare.test.people).toBe(MAX_TEST_PEOPLE)
    expect(rare.sizeNote).toMatch(/^A go mark of 1 of 400 is too small to read.*Even 2,000 people/)
    expect(rare.sizeReason).toMatch(/That is the most the plan suggests for a first test\./)
    // The founder's own mark of 2 gets the note without the break-even hint; a mark of 3 gets none.
    expect(plan({ ...FIXTURE_BRIEF, passRule: { goAt: 2, stopBelow: 1 } }, low).sizeNote).not.toMatch(/break-even/)
    expect(plan({ ...FIXTURE_BRIEF, passRule: { goAt: 3, stopBelow: 1 } }, low).sizeNote).toBeUndefined()
  })

  it('words the advice for who pays, without changing the drivers', () => {
    expect(driverText('onboarding_friction', 'Onboarding Friction').fix).toMatch(/^Cut the first use/)
    expect(driverText('onboarding_friction', 'Onboarding Friction', 'developer').fix).toMatch(/one command or one copy-paste/)
    expect(driverText('switching_cost', 'Switching Cost', 'developer').fix).not.toMatch(/booking/)
    // A line with no buyer version keeps the base text, and its helps/hurts stay when only the fix changes.
    expect(driverText('core_value', 'Core Value', 'developer')).toEqual(driverText('core_value', 'Core Value'))
    expect(driverText('switching_cost', 'Switching Cost', 'developer').hurts).toBe(driverText('switching_cost', 'Switching Cost').hurts)
    const dev = { ...FIXTURE_BRIEF, market: { ...FIXTURE_BRIEF.market!, buyer: 'developer' as const } }
    const p = plan(dev, r)
    expect(p.test.steps[3]).toMatch(/^Offer it at .*developers judge it by running it/)
    expect(p.blocks.map((b) => b.fix)).toEqual(p.blocks.map((b) => driverText(r.drivers.find((d) => d.label === b.label)!.id, b.label, 'developer').fix))
    expect(plan({ ...FIXTURE_BRIEF, market: { ...FIXTURE_BRIEF.market!, buyer: 'enterprise' as const } }, r).test.steps[3]).toMatch(/^Offer a pilot/)
  })

  it('words consumer advice as an in-person service or an app, from the answers and offer text', () => {
    const app = { ...FIXTURE_BRIEF, coreOffer: 'A budgeting app that sorts your spending automatically', targetUsers: 'Young professionals', market: { ...FIXTURE_BRIEF.market!, trustRisk: false, trustKinds: [] } }
    expect(audienceOf(FIXTURE_BRIEF)).toBe('consumer') // background-checked providers, booking
    expect(audienceOf(app)).toBe('consumer_app')
    expect(audienceOf({ ...app, market: { ...app.market, trustKinds: ['home' as const] } })).toBe('consumer')
    expect(audienceOf({ ...app, market: { ...app.market, supply: { needed: 10, atStart: 2, readiness: 'some' as const } } })).toBe('consumer')
    expect(audienceOf({ ...app, market: { ...app.market, buyer: 'developer' as const } })).toBe('developer')
    expect(driverText('trust_blocker', 'Trust Blocker', 'consumer_app').fix).not.toMatch(/background checks|supervised/)
    expect(driverText('trust_blocker', 'Trust Blocker', 'consumer').fix).toMatch(/supervised first visit/)
    expect(plan(app, r).test.steps[3]).toMatch(/^Offer it at .*clickable prototype/)
    expect(plan(FIXTURE_BRIEF, r).test.steps[3]).toMatch(/^Offer them the service at/)
  })

  it('names every action in a few words that all say test, and says what each asks you to do', () => {
    for (const v of VERDICT_ORDER) {
      expect(ACTION_NAME[v].split(' ').length).toBeLessThanOrEqual(4)
      // Every action ends in the real test, so no name may read as a go-ahead to build.
      expect(ACTION_NAME[v]).toMatch(/test/i)
      expect(ACTION_DO[v]).toBeTruthy()
    }
    expect(new Set(Object.values(ACTION_NAME)).size).toBe(5)
    expect(actionName('HOLD')).toBe('Fix, then test')
    expect(actionName('SOMETHING OLD')).toBe('SOMETHING OLD')
  })

  it('picks one first fix and uses it in the steps, the Fix line and the headline', () => {
    const onboarding = { id: 'onboarding_friction', label: 'Onboarding Friction', impact: -0.064, sensitivity: 1 }
    const base = { ...r, drivers: [onboarding], verdict: { action: 'HOLD' as const, reason: '' } }
    // Runs saved before the sweeps: the worst driver is the first fix.
    const a = plan(FIXTURE_BRIEF, { ...base, changes: undefined })
    expect(a.priority).toMatchObject({ label: 'how hard it is to get started', from: 'driver' })
    expect(a.test.steps[2]).toMatch(/^Fix how hard it is to get started before the first person starts: cut the first use/)
    expect(a.test.middle).toMatch(/Fix how hard it is to get started and run/)
    expect(a.headline).toBe(`Don’t build more yet. Fix how hard it is to get started first, then test it with ${a.test.people} people.`)
    // With sweeps, a driver switched off is not a change a founder can make: the sweep that helps wins,
    // even when the driver's switched-off gain is bigger.
    const s = plan(FIXTURE_BRIEF, { ...base, changes: { thresholds: [], levers: [], base: 0.19, options: [{ input: 'trust', to: 'No trust worry', what: 'x', action: 'HOLD', p50: 0.21 }] } })
    expect(s.priority).toMatchObject({ label: 'the trust worry', from: 'option' })
    const pain = plan(FIXTURE_BRIEF, { ...base, changes: { thresholds: [], levers: [], base: 0.19, options: [{ input: 'pain', to: 'Urgent', what: 'x', action: 'HOLD', p50: 0.22 }] } })
    expect(pain.priority).toMatchObject({ label: 'who it is for', input: 'pain' })
    // A trust option that adds more wins, with the trust wording.
    const b = plan(FIXTURE_BRIEF, { ...base, changes: { thresholds: [], levers: [], base: 0.19, options: [{ input: 'trust', to: 'No trust worry', what: 'x', action: 'PROTOTYPE', p50: 0.27 }] } })
    expect(b.priority).toMatchObject({ label: 'the trust worry', from: 'option', input: 'trust' })
    expect(b.test.steps[2]).toMatch(/supervised first visit/)
    // Price is never the first fix, and nothing is named below half a point.
    const c = plan(FIXTURE_BRIEF, { ...base, drivers: [{ ...onboarding, impact: -0.003 }], changes: { thresholds: [], levers: [], base: 0.19, options: [{ input: 'price', to: '$1', what: 'x', action: 'PROTOTYPE', p50: 0.4 }] } })
    expect(c.priority).toBeUndefined()
    expect(c.test.steps[2]).toMatch(/^Keep the offer the same/)
  })

  it('leads with the expected day-14 count and the chance of reaching the go mark', () => {
    const p = plan(FIXTURE_BRIEF, r)
    const o = p.outlook
    expect(o.day).toBe(14)
    expect(o.people).toBe(p.test.people)
    expect(Number.isInteger(o.expected) && Number.isInteger(o.low) && Number.isInteger(o.high)).toBe(true)
    expect(o.low).toBeLessThanOrEqual(o.expected)
    expect(o.expected).toBeLessThanOrEqual(o.high)
    expect(o.goChance).toBeGreaterThan(0)
    expect(o.goChance).toBeLessThan(1)
    // Model marks go at the middle case, so the chance of reaching it is about even.
    if (p.test.source === 'model') expect(o.goChance!).toBeGreaterThan(0.35)
    // Every seed converting 10% of 40: expect 4, and the go mark of 8 is unlikely.
    const fixed = testOutlook({ ...r, testDay: { day: 14, reached: [0.1, 0.1, 0.1] } }, 40, 8)
    expect(fixed.expected).toBe(4)
    expect(fixed.goChance!).toBeLessThan(0.05)
    expect(chanceIn100(fixed.goChance!)).toBeGreaterThanOrEqual(1)
    // Runs saved before per-seed rates fall back to the band, with no chance.
    expect(testOutlook({ ...r, testDay: undefined }, 40, 8).goChance).toBeUndefined()
  })

  it('says where to find people, from the best channel the simulation tried', () => {
    const withCh = (to: string, p50: number) => plan(FIXTURE_BRIEF, { ...r, changes: { thresholds: [], levers: [], base: 0.19, options: [{ input: 'channel', to, what: 'x', action: 'HOLD', p50 }] } })
    expect(withCh('Paid ads', 0.25).test.steps[1]).toMatch(/Run a small ad/)
    // A channel that doesn't help falls back to the founder's own or to where they gather.
    expect(withCh('Paid ads', 0.19).test.steps[1]).not.toMatch(/Run a small ad/)
  })

  it('writes a decision line for every action', () => {
    for (const v of VERDICT_ORDER) {
      const p = plan(FIXTURE_BRIEF, { ...r, verdict: { action: v, reason: '' } })
      expect(p.action).toBe(ACTION_NAME[v])
      expect(p.headline.length).toBeGreaterThan(20)
      expect(p.headline).not.toMatch(/PROTOTYPE|PIVOT|TEST FIRST|TRIM|HOLD/)
    }
  })

  it('flags a price far above what customers pay today', () => {
    const brief = { ...FIXTURE_BRIEF, market: { ...FIXTURE_BRIEF.market!, pricePerMonth: 900, currentSpend: 300 } }
    expect(plan(brief, r).priceNote).toMatch(/3\.0× what they pay today/)
    expect(plan({ ...brief, market: { ...brief.market, pricePerMonth: 300 } }, r).priceNote).toBeUndefined()
  })
})
