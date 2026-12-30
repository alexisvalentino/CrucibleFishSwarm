import { DRIVERS } from './drivers'
import { quotedAction } from './actions'
import {
  BUYER, BUYER_LABEL, CHANNEL, CHANNEL_LABEL, FREE, FREEMIUM, FREQUENCY, FREQUENCY_LABEL, MARKET_CAP, ONE_TIME_MONTHS, PAIN, PAIN_LABEL,
  PRICE_RULE, PRICING_DEFAULTS, PRICING_LABEL, READINESS_LABEL, REFERENCE_PRICE, SEAT_REFERENCE, SUPPLY_RULE, SWITCHING, SWITCHING_LABEL,
  TRUST_CAP, TRUST_KIND, TRUST_LABEL, TRUST_RISK, USD_PER_UNIT, currencyOf, isFree, marketOffsets, monthlyUsd, priceText, pricingOf,
  referencePrice, referenceSource, trustOffsets,
  type Buyer, type Channel, type Frequency, type Pain, type Switching, type TrustKind,
} from './market'
import { ASSUMPTION_DRAWS, NEIGHBOURS, RATE_UNCERTAINTY, SEGMENT_MIX, TARGET, VERDICT_RULES, WOM_WEIGHTS } from './simulate'
import { SEGMENTS, TRANSITIONS, type RunConfig, type Transition } from './types'

/**
 * Where a number comes from.
 * - assumption: hand-set by us to give plausible behaviour, not fitted to data.
 * - input: set by the founder in the brief, a slider or an accepted evidence fact.
 * - ai: proposed by the AI review for this run, bounded to ±1 log-odds.
 */
export type Provenance = 'assumption' | 'input' | 'ai'

export interface Assumption {
  group: string
  name: string
  value: string
  source: Provenance
  /** What the number does, in plain words. */
  note: string
}

export const TRANSITION_LABEL: Record<Transition, string> = {
  aware: 'Hears about it',
  try: 'Tries it',
  adopt: 'Trial → regular use',
  dropTrial: 'Gives up during trial',
  pay: 'Starts paying',
  lapse: 'Stops using (unpaid)',
  churn: 'Cancels (paid)',
  leave: 'Leaves for good',
  winback: 'Comes back',
}

const pctDay = (p: number) => `${(p * 100).toFixed(1)}% / day`
const round2 = (v: number) => Math.round(v * 100) / 100
const SEAT_REFERENCE_TEXT = `seat reference ${Object.entries(SEAT_REFERENCE).map(([b, v]) => `${BUYER_LABEL[b as Buyer]} $${v}`).join(', ')}`
const lo = (v: number) => `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(2)}`
const offsets = (o: Partial<Record<Transition, number>>) =>
  Object.entries(o)
    .map(([t, v]) => `${TRANSITION_LABEL[t as Transition].toLowerCase()} ${lo(v!)}`)
    .join(', ') || 'no change'

/**
 * Every number the simulation uses, with where it comes from. Built from the live
 * constants, so the table cannot drift from the code. Almost every row says
 * "assumption": the rates are hand-set, not fitted to real launches.
 */
export function assumptionsFor(config: Omit<RunConfig, 'priors'> & { hasPriors?: boolean; priors?: unknown }): Assumption[] {
  const out: Assumption[] = []
  if (config.hasPriors || config.priors) {
    out.push({
      group: 'Starting states',
      name: 'Customer data',
      value: 'Profiles start from your grouped customer counts',
      source: 'input',
      note: 'Your uploaded file sets where each profile starts (aware, trying, using, paying). The daily rates below still apply from there.',
    })
  }
  for (const t of TRANSITIONS) {
    out.push({
      group: 'Daily base rates',
      name: TRANSITION_LABEL[t],
      value: pctDay(TARGET[t]),
      source: 'assumption',
      note: 'Average chance per day at default settings, before word of mouth and market inputs.',
    })
  }
  out.push({
    group: 'Daily base rates',
    name: 'How unsure these rates are',
    value: `±${RATE_UNCERTAINTY} log-odds each, ${ASSUMPTION_DRAWS} redraws`,
    source: 'assumption',
    note: 'Each rate is redrawn this many times within this margin (about ×0.67 to ×1.5 on the odds) to give the "if the rates are off" range. The margin itself is a guess.',
  })

  const m = config.market
  if (m) {
    const p = pricingOf(m)
    const cur = currencyOf(m)
    const yours = 'Your answer. The effect sizes are assumptions.'
    out.push({ group: 'Market inputs', name: 'Who pays', value: `${BUYER_LABEL[m.buyer]}: ${offsets(BUYER[m.buyer as Buyer])}`, source: 'input', note: yours })
    out.push({ group: 'Market inputs', name: 'How often', value: `${FREQUENCY_LABEL[m.frequency]}: ${offsets(FREQUENCY[m.frequency as Frequency])}`, source: 'input', note: yours })
    out.push({
      group: 'Market inputs',
      name: 'Price',
      value: isFree(m) ? `${PRICING_LABEL[p.model]}: free` : `${PRICING_LABEL[p.model]}, ${priceText(m)} ≈ $${round2(monthlyUsd(m))}/month vs $${round2(referencePrice(m))} reference`,
      source: 'input',
      note: `Your price, turned into a monthly US-dollar figure and compared with ${referenceSource(m)}${m.currentSpend ? '' : ', which is an assumption'}.`,
    })
    if (cur !== 'USD') out.push({ group: 'Market inputs', name: 'Currency', value: `${cur}: 1 ${cur} = $${USD_PER_UNIT[cur]}`, source: 'assumption', note: 'Fixed rate in the app, not looked up live. Only used to compare prices.' })
    out.push({ group: 'Market inputs', name: 'Trust risk', value: m.trustKinds ? (m.trustKinds.length ? `${m.trustKinds.map((k) => TRUST_LABEL[k]).join(', ')}: ${offsets(trustOffsets(m))}` : 'none') : m.trustRisk ? offsets(TRUST_RISK) : 'off', source: 'input', note: yours })
    if (m.pain) out.push({ group: 'Market inputs', name: 'How painful the problem is', value: `${PAIN_LABEL[m.pain]}: ${offsets(PAIN[m.pain])}`, source: 'input', note: yours })
    if (m.switching) out.push({ group: 'Market inputs', name: 'Switching effort', value: `${SWITCHING_LABEL[m.switching]}: ${offsets(SWITCHING[m.switching])}`, source: 'input', note: yours })
    if (m.channel) out.push({ group: 'Market inputs', name: 'How you reach people', value: `${CHANNEL_LABEL[m.channel]}: ${offsets(CHANNEL[m.channel])}`, source: 'input', note: yours })
    if (m.supply) out.push({ group: 'Market inputs', name: 'Providers (supply side)', value: `${m.supply.atStart} of ${m.supply.needed} needed at the start, ${READINESS_LABEL[m.supply.readiness].toLowerCase()}`, source: 'input', note: 'Your answer. How providers join and leave is an assumption; see Market rules.' })
    out.push({ group: 'Market inputs', name: 'Combined market effect', value: offsets(marketOffsets(m)), source: 'input', note: `Total log-odds change from the answers above, capped at ${MARKET_CAP.min} to +${MARKET_CAP.max}.` })
  }
  out.push({
    group: 'Market rules',
    name: 'Price effect',
    value: `pay ${lo(PRICE_RULE.payPerDoubling)}, try ${lo(PRICE_RULE.tryPerDoubling)} per doubling`,
    source: 'assumption',
    note: `Each doubling over the reference price. Capped at pay ${lo(PRICE_RULE.payMin)}…${lo(PRICE_RULE.payMax)}. Free: ${offsets(FREE)}.`,
  })
  out.push({
    group: 'Market rules',
    name: 'Reference prices',
    value: Object.entries(REFERENCE_PRICE).map(([b, v]) => `${BUYER_LABEL[b as Buyer]} $${v}`).join(', '),
    source: 'assumption',
    note: 'Used when you leave "They pay today" empty. Per seat uses a per-seat price instead; commission compares with the order spend itself.',
  })
  out.push({
    group: 'Market rules',
    name: 'Pricing models',
    value: `one-time ÷ ${ONE_TIME_MONTHS} months; yearly ÷ 12; per use × uses a month; per seat × seats (${SEAT_REFERENCE_TEXT}); commission: buyer feels the fee only if they pay it`,
    source: 'assumption',
    note: `Every model becomes one monthly figure for the price effect. Free tier: ${offsets(FREEMIUM.tier)}. Free trial (freemium): ${offsets(FREEMIUM.trial)}. A subscription or per-seat trial of N days stops anyone paying until N days after their first try, and changes no other rate. Empty fields use ${PRICING_DEFAULTS.takeRate}% take rate, ${PRICING_DEFAULTS.perMonth} use a month, ${PRICING_DEFAULTS.seats} seats.`,
  })
  out.push({
    group: 'Market rules',
    name: 'Trust risk by kind',
    value: (Object.keys(TRUST_KIND) as TrustKind[]).map((k) => `${TRUST_LABEL[k]} ${offsets(TRUST_KIND[k])}`).join('; '),
    source: 'assumption',
    note: `Kinds add up, capped at try ${lo(TRUST_CAP.try)} and drop after trying +${TRUST_CAP.dropTrial}. With only the on/off answer: ${offsets(TRUST_RISK)}.`,
  })
  out.push({
    group: 'Market rules',
    name: 'Pain, switching, reach',
    value: `pain ${(Object.keys(PAIN) as Pain[]).map((k) => `${PAIN_LABEL[k]} ${offsets(PAIN[k])}`).join(', ')}; switching ${(Object.keys(SWITCHING) as Switching[]).map((k) => `${SWITCHING_LABEL[k]} ${offsets(SWITCHING[k])}`).join(', ')}; reach ${(Object.keys(CHANNEL) as Channel[]).map((k) => `${CHANNEL_LABEL[k]} ${offsets(CHANNEL[k])}`).join(', ')}`,
    source: 'assumption',
    note: 'Left empty, each counts as the middle answer and changes nothing.',
  })
  if (m?.supply) {
    const R = SUPPLY_RULE
    out.push({
      group: 'Market rules',
      name: 'Supply side',
      value: `join ${pctDay(R.join.keen)} / ${pctDay(R.join.some)} / ${pctDay(R.join.hard)} of a pool of ${R.poolPerNeeded}× needed; leave ${pctDay(R.leaveBase)}, +${pctDay(R.leaveThin)} while under ${R.thinDemand * 100}% of customers are active`,
      source: 'assumption',
      note: `More active customers bring providers in faster (×${1 + R.demandPull} at 100%). Each point of provider-paid commission above ${PRICING_DEFAULTS.takeRate}% cuts joining ${R.feePerPoint * 100}%. Below full coverage, customers start less (try ${R.tryWeight} × ln coverage) and drop more after trying.`,
    })
  }

  for (const d of DRIVERS.slice(0, config.depth)) {
    const s = config.sensitivity[d.id] ?? 1
    out.push({
      group: 'Drivers',
      name: d.label,
      value: `${offsets(Object.fromEntries(Object.entries(d.effects).filter(([k]) => (TRANSITIONS as readonly string[]).includes(k))) as Partial<Record<Transition, number>>)}${s !== 1 ? ` × ${s.toFixed(1)}` : ''}`,
      source: s !== 1 ? 'input' : 'assumption',
      note: s !== 1 ? 'Strength changed by you or an accepted evidence fact. The base effect is an assumption.' : 'Log-odds effect at strength 1, weighted by each profile’s traits.',
    })
  }

  for (const seg of SEGMENTS) {
    const x = SEGMENT_MIX[seg]
    out.push({
      group: 'Segments',
      name: seg,
      value: `${Math.round(x.share * 100)}% · need ${x.t.need}, price sens. ${x.t.priceSensitivity}, trust need ${x.t.trustNeed}`,
      source: 'assumption',
      note: 'Fictional group. Traits are not taken from demographic data.',
    })
    const adj = config.segmentAdjust?.[seg]
    if (adj && Object.values(adj).some((v) => v)) {
      out.push({ group: 'Segments', name: `${seg} (AI review)`, value: offsets(Object.fromEntries(Object.entries(adj).filter(([, v]) => v)) as Partial<Record<Transition, number>>), source: 'ai', note: 'Proposed by the AI review for this run. Clamped to ±1, at most 3 changes.' })
    }
  }

  out.push({
    group: 'Word of mouth',
    name: 'Neighbours',
    value: `${NEIGHBOURS} per profile`,
    source: 'assumption',
    note: '4 nearby and 2 random links. The network is generated, not observed.',
  })
  out.push({
    group: 'Word of mouth',
    name: 'Peer weights',
    value: `hear ${lo(WOM_WEIGHTS.aware)}, try ${lo(WOM_WEIGHTS.tryPositive)} / ${lo(-WOM_WEIGHTS.tryFriction)}, leave ${lo(WOM_WEIGHTS.lossFriction)}`,
    source: 'assumption',
    note: 'Log-odds when every neighbour is active (or has stopped).',
  })

  const R = VERDICT_RULES
  out.push({
    group: 'Recommendation rules',
    name: 'Thresholds',
    value: `PROTOTYPE ≥ ${R.prototypeP50 * 100}% with band ≤ ${R.wideBand * 100} pts · TRIM < ${R.trimP50 * 100}% · climbing > ${(R.climbingSlope * 700).toFixed(1)} pts/week`,
    source: 'assumption',
    note: 'Fixed rules that pick the action. Not yet checked against real launches.',
  })
  return out
}

export const PROVENANCE_LABEL: Record<Provenance, string> = {
  assumption: 'Assumption',
  input: 'Your input',
  ai: 'AI review',
}

export interface EvidenceLabel {
  /** The strongest source behind the number: AI beats hand-set. */
  source: Provenance
  /** Short label shown beside the number. */
  label: string
  /** One or two sentences on what the number rests on, for a tooltip. */
  detail: string
}

/**
 * What the headline result (P50, its range and the action) rests on. Every run uses the hand-set
 * rates and your answers; an AI review may be added on top. The label names which, and the detail
 * says the rates are still hand-set.
 */
export function headlineEvidence(config: { segmentAdjust?: RunConfig['segmentAdjust'] }): EvidenceLabel {
  const ai = Object.values(config.segmentAdjust ?? {}).some((t) => t && Object.values(t).some((v) => v))
  if (ai)
    return {
      source: 'ai',
      label: 'Hand-set + AI review',
      detail: 'Hand-set rules with changes proposed by the AI review (at most 3 per group, each within ±1). Nothing here is measured.',
    }
  return {
    source: 'assumption',
    label: 'Hand-set rules',
    detail: 'Hand-set rules plus your answers. Nothing here is measured.',
  }
}

/**
 * One line on the assumption range: the day-30 range when the hand-set rates are redrawn, and how often
 * the action stays the same. Undefined for runs saved before the range existed.
 */
export function rangeText(r: { verdict: { action: string }; assumptionRange?: { p10: number; p90: number; draws: number; actions: Partial<Record<string, number>> } }): string | undefined {
  const a = r.assumptionRange
  if (!a) return undefined
  const pc = (v: number) => `${(v * 100).toFixed(1)}%`
  const same = a.actions[r.verdict.action] ?? 0
  const other = Object.entries(a.actions)
    .filter(([k]) => k !== r.verdict.action)
    .sort((x, y) => (y[1] ?? 0) - (x[1] ?? 0))[0]
  const flip =
    same === a.draws
      ? 'the action stays the same in all of them'
      : `the action stays ${quotedAction(r.verdict.action)} in only ${same} of ${a.draws}${other ? ` and is ${quotedAction(other[0])} in ${other[1]}` : ''}`
  return `If the hand-set rates are each off by up to about ×1.5, day-30 active lands between ${pc(a.p10)} and ${pc(a.p90)} across ${a.draws} redraws, and ${flip}.`
}

export type Risk = 'high' | 'medium' | 'low'

export interface RiskRow {
  rate: Transition
  name: string
  /** Day-30 P50 with the rate moved down and up by the uncertainty margin. */
  low: number
  high: number
  /** Largest move of the day-30 P50 either way, in share points (0.05 = 5 points). */
  swing: number
  /** An action this rate's margin can produce that differs from the run's, if any. */
  flipsTo?: string
  risk: Risk
  /** What the rate rests on for this run. */
  evidence: string
  /** The cheapest real test that would show this rate is wrong. */
  test: string
}

/**
 * The cheapest real check for each rate. Each is something a founder can count in a week or two
 * without building the product, and each counts the one step the rate stands for.
 */
const CHEAPEST_TEST: Record<Transition, string> = {
  aware: 'Post it in 2 or 3 places your users already read and count how many people reach the page in 7 days.',
  try: 'Put up a landing page with one clear start button and count what share of visitors click it.',
  adopt: 'Give 10 people the first version or a hand-run stand-in and count how many use it again in their second week.',
  dropTrial: 'Watch 5 people try it for the first time and note where each one stops or asks for help.',
  pay: 'Ask the people still using it after a week to pay, with a real payment link, and count who does.',
  lapse: 'Message unpaid users after 14 days and count how many still used it in the last week.',
  churn: 'Count how many of your first paying customers cancel or fail to renew within the first month.',
  leave: 'Ask the people who stopped whether they would try a fixed version, and count the ones who say no.',
  winback: 'Send one "we fixed it" message to people who stopped and count how many come back within a week.',
}

/**
 * At or above this many points of swing, a rate is high risk even if the action holds. Below the
 * medium mark the rate barely moves the result. Hand-set, like the margin itself.
 */
export const RISK_POINTS = { high: 0.05, medium: 0.02 }

/**
 * Which hand-set rate the result depends on most, with the cheapest test that would prove it wrong.
 * Built from the run's own rate swing, so it is ranked for this idea. A rate is high risk when its
 * margin moves day-30 active by 5 points or more, or by 2 or more and changes the action. A flip from
 * a smaller move is medium: the result is sitting on a threshold. Undefined for runs saved before the
 * rate swing existed.
 */
export function riskRegister(r: {
  verdict: { action: string }
  final: { p50: number }
  config: { segmentAdjust?: RunConfig['segmentAdjust'] }
  rateSwing?: { rate: Transition; low: { p50: number; action: string }; high: { p50: number; action: string } }[]
}): RiskRow[] | undefined {
  if (!r.rateSwing) return undefined
  const ai = Object.values(r.config.segmentAdjust ?? {}).some((t) => t && Object.values(t).some((v) => v))
  const rows = r.rateSwing.map((s): RiskRow => {
    // Rounded to 0.01 points, so an exact 5-point move (0.24 − 0.19 is 0.0499… in floating point) counts as 5.
    const swing = Math.round(Math.max(Math.abs(s.low.p50 - r.final.p50), Math.abs(s.high.p50 - r.final.p50)) * 1e4) / 1e4
    const flipsTo = [s.low.action, s.high.action].find((a) => a !== r.verdict.action)
    // A flip from a tiny move only means the result sits on a threshold, so it needs a real swing too.
    const risk: Risk =
      swing >= RISK_POINTS.high || (flipsTo && swing >= RISK_POINTS.medium) ? 'high' : swing >= RISK_POINTS.medium || flipsTo ? 'medium' : 'low'
    const parts = ['Hand-set, not fitted to real launches.']
    if (ai) parts.push('The AI review may have moved it for some groups.')
    return { rate: s.rate, name: TRANSITION_LABEL[s.rate], low: s.low.p50, high: s.high.p50, swing, flipsTo, risk, evidence: parts.join(' '), test: CHEAPEST_TEST[s.rate] }
  })
  const order: Record<Risk, number> = { high: 0, medium: 1, low: 2 }
  return rows.sort((a, b) => order[a.risk] - order[b.risk] || b.swing - a.swing)
}

/**
 * About how many days each cheapest test takes to give a count, including the wait for people to
 * act. Hand-set from the tests' own wording: watching 5 people is an afternoon, a renewal needs a month.
 */
export const TEST_DAYS: Record<Transition, number> = {
  aware: 7,
  try: 3,
  adopt: 14,
  dropTrial: 1,
  pay: 7,
  lapse: 14,
  churn: 30,
  leave: 2,
  winback: 7,
}

export interface TestFirstRow {
  rate: Transition
  name: string
  /** About how many days the cheapest test takes. */
  days: number
  /** Swing in share points, doubled when the rate's margin changes the action, per day of testing. */
  score: number
  reason: string
  test: string
}

/**
 * The guesses worth testing first: how much each one moves the call, per day its cheapest test takes.
 * A rate that can change the action counts double, because that is the decision the test is for.
 * Low-risk rates are left out. A rough value-of-information order built from the risk register's
 * own swings, so it runs no new simulation.
 */
export function testFirst(rows: RiskRow[] | undefined, limit = 3): TestFirstRow[] {
  if (!rows) return []
  return rows
    .filter((x) => x.risk !== 'low')
    .map((x): TestFirstRow => {
      const days = TEST_DAYS[x.rate]
      const pts = (x.swing * 100).toFixed(1)
      const moves = x.flipsTo ? `Can change the call to ${quotedAction(x.flipsTo)} and moves day-30 active by up to ${pts} points` : `Moves day-30 active by up to ${pts} points`
      return { rate: x.rate, name: x.name, days, score: (x.swing * (x.flipsTo ? 2 : 1)) / days, reason: `${moves}. The test takes about ${days === 1 ? 'a day' : `${days} days`}.`, test: x.test }
    })
    .sort((a, b) => b.score - a.score || a.days - b.days)
    .slice(0, limit)
}

/** Driver effects are always hand-set: no AI review changes how strong a driver is. */
export const DRIVER_EVIDENCE: EvidenceLabel = {
  source: 'assumption',
  label: 'Hand-set',
  detail: 'Each driver’s strength is hand-set, not measured.',
}