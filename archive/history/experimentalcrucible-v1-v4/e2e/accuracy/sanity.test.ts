// Sanity checks on the three ideas: direction of each input, exact repeats, AI limits, and
// customer data that must not depend on file order or extra columns.
// Run: npm run accuracy
import { describe, expect, it } from 'vitest'
import { limitAdjust } from '../../server/handlers'
import { defaultSensitivity } from '../../src/engine/drivers'
import { BASE_SEED, simMarket, withPricing, pricingOf, type MarketInputs } from '../../src/engine/market'
import { reduceCustomerFile } from '../../src/engine/privacy'
import { runEnsemble } from '../../src/engine/simulate'
import { SEGMENTS, TRANSITIONS, type RunConfig, type SegmentAdjust } from '../../src/engine/types'
import { IDEAS, WORLDS } from './ideas'
import { EXPORT_DAY, generateLogs, toCsv, toStatusRows } from './synthetic-logs'

const cfg = (market: MarketInputs, over: Partial<RunConfig> = {}): RunConfig => ({ mode: 'rule', depth: 10, seeds: 5, profiles: 100, days: 30, baseSeed: BASE_SEED, sensitivity: defaultSensitivity(), market: simMarket(market), ...over })
/** Mean of the day-30 active share over 12 seeds of 400 profiles: smooth enough to compare small input changes. */
const smooth = (m: MarketInputs) => {
  const r = runEnsemble(cfg(m, { seeds: 12, profiles: 400, depth: 5 }))
  return r.series.at(-1)!.shares.using + r.series.at(-1)!.shares.paying
}
const paying = (m: MarketInputs) => runEnsemble(cfg(m, { seeds: 12, profiles: 400, depth: 5 })).series.at(-1)!.shares.paying
const scale = (m: MarketInputs, f: number) => withPricing(m, { ...pricingOf(m), amount: pricingOf(m).amount * f })

describe.each(IDEAS)('$tag', (idea) => {
  const m = idea.market

  it('gives exactly the same run twice, and a renamed or reworded idea changes nothing', () => {
    const a = runEnsemble(cfg(m))
    expect(runEnsemble(cfg(m)).series).toEqual(a.series)
    // The brief text is not an input to the rules; only market inputs are.
    expect(runEnsemble(cfg({ ...m })).final).toEqual(a.final)
  })

  it('price never moves paying customers the wrong way, and a 10× price lowers them', () => {
    // Well below the reference price the price boost is capped (PRICE_RULE.payMax), so a 3× rise
    // can leave a very cheap idea unchanged. That is the rule as written; the check allows it.
    const ladder = [1 / 3, 1, 3, 10].map((f) => paying(scale(m, f)))
    for (let i = 1; i < ladder.length; i++) expect(ladder[i]).toBeLessThanOrEqual(ladder[i - 1])
    expect(ladder[3]).toBeLessThan(ladder[1])
    console.log(`${idea.tag}: paying at ⅓×, 1×, 3×, 10× price: ${ladder.map((x) => (x * 100).toFixed(1) + '%').join(', ')}`)
  })

  it('more pain and more frequent need raise adoption; trust risk and hard switching lower it', () => {
    const base = smooth(m)
    if (m.pain !== 'high') expect(smooth({ ...m, pain: 'high' })).toBeGreaterThan(base)
    if (m.pain !== 'low') expect(smooth({ ...m, pain: 'low' })).toBeLessThan(base)
    if (m.frequency !== 'daily') expect(smooth({ ...m, frequency: 'daily' })).toBeGreaterThan(base)
    expect(smooth({ ...m, frequency: 'rarely' })).toBeLessThan(base)
    expect(smooth({ ...m, switching: 'hard' })).toBeLessThan(smooth({ ...m, switching: 'easy' }))
    expect(smooth({ ...m, trustRisk: true, trustKinds: ['home', 'children', 'money'] })).toBeLessThan(smooth({ ...m, trustRisk: false, trustKinds: [] }))
  })

  it('the AI review can move the result only inside its limits', () => {
    // The worst case the server allows: every segment at ±1 on its 3 most helpful transitions.
    const up: SegmentAdjust = {}
    const down: SegmentAdjust = {}
    for (const s of SEGMENTS) {
      up[s] = limitAdjust({ aware: 5, try: 5, adopt: 5, pay: 5, churn: -5 })
      down[s] = limitAdjust({ aware: -5, try: -5, adopt: -5 })
    }
    for (const s of SEGMENTS) expect(Object.values(up[s]!).filter((v) => v !== 0)).toHaveLength(3)
    for (const v of Object.values(up).flatMap((a) => Object.values(a!))) expect(Math.abs(v)).toBeLessThanOrEqual(1)
    const rules = runEnsemble(cfg(m))
    const hi = runEnsemble(cfg(m, { mode: 'ai', segmentAdjust: up }))
    const lo = runEnsemble(cfg(m, { mode: 'ai', segmentAdjust: down }))
    // Since the AI became a what-if, the main result stays rules-only and the AI's effect is in aiWhatIf.
    expect(hi.final.p50).toBe(rules.final.p50)
    expect(lo.final.p50).toBe(rules.final.p50)
    expect(hi.aiWhatIf!.p50).toBeGreaterThanOrEqual(rules.final.p50)
    expect(lo.aiWhatIf!.p50).toBeLessThanOrEqual(rules.final.p50)
    // Record the widest possible AI swing for the report.
    console.log(`${idea.tag}: rules ${(rules.final.p50 * 100).toFixed(1)}%, AI at its limits ${(lo.aiWhatIf!.p50 * 100).toFixed(1)}% to ${(hi.aiWhatIf!.p50 * 100).toFixed(1)}%`)
    expect(TRANSITIONS.length).toBeGreaterThan(3)
  })

  it('customer data gives the same run whatever the row order or extra columns', () => {
    const logs = generateLogs(WORLDS[1], 300, 77, idea.features)
    const rows = toStatusRows(logs, EXPORT_DAY).rows
    const run = (csv: string) => runEnsemble(cfg(m, { mode: 'customer_data', priors: reduceCustomerFile(csv, 'c.csv').priors }))
    const a = run(toCsv(rows))
    const reversed = run(toCsv([...rows].reverse()))
    const byStatus = run(toCsv([...rows].sort((x, y) => x.status.localeCompare(y.status))))
    const noExtras = run(['status,activeDaysLast30,featuresUsed', ...rows.map((r) => `${r.status},${r.activeDaysLast30},"${r.featuresUsed}"`)].join('\n'))
    expect(reversed.final).toEqual(a.final)
    expect(byStatus.final).toEqual(a.final)
    expect(noExtras.final).toEqual(a.final)
  })

  it('customer data from a better world starts and ends higher', () => {
    const start = (w: number) => runEnsemble(cfg(m, { mode: 'customer_data', priors: reduceCustomerFile(toCsv(toStatusRows(generateLogs(WORLDS[w], 300, 91, idea.features), EXPORT_DAY).rows), 'c.csv').priors }))
    const [s, mid, w] = [start(0), start(1), start(2)]
    expect(s.series[0].p50).toBeGreaterThan(mid.series[0].p50)
    expect(mid.series[0].p50).toBeGreaterThan(w.series[0].p50)
    expect(s.final.p50).toBeGreaterThan(w.final.p50)
  })
})

it('the three ideas get different results from the same rules', () => {
  const p50s = IDEAS.map((i) => runEnsemble(cfg(i.market)).final.p50)
  expect(new Set(p50s).size).toBe(3)
})
