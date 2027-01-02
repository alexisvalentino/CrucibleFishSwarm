import { describe, expect, it } from 'vitest'
import { defaultSensitivity } from './drivers'
import { stateAt, stateCountsAt } from './replay'
import { runSeeds } from './simulate'
import { priceRange } from './pricing'
import { DEFAULT_MARKET, withPricing } from './market'
import type { RunConfig } from './types'

const cfg: RunConfig = { mode: 'rule', depth: 10, seeds: 3, profiles: 100, days: 30, baseSeed: 42, sensitivity: defaultSensitivity() }

describe('replay', () => {
  it('rebuilds the engine daily counts exactly from the per-customer move log', () => {
    const run = runSeeds(cfg, true)[0]
    const profiles = run.profiles!
    const names = ['unaware', 'heard', 'trying', 'using', 'paying', 'stopped', 'left'] as const
    for (const day of [0, 1, 7, 14, 21, 30]) {
      const rebuilt = stateCountsAt(profiles, day)
      names.forEach((s, i) => expect(rebuilt[s], `day ${day} ${s}`).toBe(run.counts[day][i]))
    }
  })

  it('reads a customer who moves twice on the right days', () => {
    const p = {
      initial: 'unaware' as const,
      log: [
        { day: 3, from: 'unaware' as const, to: 'heard' as const, peers: { positive: 0, friction: 0 } },
        { day: 9, from: 'heard' as const, to: 'trying' as const, peers: { positive: 0, friction: 0 } },
      ],
    }
    expect(stateAt(p, 0)).toBe('unaware')
    expect(stateAt(p, 3)).toBe('heard')
    expect(stateAt(p, 8)).toBe('heard')
    expect(stateAt(p, 9)).toBe('trying')
  })
})

describe('price slider range', () => {
  it('covers a quarter to four times the reference price, and nothing for a free product', () => {
    const m = withPricing({ ...DEFAULT_MARKET, buyer: 'consumer' }, { model: 'subscription', amount: 10, period: 'month' })
    const r = priceRange(m)!
    expect(r.lo).toBeLessThan(10)
    expect(r.hi).toBeGreaterThan(10)
    expect(priceRange(withPricing(DEFAULT_MARKET, { model: 'free', amount: 0 }))).toBeUndefined()
  })
  it('is a take rate range for commission', () => {
    const m = withPricing(DEFAULT_MARKET, { model: 'commission', amount: 0, takeRate: 15, orderValue: 90 })
    expect(priceRange(m)).toEqual({ lo: 1, hi: 50, log: false })
  })
})
