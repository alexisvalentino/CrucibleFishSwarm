import type { MarketInputs } from './market'

export const STATES = ['unaware', 'heard', 'trying', 'using', 'paying', 'stopped', 'left'] as const
export type State = (typeof STATES)[number]

/** Daily transitions the rule engine models. Each has a base daily probability. */
export const TRANSITIONS = [
  'aware', // unaware -> heard
  'try', // heard -> trying
  'adopt', // trying -> using
  'dropTrial', // trying -> stopped
  'pay', // using -> paying
  'lapse', // using -> stopped
  'churn', // paying -> stopped
  'leave', // stopped -> left
  'winback', // stopped -> trying
] as const
export type Transition = (typeof TRANSITIONS)[number]

/** Peer-signal channels used by the word-of-mouth layer (log-odds per signal). */
export type SignalKey = 'womPositive' | 'womFriction'
export type EffectKey = Transition | SignalKey

export type RunMode = 'rule' | 'ai' | 'customer_data'
export type DepthTier = 5 | 10 | 15
export type Verdict = 'WAIT BEFORE PIVOT' | 'TEST FIRST' | 'PROTOTYPE' | 'TRIM' | 'HOLD'
export const GEOGRAPHY_SCOPES = ['global', 'country', 'region', 'city', 'town', 'district', 'community', 'hyperlocal', 'unspecified'] as const
export type GeographyScope = (typeof GEOGRAPHY_SCOPES)[number]

export type IdeaIdentity = {
  jobToBeDone?: string
  productCategory?: string
  userProblem?: string
  userMoment?: string
  behaviorReplaced?: string
  valueMechanism?: string
  deliverySurface?: string
  acquisitionContext?: string
  monetizationMechanism?: string
  geography?: string
}

export interface Brief {
  ideaName: string
  targetUsers: string
  coreOffer: string
  currentWorkaround: string
  websiteUrl?: string
  notes?: string
  currentOffering?: string
  proposedChange?: string
  /** Where the idea launches first. Empty or missing means unspecified unless scope is global. */
  region?: string
  /** The level of the selected launch geography, when specified. */
  geographyScope?: GeographyScope
  /** Optional final intake request for run-specific views, research, outcomes or comparisons. */
  specialRequests?: string
  /** Structured answers that drive the model. Optional so older saved runs still load. */
  market?: MarketInputs
  /**
   * The founder's own pass marks for their real test, out of `people` (`PEOPLE` when missing). When missing,
   * the plan suggests marks from the model's range. Suggestions only: the app does not record results.
   */
  passRule?: { goAt: number; stopBelow: number; people?: number }
  /**
   * The founder's business numbers for a break-even pass mark: what reaching one person costs, and
   * how many months a paying customer stays. When set and no own marks are given, the pass rule
   * comes from these instead of the model. Same currency as the price.
   */
  economics?: { costPerPerson: number; monthsKept?: number }
  /**
   * Stable identity for this idea's runs, set when it is first saved and kept through
   * renames. Missing on runs saved before it existed; those are grouped by name.
   */
  experimentId?: string
  identity?: IdeaIdentity
}


/** Smallest, median and largest per-seed value. A range of model variation, not a confidence interval. */
export interface SeedRange {
  n: number
  min: number
  median: number
  max: number
}

/** Reduced, privacy-safe cohort priors produced in the browser from customer JSON. */
export interface CohortPriors {
  rowCount: number
  /** Initial share per state (sums to 1). */
  stateShares: Record<State, number>
  /** 3-way joint cells that passed n>=5: status × activity band × feature band. */
  joint3: Array<{ status: State; activity: ActivityBand; features: FeatureBand; count: number }>
  suppressedRows: number
}

export type ActivityBand = '0' | '1-7' | '8-15' | '16-30'
export type FeatureBand = '0' | '1-2' | '3+'

export interface RunConfig {
  mode: RunMode
  depth: DepthTier
  seeds: number
  profiles: number
  days: number
  baseSeed: number
  /** Driver id -> sensitivity multiplier (0 = neutralised, 1 = default, 2 = doubled). */
  sensitivity: Record<string, number>
  priors?: CohortPriors
  /** Structured market inputs from the brief. Missing means the neutral defaults. */
  market?: MarketInputs
  /** AI-assisted per-segment log-odds adjustments, bounded to ±1. Applied as fixed inputs so runs stay reproducible. */
  segmentAdjust?: SegmentAdjust
}

export type SegmentAdjust = Partial<Record<Segment, Partial<Record<Transition, number>>>>

export interface ProfileTraits {
  id: string
  segment: Segment
  need: number
  priceSensitivity: number
  trustNeed: number
  connectedness: number
  engagement: number
}

export const SEGMENTS = ['Core Urban', 'Power User', 'Budget', 'Late Majority'] as const
export type Segment = (typeof SEGMENTS)[number]

export interface TransitionLog {
  day: number
  from: State
  to: State
  /** Positive / friction peer signals present when the move happened. */
  peers: { positive: number; friction: number }
}

export interface ProfileRecord extends ProfileTraits {
  initial: State
  final: State
  log: TransitionLog[]
  /**
   * The 6 contacts whose states feed this profile's word of mouth, in network order. A contact
   * can appear twice, and counts twice, as in the simulation. Missing on runs saved before it existed.
   */
  contacts?: string[]
}

export interface ContagionEvent {
  day: number
  profileId: string
  kind: 'positive' | 'friction'
  to: State
  signals: number
}

export interface SingleRun {
  seed: number
  /** counts[day][stateIndex], day 0 is the initial state. */
  counts: number[][]
  conversions: number[]
  churn: number[]
  womMoves: number[]
  /** Two-sided marketplaces only: providers signed up, per day. */
  providers?: number[]
  /** Per segment on the last day: profiles, active (using or paying) and active at the start. */
  segments: Record<Segment, { n: number; active: number; initialActive: number }>
  profiles?: ProfileRecord[]
  events?: ContagionEvent[]
}

export interface DayPoint {
  day: number
  p10: number
  p50: number
  p90: number
  conversions: number
  churn: number
  netFlowMA: number
  shares: Record<State, number>
  /**
   * Conversion among reached profiles: (using + paying) / (everyone not unaware).
   * This matches a real test, where you count conversions among the people you exposed.
   */
  reached: { p10: number; p50: number; p90: number }
  /** Two-sided marketplaces only: mean providers signed up across seeds. */
  providers?: number
}

/** Behavior-first counts at the selected simulation horizon. These are descriptive, not retention. */
export interface BehaviorReport {
  horizon: number
  population: number
  reached: number
  tried: number
  active: number
  stoppedOrLeft: number
  reachedShare: number
  triedAmongReached: number
  activeAmongReached: number
  stoppedAmongTried: number
  definitions: {
    reached: string
    tried: string
    active: string
    stoppedOrLeft: string
  }
}

export interface DriverImpact {
  id: string
  label: string
  /** Change in P50 day-N active share when this driver is neutralised (driver contribution). */
  impact: number
  sensitivity: number
}

export interface CohortRow {
  segment: Segment
  /** Mean profiles per seed in this segment. */
  profiles: number
  /** Median day-30 active share across seeds. */
  activeShare: number
  /** Lowest and highest per-seed active share. */
  low: number
  high: number
  /** Change in active share since day 0. */
  delta: number
}

export interface EnsembleResult {
  config: Omit<RunConfig, 'priors'> & { hasPriors: boolean }
  series: DayPoint[]
  final: { p10: number; p50: number; p90: number; day7: number; slope: number }
  drivers: DriverImpact[]
  cohorts: CohortRow[]
  profiles: ProfileRecord[]
  events: ContagionEvent[]
  markers: Array<{ day: number; kind: 'S' | 'W'; label: string }>
  verdict: { action: Verdict; reason: string }
  /**
   * Runs saved before the AI review became a what-if: the AI set the result, and this is the same
   * setup without it. New runs never have it; see aiWhatIf.
   */
  baseline?: { p10: number; p50: number; p90: number; action: Verdict; pairs: SeedRange }
  /**
   * AI-Assisted runs: the same seeds with the AI review's adjustments on. The result itself, its action
   * and the pass marks stay rules-only; this shows what the AI review would change. pairs is AI minus rules.
   */
  aiWhatIf?: { p10: number; p50: number; p90: number; action: Verdict; pairs: SeedRange }
  /**
   * Day-30 active share when the hand-set daily rates are redrawn within ±uncertainty log-odds, and how
   * many draws give each action. Missing on runs saved before it existed.
   */
  assumptionRange?: { p10: number; p50: number; p90: number; draws: number; uncertainty: number; actions: Partial<Record<Verdict, number>> }
  /**
   * Each hand-set daily rate moved on its own by ±uncertainty, on the main run's seeds: the day-30 P50
   * and action at each end. Feeds the risk register. Missing on runs saved before it existed.
   */
  rateSwing?: { rate: Transition; low: { p50: number; action: Verdict }; high: { p50: number; action: Verdict } }[]
  /** What would change the action. Missing on runs saved before it existed, and on quick runs. */
  changes?: ActionChanges
  /** A quick run after a slider move: no assumption range, rate swings or changes. Press Run for the full checks. */
  quick?: true
  /**
   * Each seed's conversion among reached profiles on the real test's last day (day 14), for the expected
   * count and the chance of reaching the go mark. Missing on runs saved before it existed.
   */
  testDay?: { day: number; reached: number[] }
  /** Behavior-first horizon counts; absent on runs saved before this lens existed. */
  behavior?: BehaviorReport
}

/** Suggested pass marks for the founder's own real test. */
export interface PassRule {
  people: number
  days: number
  goAt: number
  stopBelow: number
  /** Who set the marks: the founder, break-even from the founder's cost and price, or the model's range. */
  source: 'founder' | 'breakeven' | 'model'
}

/** One input changed, and the action the same seeds give with it. */
export interface ActionLever {
  input: 'price' | 'channel' | 'switching' | 'trust' | 'pain'
  /** The changed value in plain words, such as "S$10/month" or "Communities". */
  to: string
  action: Verdict
  p50: number
}

/** What would move the run to a different action. */
export interface ActionChanges {
  /** How far the result is from each threshold that would change the action, in plain words. */
  thresholds: string[]
  /** Single-input changes that give a different action on the same seeds. */
  levers: ActionLever[]
  /**
   * The best single change of each kind founders can act on (price, channel, easier switching,
   * less trust worry, people for whom it is urgent), best first, with its day-30 active share.
   * Runs saved before this existed have none.
   */
  options?: Array<ActionLever & { what: string }>
  /** Day-30 active of the unchanged inputs on the same base runs the options were tried on, to read each option's gain. */
  base?: number
  /**
   * The founder's judgement answers (who pays, how often, how painful, how hard to switch) each set to
   * every other value on the same seeds, so a write-up can say which guess the result hangs on.
   * Runs saved before this existed have none.
   */
  swings?: InputSwing[]
}

/** One judgement answer changed, with the action and day-30 active the same seeds give. */
export interface InputSwing {
  input: 'buyer' | 'frequency' | 'pain' | 'switching'
  /** Both values in the words the form uses, such as "Small biz" and "Enterprise". */
  from: string
  to: string
  action: Verdict
  p50: number
}

export interface Citation {
  url: string
  title: string
  snippet: string
  source: 'firecrawl' | 'openai_search' | 'wikimedia' | 'manual'
  retrievedAt: string
}

/** Drivers that market evidence may suggest a new strength for. */
export const EVIDENCE_DRIVERS = ['workaround_gap', 'price_friction', 'trust_blocker', 'switching_cost', 'trigger_events', 'competitor_pressure'] as const
export type EvidenceDriver = (typeof EVIDENCE_DRIVERS)[number]

/** One input change backed by a quote. Each kind maps to an input the founder can already see and edit. */
export type EvidenceSuggestion =
  | { target: 'currentSpend'; value: number; note: string }
  | { target: 'trustRisk'; value: boolean; note: string }
  | { target: 'frequency'; value: 'daily' | 'weekly' | 'monthly' | 'rarely'; note: string }
  | { target: 'sensitivity'; driver: EvidenceDriver; value: number; note: string }

export interface EvidenceFact {
  id: string
  kind: 'price' | 'complaint' | 'competitor' | 'demand' | 'other'
  claim: string
  /** Exact words from the source. The server drops any fact whose quote it cannot find in the source text. */
  quote: string
  url: string
  title: string
  suggestion?: EvidenceSuggestion
  /** Whether the fact makes the idea look more or less likely to work, as read by the model. */
  stance?: 'supports' | 'contradicts' | 'neutral'
  status: 'pending' | 'accepted' | 'rejected'
  /** The input value before this fact was accepted, so it can be undone. */
  previous?: number | boolean | string | null
}

export interface MarketEvidence {
  searchedAt: string
  queries: string[]
  readPages: boolean
  facts: EvidenceFact[]
  /** Facts the model returned that failed the quote check. */
  dropped: number
  /** Search results removed before the model saw them. */
  filtered?: { restricted: number; offTopic: number; injection: number }
}

/** Where the people in a real test came from. Warm networks convert differently from strangers, so the log keeps it. */
export const TEST_SOURCES = ['warm', 'community', 'paid', 'cold', 'mixed'] as const
export type TestSource = (typeof TEST_SOURCES)[number]

/**
 * The founder's count from the real 14-day test, kept beside the prediction the saved run froze.
 * Typed by the founder after the test; the app never changes the model from one result.
 */
export interface TestResult {
  /** People the offer went to, including people who never replied. */
  offered: number
  /** People still using it or paying on the last day. */
  active: number
  source: TestSource
  note?: string
  loggedAt: string
  /** The run's own prediction when the result was logged: copied from the saved plan, never edited. */
  predicted: { people: number; day: number; expected: number; low: number; high: number; goAt: number; stopBelow: number }
  /** What the count means against the go and stop marks, scaled to the people actually offered. */
  call: 'go' | 'fix' | 'stop'
}

export interface SavedRun {
  id: string
  createdAt: string
  brief: Brief
  result: EnsembleResult
  /** The real test's count, if the founder logged one. */
  testResult?: TestResult
  /**
   * Runs saved by older versions may also carry `outcomes`, `outcome`, `passRule` and `parentId`
   * from real-test logging. They are left in storage and ignored.
   */
  /** Runs saved before citations were folded into market evidence. */
  citations?: Citation[]
  evidence?: MarketEvidence
}
