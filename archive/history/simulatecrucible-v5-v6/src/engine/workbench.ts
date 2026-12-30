import { STATES, type EnsembleResult, type RunConfig, type State } from './types'

export interface CountedRate {
  numerator: number
  denominator: number
  rate: number | null
}

export interface BehaviorTelemetry {
  horizon: number
  checkpoint: number
  active: { p10: number; p50: number; p90: number }
  stateShareMeans: Record<State, number>
  representativeSeed: {
    seed: number
    profiles: number
    everTried: CountedRate
    everUsed: CountedRate
    everPaid: CountedRate
    activeCheckpointCohort: CountedRate
    payingCheckpointCohort: CountedRate
    payerChurnEvents: CountedRate
  }
  note: string
}

const rate = (numerator: number, denominator: number): CountedRate => ({ numerator, denominator, rate: denominator ? numerator / denominator : null })
const active = (state: State) => state === 'using' || state === 'paying'

/** Events include day-zero initial states. Cohorts use first entry, not endpoint stocks. */
export function buildBehaviorTelemetry(result: EnsembleResult, days = result.config.days, checkpointDay = 1): BehaviorTelemetry {
  const requested = Number.isNaN(days) ? 0 : Math.max(0, days)
  const end = result.series.filter(p => p.day <= requested).sort((a, b) => b.day - a.day)[0]
  const horizon = end?.day ?? 0
  const checkpoint = Math.min(horizon, Math.max(0, Number.isNaN(checkpointDay) ? 0 : checkpointDay))
  const histories = result.profiles.map(profile => {
    const events = [{ day: 0, to: profile.initial }, ...profile.log.filter(e => e.day <= horizon).sort((a, b) => a.day - b.day)]
    const first = (matches: (state: State) => boolean) => events.find(e => matches(e.to))?.day ?? Infinity
    const firstPay = first(s => s === 'paying')
    return {
      tried: first(s => s === 'trying' || active(s)),
      used: first(active), paid: firstPay,
      state: events[events.length - 1].to,
      churned: profile.log.some(e => e.day <= horizon && e.day > firstPay && e.from === 'paying' && e.to === 'stopped'),
    }
  })
  const count = (predicate: (h: typeof histories[number]) => boolean) => histories.filter(predicate).length
  const cohort = (first: 'used' | 'paid', matches: (s: State) => boolean) => rate(
    count(h => h[first] <= checkpoint && matches(h.state)), count(h => h[first] <= checkpoint),
  )
  return {
    horizon, checkpoint,
    active: { p10: end?.p10 ?? 0, p50: end?.p50 ?? 0, p90: end?.p90 ?? 0 },
    stateShareMeans: Object.fromEntries(STATES.map(s => [s, end?.shares[s] ?? 0])) as Record<State, number>,
    representativeSeed: {
      seed: result.config.baseSeed, profiles: histories.length,
      everTried: rate(count(h => h.tried <= horizon), histories.length),
      everUsed: rate(count(h => h.used <= horizon), histories.length),
      everPaid: rate(count(h => h.paid <= horizon), histories.length),
      activeCheckpointCohort: cohort('used', active),
      payingCheckpointCohort: cohort('paid', s => s === 'paying'),
      payerChurnEvents: rate(count(h => h.paid < horizon && h.churned), count(h => h.paid < horizon)),
    },
    note: 'Simulation telemetry is modeled, not observed customer evidence. Active ranges span ensemble seeds; state-share means are ensemble means at the matched horizon, not quantiles. Event and first-entry cohort metrics describe only the representative (first) seed profiles, including initial states. Ever-tried includes using/paying initial states. Cohorts count those first using/paying by checkpoint and the same identities active/paying at horizon, not uninterrupted retention. Payer churn counts profiles with a paying-to-stopped event among those first paying strictly before horizon. No repeat-use metric is available without session events.',
  }
}

export interface FrozenExperimentRecord {
  schemaVersion: 1
  frozen: true
  createdAt: string
  horizon: number
  config: RunConfig
  assumptions: string[]
  telemetry: BehaviorTelemetry
  verdict: EnsembleResult['verdict']
}

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object') {
    for (const child of Object.values(value)) deepFreeze(child)
    Object.freeze(value)
  }
  return value
}

export function buildFrozenExperimentRecord(config: RunConfig, result: EnsembleResult, assumptions: string[], createdAt: string): FrozenExperimentRecord {
  const telemetry = buildBehaviorTelemetry(result, config.days)
  return deepFreeze(structuredClone({ schemaVersion: 1 as const, frozen: true as const, createdAt, horizon: telemetry.horizon, config, assumptions, telemetry, verdict: result.verdict }))
}
