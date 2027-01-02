import { referencePrice, referenceSource, currencyOf, DEFAULT_MARKET, feeOf, isFree, money, monthlyUsd, priceText, pricingOf, revenuePerBuyer, type Buyer, type MarketInputs } from './market'
import { CHANNEL_LABEL, type Channel } from './market'
import type { ActionLever, Brief, EnsembleResult, PassRule, Verdict } from './types'
import { VERDICT_RULES } from './simulate'
import { ACTION_NAME } from './actions'

/**
 * Plain-language reading of a run for non-technical founders: what the result means,
 * why it could work, what holds it back, and one concrete test with a go / stop rule.
 * Everything here is derived from the run; nothing is invented.
 */

interface DriverText {
  /** Why this helps, in everyday words. */
  helps: string
  /** Why this hurts, in everyday words. */
  hurts: string
  /** What to do about it in the real world. */
  fix: string
}

const DRIVER_TEXT: Record<string, DriverText> = {
  workaround_gap: {
    helps: 'What people use today is clearly worse than your offer, so they have a reason to switch.',
    hurts: 'What people use today is good enough, so they have little reason to switch.',
    fix: 'Ask 10 target users what annoys them most about their current option and lead with that.',
  },
  onboarding_friction: {
    helps: 'Getting started is easy, so people who try it tend to keep going.',
    hurts: 'Getting started takes too much effort, so many people quit during their first try.',
    fix: 'Cut the first use down to one simple step. Set it up for them by hand if you have to.',
  },
  price_friction: {
    helps: 'The price feels fair for what people get.',
    hurts: 'The price puts people off before they see the value.',
    fix: 'Offer a first job or first month free, or test a lower plan alongside the current one.',
  },
  social_contagion: {
    helps: 'Happy customers tell friends and neighbours, which brings in new ones.',
    hurts: 'Unhappy customers warn others, which slows sign-ups.',
    fix: 'Ask every happy customer for one introduction, and fix complaints fast before they spread.',
  },
  trust_blocker: {
    helps: 'People feel safe trying it.',
    hurts: 'People hesitate because they don’t trust it yet. That matters most for anything in their home, money or data.',
    fix: 'Show proof up front: guarantees, insurance, reviews, background checks, or a supervised first visit.',
  },
  switching_cost: {
    helps: 'Switching over is cheap and quick.',
    hurts: 'Switching from what they use today costs time, money or habit, so people put it off.',
    fix: 'Make switching free: move their details over, honour their current provider’s booking, or give a no-risk trial.',
  },
  core_value: {
    helps: 'Once people use it, they get enough out of it to pay and stay.',
    hurts: 'People try it but don’t get enough out of it to pay.',
    fix: 'Find the one result users value most and make it happen every single time.',
  },
  channel_reach: {
    helps: 'Your channels reach enough of the right people.',
    hurts: 'Too few of the right people ever hear about it.',
    fix: 'Pick one channel where your target users already gather and go deep there first.',
  },
  habit_formation: {
    helps: 'It becomes part of people’s routine, so they keep using it.',
    hurts: 'People forget about it between uses.',
    fix: 'Add a regular schedule or reminder so the next use is already booked.',
  },
  trigger_events: {
    helps: 'Everyday moments (a breakdown, a move, a busy week) prompt people to try it.',
    hurts: 'Not much prompts people to try it right now.',
    fix: 'Show up at the moment of need, for example ads for searches like “emergency” or “move-out”.',
  },
  competitor_pressure: {
    helps: 'Competitors aren’t pulling customers away.',
    hurts: 'Competitors are pulling price-sensitive customers away.',
    fix: 'Lock in early customers with a simple loyalty perk or a longer plan at a better rate.',
  },
  support_load: {
    helps: 'People rarely get stuck.',
    hurts: 'People get stuck and give up during their trial.',
    fix: 'Watch five people use it for the first time and fix every place they hesitate.',
  },
  feature_depth: {
    helps: 'Heavy users find enough extra value to pay more.',
    hurts: 'Heavy users run out of reasons to pay more.',
    fix: 'Ask your most active users what they would pay extra for.',
  },
  referral_incentive: {
    helps: 'A referral reward helps happy users bring friends.',
    hurts: 'Referrals aren’t pulling their weight.',
    fix: 'Try a simple two-sided reward, such as a free month for both people.',
  },
  segment_fit_gap: {
    helps: 'The offer fits most of the groups you target.',
    hurts: 'The offer fits some groups much worse than others.',
    fix: 'Start with the group that responds best and leave the rest for later.',
  },
}

const fallback = (label: string): DriverText => ({
  helps: `${label} works in your favour.`,
  hurts: `${label} works against you.`,
  fix: `Look for a cheap way to reduce ${label.toLowerCase()} and test it.`,
})

/**
 * Lines that read differently for who pays. The base text above was written for consumers buying an
 * in-person service, such as home repairs. Where that wording doesn't fit a consumer app, or a business
 * or developer buyer, these replace it. Only the wording changes; the drivers and numbers are the same.
 */
const BUYER_TEXT: Partial<Record<Audience, Record<string, Partial<DriverText>>>> = {
  consumer_app: {
    onboarding_friction: { fix: 'Cut the first use down to one simple step, with no sign-up needed to see the first result.' },
    social_contagion: { helps: 'Happy users tell friends, which brings in new ones.' },
    trust_blocker: {
      hurts: 'People hesitate because they don’t trust it yet, especially with their money or personal data.',
      fix: 'Show proof up front: reviews, a plain privacy note, and a free way to try it before they pay or share anything.',
    },
    switching_cost: { fix: 'Make switching free: import their data in one step, or let them try it without leaving what they use now.' },
    trigger_events: {
      helps: 'Everyday moments (a new goal, a bad experience, a change in routine) prompt people to try it.',
      fix: 'Show up at the moment of need, for example in search and app store results for the problem it solves.',
    },
    price_friction: { fix: 'Offer a free first week or month, or test a lower plan alongside the current one.' },
  },
  developer: {
    onboarding_friction: { fix: 'Make the first useful result take one command or one copy-paste, with no account or config needed to try it.' },
    trust_blocker: {
      hurts: 'Developers hesitate to give it access to their code, keys or data until they trust it.',
      fix: 'Publish the source or a security note, say exactly what it can read and send, and let it run locally first.',
    },
    switching_cost: { fix: 'Make it work next to what they already use, and import their existing setup or config in one step.' },
    trigger_events: {
      helps: 'Moments in their work (a new project, a launch, a bug report) prompt developers to try it.',
      fix: 'Show up where the need appears: docs, GitHub issues, and the posts where people ask how to solve this.',
    },
    support_load: { fix: 'Watch five developers install and use it for the first time, and fix every error message they hit.' },
    habit_formation: { fix: 'Fit it into a step they already repeat, such as each commit, release or planning session.' },
    price_friction: { fix: 'Keep a free tier that does real work, and test a lower paid plan alongside the current one.' },
    referral_incentive: { fix: 'Make results easy to share, such as a link or badge, and give free usage to both people on a referral.' },
  },
  smb: {
    onboarding_friction: { fix: 'Set it up for them on a short call so the first result happens the same day.' },
    trust_blocker: { fix: 'Show proof up front: case studies from similar businesses, a named contact, and a clear refund or cancel policy.' },
    switching_cost: { fix: 'Move their data over for them and let them run it beside the old option for a month.' },
    trigger_events: {
      helps: 'Business moments (a busy season, a new hire, a lost customer) prompt owners to try it.',
      fix: 'Reach owners when the problem costs them money, such as at month end or before their busy season.',
    },
    habit_formation: { fix: 'Tie it to a weekly task they already do, such as payroll, ordering or the weekly report.' },
  },
  enterprise: {
    onboarding_friction: { fix: 'Run a short pilot with one team, set up by you, with one result agreed before it starts.' },
    trust_blocker: { fix: 'Have security answers ready (data handling, access control, a security questionnaire) before the first call.' },
    switching_cost: { fix: 'Start beside their current tools on one team, and plan the data move and sign-off with them.' },
    trigger_events: {
      helps: 'Company moments (a new budget, a reorg, a failed audit) open the door to buying.',
      fix: 'Time outreach to budget cycles and to news like a new leader or a failed project in the team you sell to.',
    },
    habit_formation: { fix: 'Make it part of a recurring team process, such as a weekly review or monthly report.' },
  },
}

/** Who the advice is worded for. Consumers split into an in-person service and an app or product. */
export type Audience = Buyer | 'consumer_app'

/** Words in the offer that point to an in-person service rather than an app. Wording only, never numbers. */
const SERVICE_WORDS = /\b(home|homes|house|repairs?|renovat\w*|clean\w*|tutor\w*|childcare|nann\w*|pet[- ]?sitt\w*|groom\w*|salon|clinic|massage|deliver\w*|laundry|moving|movers|plumb\w*|electrician|handyman|contractors?|providers?|on-site|in-person|visits?|bookings?)\b/i

/**
 * Consumer ideas are worded as an in-person service when the answers say so: a supply side of providers,
 * a trust risk about home access or children, or offer text that names such a service. Otherwise they are
 * worded as an app or product. Other buyer types are worded by buyer.
 */
export function audienceOf(brief: Pick<Brief, 'market' | 'coreOffer' | 'targetUsers'>): Audience {
  const m = brief.market ?? DEFAULT_MARKET
  if (m.buyer !== 'consumer') return m.buyer
  if (m.supply) return 'consumer'
  if (m.trustKinds?.some((k) => k === 'home' || k === 'children')) return 'consumer'
  return SERVICE_WORDS.test(`${brief.coreOffer ?? ''} ${brief.targetUsers ?? ''}`) ? 'consumer' : 'consumer_app'
}

/** The wording for a driver, for this audience. */
export function driverText(id: string, label: string, audience: Audience = 'consumer'): DriverText {
  const base = DRIVER_TEXT[id] ?? fallback(label)
  return { ...base, ...BUYER_TEXT[audience]?.[id] }
}

/**
 * Each action in plain words. `headline` is the general version, for the "What the actions mean" list;
 * the plan writes a personal one for the run. `meaning` is why, in one or two sentences.
 */
export const VERDICT_PLAIN: Record<Verdict, { headline: string; meaning: string }> = {
  PROTOTYPE: {
    headline: 'Enough people stick with it. Build the smallest version and test it with paying customers.',
    meaning: 'Simulated customers adopt it steadily and the runs agree. That earns a small real build, not a full one.',
  },
  'WAIT BEFORE PIVOT': {
    headline: 'Not enough yet, but still growing. Don’t build more and don’t change the idea; test it as it is.',
    meaning: 'Simulated adoption was still rising when the 30 days ended, so judging it now would be too early.',
  },
  HOLD: {
    headline: 'Not enough, and it has stopped growing. Fix the biggest blocker before you test.',
    meaning: 'Simulated adoption levelled off. Removing what holds people back helps more than adding features.',
  },
  TRIM: {
    headline: 'Too few stick with it as described. Narrow it to one group, one job or a different price.',
    meaning: 'Few simulated customers are still using it after 30 days. Testing the same offer would most likely fail.',
  },
  'TEST FIRST': {
    headline: 'The simulation can’t tell. Test with real people before building anything.',
    meaning: 'The simulated runs disagree a lot, so the model can’t say whether this works. Only real people can settle it.',
  },
}

const pc = (v: number) => `${Math.round(v * 100)}%`
const R = VERDICT_RULES

/** When each action is given, in plain words. Built from VERDICT_RULES so the text can't drift from the rules. */
export const VERDICT_WHEN: Record<Verdict, string> = {
  PROTOTYPE: `${pc(R.prototypeP50)} or more of simulated customers are active on day 30, and the runs agree.`,
  'WAIT BEFORE PIVOT': `Between ${pc(R.trimP50)} and ${pc(R.prototypeP50)} are active, and the number is still rising by more than ${(R.climbingSlope * 700).toFixed(1)} points a week at day 30.`,
  HOLD: `Between ${pc(R.trimP50)} and ${pc(R.prototypeP50)} are active, and the number has stopped rising.`,
  'TEST FIRST': `The simulated runs end more than ${Math.round(R.wideBand * 100)} points apart, so the model can't call it either way.`,
  TRIM: `Fewer than ${pc(R.trimP50)} are active on day 30.`,
}

/** Best to worst, the order they are explained in. */
export const VERDICT_ORDER: Verdict[] = ['PROTOTYPE', 'WAIT BEFORE PIVOT', 'HOLD', 'TEST FIRST', 'TRIM']

export interface Reason {
  label: string
  points: number
  text: string
  fix?: string
}

/**
 * The one thing to fix first. Shared by the plan's steps, the Fix line of the pass rule, and
 * "What would make this a go?", so no two parts of the screen name a different first fix.
 */
export interface Priority {
  /** In everyday words, e.g. "the trust worry". */
  label: string
  /** What to do about it. */
  fix: string
  /** Day-30 active it adds on the same seeds, as a share (0.064 = 6.4 points). */
  gain: number
  /** A driver measured by switching it off, or one of the "make it a go" options. */
  from: 'driver' | 'option'
  /** For options: which one, so the option list can mark it. */
  input?: ActionLever['input']
}

export interface Plan {
  /** What to do, in one sentence for this idea: build or not, and what to find out first. */
  headline: string
  /** Why, with this run's number in plain words. */
  meaning: string
  /** The action's short name, e.g. "Test as it is". */
  action: string
  /** The single fix to start with, when something holds it back. */
  priority?: Priority
  /** Up to 2 drivers that help most. */
  works: Reason[]
  /** Up to 2 drivers that hurt most, each with what to do about it. */
  blocks: Reason[]
  test: {
    people: number
    days: number
    steps: string[]
    /** When each step happens or how long it takes, one per step. */
    times: string[]
    /** What to count at the end, in plain words: "still using it or paying", or "still using it" when free. */
    counted: string
    /** Go if at least this many become active or paying. */
    goAt: number
    /** Stop or rethink if fewer than this many. */
    stopBelow: number
    /** Whether the marks are the founder's own or suggested from the model. */
    source: PassRule['source']
    /** The model's suggested marks, shown next to the founder's for comparison. */
    model: { goAt: number; stopBelow: number }
    go: string
    /** Empty when the model's low and middle cases round to the same count. */
    middle?: string
    stop: string
  }
  /** Notes about price, if the inputs suggest one. */
  priceNote?: string
  /** Set when the go mark is so small that one person more or less changes the grade. */
  sizeNote?: string
  /** With sizeNote: people needed for a readable go mark, when that is a sensible number. */
  readablePeople?: number
  /** Why the test is bigger than PEOPLE, and what reaching that many costs when the founder gave a cost. */
  sizeReason?: string
  /** What the model expects the real test to show on day 14, out of test.people. The headline number. */
  outlook: TestOutlook
}

/**
 * The model's forecast for the real test itself: how many of people it expects on the last day, the
 * range a real test would likely land in, and the chance it reaches the go mark. Each seed's day-14
 * conversion is a rate; a real test of people then lands on a count by luck (binomial). The seeds are
 * averaged, so the range holds both the model's own spread and the luck of a small test. Runs saved
 * before per-seed rates were kept fall back to the P10/P50/P90 rates, with no chance figure.
 */
export interface TestOutlook {
  people: number
  day: number
  /** Middle count (rounded). */
  expected: number
  /** 10th and 90th percentile counts. */
  low: number
  high: number
  /** Chance the count reaches goAt, 0..1. Missing on old runs. */
  goChance?: number
}

function binomialPmf(n: number, q: number): number[] {
  const out = new Array<number>(n + 1).fill(0)
  if (q <= 0) { out[0] = 1; return out }
  if (q >= 1) { out[n] = 1; return out }
  // Log space, so 400 people at a small rate doesn't underflow.
  let logC = 0
  for (let k = 0; k <= n; k++) {
    if (k > 0) logC += Math.log(n - k + 1) - Math.log(k)
    out[k] = Math.exp(logC + k * Math.log(q) + (n - k) * Math.log(1 - q))
  }
  return out
}

export function testOutlook(r: EnsembleResult, people: number, goAt: number): TestOutlook {
  const day = Math.min(DAYS, r.series.length - 1)
  const rates = r.testDay?.reached
  if (!rates?.length) {
    const band = r.series[day].reached ?? r.series[day]
    return { people, day, expected: Math.round(band.p50 * people), low: Math.round(band.p10 * people), high: Math.round(band.p90 * people) }
  }
  const mix = new Array<number>(people + 1).fill(0)
  for (const q of rates) binomialPmf(people, q).forEach((p, k) => (mix[k] += p / rates.length))
  const at = (x: number) => {
    let c = 0
    for (let k = 0; k <= people; k++) if ((c += mix[k]) >= x - 1e-12) return k
    return people
  }
  const goChance = mix.slice(Math.max(0, goAt)).reduce((a, b) => a + b, 0)
  return { people, day, expected: at(0.5), low: at(0.1), high: at(0.9), goChance: Math.min(1, Math.max(0, goChance)) }
}

/** The chance as a whole number in 100, never 0 or 100: the model can't be that sure. */
export const chanceIn100 = (p: number) => Math.min(99, Math.max(1, Math.round(p * 100)))

/** The smallest real test, and the size used before there is a rate to size it from. */
export const PEOPLE = 40
export const DAYS = 14
/** The largest test the plan sizes up to on its own. Past this, the offer or price should change first. */
export const MAX_TEST_PEOPLE = 400
/** A go mark at or below this many can't be told apart from luck, so the plan says so. */
export const SMALL_GO_MARK = 2
/** The go mark a test should reach to be readable, used to say how many people that needs. */
export const READABLE_GO_MARK = 5
/** Above this the plan says the test is too big for a first try instead of giving a number. */
export const MAX_PEOPLE_ADVISED = 2000

/**
 * People needed for the go mark to be READABLE_GO_MARK at this go rate, rounded up to a tidy 10.
 * Undefined when the rate is 0 or the number would pass MAX_PEOPLE_ADVISED.
 */
export function peopleForReadableTest(goRate: number): number | undefined {
  if (!(goRate > 0)) return undefined
  const n = Math.ceil(READABLE_GO_MARK / goRate / 10) * 10
  return n <= MAX_PEOPLE_ADVISED ? n : undefined
}

/**
 * Suggested pass marks from the same number Log outcome scores against:
 * share of reached people who are active or paying on the test's last day.
 */
export function modelPassRule(r: EnsembleResult, people = PEOPLE) {
  const day = r.series[Math.min(DAYS, r.series.length - 1)]
  const band = day.reached ?? day
  const goAt = Math.max(1, Math.round(band.p50 * people))
  const stopBelow = Math.max(1, Math.min(goAt, Math.floor(band.p10 * people)))
  return { goAt, stopBelow }
}

/** Months a paying customer is assumed to stay when the founder leaves it empty. Hand-set. */
export const DEFAULT_MONTHS_KEPT = 6

export interface BreakEven {
  /** Revenue one paying customer brings over `monthsKept`, in the founder's currency. */
  lifetimeRevenue: number
  /** Share of people reached who must pay for the revenue to cover the cost of reaching everyone. */
  rate: number
  /** The marks out of the test size, or undefined when even all of them paying would not cover the cost. */
  rule?: { goAt: number; stopBelow: number }
}

/**
 * Pass marks from the founder's own business numbers instead of the model. Reaching one person
 * costs `costPerPerson`; one payer brings `revenuePerBuyer × monthsKept`. Break-even is the share of
 * reached people who must pay for that to add up. Go at break-even, stop below half of it: at half,
 * even doubling the conversion in later tests would only just pay back.
 * Commission uses the take, not the order value; free products use revenue per active user.
 */
export function breakEvenRule(m: MarketInputs, costPerPerson: number, monthsKept = DEFAULT_MONTHS_KEPT, people = PEOPLE): BreakEven | undefined {
  const p = pricingOf(m)
  // One-time revenue is already the whole purchase, so it isn't multiplied by months.
  const perBuyer = revenuePerBuyer(p, m.frequency)
  const lifetimeRevenue = p.model === 'one_time' ? perBuyer : perBuyer * Math.max(1, monthsKept)
  if (!(lifetimeRevenue > 0) || !(costPerPerson > 0)) return undefined
  const rate = costPerPerson / lifetimeRevenue
  const goAt = Math.max(1, Math.ceil(rate * people - 1e-9))
  if (goAt > people) return { lifetimeRevenue, rate }
  return { lifetimeRevenue, rate, rule: { goAt, stopBelow: Math.max(1, Math.min(goAt, Math.ceil(goAt / 2))) } }
}

export const validPassRule = (p: { goAt: number; stopBelow: number; people?: number }) =>
  Number.isInteger(p.goAt) && Number.isInteger(p.stopBelow) && p.goAt >= 1 && p.goAt <= (p.people ?? PEOPLE) && p.stopBelow >= 0 && p.stopBelow <= p.goAt

/**
 * How many people the real test needs. The founder's own marks keep the size they were set at. Otherwise
 * the test is the smallest one, from PEOPLE up to MAX_TEST_PEOPLE, whose go mark is at least
 * READABLE_GO_MARK: the break-even rate when there is one, else the model's day-14 rate. A go mark of
 * 1 or 2 is luck, so a bigger test is the only way such a result means anything.
 */
export function testSize(brief: Brief, r?: EnsembleResult): number {
  if (brief.passRule && validPassRule(brief.passRule)) return brief.passRule.people ?? PEOPLE
  const be = brief.economics && breakEvenRule(brief.market ?? DEFAULT_MARKET, brief.economics.costPerPerson, brief.economics.monthsKept)
  // Break-even is used only while it is reachable; past 100% the model's rate decides the size.
  const rate = be && be.rate <= 1 ? be.rate : r ? goRateOf(r) : 0
  if (!(rate > 0)) return PEOPLE
  return Math.min(MAX_TEST_PEOPLE, Math.max(PEOPLE, peopleForReadableTest(rate) ?? MAX_TEST_PEOPLE))
}

/**
 * Which marks apply: the founder's own, else break-even from their cost and price, else the model's
 * range. Break-even comes before the model because the model ranks ideas at chance on the backtest,
 * while break-even says what the business needs whatever the model thinks.
 */
function chosenRule(brief: Brief, r: EnsembleResult): { people: number; goAt: number; stopBelow: number; source: PassRule['source'] } {
  const people = testSize(brief, r)
  if (brief.passRule && validPassRule(brief.passRule)) return { people, goAt: brief.passRule.goAt, stopBelow: brief.passRule.stopBelow, source: 'founder' }
  const be = brief.economics && breakEvenRule(brief.market ?? DEFAULT_MARKET, brief.economics.costPerPerson, brief.economics.monthsKept, people)
  if (be?.rule) return { people, ...be.rule, source: 'breakeven' }
  return { people, ...modelPassRule(r, people), source: 'model' }
}

/** The pass marks the plan suggests: the founder's own, else break-even, else the model's. */
export function passRuleFor(brief: Brief, r: EnsembleResult): PassRule {
  const { people, goAt, stopBelow, source } = chosenRule(brief, r)
  return { people, days: DAYS, goAt, stopBelow, source }
}

export function plan(brief: Brief, r: EnsembleResult): Plan {
  const v = VERDICT_PLAIN[r.verdict.action]
  const audience = audienceOf(brief)
  const text = (id: string, label: string) => driverText(id, label, audience)
  const sorted = [...r.drivers].sort((a, b) => b.impact - a.impact)
  const works = sorted
    .filter((d) => d.impact > 0.005)
    .slice(0, 2)
    .map((d) => ({ label: d.label, points: d.impact * 100, text: text(d.id, d.label).helps }))
  const blocks = [...sorted]
    .reverse()
    .filter((d) => d.impact < -0.005)
    .slice(0, 2)
    .map((d) => ({ label: d.label, points: d.impact * 100, text: text(d.id, d.label).hurts, fix: text(d.id, d.label).fix }))

  const { people, goAt, stopBelow, source } = chosenRule(brief, r)
  const model = modelPassRule(r, people)

  const who = brief.targetUsers.trim() || 'your target users'
  const today = brief.currentWorkaround.trim() || 'their current option'
  const m = brief.market ?? DEFAULT_MARKET
  const price = priceText(m)
  // For a commission the customer pays for the job, not the fee, so the offer is the job and the fee is what you keep.
  const pr = pricingOf(m)
  const offerPrice =
    pr.model === 'commission'
      ? `${money(pr.orderValue ?? 0, currencyOf(m))} a job, with ${feeOf(pr)}% as your fee, paid by the ${pr.feePaidBy === 'buyer' ? 'buyer' : 'provider'}`
      : price
  const free = isFree(m)
  const counted = free ? 'still using it' : 'still using it or paying'
  const priority = priorityOf(r, audience)
  const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1)

  const steps = [
    `Write a one-page offer: what they get, ${free ? 'that it is free' : `the price (${offerPrice})`}, and one way to say yes, such as a booking link or “reply to start”.`,
    `Find ${people} people who match “${who}”. Today they rely on: ${today}. ${whereToFind(audience, channelFor(r, m))}`,
    priority
      ? `Fix ${priority.label} before the first person starts: ${lower(priority.fix)}`
      : 'Keep the offer the same for everyone so the result is easy to read.',
    offerStep(audience, offerPrice),
    `On day ${DAYS}, count how many are ${counted}. Count what people did (used it again, paid, booked or left a deposit), not what they said they would do.`,
  ]
  const times = ['half a day', '1 to 3 days', 'before day 1', `days 1 to ${DAYS}`, `day ${DAYS}`]
  const action = r.verdict.action

  let priceNote: string | undefined
  const monthly = monthlyUsd(m)
  if (!isFree(m) && monthly > 0) {
    const ratio = monthly / referencePrice(m)
    const vs = referenceSource(m)
    if (ratio >= 2) priceNote = `Your price works out to ${ratio.toFixed(1)}× ${vs} each month. Run “Check 7 prices” and test a lower price in your pilot too.`
    else if (ratio <= 0.5) priceNote = `Your price works out well below ${vs} each month. You may be leaving money on the table. Run “Check 7 prices”.`
  }

  return {
    headline: decisionLine(action, { price: offerPrice, free, people, priority, commission: pr.model === 'commission' }),
    meaning: v.meaning,
    action: ACTION_NAME[action],
    priority,
    works,
    blocks,
    test: {
      people,
      days: DAYS,
      steps,
      times,
      counted,
      goAt,
      stopBelow,
      source,
      model,
      go: `${goAt} or more of ${people}: ${{ founder: 'your own pass mark', breakeven: 'enough paying to cover what reaching them costs', model: "at or above the model's middle case" }[source]}. Build the smallest real version and charge for it.`,
      middle:
        goAt - 1 >= stopBelow
          ? `${stopBelow === goAt - 1 ? stopBelow : `${stopBelow} to ${goAt - 1}`}: ${{ founder: 'between your marks', breakeven: 'some demand, but not yet paying for itself', model: "inside the model's range but below its middle case" }[source]}. Fix ${priority ? priority.label : 'the biggest blocker'} and run the test again.`
          : undefined,
      stop: `Fewer than ${stopBelow}: ${{ founder: 'below your stop mark', breakeven: 'under half of break-even', model: 'worse than the model’s low case' }[source]}. Change who it’s for, the offer or the price before going further.`,
    },
    priceNote,
    sizeNote: smallMarkNote(goAt, people, source === 'model' ? goRateOf(r) : goAt / people, source),
    readablePeople: goAt <= SMALL_GO_MARK ? peopleForReadableTest(source === 'model' ? goRateOf(r) : goAt / people) : undefined,
    sizeReason: people > PEOPLE && source !== 'founder' ? sizeReason(people, source, brief, source === 'breakeven' ? (breakEvenRule(m, brief.economics?.costPerPerson ?? 0, brief.economics?.monthsKept, people)?.rate ?? goAt / people) : goRateOf(r)) : undefined,
    outlook: testOutlook(r, people, goAt),
  }
}

/** Each driver as a thing to fix, in everyday words, so it reads "Fix how hard it is to get started". */
const FIX_NAME: Record<string, string> = {
  workaround_gap: 'the reason to switch',
  onboarding_friction: 'how hard it is to get started',
  price_friction: 'how the price feels',
  social_contagion: 'word of mouth',
  trust_blocker: 'the trust worry',
  switching_cost: 'the effort of switching',
  core_value: 'what people get out of it',
  channel_reach: 'how few of the right people hear about it',
  habit_formation: 'people forgetting it between uses',
  trigger_events: 'what prompts people to try it',
  competitor_pressure: 'competitors pulling customers away',
  support_load: 'people getting stuck',
  feature_depth: 'reasons to pay more',
  referral_incentive: 'referrals',
  segment_fit_gap: 'the groups it fits badly',
}
export const fixName = (id: string, label: string) => FIX_NAME[id] ?? label.toLowerCase()

/** "Make it a go" options that are a fix to the offer, and the driver whose wording they share. */
const OPTION_DRIVER: Partial<Record<ActionLever['input'], string>> = { trust: 'trust_blocker', switching: 'switching_cost' }

/**
 * The one fix to start with: the input change with the biggest gain on day-30 active, from the sweeps
 * that change one answer on the same seeds (less trust worry, easier switching, an urgent problem).
 * A driver switched off is not something a founder can do, so it is used only on runs saved before the
 * sweeps existed. Price and channel are left out: a lower price trades away revenue, and the channel
 * goes in the "find people" step. Half a point or less is seed noise, so nothing is named then.
 */
export function priorityOf(r: EnsembleResult, audience: Audience = 'consumer'): Priority | undefined {
  const cands: Priority[] = []
  const worst = [...r.drivers].sort((a, b) => a.impact - b.impact)[0]
  if (!r.changes?.options && worst && worst.impact < 0) cands.push({ label: fixName(worst.id, worst.label), fix: driverText(worst.id, worst.label, audience).fix, gain: -worst.impact, from: 'driver' })
  const base = r.changes?.base
  if (base !== undefined)
    for (const o of r.changes?.options ?? []) {
      if (o.input === 'pain') {
        cands.push({ label: 'who it is for', fix: 'Aim at people for whom the problem is urgent: ask in the first message whether it is a problem this week.', gain: o.p50 - base, from: 'option', input: o.input })
        continue
      }
      const id = OPTION_DRIVER[o.input]
      if (!id) continue
      const label = r.drivers.find((d) => d.id === id)?.label ?? id
      cands.push({ label: fixName(id, label), fix: driverText(id, label, audience).fix, gain: o.p50 - base, from: 'option', input: o.input })
    }
  return cands.filter((c) => c.gain > 0.005).sort((a, b) => b.gain - a.gain)[0]
}

/** The channel to find people through: the simulation's best one when it helps, else the founder's own. */
function channelFor(r: EnsembleResult, m: MarketInputs): Channel | undefined {
  const best = r.changes?.options?.find((o) => o.input === 'channel')
  if (best && r.changes?.base !== undefined && best.p50 - r.changes.base > 0.005) {
    const c = (Object.keys(CHANNEL_LABEL) as Channel[]).find((k) => CHANNEL_LABEL[k] === best.to)
    if (c) return c
  }
  return m.channel && m.channel !== 'unsure' ? m.channel : undefined
}

/** Where to find the first people, by channel and who they are. Wording only. */
function whereToFind(audience: Audience, channel: Channel | undefined): string {
  const business = audience === 'smb' || audience === 'enterprise'
  switch (channel) {
    case 'warm':
      return 'Start with people you know: message friends, past colleagues and their contacts one by one, and ask each for one more name.'
    case 'paid':
      return 'Run a small ad aimed at them for a few days, linking straight to the offer page, and stop it once enough have said yes.'
    case 'sales':
      return business
        ? 'Make a list of named businesses that fit, and message or call them one by one.'
        : 'Approach them directly: flyers, a stall, or knocking on doors where they live or meet.'
    default: {
      const where: Record<Audience, string> = {
        consumer: 'neighbourhood Facebook groups, Nextdoor, local forums and building notice boards',
        consumer_app: 'Reddit, Facebook groups and Discord servers where people talk about this problem',
        developer: 'GitHub issues, Reddit, Discord and forums where developers ask how to solve this',
        smb: 'local business groups, trade associations and LinkedIn groups for owners like them',
        enterprise: 'industry Slack groups, LinkedIn and meetups for the team you sell to',
      }
      return `Post where they already gather: ${where[audience]}.`
    }
  }
}

/** One sentence: build or not, and what to find out first. */
function decisionLine(action: Verdict, c: { price: string; free: boolean; people: number; priority?: Priority; commission?: boolean }): string {
  const ask = c.free ? 'whether people keep using it' : c.commission ? `whether people will book at ${c.price}` : `whether people will pay ${c.price}`
  switch (action) {
    case 'PROTOTYPE':
      return `Build the smallest version that works, and check ${ask} with ${c.people} real people.`
    case 'WAIT BEFORE PIVOT':
      return `Don’t build more and don’t change the idea yet. First find out ${ask}.`
    case 'HOLD':
      return c.priority
        ? `Don’t build more yet. Fix ${c.priority.label} first, then test it with ${c.people} people.`
        : `Don’t build more yet. Fix what holds people back, then test it with ${c.people} people.`
    case 'TRIM':
      return 'Don’t build it as it is. Narrow it to one group, one job or a different price, then test.'
    case 'TEST FIRST':
      return `The simulation can’t call this one. Test it with ${c.people} real people before building anything.`
  }
}

const goRateOf = (r: EnsembleResult) => {
  const day = r.series[Math.min(DAYS, r.series.length - 1)]
  return (day.reached ?? day).p50
}

/**
 * At 1 or 2 of 40 one person flips the grade, so a GO there says little, and a run marked TRIM can
 * show "Go" at a single person. Say so, and say how big a test makes the marks readable.
 */
function smallMarkNote(goAt: number, people: number, goRate: number, source: PassRule['source']): string | undefined {
  if (goAt > SMALL_GO_MARK) return undefined
  const n = peopleForReadableTest(goRate)
  const size = n
    ? `To get a go mark of about ${READABLE_GO_MARK}, test with about ${n.toLocaleString('en-US')} people.`
    : `Even ${MAX_PEOPLE_ADVISED.toLocaleString('en-US')} people would not give a go mark of ${READABLE_GO_MARK}, so change the offer or price before testing.`
  const other = source === 'model' ? ' Or add what reaching each person costs under "Change the marks or add your costs" to set a break-even mark.' : ''
  return `A go mark of ${goAt} of ${people} is too small to read: one person more or less changes the grade. ${size}${other}`
}

/** One line on why the test needs more than PEOPLE people, with the cost of reaching them when known. */
function sizeReason(people: number, source: PassRule['source'], brief: Brief, rate: number): string {
  const why = source === 'breakeven' ? `break-even (${(rate * 100).toFixed(1)}% must pay)` : `the model's expected rate (${(rate * 100).toFixed(1)}% by day ${DAYS})`
  const capped = people >= MAX_TEST_PEOPLE ? ` That is the most the plan suggests for a first test.` : ''
  const cost = brief.economics?.costPerPerson
  const spend = cost ? ` Reaching them costs about ${money(cost * people, currencyOf(brief.market ?? DEFAULT_MARKET))} at ${money(cost, currencyOf(brief.market ?? DEFAULT_MARKET))} each.` : ''
  return `The test uses ${people} people, not ${PEOPLE}: at ${why}, ${PEOPLE} people would give a go mark of only ${Math.max(1, Math.ceil(rate * PEOPLE - 1e-9))}, which a person or two more or less can flip. ${people} gives a go mark of ${READABLE_GO_MARK} or more.${capped}${spend}`
}

/** How to offer it before it's built. A hand-run stand-in is fine for a service; software buyers need something that runs. */
function offerStep(buyer: Audience, price: string): string {
  if (buyer === 'consumer_app') return `Offer it at ${price}. Give them the smallest working version, even a clickable prototype or a no-code build. What matters is whether they come back to it.`
  if (buyer === 'developer') return `Offer it at ${price}. Give them the smallest working version, even a rough script or a hosted demo; developers judge it by running it. What matters is whether they come back to it.`
  if (buyer === 'enterprise') return `Offer a pilot at ${price}. Run it for one team, doing by hand what the product can't do yet. What matters is whether the team uses it without being pushed.`
  return `Offer them the service at ${price}. If the product isn’t built yet, deliver the result yourself or with hired help standing in for it; you are testing whether people want the result, not the technology.`
}
