import type { EnsembleResult, ProfileRecord, State } from './types'

const ACTIVE: State[] = ['using', 'paying']

export interface Story {
  id: string
  segment: string
  title: string
  final: State
  steps: string[]
}

const VERB: Partial<Record<State, string>> = {
  heard: 'heard about it',
  trying: 'started a trial',
  using: 'started using it',
  paying: 'started paying',
  stopped: 'stopped',
  left: 'left for good',
}

/** One step of a profile's log, in plain words. Every reason comes from the rule engine's own record. */
function step(l: ProfileRecord['log'][number]): string {
  const why =
    l.peers.positive >= 2 && ACTIVE.includes(l.to) === false && l.to !== 'stopped'
      ? `, ${l.peers.positive} of 6 neighbours were using it`
      : l.peers.positive >= 2 && ACTIVE.includes(l.to)
        ? `, ${l.peers.positive} of 6 neighbours were using it`
        : l.to === 'stopped' && l.peers.friction >= 2
          ? `, ${l.peers.friction} of 6 neighbours had stopped`
          : ''
  return `Day ${l.day}: ${VERB[l.to] ?? l.to}${why}`
}

/**
 * Up to three example customer paths from the inspected seed: one who pays, one who uses it,
 * and one who stopped or left. Picks the profile with the most state changes in each group,
 * then the lowest id, so the same run always shows the same stories.
 */
export function customerStories(r: EnsembleResult): Story[] {
  const pick = (want: (p: ProfileRecord) => boolean, taken: Set<string>) =>
    r.profiles
      .filter((p) => want(p) && !taken.has(p.id) && p.log.length > 0)
      .sort((a, b) => b.log.length - a.log.length || a.id.localeCompare(b.id))[0]
  const taken = new Set<string>()
  const groups: Array<[string, (p: ProfileRecord) => boolean]> = [
    ['Became a paying customer', (p) => p.final === 'paying'],
    ['Uses it but does not pay', (p) => p.final === 'using'],
    ['Tried it and stopped', (p) => p.final === 'stopped' || p.final === 'left'],
  ]
  const out: Story[] = []
  for (const [title, want] of groups) {
    const p = pick(want, taken)
    if (!p) continue
    taken.add(p.id)
    out.push({ id: p.id, segment: p.segment, title, final: p.final, steps: p.log.slice(-4).map(step) })
  }
  return out
}

export interface Finding {
  kind: 'word_of_mouth' | 'segment_gap' | 'friction_spread' | 'stalled_trials'
  text: string
  /** Day to look at on the chart. */
  day?: number
  /** Profiles in the inspected seed that show it. */
  profiles: string[]
}

/**
 * Rule-based findings from the inspected seed and the segment ranges. Each one cites the
 * day and profiles behind it, and is dropped when there is nothing to cite.
 */
export function findings(r: EnsembleResult): Finding[] {
  const out: Finding[] = []
  const pos = r.events.filter((e) => e.kind === 'positive')
  if (pos.length >= 5) {
    const byDay = new Map<number, string[]>()
    for (const e of pos) byDay.set(e.day, [...(byDay.get(e.day) ?? []), e.profileId])
    const [day, ids] = [...byDay.entries()].sort((a, b) => b[1].length - a[1].length || a[0] - b[0])[0]
    out.push({
      kind: 'word_of_mouth',
      text: `${pos.length} moves in the inspected seed happened with 2 or more active neighbours. The busiest day was day ${day} (${ids.length}).`,
      day,
      profiles: ids.slice(0, 5),
    })
  }
  const fr = r.events.filter((e) => e.kind === 'friction')
  if (fr.length >= 3) {
    out.push({
      kind: 'friction_spread',
      text: `${fr.length} profiles stopped while 2 or more neighbours had already stopped. Unhappy customers are pulling others out.`,
      day: fr[0].day,
      profiles: fr.slice(0, 5).map((e) => e.profileId),
    })
  }
  const stalled = r.profiles.filter((p) => p.log.some((l) => l.from === 'trying' && l.to === 'stopped'))
  const trialled = r.profiles.filter((p) => p.log.some((l) => l.to === 'trying'))
  if (trialled.length >= 5 && stalled.length / trialled.length >= 0.4) {
    out.push({
      kind: 'stalled_trials',
      text: `${stalled.length} of ${trialled.length} profiles who started a trial gave up during it. The first use is where most are lost.`,
      day: stalled[0].log.find((l) => l.from === 'trying' && l.to === 'stopped')?.day,
      profiles: stalled.slice(0, 5).map((p) => p.id),
    })
  }
  const sorted = [...r.cohorts].sort((a, b) => b.activeShare - a.activeShare)
  const best = sorted[0]
  const worst = sorted[sorted.length - 1]
  // Only call a gap when the ranges across seeds don't overlap.
  if (best && worst && best !== worst && best.low !== undefined && worst.high < best.low) {
    out.push({
      kind: 'segment_gap',
      text: `${best.segment} ends at ${(best.activeShare * 100).toFixed(0)}% active and ${worst.segment} at ${(worst.activeShare * 100).toFixed(0)}%, and their seed ranges don't overlap. Start with ${best.segment}.`,
      profiles: r.profiles.filter((p) => p.segment === best.segment && ACTIVE.includes(p.final)).slice(0, 3).map((p) => p.id),
    })
  }
  return out.filter((f) => f.profiles.length > 0)
}
