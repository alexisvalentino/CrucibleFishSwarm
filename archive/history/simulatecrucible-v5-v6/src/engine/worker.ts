/// <reference lib="webworker" />
import { actionChanges } from './levers'
import { runEnsemble } from './simulate'
import { whatIf, type WhatIfChange, type WhatIfResult } from './whatif'
import type { EnsembleResult, ProfileRecord, RunConfig } from './types'

export type WorkerRequest =
  /** `quick`: a slider move. Skips the slow checks; see runEnsemble. */
  | { id: number; config: RunConfig; quick?: boolean }
  /** Seed-paired what-if for the shown run. Never changes that run. */
  | { id: number; config: RunConfig; whatIf: { change: WhatIfChange; fromDay: number; profiles: ProfileRecord[] } }
export type WorkerResponse =
  | { id: number; type: 'progress'; done: number; total: number }
  | { id: number; type: 'done'; result: EnsembleResult }
  | { id: number; type: 'whatif'; result: WhatIfResult }
  | { id: number; type: 'error'; message: string }

self.onmessage = (e: MessageEvent<WorkerRequest>) => {
  const req = e.data
  const { id, config } = req
  const post = (m: WorkerResponse) => (self as unknown as Worker).postMessage(m)
  try {
    if ('whatIf' in req) {
      post({ id, type: 'whatif', result: whatIf(config, { profiles: req.whatIf.profiles }, req.whatIf.change, req.whatIf.fromDay) })
      return
    }
    const quick = 'quick' in req && !!req.quick
    const result = runEnsemble(config, (done, total) => post({ id, type: 'progress', done, total }), { quick })
    // Uses the full config, including customer priors that the result itself leaves out.
    post({ id, type: 'done', result: quick ? result : { ...result, changes: actionChanges(config, result) } })
  } catch (err) {
    post({ id, type: 'error', message: err instanceof Error ? err.message : String(err) })
  }
}
