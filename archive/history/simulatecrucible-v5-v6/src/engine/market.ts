import type { Transition } from './types'

export type Buyer = 'consumer' | 'smb' | 'enterprise' | 'developer'
export type Frequency = 'daily' | 'weekly' | 'monthly' | 'rarely'

/** Ways of charging. Each turns into one monthly-equivalent USD price for the "will they pay" rule. */
export type PricingModel = 'subscription' | 'one_time' | 'commission' | 'per_use' | 'per_seat' | 'freemium' | 'free'
export type Pain = 'low' | 'medium' | 'high'
export type Switching = 'easy' | 'some' | 'hard'
export type Channel = 'unsure' | 'warm' | 'community' | 'paid' | 'sales'
export type TrustKind = 'money' | 'home' | 'children' | 'health' | 'data'
export type SupplyReadiness = 'keen' | 'some' | 'hard'
/** Products with legal, app store or advertising rules. Display only: never changes the numbers. */
export type Regulated = 'tobacco' | 'alcohol' | 'gambling' | 'medicine' | 'finance' | 'weapons' | 'adult'

export interface Pricing {
  model: PricingModel
  /**
   * The main price, in `currency`: per month or year (subscription), once (one-time), per use,
   * per seat per month, or the paid plan per month (freemium). Commission uses `takeRate` instead.
   */
  amount: number
  /** Subscription only. */
  period?: 'month' | 'year'
  /** Commission: percent of each order, 0–100. */
  takeRate?: number
  /** Commission: typical order value in `currency`. */
  orderValue?: number
  /** Commission and per use: orders or uses per buyer per month. */
  perMonth?: number
  /** Commission: who pays the fee. The buyer feels it only when they pay it. */
  feePaidBy?: 'buyer' | 'provider'
  /** Per seat: typical team size. */
  seats?: number
  /** Freemium: a free tier forever, or a time-limited free trial. */
  freeKind?: 'tier' | 'trial'
  /**
   * Subscription and per seat: days of free use from a buyer's first try before they can be asked to pay.
   * Nobody pays inside the trial, so a trial as long as the 30-day window shows no payers at all.
   */
  trialDays?: number
  /** Free: optional ad or other revenue per active user per month, in `currency`. Only used for revenue. */
  revenuePerUser?: number
}

/** The supply side of a two-sided marketplace, such as cleaners or tutors. */
export interface Supply {
  /** Providers needed to serve your first area well. */
  needed: number
  /** Providers already signed up on day 0. */
  atStart: number
  /** How easy providers are to sign up. */
  readiness: SupplyReadiness
}

/**
 * The structured answers that change the simulation. Free-text fields never do.
 * Everything after `currentSpend` is optional, so runs saved before it existed load and give the same result.
 */
export interface MarketInputs {
  buyer: Buyer
  /**
   * Monthly-equivalent price in USD. 0 means free. Saved runs from before `pricing` existed hold their
   * monthly subscription price here. When `pricing` is set this is kept in step with it as a summary.
   */
  pricePerMonth: number
  frequency: Frequency
  /** Any trust risk. When `trustKinds` is set this is true exactly when it is non-empty. */
  trustRisk: boolean
  /**
   * What target users pay today for the current workaround, per month, in `currency`.
   * When set, price is judged against it instead of the buyer-type default.
   */
  currentSpend?: number
  pricing?: Pricing
  /** Currency for every amount the founder types. Missing means USD. */
  currency?: Currency
  pain?: Pain
  switching?: Switching
  channel?: Channel
  /** Kinds of trust risk. Missing means the single on/off `trustRisk` answer. */
  trustKinds?: TrustKind[]
  /** Set only for two-sided marketplaces. */
  supply?: Supply
  /**
   * Regulated products the idea sells, advertises or helps people use. Display only: the rules ignore it.
   * The AI audit and the report use it to flag legal and platform risks the simulation can't see.
   */
  regulated?: Regulated[]
  /**
   * Answers read only by the reference-set comparison (reference.ts), coded the same way as the
   * backtest's reference set. They never change the simulation.
   */
  reference?: ReferenceAnswers
}

export type Competition = 'none' | 'weak' | 'strong'
export type Regulation = 'none' | 'some' | 'heavy'
export type UnitEconomics = 'good' | 'thin' | 'unknown'
export interface ReferenceAnswers {
  competition?: Competition
  regulation?: Regulation
  /** The plan depends on pricing below cost or paying providers more than it earns. */
  subsidy?: boolean
  unitEconomics?: UnitEconomics
}
export const COMPETITION_LABEL: Record<Competition, string> = { none: 'None', weak: 'Weak or local', strong: 'Strong' }
export const REGULATION_LABEL: Record<Regulation, string> = { none: 'None', some: 'Permits or rules', heavy: 'Needs a licence' }
export const UNIT_ECONOMICS_LABEL: Record<UnitEconomics, string> = { good: 'Covers the cost', thin: 'Thin', unknown: 'Not sure' }

/* ------------------------------------------------------------------ Currency */

/**
 * Approximate USD value of one unit, fixed in code and not looked up live. Good enough to compare
 * a price with a typical one; not for accounting. Listed on the Assumptions tab.
 */
export const USD_PER_UNIT = {
  USD: 1,
  SGD: 0.75,
  EUR: 1.08,
  GBP: 1.27,
  AUD: 0.65,
  CAD: 0.72,
  NZD: 0.6,
  JPY: 0.0066,
  CNY: 0.14,
  HKD: 0.128,
  KRW: 0.00072,
  INR: 0.012,
  IDR: 0.000062,
  MYR: 0.22,
  PHP: 0.017,
  THB: 0.029,
  VND: 0.00004,
  AED: 0.272,
  BRL: 0.18,
  MXN: 0.055,
} as const
export type Currency = keyof typeof USD_PER_UNIT
export const CURRENCIES = Object.keys(USD_PER_UNIT) as Currency[]
const SYMBOL: Partial<Record<Currency, string>> = { USD: '$', SGD: 'S$', EUR: '€', GBP: '£', AUD: 'A$', CAD: 'C$', NZD: 'NZ$', JPY: '¥', HKD: 'HK$', INR: '₹', PHP: '₱' }

export const currencyOf = (m: Pick<MarketInputs, 'currency'>): Currency => (m.currency && m.currency in USD_PER_UNIT ? m.currency : 'USD')
export const toUsd = (amount: number, c: Currency) => amount * USD_PER_UNIT[c]
export const fromUsd = (usd: number, c: Currency) => usd / USD_PER_UNIT[c]

/** "$15", "S$120", "1,500 INR". Whole numbers above 100, two decimals below 10. */
export function money(amount: number, c: Currency = 'USD'): string {
  // Whole amounts stay whole; a fraction always shows two decimals (7.50, not 7.5).
  const v = Math.abs(amount) >= 100 ? Math.round(amount).toLocaleString('en-US') : Number.isInteger(amount) ? String(amount) : amount.toFixed(2)
  const s = SYMBOL[c]
  return s ? `${s}${v}` : `${v} ${c}`
}

/* ------------------------------------------------------------------ Pricing */

export const PRICING_LABEL: Record<PricingModel, string> = {
  subscription: 'Subscription',
  one_time: 'One-time',
  commission: 'Commission',
  per_use: 'Pay per use',
  per_seat: 'Per seat',
  freemium: 'Freemium / trial',
  free: 'Free / ads',
}

/** The founder's pricing, or the monthly subscription that saved runs from before pricing models describe. */
export function pricingOf(m: MarketInputs): Pricing {
  if (m.pricing) return m.pricing
  return m.pricePerMonth > 0 ? { model: 'subscription', amount: m.pricePerMonth, period: 'month' } : { model: 'free', amount: 0 }
}

/** A one-time price is spread over this many months when compared with monthly prices. Hand-set. */
export const ONE_TIME_MONTHS = 12

const pos = (v: number | undefined, d: number) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : d)

/** Defaults used when a pricing field is left empty. Hand-set; shown in the form as placeholders. */
export const PRICING_DEFAULTS = { takeRate: 15, perMonth: 1, seats: 5 } as const

/**
 * Uses or orders a month when that field is empty, from how often the problem comes up, so a daily
 * problem billed per use isn't judged at one use a month. Hand-set; shown as the placeholder.
 */
export const USES_PER_MONTH: Record<Frequency, number> = { daily: 20, weekly: 4, monthly: 1, rarely: 1 }
export const usesPerMonth = (p: Pricing, f: Frequency) => pos(p.perMonth, USES_PER_MONTH[f])
/** Free-trial days that apply to this price: only subscription and per seat have them. 0 means no trial. */
export const trialDaysOf = (p: Pricing): number =>
  (p.model === 'subscription' || p.model === 'per_seat') && typeof p.trialDays === 'number' && Number.isFinite(p.trialDays) && p.trialDays > 0 ? Math.min(365, Math.round(p.trialDays)) : 0
/** Commission percent; empty means the usual 15%, and a typed 0 stays 0. */
export const feeOf = (p: Pricing) => (typeof p.takeRate === 'number' && Number.isFinite(p.takeRate) && p.takeRate >= 0 ? p.takeRate : PRICING_DEFAULTS.takeRate)

/**
 * What one buyer pays per month in the founder's currency, before the reference comparison.
 * Commission paid by the provider is invisible to the buyer, so only the order value counts.
 */
export function buyerMonthly(p: Pricing, f: Frequency = 'monthly'): number {
  switch (p.model) {
    case 'subscription':
      return p.period === 'year' ? p.amount / 12 : p.amount
    case 'one_time':
      return p.amount / ONE_TIME_MONTHS
    case 'commission': {
      const orders = usesPerMonth(p, f) * pos(p.orderValue, 0)
      return p.feePaidBy === 'buyer' ? orders * (1 + feeOf(p) / 100) : orders
    }
    case 'per_use':
      return p.amount * usesPerMonth(p, f)
    case 'per_seat':
      return p.amount * pos(p.seats, PRICING_DEFAULTS.seats)
    case 'freemium':
      return p.amount
    case 'free':
      return 0
  }
}

/**
 * Your revenue per paying buyer in the 30-day window, in the founder's currency. Free counts every
 * active user at `revenuePerUser`, so callers pass active instead of paying people for it.
 */
export function revenuePerBuyer(p: Pricing, f: Frequency = 'monthly'): number {
  switch (p.model) {
    case 'commission':
      return pos(p.orderValue, 0) * usesPerMonth(p, f) * (feeOf(p) / 100)
    case 'one_time':
      // Paid once, inside the window.
      return p.amount
    case 'free':
      return pos(p.revenuePerUser, 0)
    default:
      return buyerMonthly(p, f)
  }
}

/** Monthly-equivalent price in USD that the pay rule compares with the reference. */
export const monthlyUsd = (m: MarketInputs) => (m.pricing ? toUsd(buyerMonthly(m.pricing, m.frequency), currencyOf(m)) : Math.max(0, m.pricePerMonth))

/**
 * True when nobody is ever asked to pay: the Free model, or a run saved before pricing models with
 * no price. A paid model with no price yet is not free: it has no price to judge, so the price rule
 * stays neutral for it, as for a commission with no order value.
 */
export function isFree(m: MarketInputs): boolean {
  if (!m.pricing) return !(m.pricePerMonth > 0)
  return m.pricing.model === 'free'
}

/** A paid model whose price is still empty. The form asks for it; the price rule stays neutral meanwhile. */
export const priceMissing = (m: MarketInputs) => !isFree(m) && monthlyUsd(m) <= 0

/** Set the pricing and keep the `pricePerMonth` summary in step, rounded to cents. */
export function withPricing(m: MarketInputs, pricing: Pricing): MarketInputs {
  const next = { ...m, pricing }
  return { ...next, pricePerMonth: Math.round(monthlyUsd(next) * 100) / 100 }
}

/** The one number the price check varies: the take rate for commission, else the main amount. */
export const sweepValue = (p: Pricing) => (p.model === 'commission' ? feeOf(p) : p.amount)
export const withSweepValue = (p: Pricing, v: number): Pricing => (p.model === 'commission' ? { ...p, takeRate: v } : { ...p, amount: v })

/** Short description of the price, for the plan and the report: "S$15/month", "15% of each S$80 order". */
export function priceText(m: MarketInputs, opts: { trial?: boolean } = {}): string {
  const p = pricingOf(m)
  const c = currencyOf(m)
  switch (p.model) {
    case 'subscription':
      return `${money(p.amount, c)}/${p.period === 'year' ? 'year' : 'month'}${opts.trial !== false && trialDaysOf(p) ? `, after a ${trialDaysOf(p)}-day free trial` : ''}`
    case 'one_time':
      return `${money(p.amount, c)} once`
    case 'commission':
      return `${feeOf(p)}% of each ${money(pos(p.orderValue, 0), c)} order, paid by the ${p.feePaidBy === 'buyer' ? 'buyer' : 'provider'}`
    case 'per_use':
      return `${money(p.amount, c)} per use`
    case 'per_seat':
      return `${money(p.amount, c)} per seat/month (${pos(p.seats, PRICING_DEFAULTS.seats)} seats)`
    case 'freemium':
      return p.freeKind === 'trial' ? `free trial, then ${money(p.amount, c)}/month` : `free tier, paid plan ${money(p.amount, c)}/month`
    case 'free':
      return 'free'
  }
}

/** Typical monthly price for each buyer type, in USD. Prices are judged relative to this. */
export const REFERENCE_PRICE: Record<Buyer, number> = { consumer: 10, smb: 50, enterprise: 500, developer: 20 }
/** Typical monthly price per seat, in USD, used for per-seat pricing. */
export const SEAT_REFERENCE: Record<Buyer, number> = { consumer: 5, smb: 15, enterprise: 40, developer: 15 }

/**
 * The monthly USD price a new offer is compared with:
 * 1. what they pay today, if given;
 * 2. for commission, the order spend itself, so only a fee on top of the going rate counts against you;
 * 3. for per seat, the typical per-seat price times the seats;
 * 4. otherwise the buyer-type default.
 */
export function referencePrice(m: MarketInputs): number {
  const c = currencyOf(m)
  if (m.currentSpend && m.currentSpend > 0) return toUsd(m.currentSpend, c)
  const p = pricingOf(m)
  if (p.model === 'commission' && pos(p.orderValue, 0) > 0) return toUsd(pos(p.orderValue, 0) * usesPerMonth(p, m.frequency), c)
  if (p.model === 'per_seat') return SEAT_REFERENCE[m.buyer] * pos(p.seats, PRICING_DEFAULTS.seats)
  return REFERENCE_PRICE[m.buyer]
}

/**
 * For a commission, "they pay today" replaces the order spend as the price everything is compared with.
 * If it is far from what the orders add up to (order value × orders a month), the buyer looks several
 * times dearer than they are: a saved TrustMop run had $11 against $40 of orders and was judged 4.2 times
 * the going rate. Returned in the founder's currency, only when the two differ by more than a factor of 2.
 */
export function spendMismatch(m: MarketInputs): { entered: number; orders: number; ratio: number } | undefined {
  const p = pricingOf(m)
  if (p.model !== 'commission' || !(m.currentSpend && m.currentSpend > 0)) return undefined
  const order = pos(p.orderValue, 0)
  if (order <= 0) return undefined
  const orders = order * usesPerMonth(p, m.frequency)
  const ratio = m.currentSpend / orders
  return ratio < 0.5 || ratio > 2 ? { entered: m.currentSpend, orders, ratio } : undefined
}

/** Where the reference came from, in plain words. */
export function referenceSource(m: MarketInputs): string {
  if (m.currentSpend && m.currentSpend > 0) return 'what they pay today'
  const p = pricingOf(m)
  if (p.model === 'commission' && pos(p.orderValue, 0) > 0) return 'the order spend without your fee'
  if (p.model === 'per_seat') return `a typical ${BUYER_LABEL[m.buyer].toLowerCase()} per-seat price`
  return `a typical ${BUYER_LABEL[m.buyer].toLowerCase()} price`
}

/** One fixed seed for every idea, so two briefs differ only by their modelled inputs. */
export const BASE_SEED = 20261204

export const DEFAULT_MARKET: MarketInputs = { buyer: 'consumer', pricePerMonth: 10, frequency: 'weekly', trustRisk: false }

/* ------------------------------------------------------------------ Rules */

type Offsets = Partial<Record<Transition, number>>

export const FREQUENCY: Record<Frequency, Offsets> = {
  daily: { try: 0.3, adopt: 0.3, lapse: -0.4 },
  weekly: {},
  monthly: { try: -0.3, adopt: -0.3, lapse: 0.4 },
  rarely: { try: -0.8, adopt: -0.7, lapse: 0.9, pay: -0.5 },
}

export const BUYER: Record<Buyer, Offsets> = {
  consumer: {},
  smb: { aware: -0.2, churn: -0.2 },
  // Longer buying cycles: fewer starts inside 30 days, but stickier once in.
  enterprise: { aware: -0.5, try: -0.6, churn: -0.5 },
  developer: { pay: -0.5 },
}

/** The single on/off trust answer, used when no kinds are picked. */
export const TRUST_RISK: Offsets = { try: -0.5, dropTrial: 0.3 }
/** Per kind of trust risk. Several kinds add up, then the caps below apply. */
export const TRUST_KIND: Record<TrustKind, Offsets> = {
  money: { try: -0.3, dropTrial: 0.15 },
  home: { try: -0.5, dropTrial: 0.3 },
  children: { try: -0.6, dropTrial: 0.3 },
  health: { try: -0.4, dropTrial: 0.25 },
  data: { try: -0.2, dropTrial: 0.1 },
}
export const TRUST_CAP = { try: -1, dropTrial: 0.6 } as const

export const PAIN: Record<Pain, Offsets> = {
  low: { try: -0.4, adopt: -0.2 },
  medium: {},
  high: { try: 0.4, adopt: 0.2 },
}
// Hard to switch: fewer start, but those who do are stickier.
export const SWITCHING: Record<Switching, Offsets> = {
  easy: { try: 0.2 },
  some: {},
  hard: { try: -0.4, adopt: -0.2, churn: -0.2 },
}
export const CHANNEL: Record<Channel, Offsets> = {
  unsure: {},
  warm: { aware: 0.2, try: 0.2 },
  community: { aware: 0.3 },
  // More people hear about it, but colder leads start less often.
  paid: { aware: 0.5, try: -0.2 },
  sales: { aware: -0.2, try: 0.4 },
}

/** Free: easier to start, and nobody moves to paying. */
export const FREE: Offsets = { try: 0.4, pay: -4 }
/** Freemium: easier to start; a free tier keeps many on the free plan, a trial much less so. */
export const FREEMIUM: Record<'tier' | 'trial', Offsets> = { tier: { try: 0.4, pay: -0.8 }, trial: { try: 0.3, pay: -0.2 } }
/** Log-odds per doubling of price over the reference, with floors and ceilings. */
export const PRICE_RULE = { payPerDoubling: -0.6, payMin: -2.5, payMax: 0.6, tryPerDoubling: -0.3, tryMin: -1.5, tryMax: 0.3 } as const
/** Every transition's total market offset stays inside this range. */
export const MARKET_CAP = { min: -4, max: 1.5 } as const

/** Trust offsets: the picked kinds, or the single on/off answer. */
export function trustOffsets(m: MarketInputs): Offsets {
  if (!m.trustKinds) return m.trustRisk ? TRUST_RISK : {}
  const out: Offsets = {}
  for (const k of m.trustKinds) for (const [t, v] of Object.entries(TRUST_KIND[k] ?? {}) as Array<[Transition, number]>) out[t] = (out[t] ?? 0) + v
  if (out.try !== undefined) out.try = Math.max(TRUST_CAP.try, out.try)
  if (out.dropTrial !== undefined) out.dropTrial = Math.min(TRUST_CAP.dropTrial, out.dropTrial)
  return out
}

/** The price part of the market offsets. */
export function priceOffsets(m: MarketInputs): Offsets {
  const p = pricingOf(m)
  if (isFree(m)) return FREE
  const monthly = monthlyUsd(m)
  // Commission with no order value yet: nothing to compare, so the price rule stays neutral.
  if (monthly <= 0) return {}
  const r = Math.log2(monthly / referencePrice(m))
  const P = PRICE_RULE
  const out: Offsets = { pay: Math.max(P.payMin, Math.min(P.payMax, P.payPerDoubling * r)), try: Math.max(P.tryMin, Math.min(P.tryMax, P.tryPerDoubling * r)) }
  if (p.model === 'freemium') {
    const f = FREEMIUM[p.freeKind === 'trial' ? 'trial' : 'tier']
    out.try = (out.try ?? 0) + (f.try ?? 0)
    out.pay = (out.pay ?? 0) + (f.pay ?? 0)
  }
  return out
}

/**
 * Log-odds offsets per transition from the structured market inputs.
 * These are hand-set assumptions, not fitted values. The default inputs give all zeros.
 */
export function marketOffsets(m: MarketInputs): Offsets {
  const out: Offsets = {}
  const add = (o: Offsets) => {
    for (const [t, v] of Object.entries(o) as Array<[Transition, number]>) out[t] = (out[t] ?? 0) + v
  }
  add(FREQUENCY[m.frequency])
  add(BUYER[m.buyer])
  add(trustOffsets(m))
  add(PAIN[m.pain ?? 'medium'] ?? {})
  add(SWITCHING[m.switching ?? 'some'] ?? {})
  add(CHANNEL[m.channel ?? 'unsure'] ?? {})
  add(priceOffsets(m))
  for (const t of Object.keys(out) as Transition[]) out[t] = Math.max(MARKET_CAP.min, Math.min(MARKET_CAP.max, out[t]!))
  return out
}

/* ------------------------------------------------------------------ Supply side */

/**
 * Hand-set rules for the supply side. Providers come from a pool of `poolPerNeeded` × needed people,
 * join at a daily rate set by readiness that rises with demand, and leave faster while demand is thin.
 * Coverage is signed-up providers over needed, capped at 1. Thin coverage means fewer starts and
 * more first-try drop-offs, because a customer who can't get served doesn't come back.
 */
export const SUPPLY_RULE = {
  poolPerNeeded: 3,
  join: { keen: 0.04, some: 0.02, hard: 0.008 } as Record<SupplyReadiness, number>,
  /** Join rate multiplier per unit of demand active share. */
  demandPull: 3,
  leaveBase: 0.01,
  /** Extra daily leave rate when demand is below `thinDemand` active share. */
  leaveThin: 0.04,
  thinDemand: 0.1,
  /** try += tryWeight × ln(coverage); adopt and dropTrial move by adoptWeight × (1 − coverage). */
  tryWeight: 0.6,
  adoptWeight: 1,
  minCoverage: 0.05,
  /** Join rate falls this much per point of provider-paid commission above the usual 15%, down to `feeFloor`. */
  feePerPoint: 0.03,
  feeFloor: 0.3,
} as const

/** Commission percent the providers pay, or 0 when the buyer pays it or the model isn't commission. */
export function providerFee(m: MarketInputs): number {
  const p = pricingOf(m)
  return p.model === 'commission' && p.feePaidBy !== 'buyer' ? feeOf(p) : 0
}

export const supplyCoverage = (s: Supply, signedUp: number) => Math.max(SUPPLY_RULE.minCoverage, Math.min(1, signedUp / Math.max(1, s.needed)))

/** Demand offsets from coverage. Zero when fully covered. */
export function supplyOffsets(coverage: number): Offsets {
  const R = SUPPLY_RULE
  const gap = 1 - coverage
  return { try: R.tryWeight * Math.log(coverage), adopt: -R.adoptWeight * gap, dropTrial: R.adoptWeight * gap }
}

/** Next day's signed-up providers, as an expected value so it uses no random draws. */
export function stepSupply(s: Supply, signedUp: number, demandActive: number, providerFeePct = 0): number {
  const R = SUPPLY_RULE
  const pool = Math.max(0, R.poolPerNeeded * s.needed - signedUp)
  // A commission the providers pay above the usual rate makes fewer of them sign up.
  const fee = Math.max(R.feeFloor, 1 - R.feePerPoint * Math.max(0, providerFeePct - PRICING_DEFAULTS.takeRate))
  const join = (R.join[s.readiness] ?? R.join.some) * (1 + R.demandPull * demandActive) * fee * pool
  const leave = (R.leaveBase + R.leaveThin * Math.max(0, 1 - demandActive / R.thinDemand)) * signedUp
  return Math.max(0, signedUp + join - leave)
}

/* ------------------------------------------------------------------ Labels */

export const BUYER_LABEL: Record<Buyer, string> = { consumer: 'Consumer', smb: 'Small biz', enterprise: 'Enterprise', developer: 'Developer' }
export const FREQUENCY_LABEL: Record<Frequency, string> = { daily: 'Daily', weekly: 'Weekly', monthly: 'Monthly', rarely: 'Rarely' }
export const PAIN_LABEL: Record<Pain, string> = { low: 'Mild', medium: 'Real', high: 'Urgent' }
export const SWITCHING_LABEL: Record<Switching, string> = { easy: 'Easy', some: 'Some effort', hard: 'Hard' }
export const CHANNEL_LABEL: Record<Channel, string> = { unsure: 'Not sure', warm: 'Own network', community: 'Communities', paid: 'Paid ads', sales: 'Direct sales' }
export const TRUST_LABEL: Record<TrustKind, string> = { money: 'Money', home: 'Home access', children: 'Children', health: 'Health', data: 'Personal data' }
/** The market inputs the simulation reads. `regulated` is display only, so changing it never marks a run or price check out of date. */
export function simMarket(m: MarketInputs): MarketInputs {
  if (!m.regulated && !m.reference) return m
  const { regulated: _r, reference: _ref, ...rest } = m
  return rest
}

export const REGULATED_LABEL: Record<Regulated, string> = { tobacco: 'Tobacco or vapes', alcohol: 'Alcohol', gambling: 'Gambling', medicine: 'Medicine or supplements', finance: 'Loans, investing or crypto', weapons: 'Weapons', adult: 'Adult content' }
export const READINESS_LABEL: Record<SupplyReadiness, string> = { keen: 'Easy to sign up', some: 'Some effort', hard: 'Hard to sign up' }
