import { describe, expect, it } from 'vitest'
import { defaultSensitivity } from './drivers'
import { DEFAULT_MARKET, withPricing } from './market'
import { runEnsemble, seedFor, simulateOnce } from './simulate'
import { applyChange, changeOptions, whatIf } from './whatif'
import { describeProfile, findingTags, moveReason, pathSummary, peersAt, stateOn } from './customers'
import type { RunConfig } from './types'

const market = withPricing({ ...DEFAULT_MARKET, currency: 'SGD' }, { model: 'subscription', amount: 15, period: 'month' })
const cfg = (over: Partial<RunConfig> = {}): RunConfig => ({
  mode: 'rule',
  depth: 10,
  seeds: 5,
  profiles: 100,
  days: 30,
  baseSeed: 42,
  sensitivity: defaultSensitivity(),
  market,
  ...over,
})

describe('what if from day t', () => {
  const config = cfg()
  const r = runEnsemble(config)

  it('a switch to the same inputs changes nothing', () => {
    const s = seedFor(config.baseSeed, 0)
    expect(simulateOnce(config, s, false, undefined, { afterDay: 14, market }).counts).toEqual(simulateOnce(config, s).counts)
  })

  it('keeps every day up to the switch identical, on every seed', () => {
    const cheaper = applyChange(market, { input: 'price', value: 5 })
    for (let i = 0; i < config.seeds; i++) {
      const s = seedFor(config.baseSeed, i)
      const a = simulateOnce(config, s).counts
      const b = simulateOnce(config, s, false, undefined, { afterDay: 14, market: cheaper }).counts
      expect(b.slice(0, 15)).toEqual(a.slice(0, 15))
    }
  })

  it('from day 0 gives the same day 30 as running with the new inputs', () => {
    const w = whatIf(config, r, { input: 'price', value: 5 }, 0)
    const full = runEnsemble({ ...config, market: applyChange(market, { input: 'price', value: 5 }) })
    expect(w.final.p50).toBeCloseTo(full.final.p50, 10)
  })

  it('reports a per-seed delta, a cheaper price helps, and the seed-1 flips are real', () => {
    const w = whatIf(config, r, { input: 'price', value: 5 }, 14)
    expect(w.delta.n).toBe(config.seeds)
    expect(w.delta.median).toBeGreaterThanOrEqual(0)
    expect(w.series[14].p50).toBeCloseTo(r.series[14].p50, 10)
    expect(w.label).toMatch(/from day 14$/)
    for (const f of w.flipped) {
      expect(r.profiles.find((p) => p.id === f.id)?.final).toBe(f.from)
      expect(f.from).not.toBe(f.to)
    }
    // Deterministic.
    expect(whatIf(config, r, { input: 'price', value: 5 }, 14)).toEqual(w)
  })

  it('never changes the run it is compared with', () => {
    const before = JSON.stringify(r)
    whatIf(config, r, { input: 'channel', value: 'paid' }, 7)
    expect(JSON.stringify(r)).toBe(before)
  })

  it('offers the price check prices and other channels, not the current ones', () => {
    const o = changeOptions(market)
    expect(o.prices).not.toContain(15)
    expect(o.prices.length).toBeGreaterThan(0)
    expect(o.channels).not.toContain('unsure')
  })
})

describe('customer card', () => {
  const r = runEnsemble(cfg())
  const byId = new Map(r.profiles.map((p) => [p.id, p]))

  it('records 6 contacts per profile, and their states match each move\'s peer counts', () => {
    let checked = 0
    for (const p of r.profiles) {
      expect(p.contacts).toHaveLength(6)
      for (const l of p.log) {
        const peers = peersAt(p, l, byId)
        expect(peers.active.length).toBe(l.peers.positive)
        expect(peers.stopped.length).toBe(l.peers.friction)
        checked++
      }
    }
    expect(checked).toBeGreaterThan(20)
  })

  it('reads the state on any day from the log', () => {
    const p = r.profiles.find((x) => x.log.length >= 2)!
    expect(stateOn(p, 0)).toBe(p.initial)
    expect(stateOn(p, 30)).toBe(p.final)
    expect(stateOn(p, p.log[0].day)).toBe(p.log[0].to)
  })

  it('describes traits in words and gives a rule reason for every move', () => {
    const p = r.profiles.find((x) => x.log.length > 0)!
    expect(describeProfile(p)).toMatch(/need.*price.*trust.*\.$/i)
    for (const l of p.log) expect(moveReason(p, l)).toMatch(/\.$/)
  })

  it('tags the profiles behind each finding', () => {
    const tags = findingTags(r)
    for (const id of tags.keys()) expect(byId.has(id)).toBe(true)
  })

  it('sums up each path in plain words from the log alone: every move day, then the end state', () => {
    for (const p of r.profiles) {
      const text = pathSummary(p, 30)
      for (const l of p.log) expect(text).toContain(`day ${l.day}`)
      if (p.log.length === 0) expect(text).toMatch(/^Stayed .* for all 30 days\.$/)
      else expect(text).toMatch(/On day 30: [a-z ]+\.$/)
    }
    const stopped = r.profiles.find((p) => p.final === 'stopped' && p.log.length > 1)
    if (stopped) expect(pathSummary(stopped)).toMatch(/stopped on day \d+\. On day 30: stopped\.$/)
  })
})
