import { quotedAction } from './actions'
import { plan } from './advice'
import { rangeText, riskRegister } from './assumptions'
import { compareRuns } from './compare'
import { sameExperiment } from './experiment'
import type { Brief, EnsembleResult, SavedRun } from './types'

/**
 * What happened and what to do, for the top of the report. Built only from the run and the founder's
 * own saved runs, by fixed rules, so it is the same every time and works with no AI. The AI summary
 * rewrites these same facts in fewer words; it is given nothing else.
 */
export interface RunSummary {
  /** One line each: the simulation's call, the strongest pull each way, and the history of this idea. */
  happened: string[]
  /** The next thing to do, most important first. */
  next: string[]
  /** How far to trust this, in one line. */
  trust: string
}

const pct = (v: number) => `${(v * 100).toFixed(1)}%`
const pts = (v: number) => `${v >= 0 ? '+' : '−'}${Math.abs(v * 100).toFixed(1)} pts`

export function runSummary(brief: Brief, r: EnsembleResult, opts: { runs?: SavedRun[]; runId?: string } = {}): RunSummary {
  const p = plan(brief, r)
  const happened: string[] = []

  happened.push(`The simulation says ${quotedAction(r.verdict.action)}: ${pct(r.final.p50)} of simulated customers are active on day 30 (range ${pct(r.final.p10)} to ${pct(r.final.p90)}).`)
  if (r.aiWhatIf) {
    const moved = r.aiWhatIf.p50 - r.final.p50
    happened.push(
      Math.abs(moved) < 0.0005
        ? `The AI review of each customer group would leave that unchanged.`
        : `If the AI review is right, that would be ${pct(r.aiWhatIf.p50)} (${pts(moved)})${r.aiWhatIf.action !== r.verdict.action ? ` and the action ${quotedAction(r.aiWhatIf.action)}` : ''}. It is shown beside the result, never used for the action or the pass marks.`
    )
  } else if (r.baseline) {
    const moved = r.final.p50 - r.baseline.p50
    happened.push(
      Math.abs(moved) < 0.0005
        ? `The AI review of each customer group left the rules-only result unchanged.`
        : `The AI review moved that by ${pts(moved)} from the rules-only ${pct(r.baseline.p50)}${r.baseline.action !== r.verdict.action ? `, which changed the action from ${quotedAction(r.baseline.action)}` : ''}.`,
    )
  }
  // Where the simulated customers ended up. Means across seeds, so whole percents: they won't match the P50 to the decimal.
  const end = r.series.at(-1)?.shares
  if (end) {
    const whole = (v: number) => `about ${Math.round(v * 100)}%`
    happened.push(`By day 30, ${whole(end.using + end.paying)} of simulated customers are using or paying, ${whole(end.trying)} are still trying it, ${whole(end.stopped + end.left)} tried it and quit, and ${whole(end.unaware + end.heard)} haven't tried it yet.`)
  }
  const up = p.works[0]
  const down = p.blocks[0]
  if (up && down) happened.push(`${up.label} helps most (${pts(up.points / 100)}); ${down.label} holds it back most (${pts(down.points / 100)}).`)
  else if (down) happened.push(`${down.label} holds it back most (${pts(down.points / 100)}), and nothing gives it a clear lift.`)
  else if (up) happened.push(`${up.label} helps most (${pts(up.points / 100)}), and nothing holds it back much.`)
  const groups = [...(r.cohorts ?? [])].sort((a, b) => b.activeShare - a.activeShare)
  if (groups.length >= 2) {
    const best = groups[0]
    const worst = groups[groups.length - 1]
    happened.push(
      best.activeShare - worst.activeShare >= 0.05
        ? `The ${best.segment} group responds best (${pct(best.activeShare)} active on day 30) and ${worst.segment} least (${pct(worst.activeShare)}).`
        : `All ${groups.length} customer groups land close together (${pct(worst.activeShare)} to ${pct(best.activeShare)} active on day 30).`,
    )
  }
  // What would change the call: a single input first, else the distance to the threshold.
  const lever = r.changes?.levers[0]
  if (lever) happened.push(`One change would flip the call: ${lever.input} ${lever.to} gives ${quotedAction(lever.action)} (${pct(lever.p50)} active on day 30).`)
  else if (r.changes?.thresholds[0]) happened.push(r.changes.thresholds[0])
  // How much the call rests on the hand-set rates.
  const range = rangeText(r)
  if (range) happened.push(range)

  // History: how this run compares with the one before it of the same idea.
  const runs = opts.runs ?? []
  const self = runs.find((x) => x.id === opts.runId)
  const same = runs.filter((x) => sameExperiment(x, brief)).sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  const before = self ? same.filter((x) => x.createdAt < self.createdAt).at(-1) : same.at(-1)
  if (before && before.id !== self?.id) {
    const now: SavedRun = self ?? { id: 'current', createdAt: new Date(8.64e15).toISOString(), brief, result: r }
    const c = compareRuns(before, now)
    const changed = c.inputs.filter((i) => i.name !== 'Idea').map((i) => `${i.name.toLowerCase()} ${i.a} → ${i.b}`)
    const move = c.headline[0]
    if (changed.length || Math.abs(move.delta) >= 0.005) {
      const what = changed.length ? `After changing ${changed.slice(0, 2).join(' and ')}${changed.length > 2 ? ` and ${changed.length - 2} more` : ''}` : 'Compared with the previous run'
      happened.push(`${what}, day-30 active moved ${pts(move.delta)}${c.actionChanged ? ` and the action went from ${quotedAction(c.a.result.verdict.action)} to ${quotedAction(r.verdict.action)}` : ''}.`)
    }
  }

  const next: string[] = []
  // The same counts the pass marks use: day-14 conversion among people reached, out of the test group.
  const d = r.series[Math.min(p.test.days, r.series.length - 1)]
  const band = d.reached ?? d
  const [lo, mid, hi] = [Math.floor(band.p10 * p.test.people), Math.round(band.p50 * p.test.people), Math.ceil(band.p90 * p.test.people)]
  next.push(`Run the ${p.test.days}-day test with ${p.test.people} people in the plan. The model expects about ${mid} to be using or paying by day ${p.test.days} (likely ${lo} to ${hi}). Go at ${p.test.goAt} or more, stop below ${p.test.stopBelow}.`)
  if (p.priority) next.push(`Fix ${p.priority.label} first: ${p.priority.fix.charAt(0).toLowerCase()}${p.priority.fix.slice(1)}`)
  // The hand-set rate this result leans on most, when it can change the call.
  const risky = riskRegister(r)?.find((x) => x.risk === 'high')
  if (risky) next.push(`Check the riskiest guess, "${risky.name.toLowerCase()}": ${risky.test.charAt(0).toLowerCase()}${risky.test.slice(1)}`)
  // The plan below has the full note; here one line is enough.
  if (p.sizeReason) {
    const at = next.findIndex((l) => l.startsWith('Run the '))
    next[at] += ` It is bigger than 40 so the go mark is at least 5; at 40 a person or two would decide the grade.`
  }
  if (p.sizeNote) next.push(p.readablePeople ? `Test with about ${p.readablePeople.toLocaleString('en-US')} people, not ${p.test.people}: a go mark of ${p.test.goAt} can't be told apart from luck.` : `Change the offer or price first: at ${p.test.people} people a go mark of ${p.test.goAt} can't be told apart from luck.`)

  const trust = 'Nothing in the simulation is measured. Every number comes from hand-set rules about fictional customers, so treat it as a bar to beat, not a forecast.'

  return { happened, next: next.slice(0, 4), trust }
}
