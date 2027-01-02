import { DRIVERS, driversForDepth } from './drivers'
import { logit, mulberry32, quantile, sigmoid } from './rng'
import { behaviorReport } from './behavior'
import { DEFAULT_MARKET, marketOffsets, pricingOf, providerFee, stepSupply, supplyCoverage, supplyOffsets, trialDaysOf, type MarketInputs } from './market'
import {
  SEGMENTS,
  STATES,
  TRANSITIONS,
  type ActivityBand,
  type CohortPriors,
  type CohortRow,
  type ContagionEvent,
  type DayPoint,
  type EnsembleResult,
  type ProfileRecord,
  type ProfileTraits,
  type RunConfig,
  type Segment,
  type SeedRange,
  type SingleRun,
  type State,
  type Transition,
  type Verdict,
} from './types'

/* ------------------------------------------------------------------------- */
/* Model constants                                                            */
/* ------------------------------------------------------------------------- */

/** Target average daily probabilities at default sensitivity, before peer signals. Hand-set, not fitted. */
export const TARGET: Record<Transition, number> = {
  aware: 0.06,
  try: 0.055,
  adopt: 0.11,
  dropTrial: 0.05,
  pay: 0.05,
  lapse: 0.02,
  churn: 0.015,
  leave: 0.06,
  winback: 0.02,
}

/** Which transitions are possible from each state, in draw order. */
const OUT: Partial<Record<State, Array<[Transition, State]>>> = {
  unaware: [['aware', 'heard']],
  heard: [['try', 'trying']],
  trying: [
    ['adopt', 'using'],
    ['dropTrial', 'stopped'],
  ],
  using: [
    ['pay', 'paying'],
    ['lapse', 'stopped'],
  ],
  paying: [['churn', 'stopped']],
  stopped: [
    ['leave', 'left'],
    ['winback', 'trying'],
  ],
}

export const SEGMENT_MIX: Record<Segment, { share: number; t: Omit<ProfileTraits, 'id' | 'segment'> }> = {
  'Core Urban': { share: 0.3, t: { need: 0.6, priceSensitivity: 0.5, trustNeed: 0.4, connectedness: 0.6, engagement: 0.55 } },
  'Power User': { share: 0.2, t: { need: 0.75, priceSensitivity: 0.3, trustNeed: 0.3, connectedness: 0.5, engagement: 0.75 } },
  Budget: { share: 0.25, t: { need: 0.5, priceSensitivity: 0.8, trustNeed: 0.5, connectedness: 0.45, engagement: 0.45 } },
  'Late Majority': { share: 0.25, t: { need: 0.4, priceSensitivity: 0.55, trustNeed: 0.75, connectedness: 0.35, engagement: 0.35 } },
}

/**
 * How unsure we are of each hand-set daily rate, as ± log-odds. 0.4 moves a rate's odds by up to about
 * ×0.67 or ×1.5, so 6% a day spans roughly 4% to 9%. This is itself a judgement, not a fitted number.
 */
export const RATE_UNCERTAINTY = 0.4
/** Runs with the rates redrawn, used for the assumption range. */
export const ASSUMPTION_DRAWS = 24

export const NEIGHBOURS = 6
/** Log-odds per share of active (positive) or stopped (friction) neighbours. */
export const WOM_WEIGHTS = { aware: 2.5, tryPositive: 1.5, tryFriction: 1.5, lossFriction: 1.0 } as const
const ACTIVE_IDX = [STATES.indexOf('using'), STATES.indexOf('paying')]
const STOP_IDX = [STATES.indexOf('stopped'), STATES.indexOf('left')]

const clamp = (v: number, lo = 0.05, hi = 0.95) => Math.min(hi, Math.max(lo, v))

/* ------------------------------------------------------------------------- */
/* Profiles                                                                   */
/* ------------------------------------------------------------------------- */

const ACTIVITY_ENGAGEMENT: Record<ActivityBand, number> = { '0': 0.15, '1-7': 0.35, '8-15': 0.6, '16-30': 0.85 }

export function generateProfiles(n: number, rand: () => number, priors?: CohortPriors) {
  const profiles: ProfileTraits[] = []
  const initial: State[] = []
  const cells = priors?.joint3 ?? []
  const cellTotal = cells.reduce((a, c) => a + c.count, 0)
  const residual = priors ? Math.max(0, priors.rowCount - cellTotal) : 0

  for (let i = 0; i < n; i++) {
    let r = rand()
    let segment: Segment = SEGMENTS[SEGMENTS.length - 1]
    for (const s of SEGMENTS) {
      if (r < SEGMENT_MIX[s].share) {
        segment = s
        break
      }
      r -= SEGMENT_MIX[s].share
    }
    const base = SEGMENT_MIX[segment].t
    const jitter = () => (rand() - 0.5) * 0.3
    const p: ProfileTraits = {
      id: `P-${String(i + 1).padStart(3, '0')}`,
      segment,
      need: clamp(base.need + jitter()),
      priceSensitivity: clamp(base.priceSensitivity + jitter()),
      trustNeed: clamp(base.trustNeed + jitter()),
      connectedness: clamp(base.connectedness + jitter()),
      engagement: clamp(base.engagement + jitter()),
    }

    // Initial state. Without priors, a small seed audience has already heard of the idea.
    let state: State = rand() < 0.08 ? 'heard' : 'unaware'
    const pick = rand()
    if (priors) {
      // Sample a joint cell (preserves status × activity × feature combinations).
      // Rows in suppressed (<5) cells fall back to the marginal status shares.
      let x = pick * (cellTotal + residual)
      let matched = false
      for (const c of cells) {
        if (x < c.count) {
          state = c.status
          p.engagement = clamp(ACTIVITY_ENGAGEMENT[c.activity] + jitter() * 0.5)
          if (c.features === '3+') p.need = clamp(p.need + 0.15)
          if (c.features === '0') p.need = clamp(p.need - 0.1)
          matched = true
          break
        }
        x -= c.count
      }
      if (!matched) {
        let y = rand()
        for (const s of STATES) {
          if (y < priors.stateShares[s]) {
            state = s
            break
          }
          y -= priors.stateShares[s]
        }
      }
    } else {
      rand() // keep draw count identical across modes
    }
    profiles.push(p)
    initial.push(state)
  }
  return { profiles, initial }
}

function buildNetwork(n: number, rand: () => number): Int32Array {
  const net = new Int32Array(n * NEIGHBOURS)
  for (let i = 0; i < n; i++) {
    net[i * NEIGHBOURS + 0] = (i + 1) % n
    net[i * NEIGHBOURS + 1] = (i - 1 + n) % n
    net[i * NEIGHBOURS + 2] = (i + 2) % n
    net[i * NEIGHBOURS + 3] = (i - 2 + n) % n
    net[i * NEIGHBOURS + 4] = Math.floor(rand() * n)
    net[i * NEIGHBOURS + 5] = Math.floor(rand() * n)
  }
  return net
}

/* ------------------------------------------------------------------------- */
/* Transition logits                                                          */
/* ------------------------------------------------------------------------- */

function driverOffset(p: ProfileTraits, t: Transition, sensitivity: Record<string, number>) {
  let x = 0
  for (const d of DRIVERS) {
    const e = d.effects[t]
    if (e) x += (sensitivity[d.id] ?? 1) * e * d.weight(p)
  }
  return x
}

/** Population-average driver offset at default sensitivity; anchors TARGET probabilities. */
const DEFAULT_OFFSET: Record<Transition, number> = (() => {
  const rand = mulberry32(1)
  const { profiles } = generateProfiles(2000, rand)
  const ones = Object.fromEntries(DRIVERS.map((d) => [d.id, 1]))
  const out = {} as Record<Transition, number>
  for (const t of TRANSITIONS) {
    out[t] = profiles.reduce((a, p) => a + driverOffset(p, t, ones), 0) / profiles.length
  }
  return out
})()

const BASE_LOGIT = Object.fromEntries(
  TRANSITIONS.map((t) => [t, logit(TARGET[t]) - DEFAULT_OFFSET[t]]),
) as Record<Transition, number>

function wom(p: ProfileTraits, sensitivity: Record<string, number>) {
  let pos = 1
  let fric = 0.8
  for (const d of DRIVERS) {
    const s = sensitivity[d.id] ?? 1
    if (d.effects.womPositive) pos += s * d.effects.womPositive * d.weight(p)
    if (d.effects.womFriction) fric += s * d.effects.womFriction * d.weight(p)
  }
  return { pos, fric }
}

/* ------------------------------------------------------------------------- */
/* Single seeded run                                                          */
/* ------------------------------------------------------------------------- */

/**
 * A change of market inputs partway through a run: days 1 to `afterDay` use the run's own inputs,
 * later days use `market`. Profiles, contacts and every random draw stay the same, so the two
 * runs differ only by the change.
 */
export interface SwitchAt {
  afterDay: number
  market: MarketInputs
}

export function simulateOnce(config: RunConfig, seed: number, keepDetail = false, rateShift?: Partial<Record<Transition, number>>, switchAt?: SwitchAt): SingleRun {
  const rand = mulberry32(seed)
  const n = config.profiles
  const { profiles, initial } = generateProfiles(n, rand, config.priors)
  const net = buildNetwork(n, rand)

  const sens = config.sensitivity
  let market = config.market ?? DEFAULT_MARKET
  // Two-sided marketplaces: providers signed up so far. Deterministic, so seeds stay comparable.
  let supply = market.supply && market.supply.needed > 0 ? market.supply : undefined
  let fee = providerFee(market)
  let signedUp = supply ? Math.max(0, supply.atStart) : 0
  const providers: number[] = supply ? [signedUp] : []
  const T = TRANSITIONS.length
  const staticLogit = new Float64Array(n * T)
  const womPos = new Float64Array(n)
  const womFric = new Float64Array(n)
  const fill = (m: MarketInputs) => {
    const mkt = marketOffsets(m)
    profiles.forEach((p, i) => {
      const adj = config.segmentAdjust?.[p.segment]
      TRANSITIONS.forEach((t, j) => {
        const a = adj?.[t] ?? 0
        staticLogit[i * T + j] =
          BASE_LOGIT[t] + (rateShift?.[t] ?? 0) + driverOffset(p, t, sens) + (mkt[t] ?? 0) + Math.max(-1, Math.min(1, a))
      })
    })
  }
  fill(market)
  profiles.forEach((p, i) => {
    const w = wom(p, sens)
    womPos[i] = w.pos
    womFric[i] = w.fric
  })
  const tIdx = Object.fromEntries(TRANSITIONS.map((t, j) => [t, j])) as Record<Transition, number>
  // Free trial: the day each profile first tried it, so paying can wait until the trial is over. Only used
  // when a trial is set, and it adds no random draw, so a run without a trial is unchanged.
  const firstTry = new Int16Array(n).fill(-1)
  const trialOf = (m: MarketInputs) => trialDaysOf(pricingOf(m))

  let state = Int8Array.from(initial.map((s) => STATES.indexOf(s)))
  const counts: number[][] = [tally(state)]
  const conversions: number[] = [0]
  const churn: number[] = [0]
  const womMoves: number[] = [0]
  const logs: ProfileRecord['log'][] = keepDetail ? profiles.map(() => []) : []
  const events: ContagionEvent[] = []

  for (let day = 1; day <= config.days; day++) {
    if (switchAt && day === switchAt.afterDay + 1) {
      market = switchAt.market
      fill(market)
      fee = providerFee(market)
      // Providers already signed up stay signed up; only the provider side's own inputs change.
      if (supply && market.supply && market.supply.needed > 0) supply = market.supply
    }
    const next = Int8Array.from(state)
    const trialDays = trialOf(market)
    let conv = 0
    let ch = 0
    let wm = 0
    const sup = supply ? supplyOffsets(supplyCoverage(supply, signedUp)) : undefined

    for (let i = 0; i < n; i++) {
      const u = rand() // exactly one draw per profile per day, so paired comparisons share their random numbers
      const from = STATES[state[i]]
      const options = OUT[from]
      if (!options) continue

      let posN = 0
      let fricN = 0
      for (let k = 0; k < NEIGHBOURS; k++) {
        const s = state[net[i * NEIGHBOURS + k]]
        if (s === ACTIVE_IDX[0] || s === ACTIVE_IDX[1]) posN++
        else if (s === STOP_IDX[0] || s === STOP_IDX[1]) fricN++
      }
      const posF = posN / NEIGHBOURS
      const fricF = fricN / NEIGHBOURS

      let acc = 0
      for (const [t, to] of options) {
        // Inside a free trial nobody can be asked to pay yet.
        // People who were already using it on day 0 (customer data) have no first try in the window and are not held back.
        if (t === 'pay' && trialDays > 0 && firstTry[i] >= 0 && day - firstTry[i] < trialDays) continue
        let x = staticLogit[i * T + tIdx[t]]
        if (t === 'aware') x += WOM_WEIGHTS.aware * womPos[i] * posF
        if (t === 'try') x += WOM_WEIGHTS.tryPositive * womPos[i] * posF - WOM_WEIGHTS.tryFriction * womFric[i] * fricF
        if (t === 'lapse' || t === 'churn') x += WOM_WEIGHTS.lossFriction * womFric[i] * fricF
        if (sup?.[t]) x += sup[t]!
        acc += sigmoid(x) * 0.95
        if (u < acc) {
          const toIdx = STATES.indexOf(to)
          next[i] = toIdx
          if (to === 'trying' && firstTry[i] < 0) firstTry[i] = day
          if (to === 'using' || to === 'paying') conv++
          if (to === 'stopped') ch++
          const positive = (t === 'aware' || t === 'try' || t === 'adopt') && posN >= 2
          const friction = to === 'stopped' && fricN >= 2
          if (positive) wm++
          if (keepDetail) {
            logs[i].push({ day, from, to, peers: { positive: posN, friction: fricN } })
            if (positive || friction) {
              events.push({
                day,
                profileId: profiles[i].id,
                kind: positive ? 'positive' : 'friction',
                to,
                signals: positive ? posN : fricN,
              })
            }
          }
          break
        }
      }
    }
    state = next
    counts.push(tally(state))
    if (supply) {
      const c = counts[counts.length - 1]
      signedUp = stepSupply(supply, signedUp, activeShare(c, n), fee)
      providers.push(signedUp)
    }
    conversions.push(conv)
    churn.push(ch)
    womMoves.push(wm)
  }

  const segments = Object.fromEntries(SEGMENTS.map((s) => [s, { n: 0, active: 0, initialActive: 0 }])) as SingleRun['segments']
  const isActive = (x: number) => x === ACTIVE_IDX[0] || x === ACTIVE_IDX[1]
  profiles.forEach((p, i) => {
    const a = segments[p.segment]
    a.n++
    if (isActive(state[i])) a.active++
    if (isActive(STATES.indexOf(initial[i]))) a.initialActive++
  })
  const run: SingleRun = { seed, counts, conversions, churn, womMoves, segments }
  if (supply) run.providers = providers
  if (keepDetail) {
    run.profiles = profiles.map((p, i) => ({
      ...p,
      initial: initial[i],
      final: STATES[state[i]],
      log: logs[i],
      contacts: Array.from({ length: NEIGHBOURS }, (_, k) => profiles[net[i * NEIGHBOURS + k]].id),
    }))
    run.events = events
  }
  return run
}

function tally(state: Int8Array): number[] {
  const c = new Array(STATES.length).fill(0)
  for (const s of state) c[s]++
  return c
}

export const activeShare = (counts: number[], n: number) =>
  (counts[ACTIVE_IDX[0]] + counts[ACTIVE_IDX[1]]) / n

/** Active profiles as a share of everyone who has been reached (not unaware). */
export function reachedConversion(counts: number[]) {
  const reached = counts.reduce((a, c, i) => (i === UNAWARE_IDX ? a : a + c), 0)
  return reached ? (counts[ACTIVE_IDX[0]] + counts[ACTIVE_IDX[1]]) / reached : 0
}
const UNAWARE_IDX = STATES.indexOf('unaware')

/* ------------------------------------------------------------------------- */
/* Ensemble                                                                   */
/* ------------------------------------------------------------------------- */

export const seedFor = (base: number, i: number) => (base + i * 7919) >>> 0

export function runSeeds(config: RunConfig, withDetail: boolean, rateShift?: Partial<Record<Transition, number>>): SingleRun[] {
  return Array.from({ length: config.seeds }, (_, i) =>
    simulateOnce(config, seedFor(config.baseSeed, i), withDetail, rateShift),
  )
}

/** Day-30 P10, P50, P90, day-7 P50 and end slope of a set of seed runs. */
export function finalOf(runs: SingleRun[], config: RunConfig): EnsembleResult['final'] {
  const at = (d: number) => runs.map((r) => activeShare(r.counts[d], config.profiles))
  const end = at(config.days)
  const p50 = quantile(end, 0.5)
  return {
    p10: quantile(end, 0.1),
    p50,
    p90: quantile(end, 0.9),
    day7: quantile(at(Math.min(7, config.days)), 0.5),
    slope: (p50 - quantile(at(Math.max(0, config.days - 7)), 0.5)) / 7,
  }
}

/**
 * Each hand-set daily rate moved on its own, down then up by RATE_UNCERTAINTY log-odds, on the same
 * seeds as the main run. Shows which single rate the result leans on most. Same seeds, so the moves
 * are differences in the rate, not in luck.
 */
function rateSwingOf(config: RunConfig, drivers: EnsembleResult['drivers'], tick: () => void): NonNullable<EnsembleResult['rateSwing']> {
  return TRANSITIONS.map((t) => {
    const end = (sign: number) => {
      const f = finalOf(runSeeds(config, false, { [t]: sign * RATE_UNCERTAINTY }), config)
      return { p50: f.p50, action: decideVerdict(f, drivers, config.profiles).action }
    }
    const row = { rate: t, low: end(-1), high: end(1) }
    tick()
    return row
  })
}

/** Mean final active share across seeds; smoother than the median for attribution. */
function finalMean(runs: SingleRun[], n: number) {
  return runs.reduce((a, r) => a + activeShare(r.counts[r.counts.length - 1], n), 0) / runs.length
}

export function validateConfig(c: RunConfig) {
  if (!Number.isInteger(c.profiles) || c.profiles < 10 || c.profiles > 400) throw new Error('profiles must be 10–400')
  if (!Number.isInteger(c.seeds) || c.seeds < 2 || c.seeds > 12) throw new Error('seeds must be 2–12')
  if (!Number.isInteger(c.days) || c.days < 7 || c.days > 30) throw new Error('days must be 7–30')
  if (![5, 10, 15].includes(c.depth)) throw new Error('depth must be 5, 10 or 15')
}

/**
 * `quick` (slider moves) keeps the main runs and the driver bars but skips the assumption redraws and the
 * rate swings, which are most of the cost. The result is marked quick so it can't be published as is.
 */
export function runEnsemble(full: RunConfig, onProgress?: (done: number, total: number) => void, opts: { quick?: boolean } = {}): EnsembleResult {
  validateConfig(full)
  // The AI review never sets the result: the action, the chart and the pass marks come from the rules.
  // Its adjustments are run on the same seeds and shown beside it as a what-if (aiWhatIf).
  const config: RunConfig = { ...full, segmentAdjust: undefined }
  const n = config.profiles
  const drivers = driversForDepth(config.depth)
  const total = opts.quick ? 1 + drivers.length : 2 + drivers.length + TRANSITIONS.length
  let done = 0
  const tick = () => onProgress?.(++done, total)

  const baseRuns = runSeeds(config, true)
  tick()

  const series: DayPoint[] = []
  let maPrev: number[] = []
  for (let d = 0; d <= config.days; d++) {
    const shares = baseRuns.map((r) => activeShare(r.counts[d], n))
    const reachedArr = baseRuns.map((r) => reachedConversion(r.counts[d]))
    const mean = (arr: number[]) => arr.reduce((a, b) => a + b, 0) / arr.length
    const conv = mean(baseRuns.map((r) => r.conversions[d]))
    const ch = mean(baseRuns.map((r) => r.churn[d]))
    maPrev = [...maPrev, conv - ch].slice(-5)
    const stateShares = Object.fromEntries(
      STATES.map((s, si) => [s, mean(baseRuns.map((r) => r.counts[d][si] / n))]),
    ) as Record<State, number>
    series.push({
      day: d,
      p10: quantile(shares, 0.1),
      p50: quantile(shares, 0.5),
      p90: quantile(shares, 0.9),
      conversions: conv,
      churn: ch,
      netFlowMA: mean(maPrev),
      shares: stateShares,
      reached: { p10: quantile(reachedArr, 0.1), p50: quantile(reachedArr, 0.5), p90: quantile(reachedArr, 0.9) },
      ...(baseRuns[0].providers ? { providers: mean(baseRuns.map((r) => r.providers![d])) } : {}),
    })
  }

  const last = series[series.length - 1]
  const day7 = series[Math.min(7, config.days)].p50
  const back = series[Math.max(0, config.days - 7)].p50
  const slope = (last.p50 - back) / 7

  const baselineFinal = finalMean(baseRuns, n)
  const driverImpacts = drivers.map((d) => {
    const neutral = runSeeds({ ...config, sensitivity: { ...config.sensitivity, [d.id]: 0 } }, false)
    tick()
    return {
      id: d.id,
      label: d.label,
      impact: baselineFinal - finalMean(neutral, n),
      sensitivity: config.sensitivity[d.id] ?? 1,
    }
  })

  const detail = baseRuns[0]
  const profiles = detail.profiles ?? []
  const events = detail.events ?? []

  const markers: EnsembleResult['markers'] = []
  const womByDay = series.map((_, d) => baseRuns.reduce((a, r) => a + r.womMoves[d], 0))
  const peakDay = womByDay.indexOf(Math.max(...womByDay))
  if (peakDay > 0) markers.push({ day: peakDay, kind: 'W', label: 'Word-of-mouth peak' })


  const final = { p10: last.p10, p50: last.p50, p90: last.p90, day7, slope }
  const behavior = behaviorReport(baseRuns, config.days, config.profiles)
  let assumptionRange: EnsembleResult['assumptionRange']
  let rateSwing: EnsembleResult['rateSwing']
  if (!opts.quick) {
    assumptionRange = assumptionRangeOf(config, final, driverImpacts)
    tick()
    rateSwing = rateSwingOf(config, driverImpacts, tick)
  }
  const aiWhatIf = hasAdjust(full.segmentAdjust) ? aiWhatIfOf(full, n, driverImpacts, baseRuns) : undefined
  const { priors, ...rest } = full
  return {
    config: { ...rest, hasPriors: Boolean(priors) },
    series,
    final,
    drivers: driverImpacts,
    cohorts: cohortRows(baseRuns),
    profiles,
    events,
    markers,
    verdict: decideVerdict(final, driverImpacts, n),
    testDay: { day: TEST_DAY_OF(config.days), reached: baseRuns.map((r) => reachedConversion(r.counts[TEST_DAY_OF(config.days)])) },
    behavior,
    aiWhatIf,
    assumptionRange,
    rateSwing,
    ...(opts.quick ? { quick: true as const } : {}),
  }
}

const hasAdjust = (a: RunConfig['segmentAdjust']) => !!a && Object.values(a).some((t) => t && Object.values(t).some((v) => v))

/** Same seeds and inputs with the AI adjustments on: what the AI review would change. pairs is AI minus rules per seed. */
function aiWhatIfOf(config: RunConfig, n: number, drivers: EnsembleResult['drivers'], ruleRuns: SingleRun[]): NonNullable<EnsembleResult['aiWhatIf']> {
  const runs = runSeeds(config, false)
  const final = finalOf(runs, config)
  const pairs = seedRange(runs.map((a, i) => activeShare(a.counts[config.days], n) - activeShare(ruleRuns[i].counts[config.days], n)))
  return { p10: final.p10, p50: final.p50, p90: final.p90, action: decideVerdict(final, drivers, n).action, pairs }
}

/** Smallest, median and largest of a set of per-seed values. */
export function seedRange(xs: number[]): SeedRange {
  return { n: xs.length, min: Math.min(...xs), median: quantile(xs, 0.5), max: Math.max(...xs) }
}

/**
 * How a difference compares with run-to-run noise. "consistent" means every seed moved the
 * same way; "noise" means the seeds disagree on direction or the median move is under 1 point.
 * A rule of thumb, not a significance test.
 */
export type Signal = 'consistent' | 'mixed' | 'noise'
export function signalOf(r: SeedRange, minPts = 0.01): Signal {
  if (Math.abs(r.median) < minPts) return 'noise'
  if (r.min > 0 || r.max < 0) return 'consistent'
  return 'mixed'
}

/** Per-segment day-30 active share across seeds: median and the per-seed low and high. */
function cohortRows(runs: SingleRun[]): CohortRow[] {
  return SEGMENTS.map((segment) => {
    const per = runs.map((r) => r.segments[segment]).filter((a) => a.n > 0)
    const shares = per.map((a) => a.active / a.n)
    const start = per.map((a) => a.initialActive / a.n)
    const mean = (xs: number[]) => (xs.length ? xs.reduce((x, y) => x + y, 0) / xs.length : 0)
    const activeShare = shares.length ? quantile(shares, 0.5) : 0
    return {
      segment,
      profiles: Math.round(mean(per.map((a) => a.n))),
      activeShare,
      low: shares.length ? Math.min(...shares) : 0,
      high: shares.length ? Math.max(...shares) : 0,
      delta: activeShare - mean(start),
    }
  })
}

/* ------------------------------------------------------------------------- */
/* Verdict                                                                    */

/**
 * The same idea re-run ASSUMPTION_DRAWS times with every hand-set daily rate moved by a random amount
 * within ±RATE_UNCERTAINTY log-odds. Each draw uses its own seed, so the range covers both run-to-run
 * noise and not knowing the rates. The action rule is applied to each draw with the main run's band
 * width moved to the draw's result. Reproducible: the draws come from the base seed.
 */
function assumptionRangeOf(config: RunConfig, final: EnsembleResult['final'], drivers: EnsembleResult['drivers']): NonNullable<EnsembleResult['assumptionRange']> {
  const n = config.profiles
  const rand = mulberry32((config.baseSeed ^ 0x5eed) >>> 0)
  const shares: number[] = []
  const actions: Partial<Record<Verdict, number>> = {}
  for (let i = 0; i < ASSUMPTION_DRAWS; i++) {
    const shift = Object.fromEntries(TRANSITIONS.map((t) => [t, (rand() * 2 - 1) * RATE_UNCERTAINTY])) as Record<Transition, number>
    const run = simulateOnce(config, seedFor(config.baseSeed, 1000 + i), false, shift)
    const d = config.days
    const share = activeShare(run.counts[d], n)
    const slope = (share - activeShare(run.counts[Math.max(0, d - 7)], n)) / 7
    const move = share - final.p50
    const v = decideVerdict({ p10: final.p10 + move, p50: share, p90: final.p90 + move, day7: final.day7, slope }, drivers, n).action
    shares.push(share)
    actions[v] = (actions[v] ?? 0) + 1
  }
  return { p10: quantile(shares, 0.1), p50: quantile(shares, 0.5), p90: quantile(shares, 0.9), draws: ASSUMPTION_DRAWS, uncertainty: RATE_UNCERTAINTY, actions }
}
/* ------------------------------------------------------------------------- */

export const VERDICT_RULES = {
  prototypeP50: 0.25,
  wideBand: 0.16,
  trimP50: 0.1,
  climbingSlope: 0.004,
}

/** The real test's last day, capped at the run's length. Matches DAYS in advice.ts. */
const TEST_DAY_OF = (days: number) => Math.min(14, days)

/** z for the 10th to 90th percentile, both sides: P10–P90 of a normal spans 2 × 1.2816 standard errors. */
const P10_P90_Z = 2 * 1.2816

/**
 * The P10–P90 width with the spread that profile count alone causes taken out. With n profiles a
 * share p wobbles by about √(p(1−p)/n) from seed to seed even when every seed agrees on the rates,
 * so 40 profiles made a band of 16 points on its own and picked "Just test" by profile count. What is
 * left is the disagreement the inputs cause. Without a profile count the raw width is used.
 */
export function bandWidth(final: Pick<EnsembleResult['final'], 'p10' | 'p50' | 'p90'>, profiles?: number): number {
  const width = final.p90 - final.p10
  if (!profiles || profiles <= 0) return width
  const p = Math.min(1, Math.max(0, final.p50))
  const noise = P10_P90_Z * Math.sqrt((p * (1 - p)) / profiles)
  return Math.sqrt(Math.max(0, width * width - noise * noise))
}

export function decideVerdict(
  final: EnsembleResult['final'],
  drivers: EnsembleResult['drivers'],
  profiles?: number,
): EnsembleResult['verdict'] {
  const width = bandWidth(final, profiles)
  const worst = [...drivers].sort((a, b) => a.impact - b.impact)[0]
  const R = VERDICT_RULES
  let action: Verdict
  let reason: string
  if (final.p50 >= R.prototypeP50 && width <= R.wideBand) {
    action = 'PROTOTYPE'
    reason = `Median simulated active share reaches ${(final.p50 * 100).toFixed(1)}% with a tight P10–P90 band. Build a thin prototype and test it with real users.`
  } else if (width > R.wideBand) {
    action = 'TEST FIRST'
    reason = `Seeded runs disagree (P10–P90 spans ${(width * 100).toFixed(1)} pts). Run a small real-world test before committing.`
  } else if (final.p50 < R.trimP50) {
    // Low share after 30 days is a trim signal even if it is still inching up from near zero.
    action = 'TRIM'
    reason = `Simulated active share only reaches ${(final.p50 * 100).toFixed(1)}% by the end of the window${worst ? `; ${worst.label} is the largest drag` : ''}. Trim scope to the strongest value driver, or revisit price and how often the problem comes up.`
  } else if (final.slope > R.climbingSlope) {
    action = 'WAIT BEFORE PIVOT'
    reason = `Simulated adoption is still climbing at the end of the window (+${(final.slope * 700).toFixed(1)} pts/week). Let a real test run its full window before pivoting.`
  } else {
    action = 'HOLD'
    reason = 'Simulated adoption has plateaued at a moderate level. Hold the current offer and address the largest friction driver.'
  }
  return { action, reason }
}
