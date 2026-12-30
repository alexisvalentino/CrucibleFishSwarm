// Track record: the founder's real test counts held against the predictions saved runs froze.
// It measures how the model did. It changes nothing in the simulation; a calibrated expectation is
// shown beside the model's own number, and only once enough tests exist to say anything.
import { plan } from './advice'
import type { SavedRun, TestResult, TestSource } from './types'
import { TEST_SOURCES } from './types'

/** Tests needed before a correction is offered. Below this the app only shows the record. This is a rule of thumb. */
export const MIN_TESTS_TO_CALIBRATE = 30
/** How much weight the correction gets at n tests: n / (n + SHRINK), so a few tests move it only a little. */
const SHRINK = 30

export const SOURCE_LABEL: Record<TestSource, string> = {
  warm: 'People I know or warm intros',
  community: 'A community or group',
  paid: 'Paid ads',
  cold: 'Cold outreach',
  mixed: 'A mix',
}

export interface ResultInput {
  offered: number
  active: number
  source: TestSource
  note?: string
}

/** Why an entry can't be logged, or undefined when it can. */
export function resultProblem(i: Partial<ResultInput>): string | undefined {
  if (!Number.isInteger(i.offered) || (i.offered as number) < 1) return 'Enter how many people you offered it to (a whole number, 1 or more).'
  if (!Number.isInteger(i.active) || (i.active as number) < 0) return 'Enter how many were still using it or paying (a whole number, 0 or more).'
  if ((i.active as number) > (i.offered as number)) return 'More people active than offered. Check the two counts.'
  if (!i.source || !(TEST_SOURCES as readonly string[]).includes(i.source)) return 'Say where the people came from.'
  return undefined
}

/** The marks scaled to the people actually offered, as the first-real-test checklist says to do. */
export function callFor(active: number, offered: number, p: { people: number; goAt: number; stopBelow: number }): TestResult['call'] {
  const k = offered / p.people
  if (active >= Math.ceil(p.goAt * k - 1e-9)) return 'go'
  if (active < p.stopBelow * k) return 'stop'
  return 'fix'
}

/** Build the record for a saved run. The prediction comes from the run as it was saved. */
export function makeResult(run: SavedRun, input: ResultInput, now = new Date()): TestResult {
  const problem = resultProblem(input)
  if (problem) throw new Error(problem)
  const pl = plan(run.brief, run.result)
  const predicted = {
    people: pl.outlook.people,
    day: pl.outlook.day,
    expected: pl.outlook.expected,
    low: pl.outlook.low,
    high: pl.outlook.high,
    goAt: pl.test.goAt,
    stopBelow: pl.test.stopBelow,
  }
  const note = input.note?.trim().slice(0, 500)
  return {
    offered: input.offered,
    active: input.active,
    source: input.source,
    ...(note ? { note } : {}),
    loggedAt: now.toISOString(),
    predicted,
    call: callFor(input.active, input.offered, predicted),
  }
}

const rate = (count: number, of: number) => (of > 0 ? count / of : 0)
export const predictedRate = (t: TestResult) => rate(t.predicted.expected, t.predicted.people)
export const actualRate = (t: TestResult) => rate(t.active, t.offered)
/** Whether the real rate fell inside the range the run called likely. */
export const insideRange = (t: TestResult) => {
  const a = actualRate(t)
  return a >= rate(t.predicted.low, t.predicted.people) - 1e-9 && a <= rate(t.predicted.high, t.predicted.people) + 1e-9
}

const clamp = (p: number) => Math.min(0.98, Math.max(0.02, p))
const logit = (p: number) => Math.log(clamp(p) / (1 - clamp(p)))
const sigmoid = (z: number) => 1 / (1 + Math.exp(-z))

export interface Calibration {
  /** Tests that were logged. */
  n: number
  /** Whether n is large enough to offer a correction. */
  ready: boolean
  /** Mean of (actual − expected) as a share of people. Positive: the model was too low. */
  bias: number
  /** Mean absolute gap, as a share of people. */
  meanError: number
  /** Share of tests where the real rate landed inside the run's likely range. The run claims about 80%. */
  hitRate: number
  /** Log-odds shift the correction applies, already weighted by how many tests there are. 0 until ready. */
  shift: number
}

export function calibrate(results: TestResult[]): Calibration {
  const n = results.length
  if (n === 0) return { n, ready: false, bias: 0, meanError: 0, hitRate: 0, shift: 0 }
  const bias = results.reduce((a, t) => a + (actualRate(t) - predictedRate(t)), 0) / n
  const meanError = results.reduce((a, t) => a + Math.abs(actualRate(t) - predictedRate(t)), 0) / n
  const hitRate = results.filter(insideRange).length / n
  const ready = n >= MIN_TESTS_TO_CALIBRATE
  const offset = results.reduce((a, t) => a + (logit(actualRate(t)) - logit(predictedRate(t))), 0) / n
  const shift = ready ? offset * (n / (n + SHRINK)) : 0
  return { n, ready, bias, meanError, hitRate, shift }
}

/** A rate moved by the correction. With no correction it is returned unchanged. */
export const adjustRate = (rate_: number, c: Pick<Calibration, 'shift'>) => (c.shift === 0 ? rate_ : sigmoid(logit(rate_) + c.shift))

/** The logged results of a set of saved runs, newest first. */
export const resultsOf = (runs: SavedRun[]): Array<{ run: SavedRun; result: TestResult }> =>
  runs
    .filter((r): r is SavedRun & { testResult: TestResult } => !!r.testResult)
    .map((run) => ({ run, result: run.testResult }))
    .sort((a, b) => b.result.loggedAt.localeCompare(a.result.loggedAt))

const csvCell = (v: string | number) => {
  const s = String(v)
  // A cell that starts with = + - or @ can run as a formula when the file opens in a spreadsheet.
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe
}

/** Every logged test as CSV, one row per saved run. */
export function resultsCsv(runs: SavedRun[]): string {
  const head = ['idea', 'saved_at', 'logged_at', 'source', 'people_offered', 'active_on_day_14', 'actual_rate', 'predicted_people', 'predicted_active', 'predicted_low', 'predicted_high', 'predicted_rate', 'go_at', 'stop_below', 'call', 'inside_likely_range', 'note']
  const rows = resultsOf(runs).map(({ run, result: t }) =>
    [
      run.brief.ideaName,
      run.createdAt,
      t.loggedAt,
      t.source,
      t.offered,
      t.active,
      actualRate(t).toFixed(4),
      t.predicted.people,
      t.predicted.expected,
      t.predicted.low,
      t.predicted.high,
      predictedRate(t).toFixed(4),
      t.predicted.goAt,
      t.predicted.stopBelow,
      t.call,
      insideRange(t) ? 'yes' : 'no',
      t.note ?? '',
    ]
      .map(csvCell)
      .join(','),
  )
  return [head.join(','), ...rows].join('\n') + '\n'
}
