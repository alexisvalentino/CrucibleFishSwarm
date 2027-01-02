import { BUYER_LABEL, CHANNEL_LABEL, DEFAULT_MARKET, FREQUENCY_LABEL, PAIN_LABEL, SWITCHING_LABEL, TRUST_LABEL, priceText } from './market'
import type { RunMode, SavedRun } from './types'

/** One input that differs between two runs, in plain words. */
export interface InputChange {
  name: string
  a: string
  b: string
}

/** One number side by side. `delta` is b − a, in share points (0.05 = 5 pts). */
export interface NumberRow {
  name: string
  a: number
  b: number
  delta: number
}

export interface RunComparison {
  /** Runs in time order: `a` is the earlier one. */
  a: SavedRun
  b: SavedRun
  sameIdea: boolean
  actionChanged: boolean
  inputs: InputChange[]
  /** Day-30 P50, P10, P90, day 7 and day-14 conversion among reached people. */
  headline: NumberRow[]
  /** Day-30 active share per customer group, in the engine's group order. */
  groups: NumberRow[]
  /** Driver contributions that moved most, largest change first. At most `MAX_DRIVERS`. */
  drivers: NumberRow[]
}

export const MAX_DRIVERS = 5
/** Driver changes smaller than this (in share) are left out: they are seed noise, not a change. */
export const DRIVER_MIN_CHANGE = 0.005

const MODE_LABEL: Record<RunMode, string> = { rule: 'Baseline', ai: 'AI-Assisted', customer_data: 'Customer Data' }

const list = (xs: string[] | undefined) => (xs?.length ? xs.join(', ') : 'none')

/** The inputs a founder can change, as text, so any difference shows as a row. */
function inputsOf(r: SavedRun): Array<[string, string]> {
  const m = r.brief.market ?? DEFAULT_MARKET
  const c = r.result.config
  const trust = m.trustKinds ? list(m.trustKinds.map((k) => TRUST_LABEL[k])) : m.trustRisk ? 'yes' : 'none'
  return [
    ['Idea', r.brief.ideaName || 'Untitled'],
    ['Who it’s for', r.brief.targetUsers],
    ['Offer', r.brief.coreOffer],
    ['Price', priceText(m)],
    ['Buyer', BUYER_LABEL[m.buyer]],
    ['How often they need it', FREQUENCY_LABEL[m.frequency]],
    ['Pain', m.pain ? PAIN_LABEL[m.pain] : 'not set'],
    ['Switching', m.switching ? SWITCHING_LABEL[m.switching] : 'not set'],
    ['Channel', m.channel ? CHANNEL_LABEL[m.channel] : 'not set'],
    ['Trust risk', trust],
    ['They pay today', m.currentSpend ? String(m.currentSpend) : 'not set'],
    ['Region', r.brief.region || 'global'],
    ['Mode', MODE_LABEL[c.mode]],
    ['AI adjustments', c.segmentAdjust && Object.keys(c.segmentAdjust).length ? 'yes' : 'none'],
    ['Customer data', c.hasPriors ? 'yes' : 'none'],
    ['Causal depth', `${c.depth} drivers`],
    ['Seeds × profiles', `${c.seeds} × ${c.profiles}`],
  ]
}

const row = (name: string, a: number, b: number): NumberRow => ({ name, a, b, delta: b - a })
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
/** A row only when both runs have the number; older saved runs can lack day 7 or day-14 conversion. */
const rowIf = (name: string, a: unknown, b: unknown): NumberRow[] => (finite(a) && finite(b) ? [row(name, a, b)] : [])
const reached14 = (r: SavedRun) => r.result.series.find((p) => p.day === 14)?.reached?.p50
const norm = (s: string) => s.trim().toLowerCase()

/** Compare two saved runs. The earlier run is always `a`, so deltas read as "what changed since". */
export function compareRuns(x: SavedRun, y: SavedRun): RunComparison {
  const [a, b] = x.createdAt <= y.createdAt ? [x, y] : [y, x]
  const ia = inputsOf(a)
  const ib = new Map(inputsOf(b))
  const inputs = ia.filter(([k, v]) => ib.get(k) !== v).map(([name, va]) => ({ name, a: va, b: ib.get(name) ?? '' }))

  const fa = a.result.final
  const fb = b.result.final
  const headline = [
    row('Day-30 active (P50)', fa.p50, fb.p50),
    row('Low case (P10)', fa.p10, fb.p10),
    row('High case (P90)', fa.p90, fb.p90),
    ...rowIf('Day-7 active', fa.day7, fb.day7),
    ...rowIf('Day-14 conversion among people reached', reached14(a), reached14(b)),
  ]

  const gb = new Map((b.result.cohorts ?? []).map((g) => [g.segment, g.activeShare]))
  const groups = (a.result.cohorts ?? []).flatMap((g) => rowIf(g.segment, g.activeShare, gb.get(g.segment)))

  // A driver present in only one run (a different causal depth) counts as 0 in the other.
  const da = new Map(a.result.drivers.map((d) => [d.id, d]))
  const db = new Map(b.result.drivers.map((d) => [d.id, d]))
  const ids = [...new Set([...da.keys(), ...db.keys()])]
  const drivers = ids
    .map((id) => row((da.get(id) ?? db.get(id))!.label, da.get(id)?.impact ?? 0, db.get(id)?.impact ?? 0))
    .filter((d) => Math.abs(d.delta) >= DRIVER_MIN_CHANGE)
    .sort((p, q) => Math.abs(q.delta) - Math.abs(p.delta))
    .slice(0, MAX_DRIVERS)

  const sameIdea = a.brief.experimentId && b.brief.experimentId ? a.brief.experimentId === b.brief.experimentId : norm(a.brief.ideaName) === norm(b.brief.ideaName)

  return {
    a,
    b,
    sameIdea,
    actionChanged: a.result.verdict.action !== b.result.verdict.action,
    inputs,
    headline,
    groups,
    drivers,
  }
}

/**
 * The pair to open the comparison with: the run in view and the newest other run of the same idea,
 * else the two newest runs.
 */
export function defaultPair(runs: SavedRun[], activeId?: string): [string, string] | undefined {
  if (runs.length < 2) return undefined
  const byNew = [...runs].sort((p, q) => q.createdAt.localeCompare(p.createdAt))
  const active = runs.find((r) => r.id === activeId)
  if (!active) return [byNew[1].id, byNew[0].id]
  const same = (r: SavedRun) =>
    active.brief.experimentId && r.brief.experimentId ? r.brief.experimentId === active.brief.experimentId : norm(r.brief.ideaName) === norm(active.brief.ideaName)
  const sibling = byNew.find((r) => r.id !== active.id && same(r)) ?? byNew.find((r) => r.id !== active.id)!
  return [sibling.id, active.id]
}
