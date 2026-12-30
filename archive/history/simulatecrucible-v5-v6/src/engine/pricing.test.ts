import { describe, expect, it } from 'vitest'
import { defaultSensitivity } from './drivers'
import { BASE_SEED, DEFAULT_MARKET, marketOffsets, referencePrice, type MarketInputs } from './market'
import { bestPrice, candidatePrices, priceSweep } from './pricing'
import type { RunConfig } from './types'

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

describe('pricing', () => {
  it('uses what users pay today as the reference when given', () => {
    expect(referencePrice({ ...DEFAULT_MARKET, buyer: 'consumer' })).toBe(10)
    expect(referencePrice({ ...DEFAULT_MARKET, currentSpend: 300 })).toBe(300)
    // $300/month is steep against the $10 default, but normal against $300 paid today.
    const vsDefault = marketOffsets({ ...DEFAULT_MARKET, pricePerMonth: 300 }).pay!
    const vsSpend = marketOffsets({ ...DEFAULT_MARKET, pricePerMonth: 300, currentSpend: 300 }).pay ?? 0
    expect(vsSpend).toBeGreaterThan(vsDefault + 1)
  })

  it('proposes 7 sorted prices around the reference, including the current one', () => {
    const p = candidatePrices({ ...DEFAULT_MARKET, pricePerMonth: 333, currentSpend: 300 })
    expect(p).toEqual([...p].sort((a, b) => a - b))
    expect(p).toContain(333)
    expect(p[0]).toBe(75)
    expect(p.at(-1)).toBe(1200)
  })

  it('higher prices mean fewer payers, and the best price is one of the candidates', () => {
    const m = { ...DEFAULT_MARKET, currentSpend: 300, pricePerMonth: 300 }
    const rows = priceSweep(cfg(m), candidatePrices(m))
    for (let i = 1; i < rows.length; i++) expect(rows[i].payingShare).toBeLessThanOrEqual(rows[i - 1].payingShare + 1e-9)
    const best = bestPrice(rows)!
    expect(rows.map((r) => r.pricePerMonth)).toContain(best.pricePerMonth)
    expect(best.revenuePer1000).toBe(Math.max(...rows.map((r) => r.revenuePer1000)))
  })

  it('is deterministic', () => {
    const m = { ...DEFAULT_MARKET, currentSpend: 50 }
    expect(priceSweep(cfg(m), [25, 50])).toEqual(priceSweep(cfg(m), [25, 50]))
  })
})
