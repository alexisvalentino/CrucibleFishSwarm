// The "next step" comes from the simulation alone, which is at chance on real launches. The idea check is
// the part measured to rank launches better than chance. When the two point opposite ways, say so
// instead of showing one confident label.
import { quotedAction } from './actions'
import type { CheckVerdict } from './reference'
import type { Verdict } from './types'

/** A note when the simulation's action and the idea check disagree, otherwise undefined. */
export function disagreement(action: Verdict, check: CheckVerdict): string | undefined {
  if (action === 'PROTOTYPE' && check === 'weak') {
    return `The simulation says ${quotedAction(action)}, but the idea check says likely to struggle. The check is the part measured against real launches, so treat building anything as untested until the 14-day test says so.`
  }
  if (action === 'TRIM' && check === 'promising') {
    return `The simulation says ${quotedAction(action)}, but the idea check says promising. They disagree, so test the offer as it is with real people before cutting anything.`
  }
  return undefined
}
