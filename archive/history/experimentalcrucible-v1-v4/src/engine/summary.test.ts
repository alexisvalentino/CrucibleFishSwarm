import { ACTION_NAME } from './actions'
import { describe, expect, it } from 'vitest'
import { runSummary } from './summary'
import { defaultSensitivity } from './drivers'
import { BASE_SEED } from './market'
import { runEnsemble } from './simulate'
import type { SavedRun } from './types'
import { FIXTURE_BRIEF } from './test-brief'

const cfg = { mode: 'rule' as const, depth: 10 as const, seeds: 5, profiles: 100, days: 30, baseSeed: BASE_SEED, sensitivity: defaultSensitivity() }
const r = runEnsemble({ ...cfg, market: FIXTURE_BRIEF.market })
describe('report summary', () => {
  it('says what the simulation found and what to do', () => {
    const s = runSummary(FIXTURE_BRIEF, r)
    expect(s.happened[0]).toMatch(new RegExp(`^The simulation says “${ACTION_NAME[r.verdict.action]}”: [\\d.]+% of simulated customers are active on day 30 \\(range`))
    expect(s.happened.some((l) => /helps most|holds it back most/.test(l))).toBe(true)
    expect(s.next[0]).toMatch(/^Run the 14-day test with \d+ people in the plan\. The model expects about \d+ to be using or paying by day 14 \(likely \d+ to \d+\)\. Go at \d+ or more, stop below \d+\.( It is bigger than 40 so the go mark is at least 5; at 40 a person or two would decide the grade\.)?$/)
    // Where the simulated customers ended up, which groups respond, and what would change the call.
    expect(s.happened.some((l) => /^By day 30, about \d+% of simulated customers are using or paying, about \d+% are still trying it, about \d+% tried it and quit, and about \d+% haven't tried it yet\.$/.test(l))).toBe(true)
    expect(s.happened.some((l) => /group responds best|customer groups land close together/.test(l))).toBe(true)
    const withChanges = runSummary(FIXTURE_BRIEF, { ...r, changes: { thresholds: ['The median is 9.0%.'], levers: [{ input: 'price', to: '$40/month', action: 'HOLD', p50: 0.11 }] } })
    expect(withChanges.happened).toContain('One change would flip the call: price $40/month gives “Fix, then test” (11.0% active on day 30).')
    expect(runSummary(FIXTURE_BRIEF, { ...r, changes: { thresholds: ['The median is 9.0%.'], levers: [] } }).happened).toContain('The median is 9.0%.')
    // An AI review that moved nothing says so in words, not "+0.0 pts".
    const same = runSummary(FIXTURE_BRIEF, { ...r, baseline: { ...r.final, action: r.verdict.action, pairs: { pairs: [] } as never } })
    expect(same.happened).toContain('The AI review of each customer group left the rules-only result unchanged.')
    expect(s.next.some((l) => /Start test|Log result|correction/.test(l))).toBe(false)
    expect(s.trust).toMatch(/^Nothing in the simulation is measured\. /)
    expect(s.next.length).toBeLessThanOrEqual(4)
  })

  it('says why the test is bigger, and gives the luck warning as one short line', () => {
    const low = { ...r, series: r.series.map((d) => (d.day === 14 ? { ...d, reached: { p10: 0.01, p50: 0.025, p90: 0.04 } } : d)) }
    const s = runSummary(FIXTURE_BRIEF, low)
    expect(s.next[0]).toMatch(/^Run the 14-day test with 200 people in the plan\. The model expects about 5 .* It is bigger than 40 so the go mark is at least 5; at 40 a person or two would decide the grade\.$/)
    expect(s.next.some((l) => l.startsWith('The test uses'))).toBe(false)
    const rare = { ...r, series: r.series.map((d) => (d.day === 14 ? { ...d, reached: { p10: 0, p50: 0.001, p90: 0.01 } } : d)) }
    expect(runSummary(FIXTURE_BRIEF, rare).next).toContain("Change the offer or price first: at 400 people a go mark of 1 can't be told apart from luck.")
  })

  it('says what changed since the last run of the same idea', () => {
    const cheaper = { ...FIXTURE_BRIEF, market: { ...FIXTURE_BRIEF.market!, pricePerMonth: 5 } }
    const r2 = runEnsemble({ ...cfg, market: cheaper.market })
    const before: SavedRun = { id: 'run_a', createdAt: '2026-12-01T00:00:00Z', brief: FIXTURE_BRIEF, result: r }
    const after: SavedRun = { id: 'run_b', createdAt: '2026-12-02T00:00:00Z', brief: cheaper, result: r2 }
    const other: SavedRun = { id: 'run_c', createdAt: '2026-12-03T00:00:00Z', brief: { ...FIXTURE_BRIEF, ideaName: 'Other' }, result: r }
    const s = runSummary(cheaper, r2, { runs: [before, after, other], runId: 'run_b' })
    expect(s.happened.at(-1)).toMatch(/^After changing price \$15\/month → \$5\/month, day-30 active moved [+−][\d.]+ pts/)
    // An unsaved run compares with the newest saved run of the same idea.
    expect(runSummary(cheaper, r2, { runs: [before, other] }).happened.at(-1)).toMatch(/^After changing price/)
    // A run saved by an older version may still carry logged results and a parent; they are ignored.
    const old = { ...before, outcomes: [{ converted: 9, exposed: 40, grade: 'GO' }], passRule: { goAt: 5, stopBelow: 2 }, parentId: 'run_x' } as SavedRun
    expect(runSummary(cheaper, r2, { runs: [old, after], runId: 'run_b' }).happened.at(-1)).toMatch(/^After changing price/)
    // No earlier run of this idea: no history line.
    expect(runSummary(FIXTURE_BRIEF, r, { runs: [before], runId: 'run_a' }).happened.some((l) => /^After changing|^Compared with/.test(l))).toBe(false)
  })
})
