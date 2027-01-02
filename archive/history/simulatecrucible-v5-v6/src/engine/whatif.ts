import { CHANNEL_LABEL, pricingOf, priceText, sweepValue, withPricing, withSweepValue, type Channel, type MarketInputs } from './market'
import { candidatePrices } from './pricing'
import { quantile } from './rng'
import { activeShare, seedFor, seedRange, signalOf, simulateOnce, type Signal } from './simulate'
import type { EnsembleResult, RunConfig, SeedRange, State } from './types'

/** Days a change can start from. Day 0 is the same as a fresh run with the new inputs. */
export const WHATIF_DAYS = [0, 7, 14, 21] as const

/** One change of market inputs to try from a given day. */
export type WhatIfChange = { input: 'price'; value: number } | { input: 'channel'; value: Channel }

const ACTIVE: State[] = ['using', 'paying']
const isActive = (s: State) => ACTIVE.includes(s)

export interface WhatIfFlip {
  id: string
  segment: string
  from: State
  to: State
}

export interface WhatIfResult {
  /** The change in plain words, such as "Price S$12/month from day 14". */
  label: string
  fromDay: number
  change: WhatIfChange
  /** Day-30 active share with the change, across the same seeds. */
  final: { p10: number; p50: number; p90: number }
  /** Per-seed difference in day-30 active share, change minus original, on the same seeds. */
  delta: SeedRange
  /** Whether every seed moved the same way, using the same rule as the AI-review comparison. */
  signal: Signal
  /** Median active share per day with the change, for the chart. Days before `fromDay` match the run. */
  series: Array<{ day: number; p50: number }>
  /** Seed-1 profiles whose day-30 state is different with the change. Same seed as the Customers tab. */
  flipped: WhatIfFlip[]
  /** The market inputs with the change applied, so the founder can run it in full. */
  market: MarketInputs
}

/** The market inputs with one change applied. */
export function applyChange(m: MarketInputs, c: WhatIfChange): MarketInputs {
  if (c.input === 'channel') return { ...m, channel: c.value }
  return withPricing(m, withSweepValue(pricingOf(m), c.value))
}

export function changeText(m: MarketInputs, c: WhatIfChange): string {
  return c.input === 'price' ? `Price ${priceText(applyChange(m, c))}` : `Reaching people through ${CHANNEL_LABEL[c.value]}`
}

/** Prices and channels the what-if picker offers: the price check's prices, and every named channel. */
export function changeOptions(m: MarketInputs): { prices: number[]; channels: Channel[]; now: { price: number; channel: Channel } } {
  const now = sweepValue(pricingOf(m))
  return {
    prices: candidatePrices(m).filter((v) => Math.abs(v - now) > 1e-9),
    channels: (Object.keys(CHANNEL_LABEL) as Channel[]).filter((c) => c !== 'unsure' && c !== (m.channel ?? 'unsure')),
    now: { price: now, channel: m.channel ?? 'unsure' },
  }
}

/**
 * Seed-paired counterfactual. Each seed is run twice: once as published, once with the change
 * switched on after `fromDay`. Both share the same profiles, contacts and random draws, so days 1
 * to `fromDay` are identical and the difference at day 30 comes from the change alone, not luck.
 * Reports the per-seed difference as a range, and which seed-1 customers ended differently.
 * It shows how the rules respond to the change, not what real customers would do.
 */
export function whatIf(config: RunConfig, r: Pick<EnsembleResult, 'profiles'>, change: WhatIfChange, fromDay: number): WhatIfResult {
  const m = config.market
  if (!m) throw new Error('This run has no market inputs to change.')
  const day = Math.max(0, Math.min(config.days - 1, Math.round(fromDay)))
  const market = applyChange(m, change)
  const n = config.profiles
  const seeds = Array.from({ length: config.seeds }, (_, i) => seedFor(config.baseSeed, i))
  const base = seeds.map((s) => simulateOnce(config, s))
  const alt = seeds.map((s, i) => simulateOnce(config, s, i === 0, undefined, { afterDay: day, market }))
  const end = (runs: typeof base) => runs.map((x) => activeShare(x.counts[config.days], n))
  const altEnd = end(alt)
  const baseEnd = end(base)
  const delta = seedRange(altEnd.map((v, i) => v - baseEnd[i]))
  const series = Array.from({ length: config.days + 1 }, (_, d) => ({ day: d, p50: quantile(alt.map((x) => activeShare(x.counts[d], n)), 0.5) }))
  const before = new Map(r.profiles.map((p) => [p.id, p]))
  const flipped: WhatIfFlip[] = (alt[0].profiles ?? [])
    .filter((p) => {
      const was = before.get(p.id)
      return was && was.final !== p.final && isActive(was.final) !== isActive(p.final)
    })
    .map((p) => ({ id: p.id, segment: p.segment, from: before.get(p.id)!.final, to: p.final }))
  return {
    label: `${changeText(m, change)} from day ${day}`,
    fromDay: day,
    change,
    final: { p10: quantile(altEnd, 0.1), p50: quantile(altEnd, 0.5), p90: quantile(altEnd, 0.9) },
    delta,
    signal: signalOf(delta),
    series,
    flipped,
    market,
  }
}
