import { STATES, type BehaviorReport, type SingleRun, type State } from './types'

const index = (state: State) => STATES.indexOf(state)
const mean = (values: number[]) => values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0

/**
 * A behavior-first view of the finite-horizon simulation.
 *
 * These are descriptive state counts, not retention, conversion, or market
 * probabilities. A customer is "tried" once they reached trying or beyond;
 * "reached" means they are no longer unaware; and "active" means using or
 * paying at the selected calendar horizon.
 */
export function behaviorReport(runs: SingleRun[], horizon: number, population: number): BehaviorReport {
  const day = Math.max(0, Math.min(horizon, Math.max(0, ...runs.map((run) => run.counts.length - 1))))
  const at = (run: SingleRun, state: State) => run.counts[day]?.[index(state)] ?? 0
  const reached = mean(runs.map((run) => population - at(run, 'unaware')))
  const tried = mean(runs.map((run) => population - at(run, 'unaware') - at(run, 'heard')))
  const active = mean(runs.map((run) => at(run, 'using') + at(run, 'paying')))
  const stoppedOrLeft = mean(runs.map((run) => at(run, 'stopped') + at(run, 'left')))

  return {
    horizon: day,
    population,
    reached,
    tried,
    active,
    stoppedOrLeft,
    reachedShare: population ? reached / population : 0,
    triedAmongReached: reached ? tried / reached : 0,
    activeAmongReached: reached ? active / reached : 0,
    stoppedAmongTried: tried ? stoppedOrLeft / tried : 0,
    definitions: {
      reached: 'heard, trying, using, paying, stopped, or left; no longer unaware',
      tried: 'trying, using, paying, stopped, or left; reached the product flow',
      active: 'using or paying at the selected calendar day',
      stoppedOrLeft: 'stopped or permanently left by the selected calendar day',
    },
  }
}