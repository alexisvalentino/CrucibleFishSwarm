import { isFree, monthlyUsd, pricingOf, referencePrice, revenuePerBuyer, sweepValue, withPricing, withSweepValue, type MarketInputs } from './market'
import { simulateOnce, seedFor } from './simulate'
import { STATES, type RunConfig } from './types'

const USING = STATES.indexOf('using')
const PAYING = STATES.indexOf('paying')

export interface PriceRow {
  /**
   * The value the check varies, in the founder's currency: the main price for most models
   * (per month, per year, once, per use, per seat or the paid plan), or the take rate in percent for commission.
   */
  value: number
  /** Monthly-equivalent price in USD the pay rule saw. Kept as `pricePerMonth` so older saved checks still read. */
  pricePerMonth: number
  /** Day-30 share of profiles in `paying`, median across seeds. */
  payingShare: number
  /** Day-30 share in `using` or `paying`, median across seeds. */
  activeShare: number
  /**
   * Simulated revenue in the 30-day window per 1,000 people in the target group, in the founder's
   * currency: paying share × revenue per paying buyer (the fee for commission, the full price once for one-time).
   */
  revenuePer1000: number
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b)
  const m = s.length >> 1
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

const round = (v: number) => (v >= 100 ? Math.round(v / 5) * 5 : v >= 20 ? Math.round(v) : Math.round(v * 2) / 2)

/** Take rates to compare for commission, in percent. */
export const TAKE_RATES = [5, 8, 10, 15, 20, 25, 30]

/** Spread of the sweep around the reference, as multiples. */
const SPREAD = [0.25, 0.5, 0.75, 1, 1.5, 2, 4]

/**
 * Seven values to compare. For commission these are take rates. For everything else they are
 * prices spread from a quarter to four times the reference, converted back to the model's own unit
 * and currency, plus the founder's own value.
 */
export function candidatePrices(m: MarketInputs): number[] {
  const p = pricingOf(m)
  if (p.model === 'free') return []
  if (p.model === 'commission') {
    const set = new Set(TAKE_RATES)
    set.add(sweepValue(p))
    return [...set].filter((v) => v > 0 && v <= 100).sort((a, b) => a - b)
  }
  // How many of the model's units make one monthly-equivalent USD at the current settings.
  // Unrounded: a yearly price in a small unit would be several percent off after rounding to cents.
  const one = monthlyUsd({ ...m, pricing: withSweepValue(p, 1) })
  const ref = referencePrice(m)
  const unitPerUsd = one > 0 ? 1 / one : 1
  const set = new Set(SPREAD.map((k) => round(ref * k * unitPerUsd)))
  if (sweepValue(p) > 0) set.add(sweepValue(p))
  return [...set].filter((v) => v > 0).sort((a, b) => a - b)
}

/**
 * The span a price slider covers, in the model's own unit: a quarter to four times the reference
 * price (take rate: 0 to 50 percent). Undefined when there is nothing to drag, as for a free product.
 */
export function priceRange(m: MarketInputs): { lo: number; hi: number; log: boolean } | undefined {
  const p = pricingOf(m)
  if (p.model === 'free') return undefined
  if (p.model === 'commission') return { lo: 1, hi: 50, log: false }
  const one = monthlyUsd({ ...m, pricing: withSweepValue(p, 1) })
  if (!(one > 0)) return undefined
  const ref = referencePrice(m) / one
  return { lo: round(ref * 0.25), hi: round(ref * 4), log: true }
}

/**
 * Runs the same setup at each value. Base runs only, no driver attribution,
 * so seven values cost about the same as one normal run.
 */
export function priceSweep(config: RunConfig, values: number[]): PriceRow[] {
  const base = config.market
  if (!base) throw new Error('priceSweep needs market inputs')
  const p0 = pricingOf(base)
  return values.map((value) => {
    const pricing = withSweepValue(p0, value)
    const market = withPricing(base, pricing)
    const c: RunConfig = { ...config, market }
    const paying: number[] = []
    const active: number[] = []
    for (let i = 0; i < c.seeds; i++) {
      const run = simulateOnce(c, seedFor(c.baseSeed, i))
      const last = run.counts[run.counts.length - 1]
      paying.push(last[PAYING] / c.profiles)
      active.push((last[USING] + last[PAYING]) / c.profiles)
    }
    const payingShare = median(paying)
    const activeShare = median(active)
    // Free with ads earns from every active user; every other model from paying buyers.
    const earners = isFree(market) ? activeShare : payingShare
    return { value, pricePerMonth: market.pricePerMonth, payingShare, activeShare, revenuePer1000: earners * revenuePerBuyer(pricing, market.frequency) * 1000 }
  })
}

/** The value with the highest simulated revenue; ties go to the lower value. */
export const bestPrice = (rows: PriceRow[]) =>
  rows.reduce<PriceRow | undefined>((b, r) => (!b || r.revenuePer1000 > b.revenuePer1000 + 1e-9 ? r : b), undefined)

/** Old saved checks have no `value`; their monthly USD price was the swept value. */
export const rowValue = (r: PriceRow) => r.value ?? r.pricePerMonth
