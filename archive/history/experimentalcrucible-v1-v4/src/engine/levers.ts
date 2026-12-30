import {
  BUYER_LABEL,
  CHANNEL_LABEL,
  FREQUENCY_LABEL,
  PAIN_LABEL,
  SWITCHING_LABEL,
  pricingOf,
  priceText,
  sweepValue,
  withPricing,
  withSweepValue,
  type Channel,
  type MarketInputs,
  type Pain,
  type Switching,
} from './market'
import { candidatePrices } from './pricing'
import { quantile } from './rng'
import { activeShare, bandWidth, decideVerdict, seedFor, simulateOnce, VERDICT_RULES } from './simulate'
import type { ActionChanges, ActionLever, EnsembleResult, InputSwing, RunConfig, Verdict } from './types'
import { ACTION_NAME, ACTION_RANK } from './actions'

const pct = (v: number) => `${(v * 100).toFixed(1)}%`
const pts = (v: number) => `${(v * 100).toFixed(1)} pts`
const n = (v: Verdict) => `“${ACTION_NAME[v]}”`

/** The action the same seeds give for `config`, from base runs only (drivers don't change the action). */
export function actionOf(config: RunConfig): { action: Verdict; p50: number } {
  const n = config.profiles
  const runs = Array.from({ length: config.seeds }, (_, i) => simulateOnce(config, seedFor(config.baseSeed, i)))
  const at = (d: number) => runs.map((r) => activeShare(r.counts[d], n))
  const end = at(config.days)
  const p50 = quantile(end, 0.5)
  const final = { p10: quantile(end, 0.1), p50, p90: quantile(end, 0.9), day7: 0, slope: (p50 - quantile(at(Math.max(0, config.days - 7)), 0.5)) / 7 }
  return { action: decideVerdict(final, [], n).action, p50 }
}

/**
 * How far the result sits from each threshold that would change the action. Read straight from
 * VERDICT_RULES, so it always matches the rule that picked the action.
 */
export function thresholdNotes(final: EnsembleResult['final'], action: Verdict, profiles?: number): string[] {
  const R = VERDICT_RULES
  // The same width the action was picked on: the profile-count spread is taken out.
  const width = bandWidth(final, profiles)
  const out: string[] = []
  const band = `Leaving out the spread the profile count alone causes, the runs disagree by ${pts(width)}`
  switch (action) {
    case 'PROTOTYPE':
      out.push(`The median is ${pct(final.p50)}, ${pts(final.p50 - R.prototypeP50)} above the ${pct(R.prototypeP50)} needed for ${n('PROTOTYPE')}. Below that it becomes ${n('HOLD')}, ${n('WAIT BEFORE PIVOT')} or ${n('TRIM')}.`)
      out.push(`${band}. Past ${pts(R.wideBand)} the seeds disagree too much and it becomes ${n('TEST FIRST')}.`)
      break
    case 'TEST FIRST':
      out.push(`${band}, more than the ${pts(R.wideBand)} allowed. Every other action needs the runs to agree more first, usually with inputs that make the outcome less uncertain.`)
      break
    case 'TRIM':
      out.push(`The median is ${pct(final.p50)}, ${pts(R.trimP50 - final.p50)} short of the ${pct(R.trimP50)} that lifts it out of ${n('TRIM')}, to ${n('HOLD')} or ${n('WAIT BEFORE PIVOT')}.`)
      break
    case 'WAIT BEFORE PIVOT':
    case 'HOLD': {
      out.push(`The median is ${pct(final.p50)}. Below ${pct(R.trimP50)} it becomes ${n('TRIM')}; at ${pct(R.prototypeP50)} or more, with a band of ${pts(R.wideBand)} or less, it becomes ${n('PROTOTYPE')}.`)
      const perWeek = final.slope * 7
      const limit = R.climbingSlope * 7
      out.push(
        action === 'WAIT BEFORE PIVOT'
          ? `Adoption is still climbing (+${pts(perWeek)} a week). If it flattens below +${pts(limit)} a week the action becomes ${n('HOLD')}.`
          : `Adoption has flattened (${perWeek >= 0 ? '+' : ''}${pts(perWeek)} a week). If it climbs faster than +${pts(limit)} a week the action becomes ${n('WAIT BEFORE PIVOT')}.`,
      )
      break
    }
  }
  return out
}

/** One try of a changed input on the same seeds. Shared by the levers and the go options, so each candidate runs once. */
interface Tried {
  v: number
  market: MarketInputs
  action: Verdict
  p50: number
}

/** Every candidate price except the current one, each run once. Free ideas have none. */
function priceTries(config: RunConfig, m: MarketInputs): Tried[] {
  const p = pricingOf(m)
  if (p.model === 'free') return []
  const now = sweepValue(p)
  return candidatePrices(m)
    .filter((v) => Math.abs(v - now) > 1e-9)
    .map((v) => {
      const market = withPricing(m, withSweepValue(p, v))
      return { v, market, ...actionOf({ ...config, market }) }
    })
}

/** Every other real channel, each run once. */
function channelTries(config: RunConfig, m: MarketInputs): Array<Tried & { c: Channel }> {
  const now = m.channel ?? 'unsure'
  return (Object.keys(CHANNEL_LABEL) as Channel[])
    .filter((c) => c !== now && c !== 'unsure')
    .map((c, v) => {
      const market = { ...m, channel: c }
      return { c, v, market, ...actionOf({ ...config, market }) }
    })
}

/** The smallest price move in each direction that changes the action. */
function priceLevers(m: MarketInputs, tried: Tried[], current: Verdict): ActionLever[] {
  const now = sweepValue(pricingOf(m))
  const other = tried.filter((x) => x.action !== current)
  const nearest = (xs: Tried[]) => [...xs].sort((a, b) => Math.abs(a.v - now) - Math.abs(b.v - now))[0]
  return [nearest(other.filter((x) => x.v < now)), nearest(other.filter((x) => x.v > now))]
    .filter((x): x is Tried => !!x)
    .map((x) => ({ input: 'price', to: priceText(x.market), action: x.action, p50: x.p50 }))
}

function channelLevers(tried: Array<Tried & { c: Channel }>, current: Verdict): ActionLever[] {
  return tried.filter((x) => x.action !== current).map((x) => ({ input: 'channel', to: CHANNEL_LABEL[x.c], action: x.action, p50: x.p50 }))
}

const RANK = ACTION_RANK

type Option = NonNullable<ActionChanges['options']>[number]

/**
 * The best single change of each kind a founder can act on, each tried on the same seeds:
 * the best price among the price check's candidates, the best channel, switching made easy,
 * the trust worry removed, and people for whom the problem is urgent. Each gives its own action
 * and day-30 active share. Best first, and only changes that move day-30 active at all.
 */
export function goOptions(config: RunConfig, m: MarketInputs, now: number, prices = priceTries(config, m), channels = channelTries(config, m)): Option[] {
  const run = (market: MarketInputs) => actionOf({ ...config, market })
  const out: Option[] = []
  const best = (xs: Option[]) => xs.sort((a, b) => b.p50 - a.p50)[0]
  const cur = sweepValue(pricingOf(m))
  const price = best(
    prices.map((x) => {
      // A lower price always wins on users, so say what it costs in revenue.
      const what = x.v < cur ? `Charge ${priceText(x.market)} instead (more users, but ${Math.round((1 - x.v / cur) * 100)}% less from each)` : `Charge ${priceText(x.market)} instead`
      return { input: 'price' as const, to: priceText(x.market), what, action: x.action, p50: x.p50 }
    }),
  )
  if (price) out.push(price)
  const channel = best(channels.map((x) => ({ input: 'channel' as const, to: CHANNEL_LABEL[x.c], what: `Reach people through ${CHANNEL_LABEL[x.c].toLowerCase()}`, action: x.action, p50: x.p50 })))
  if (channel) out.push(channel)
  if (m.switching !== 'easy') out.push({ input: 'switching', to: 'Easy', what: 'Make switching easy, e.g. move their details over or offer a free first try', ...run({ ...m, switching: 'easy' }) })
  const trusted = m.trustKinds ? m.trustKinds.length > 0 : !!m.trustRisk
  if (trusted) out.push({ input: 'trust', to: 'No trust worry', what: 'Remove the trust worry, e.g. vetting, insurance or a money-back promise', ...run({ ...m, trustKinds: [], trustRisk: false }) })
  if (m.pain !== 'high') out.push({ input: 'pain', to: 'Urgent', what: 'Aim at people for whom the problem is urgent', ...run({ ...m, pain: 'high' }) })
  // Half a point is seed noise on 100 profiles; a change that does less is not worth showing.
  return out.filter((o) => o.p50 - now >= 0.005).sort((a, b) => RANK[b.action] - RANK[a.action] || b.p50 - a.p50)
}

/**
 * What would change the action: the distance to each threshold, single price or channel changes that
 * give a different action on the same seeds, and the best change of each kind founders can act on.
 */
export function actionChanges(full: RunConfig, r: EnsembleResult): ActionChanges {
  // The headline and the action come from the rules alone (runEnsemble drops the AI review's adjustments
  // and shows them as a what-if). Every try below must start from the same base, or the table's "now"
  // row would be the AI what-if while the strip shows the rules: a saved Quibi run read 42% and 31%.
  const config: RunConfig = { ...full, segmentAdjust: undefined }
  const thresholds = thresholdNotes(r.final, r.verdict.action, config.profiles)
  const m = config.market
  if (!m) return { thresholds, levers: [] }
  // Each price and channel is run once and read two ways: the levers (what changes the action) and the go options.
  const prices = priceTries(config, m)
  const channels = channelTries(config, m)
  const levers = [...priceLevers(m, prices, r.verdict.action), ...channelLevers(channels, r.verdict.action)].slice(0, 4)
  const base = actionOf(config).p50
  return { thresholds, levers, options: goOptions(config, m, base, prices, channels), base, swings: inputSwings(config, m) }
}

const PAIN_OF = (m: MarketInputs): Pain => m.pain ?? 'medium'
const SWITCHING_OF = (m: MarketInputs): Switching => m.switching ?? 'some'

/**
 * Each judgement answer the founder guessed, set to every other value on the same seeds. Price and
 * channel are left out: the price check and the levers above already cover them.
 */
export function inputSwings(config: RunConfig, m: MarketInputs): InputSwing[] {
  const out: InputSwing[] = []
  const tryAll = <K extends string>(input: InputSwing['input'], now: K, labels: Record<K, string>, set: (v: K) => MarketInputs) => {
    for (const v of Object.keys(labels) as K[]) {
      if (v === now) continue
      out.push({ input, from: labels[now], to: labels[v], ...actionOf({ ...config, market: set(v) }) })
    }
  }
  tryAll('buyer', m.buyer, BUYER_LABEL, (buyer) => ({ ...m, buyer }))
  tryAll('frequency', m.frequency, FREQUENCY_LABEL, (frequency) => ({ ...m, frequency }))
  tryAll('pain', PAIN_OF(m), PAIN_LABEL, (pain) => ({ ...m, pain }))
  tryAll('switching', SWITCHING_OF(m), SWITCHING_LABEL, (switching) => ({ ...m, switching }))
  return out
}
