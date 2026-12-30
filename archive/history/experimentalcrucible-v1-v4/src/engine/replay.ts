// Replay: where each simulated customer was on a given day, rebuilt from the run's own move log.
// Nothing here runs the simulation again, so playing a run back can never change its numbers.
import { STATES, type ProfileRecord, type State } from './types'

/** The state of one customer at the end of `day` (day 0 is the starting state). */
export function stateAt(p: Pick<ProfileRecord, 'initial' | 'log'>, day: number): State {
  let s = p.initial
  for (const t of p.log) {
    if (t.day > day) break
    s = t.to
  }
  return s
}

/** How many customers are in each state at the end of `day`. */
export function stateCountsAt(profiles: Array<Pick<ProfileRecord, 'initial' | 'log'>>, day: number): Record<State, number> {
  const out = Object.fromEntries(STATES.map((s) => [s, 0])) as Record<State, number>
  for (const p of profiles) out[stateAt(p, day)]++
  return out
}
