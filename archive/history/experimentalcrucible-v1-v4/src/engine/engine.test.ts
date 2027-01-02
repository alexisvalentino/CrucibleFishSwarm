import { describe, expect, it } from 'vitest'
import { defaultSensitivity } from './drivers'
import { ALLOWED_FIELDS, GroundingError, customerCsvTemplate, parseCustomerCsv, reduceCustomerFile, reduceCustomerJson } from './privacy'
import { bandWidth, decideVerdict, runEnsemble, simulateOnce } from './simulate'
import { runContext } from './run-context'
import { DEFAULT_MARKET, withPricing } from './market'
import { STATES, type Brief, type RunConfig } from './types'

const cfg = (over: Partial<RunConfig> = {}): RunConfig => ({
  mode: 'rule',
  depth: 10,
  seeds: 5,
  profiles: 100,
  days: 30,
  baseSeed: 42,
  sensitivity: defaultSensitivity(),
  ...over,
})

describe('simulation engine', () => {
  it('is deterministic for a given seed', () => {
    const a = runEnsemble(cfg())
    const b = runEnsemble(cfg())
    expect(a.series).toEqual(b.series)
    expect(a.drivers).toEqual(b.drivers)
  })

  it('conserves the profile count every day', () => {
    const r = simulateOnce(cfg(), 7)
    for (const day of r.counts) expect(day.reduce((x, y) => x + y, 0)).toBe(100)
  })

  it('orders P10 <= P50 <= P90 and produces plausible day-30 adoption', () => {
    const r = runEnsemble(cfg())
    for (const p of r.series) {
      expect(p.p10).toBeLessThanOrEqual(p.p50)
      expect(p.p50).toBeLessThanOrEqual(p.p90)
    }
    expect(r.final.p50).toBeGreaterThan(0.05)
    expect(r.final.p50).toBeLessThan(0.6)
  })

  // Depth is no longer a setting (new runs use DEFAULT_DEPTH), but runs saved at 5 or 15 still re-run as saved.
  it('exposes exactly `depth` drivers', () => {
    expect(runEnsemble(cfg({ depth: 5 })).drivers).toHaveLength(5)
    expect(runEnsemble(cfg({ depth: 15, seeds: 2 })).drivers).toHaveLength(15)
  })

  it('a quick run gives the same chart, drivers and action, without the slow checks', () => {
    const full = runEnsemble(cfg())
    const quick = runEnsemble(cfg(), undefined, { quick: true })
    expect(quick.series).toEqual(full.series)
    expect(quick.drivers).toEqual(full.drivers)
    expect(quick.verdict).toEqual(full.verdict)
    expect(quick.quick).toBe(true)
    expect(quick.assumptionRange).toBeUndefined()
    expect(quick.rateSwing).toBeUndefined()
    expect(full.quick).toBeUndefined()
    expect(full.assumptionRange).toBeDefined()
  })

  it('attributes negative impact to friction and positive to value drivers', () => {
    const r = runEnsemble(cfg({ seeds: 8 }))
    const get = (id: string) => r.drivers.find((d) => d.id === id)!.impact
    expect(get('workaround_gap')).toBeGreaterThan(0)
    expect(get('onboarding_friction')).toBeLessThan(0)
  })

  it('raising a friction sensitivity lowers P50', () => {
    const base = runEnsemble(cfg()).final.p50
    const s = { ...defaultSensitivity(), onboarding_friction: 2 }
    expect(runEnsemble(cfg({ sensitivity: s })).final.p50).toBeLessThan(base)
  })

  it('ignores a branch saved by an older version, so the run is the plain result', () => {
    // Create branch was removed. Old saved configs may still carry a `shock`; it must change nothing.
    const old = { ...cfg({}), shock: { id: 'cac', label: 'CAC +50%', fromDay: 12, adjust: { aware: -1.5, try: -1 } } } as RunConfig
    const r = runEnsemble(old)
    expect(r.final).toEqual(runEnsemble(cfg({})).final)
    expect(r.markers.every((m) => m.kind !== 'S')).toBe(true)
  })

  it('rejects configs outside server caps', () => {
    expect(() => runEnsemble(cfg({ profiles: 401 }))).toThrow()
    expect(() => runEnsemble(cfg({ seeds: 13 }))).toThrow()
    expect(() => runEnsemble(cfg({ seeds: 1 }))).toThrow()
  })

  it('starts from customer priors when grounded', () => {
    const rows = Array.from({ length: 200 }, (_, i) => ({ status: i < 100 ? 'paying' : 'using', activeDaysLast30: 20 }))
    const { priors } = reduceCustomerJson(JSON.stringify(rows))
    const r = runEnsemble(cfg({ mode: 'customer_data', priors }))
    expect(r.series[0].p50).toBeGreaterThan(0.9)
    expect(r.config.hasPriors).toBe(true)
  })
})

describe('verdict', () => {
  const f = (p10: number, p50: number, p90: number, slope = 0) => ({ p10, p50, p90, day7: 0, slope })
  it('maps ensemble shapes to actions', () => {
    expect(decideVerdict(f(0.26, 0.3, 0.34), []).action).toBe('PROTOTYPE')
    expect(decideVerdict(f(0.05, 0.2, 0.4), []).action).toBe('TEST FIRST')
    expect(decideVerdict(f(0.04, 0.06, 0.09), []).action).toBe('TRIM')
    // Low share stays TRIM even while it is still inching up from near zero.
    expect(decideVerdict(f(0.02, 0.04, 0.06, 0.01), []).action).toBe('TRIM')
    expect(decideVerdict(f(0.12, 0.18, 0.24, 0.01), []).action).toBe('WAIT BEFORE PIVOT')
    expect(decideVerdict(f(0.12, 0.18, 0.24, 0), []).action).toBe('HOLD')
  })

  it('does not call it Just test from profile count alone', () => {
    // 40 profiles at 25% wobble by about 17 points P10–P90 even when every seed agrees on the rates.
    const noisy = f(0.17, 0.25, 0.34)
    expect(decideVerdict(noisy, []).action).toBe('TEST FIRST')
    expect(bandWidth(noisy, 40)).toBeLessThan(0.05)
    expect(decideVerdict(noisy, [], 40).action).toBe('PROTOTYPE')
    // Real disagreement past what the profile count explains stays Just test.
    expect(decideVerdict(f(0.05, 0.2, 0.4), [], 400).action).toBe('TEST FIRST')
    // More profiles shrink the noise, so the same width is less excused.
    expect(bandWidth(f(0.1, 0.2, 0.3), 400)).toBeGreaterThan(bandWidth(f(0.1, 0.2, 0.3), 40))
  })

  it('gives the same action at any profile count when the rates agree', () => {
    const at = (profiles: number) => runEnsemble(cfg({ profiles, seeds: 10, market: DEFAULT_MARKET })).verdict.action
    expect(new Set([40, 100, 400].map(at)).size).toBe(1)
  })
})

describe('privacy reducer', () => {
  const rows = (n: number, extra: Record<string, unknown> = {}) =>
    Array.from({ length: n }, (_, i) => ({
      status: ['trying', 'using', 'paying'][i % 3],
      activeDaysLast30: (i * 3) % 31,
      featuresUsed: i % 2 ? ['alerts'] : [],
      ...extra,
    }))

  it('strips PII and unapproved fields and never returns raw rows', () => {
    const r = reduceCustomerJson(JSON.stringify(rows(60, { email: 'a@b.co', name: 'Ann', plan: 'pro' })))
    expect(r.piiFields).toEqual(['email', 'name'])
    expect(r.droppedFields).toEqual(['plan'])
    const out = JSON.stringify(r)
    expect(out).not.toContain('a@b.co')
    expect(out).not.toContain('Ann')
  })

  it('rolls cells with fewer than 5 records into Other / suppression', () => {
    const r = reduceCustomerJson(JSON.stringify([...rows(30), ...Array(3).fill({ status: 'left' })]))
    for (const c of r.priors.joint3) expect(c.count).toBeGreaterThanOrEqual(5)
    for (const c of r.joint2) expect(c.count).toBeGreaterThanOrEqual(5)
    expect(r.statusCounts.left).toBe(0)
    expect(Object.values(r.priors.stateShares).reduce((a, b) => a + b, 0)).toBeCloseTo(1)
  })

  it('gives the same run for the same customers in any row order', () => {
    // Profiles pick a group by its place in the list, so file order used to change the forecast (29% vs 31%).
    const st = ['heard', 'trying', 'using', 'paying', 'stopped', 'left']
    const rows = Array.from({ length: 300 }, (_, i) => ({ status: st[i % 6], activeDaysLast30: (i * 7) % 31, featuresUsed: Array.from({ length: i % 4 }, (_, k) => `f${k}`) }))
    const run = (r: unknown[]) => runEnsemble(cfg({ mode: 'customer_data', priors: reduceCustomerJson(JSON.stringify(r)).priors })).final
    expect(run([...rows].reverse())).toEqual(run(rows))
    expect(run([...rows].sort((a, b) => a.activeDaysLast30 - b.activeDaysLast30))).toEqual(run(rows))
  })

  it('treats plural personal columns such as notes and emails as personal data', () => {
    const rows = Array.from({ length: 12 }, () => ({ status: 'using', notes: 'called twice', emails: 'a@b.co', comments: 'x' }))
    expect(reduceCustomerJson(JSON.stringify(rows)).piiFields).toEqual(['comments', 'emails', 'notes'])
  })

  it('reads CSV into the same counts as the same rows in JSON', () => {
    const data = rows(60, { email: 'a@b.co' })
    const head = ['status', 'activeDaysLast30', 'featuresUsed', 'email']
    const csv = [head.join(','), ...data.map((r) => [r.status, r.activeDaysLast30, `"${r.featuresUsed.join(';')}"`, 'a@b.co'].join(','))].join('\r\n')
    const fromCsv = reduceCustomerFile(csv, 'customers.csv')
    const fromJson = reduceCustomerJson(JSON.stringify(data))
    expect(fromCsv.priors).toEqual(fromJson.priors)
    expect(fromCsv.piiFields).toEqual(['email'])
    expect(JSON.stringify(fromCsv)).not.toContain('a@b.co')
    // JSON still works through the same entry point, by name or by content.
    expect(reduceCustomerFile(JSON.stringify(data), 'x.json').priors).toEqual(fromJson.priors)
    expect(reduceCustomerFile(JSON.stringify(data)).priors).toEqual(fromJson.priors)
  })

  it('parses quoted CSV cells, a BOM, capital statuses and | between features', () => {
    const out = parseCustomerCsv('\uFEFFstatus,region,featuresUsed\nPaying,"Paris, FR",a|b\nusing,,\n')
    expect(out).toEqual([{ status: 'paying', region: 'Paris, FR', featuresUsed: ['a', 'b'] }, { status: 'using' }])
    expect(() => parseCustomerCsv('name,email\nAnn,a@b.co')).toThrow(/status/)
    expect(() => parseCustomerCsv('status')).toThrow(GroundingError)
  })

  it('offers a template with every allowed column that is rejected until filled in', () => {
    const t = customerCsvTemplate()
    expect(t.split('\n')[0]).toBe(ALLOWED_FIELDS.join(','))
    const parsed = parseCustomerCsv(t)
    expect(parsed.every((r) => STATES.includes(r.status as never))).toBe(true)
    expect(() => reduceCustomerFile(t, 'template.csv')).toThrow(/found 6/)
  })

  it('enforces row limits and status validation', () => {
    expect(() => reduceCustomerJson(JSON.stringify(rows(5)))).toThrow(GroundingError)
    expect(() => reduceCustomerJson('{"status":"using"}')).toThrow(GroundingError)
    const r = reduceCustomerJson(JSON.stringify([...rows(20), { status: 'maybe' }]))
    expect(r.rejectedRows).toBe(1)
  })
})

describe('run context price', () => {
  it('sends the readable price, not the internal USD summary that the audit read as a second price', () => {
    const market = withPricing({ ...DEFAULT_MARKET, currency: 'AUD' }, { model: 'subscription', amount: 29, period: 'month' })
    expect(market.pricePerMonth).not.toBe(29)
    const brief = { ideaName: 'PawPlan', targetUsers: 'Pet owners', coreOffer: 'Wellness plan', currentWorkaround: 'Pay per visit', market } as Brief
    const ctx = runContext(brief, runEnsemble(cfg({ market })))
    expect(ctx.brief.marketInputs).not.toHaveProperty('pricePerMonth')
    expect(ctx.brief.price).toMatch(/^Subscription: A\$29/)
    expect(JSON.stringify(ctx.brief)).not.toContain(String(market.pricePerMonth))
    // Old runs with no pricing keep their only price.
    expect(runContext({ ...brief, market: DEFAULT_MARKET }, runEnsemble(cfg())).brief.marketInputs).toHaveProperty('pricePerMonth', 10)
  })
})
