import { describe, expect, it } from 'vitest'
import { compareRuns, defaultPair, DRIVER_MIN_CHANGE, MAX_DRIVERS } from './compare'
import { defaultSensitivity } from './drivers'
import { DEFAULT_MARKET, withPricing } from './market'
import { runEnsemble } from './simulate'
import type { Brief, RunConfig, SavedRun } from './types'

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
const brief: Brief = { ideaName: 'Idea', targetUsers: 'u', coreOffer: 'o', currentWorkaround: 'w', market: DEFAULT_MARKET, experimentId: 'exp_1' }
const saved = (id: string, createdAt: string, c: RunConfig, b: Partial<Brief> = {}, extra: Partial<SavedRun> = {}): SavedRun => ({
  id,
  createdAt,
  brief: { ...brief, market: c.market, ...b },
  result: runEnsemble(c),
  ...extra,
})

const cheap = withPricing(DEFAULT_MARKET, { model: 'subscription', amount: 10 })
const dear = withPricing(DEFAULT_MARKET, { model: 'subscription', amount: 60 })
const early = saved('a', '2026-12-01T00:00:00Z', cfg({ market: cheap }))
const late = saved('b', '2026-12-05T00:00:00Z', cfg({ market: dear }))

describe('compareRuns', () => {
  it('puts the earlier run first whatever the argument order', () => {
    const c = compareRuns(late, early)
    expect(c.a.id).toBe('a')
    expect(c.b.id).toBe('b')
    expect(c.headline[0].delta).toBeCloseTo(late.result.final.p50 - early.result.final.p50, 10)
  })

  it('lists only the inputs that differ', () => {
    const c = compareRuns(early, late)
    expect(c.inputs.map((i) => i.name)).toEqual(['Price'])
    expect(c.inputs[0]).toMatchObject({ a: '$10/month', b: '$60/month' })
    expect(compareRuns(early, { ...early, id: 'copy' }).inputs).toEqual([])
  })

  it('shows a mode change as an input', () => {
    const ai = saved('c', '2026-12-06T00:00:00Z', cfg({ market: cheap, mode: 'ai' }))
    expect(compareRuns(early, ai).inputs.map((i) => i.name)).toEqual(['Mode'])
  })

  it('a higher price lowers the result and the groups add up to the same groups', () => {
    const c = compareRuns(early, late)
    expect(c.headline[0].delta).toBeLessThan(0)
    expect(c.groups.map((g) => g.name)).toEqual(early.result.cohorts.map((g) => g.segment))
    for (const g of c.groups) expect(g.delta).toBeCloseTo(g.b - g.a, 10)
  })

  it('keeps only drivers that moved, largest first, at most five', () => {
    const c = compareRuns(early, late)
    expect(c.drivers.length).toBeLessThanOrEqual(MAX_DRIVERS)
    for (const d of c.drivers) expect(Math.abs(d.delta)).toBeGreaterThanOrEqual(DRIVER_MIN_CHANGE)
    for (let i = 1; i < c.drivers.length; i++) expect(Math.abs(c.drivers[i - 1].delta)).toBeGreaterThanOrEqual(Math.abs(c.drivers[i].delta))
    expect(compareRuns(early, { ...early, id: 'copy' }).drivers).toEqual([])
  })

  it('counts a driver missing at a smaller depth as zero', () => {
    const shallow = saved('s', '2026-12-07T00:00:00Z', cfg({ market: cheap, depth: 5 }))
    const c = compareRuns(early, shallow)
    expect(c.inputs.map((i) => i.name)).toContain('Causal depth')
    const onlyDeep = early.result.drivers.slice(5).filter((d) => Math.abs(d.impact) >= DRIVER_MIN_CHANGE)
    for (const d of onlyDeep) {
      const r = c.drivers.find((x) => x.name === d.label)
      if (r) expect(r.b).toBe(0)
    }
  })

  it('tells runs of the same idea from different ideas', () => {
    expect(compareRuns(early, late).sameIdea).toBe(true)
    const other = saved('o', '2026-12-08T00:00:00Z', cfg(), { ideaName: 'Other', experimentId: 'exp_2' })
    expect(compareRuns(early, other).sameIdea).toBe(false)
    // Older runs without experiment IDs are matched by name.
    const old = saved('x', '2026-11-01T00:00:00Z', cfg(), { experimentId: undefined, ideaName: ' idea ' })
    expect(compareRuns(old, { ...early, brief: { ...early.brief, experimentId: undefined } }).sameIdea).toBe(true)
  })
})

describe('older saved runs', () => {
  // A run saved before day-7, day-14 conversion, cohorts, markets and experiment IDs existed.
  const old = (): SavedRun => {
    const r = structuredClone(early)
    r.id = 'old'
    r.createdAt = '2026-01-01T00:00:00Z'
    delete r.brief.market
    delete r.brief.experimentId
    delete (r.result.final as { day7?: number }).day7
    for (const p of r.result.series) delete (p as { reached?: unknown }).reached
    r.result.cohorts = []
    delete (r.result.config as { market?: unknown }).market
    return r
  }

  it('compares without throwing or showing NaN', () => {
    const c = compareRuns(old(), early)
    const nums = [...c.headline, ...c.groups, ...c.drivers].flatMap((x) => [x.a, x.b, x.delta])
    expect(nums.every(Number.isFinite)).toBe(true)
    expect(c.headline.map((h) => h.name)).not.toContain('Day-7 active')
    expect(c.groups).toEqual([])
    expect(c.inputs.every((i) => !i.a.includes('undefined') && !i.b.includes('undefined'))).toBe(true)
  })
})

describe('defaultPair', () => {
  it('needs two runs', () => {
    expect(defaultPair([early], 'a')).toBeUndefined()
  })
  it('prefers the newest other run of the same idea', () => {
    const other = { ...late, id: 'o', createdAt: '2026-12-09T00:00:00Z', brief: { ...late.brief, ideaName: 'Other', experimentId: 'exp_2' } }
    expect(defaultPair([early, late, other], 'a')).toEqual(['b', 'a'])
  })
  it('else the two newest', () => {
    expect(defaultPair([early, late], undefined)).toEqual(['a', 'b'])
  })
})
