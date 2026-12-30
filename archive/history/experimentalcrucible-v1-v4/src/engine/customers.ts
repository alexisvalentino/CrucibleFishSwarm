import { findings } from './stories'
import type { EnsembleResult, ProfileRecord, State, TransitionLog } from './types'


const ACTIVE: State[] = ['using', 'paying']
const STOPPED: State[] = ['stopped', 'left']

/** State at the end of `day`, read from the profile's own log. Day 0 is the starting state. */
export function stateOn(p: ProfileRecord, day: number): State {
  let s = p.initial
  for (const l of p.log) {
    if (l.day > day) break
    s = l.to
  }
  return s
}

/**
 * The contacts behind one move: who was active, and who had stopped, at the end of the day before.
 * These are the same states the simulation counted, so the lists match the move's peer counts.
 * Empty on runs saved before contacts were recorded.
 */
export function peersAt(p: ProfileRecord, l: TransitionLog, byId: Map<string, ProfileRecord>): { active: string[]; stopped: string[] } {
  const active: string[] = []
  const stopped: string[] = []
  for (const id of p.contacts ?? []) {
    const c = byId.get(id)
    if (!c) continue
    const s = stateOn(c, l.day - 1)
    if (ACTIVE.includes(s)) active.push(id)
    else if (STOPPED.includes(s)) stopped.push(id)
  }
  return { active, stopped }
}

const level = (v: number, low: string, mid: string, high: string) => (v >= 0.65 ? high : v <= 0.35 ? low : mid)

/** One plain line about the person, from the five traits. Words only; the numbers stay in the card. */
export function describeProfile(p: ProfileRecord): string {
  return [
    level(p.need, 'Little need for it', 'Some need for it', 'Strong need for it'),
    level(p.priceSensitivity, 'not bothered by price', 'watches the price', 'very price-sensitive'),
    level(p.trustNeed, 'trusts easily', 'needs some trust first', 'needs a lot of trust first'),
    level(p.connectedness, 'hears little from others', 'talks to a few people', 'well connected'),
    level(p.engagement, 'rarely engaged', 'engages now and then', 'highly engaged'),
  ].join(', ') + '.'
}

/** Which traits the rules read for each kind of move. Taken from the driver weights in drivers.ts. */
const MOVE_TRAITS: Partial<Record<`${State}>${State}`, Array<keyof Pick<ProfileRecord, 'need' | 'priceSensitivity' | 'trustNeed' | 'connectedness' | 'engagement'>>>> = {
  'heard>trying': ['need', 'trustNeed'],
  'trying>using': ['need', 'engagement'],
  'trying>stopped': ['engagement'],
  'using>paying': ['need', 'priceSensitivity'],
  'using>stopped': ['need', 'engagement', 'priceSensitivity'],
  'paying>stopped': ['priceSensitivity', 'engagement'],
}
const TRAIT_WORD = { need: 'need', priceSensitivity: 'price sensitivity', trustNeed: 'trust needed', connectedness: 'connectedness', engagement: 'engagement' } as const

/**
 * Why a move could happen, in the rules' terms: the traits the drivers for that move read, with
 * the customer's own values, and the peer signal when two or more contacts pushed it. It names what
 * the rules weigh. It can't say why this one draw landed this way, which was chance.
 */
export function moveReason(p: ProfileRecord, l: TransitionLog): string {
  const traits = MOVE_TRAITS[`${l.from}>${l.to}`] ?? []
  const parts = traits.map((t) => `${TRAIT_WORD[t]} ${Math.round(p[t] * 100)}`)
  if (ACTIVE.includes(l.to) || l.to === 'trying' || l.to === 'heard') {
    if (l.peers.positive >= 2) parts.push(`${l.peers.positive} of 6 contacts active`)
  }
  if (l.to === 'stopped' && l.peers.friction >= 2) parts.push(`${l.peers.friction} of 6 contacts had stopped`)
  return parts.length ? `Rules weigh ${parts.join(', ')}.` : 'A base daily chance; no trait or contact pushed it.'
}

/** Profiles behind each rule-based finding, so the list can mark them. */
export function findingTags(r: EnsembleResult): Map<string, string[]> {
  const LABEL = { word_of_mouth: 'word of mouth', friction_spread: 'pulled out', stalled_trials: 'stalled trial', segment_gap: 'strongest group' } as const
  const out = new Map<string, string[]>()
  for (const f of findings(r)) for (const id of f.profiles) out.set(id, [...(out.get(id) ?? []), LABEL[f.kind]])
  return out
}

const DID: Record<State, string> = {
  unaware: 'had not heard of it',
  heard: 'heard about it',
  trying: 'started a trial',
  using: 'started using it',
  paying: 'started paying',
  stopped: 'stopped',
  left: 'left for good',
}
const ENDED: Record<State, string> = {
  unaware: 'never heard of it',
  heard: 'heard of it but never tried it',
  trying: 'still trying it',
  using: 'using it without paying',
  paying: 'paying',
  stopped: 'stopped',
  left: 'gone for good',
}

/**
 * The customer's 30 days in one or two sentences, read straight from their log: each move with its
 * day, then where they ended. No AI, so it can't add anything the record doesn't say.
 */
export function pathSummary(p: ProfileRecord, days = 30): string {
  if (p.log.length === 0) return `Stayed ${ENDED[p.initial]} for all ${days} days.`
  const START: Partial<Record<State, string>> = { heard: 'had already heard of it', trying: 'was already trying it', using: 'was already using it', paying: 'was already paying' }
  const start = START[p.initial] ? `On day 0 ${START[p.initial]}. ` : ''
  const moves = p.log.map((l) => `${DID[l.to]} on day ${l.day}`)
  const list = moves.length === 1 ? moves[0] : `${moves.slice(0, -1).join(', ')} and ${moves.at(-1)}`
  return `${start}${list[0].toUpperCase()}${list.slice(1)}. On day ${days}: ${ENDED[p.final]}.`
}
