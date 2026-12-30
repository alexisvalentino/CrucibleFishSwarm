// Persona validation, V1's archetype plan and V1's telemetry, ported. The Harness model writes personas;
// this file checks them. Nothing here calls a model.
import { ACTIVE_ACTIONS, ACTIONS, ARCHETYPES, type Action, type Archetype, type Persona, type Status, type Thread } from './types'

/** V1's archetype split for 100 customers: ids 1..15, 16..50, 51..70, 71..90, 91..100. */
export const ARCHETYPE_PLAN: Array<{ archetype: Archetype; from: number; to: number; brief: string }> = [
  { archetype: 'HAIR_ON_FIRE_POWER_USER', from: 1, to: 15, brief: 'Need it often or urgently and want it most: recent buyers, people arranging service for family, businesses whose livelihood depends on it.' },
  { archetype: 'PRAGMATIC_URBAN_MAINSTREAM', from: 16, to: 50, brief: 'Ordinary urban households and professionals. Use what is convenient, need it occasionally, drop tools that waste time.' },
  { archetype: 'SKEPTICAL_INCUMBENT_LOYALIST', from: 51, to: 70, brief: 'Loyal to the person, phone line or shop they already use. Distrust handing personal data to something new. A few are won over by one useful moment.' },
  { archetype: 'PRICE_SENSITIVE_FREE_RIDER', from: 71, to: 90, brief: 'Budget-constrained. Use only what saves them money or a trip, conscious of data costs, often drop after one answer.' },
  { archetype: 'B2B_SUPPLY_SIDE_PARTNER', from: 91, to: 100, brief: 'The other side of the market: dealers, technicians, resellers, agents or staff whose work the product changes.' },
]

export const archetypeOfId = (id: number): Archetype | undefined => ARCHETYPE_PLAN.find((p) => id >= p.from && id <= p.to)?.archetype

const STATUSES: Status[] = ['PAYING_CHAMPION', 'FREE_ACTIVE_DATA_CONTRIBUTOR', 'CHURNED_PERMANENTLY']
const ROLES = ['VOCAL_KOL', 'ACTIVE_COMMENTER', 'SILENT_LURKER']
const TEXT: Array<keyof Persona> = [
  'name', 'locationCity', 'occupation', 'monthlyDisposableBudgetLocal', 'specificIdentityContext', 'round1ReactionNote',
  'round2SocialContagionNote', 'round3Day30ReactionNote', 'favoriteFeature', 'mostHatedFeature',
]

export const isActive = (a: Action) => ACTIVE_ACTIONS.includes(a)

/** Returns a list of problems; empty means valid. `paid` says whether the product charges owners. */
export function validatePersona(p: unknown, opts: { paid?: boolean; archetype?: Archetype } = {}): string[] {
  const errs: string[] = []
  if (!p || typeof p !== 'object') return ['not an object']
  const x = p as Record<string, unknown>
  const t = `#${x.id}`
  if (!Number.isInteger(x.id) || (x.id as number) < 1 || (x.id as number) > 100) errs.push('id must be 1 to 100')
  for (const k of TEXT) if (typeof x[k] !== 'string' || !(x[k] as string).trim()) errs.push(`${t}: ${k} missing`)
  if (!ARCHETYPES.includes(x.archetype as Archetype)) errs.push(`${t}: bad archetype`)
  else if (opts.archetype && x.archetype !== opts.archetype) errs.push(`${t}: archetype must be ${opts.archetype}`)
  if (!ROLES.includes(x.socialInfluenceRole as string)) errs.push(`${t}: bad socialInfluenceRole`)
  if (!Number.isInteger(x.age) || (x.age as number) < 12 || (x.age as number) > 100) errs.push(`${t}: bad age`)
  if (!Array.isArray(x.incumbentToolsUsed) || !x.incumbentToolsUsed.length) errs.push(`${t}: incumbentToolsUsed needs items`)
  for (const k of ['round1Day1Action', 'round2Day14Action', 'round3Day30Action'] as const) {
    if (!ACTIONS.includes(x[k] as Action)) errs.push(`${t}: bad ${k}`)
    else if (!opts.paid && x[k] === 'CONVERT_TO_PAID') errs.push(`${t}: ${k} CONVERT_TO_PAID but the product is free`)
  }
  const mem = x.episodicMemoryLog
  if (!Array.isArray(mem) || mem.length !== 3 || mem.some((m) => typeof m !== 'string' || !m.trim())) errs.push(`${t}: episodicMemoryLog needs exactly 3 strings`)
  for (const k of ['willingnessToPayMonthlyUsdDay14', 'willingnessToPayMonthlyUsdDay30'] as const) if (typeof x[k] !== 'number' || (x[k] as number) < 0) errs.push(`${t}: bad ${k}`)
  if (!STATUSES.includes(x.finalLifecycleStatus as Status)) errs.push(`${t}: bad status`)
  else {
    if (!opts.paid && x.finalLifecycleStatus === 'PAYING_CHAMPION') errs.push(`${t}: PAYING_CHAMPION but the product is free`)
    const active = ACTIVE_ACTIONS.includes(x.round3Day30Action as Action)
    if (active && x.finalLifecycleStatus === 'CHURNED_PERMANENTLY') errs.push(`${t}: round 3 action is active but status is churned`)
    if (!active && x.finalLifecycleStatus !== 'CHURNED_PERMANENTLY' && ACTIONS.includes(x.round3Day30Action as Action)) errs.push(`${t}: round 3 action is not active but status is not churned`)
  }
  return errs
}

export function validatePersonaSet(list: unknown[], opts: { paid?: boolean } = {}): { ok: Persona[]; errors: string[] } {
  const errors: string[] = []
  const ok: Persona[] = []
  const seen = new Set<number>()
  for (const p of list) {
    const id = (p as { id?: number })?.id
    const e = validatePersona(p, { paid: opts.paid, archetype: typeof id === 'number' ? archetypeOfId(id) : undefined })
    if (typeof id === 'number' && seen.has(id)) e.push(`#${id}: duplicate id`)
    if (typeof id === 'number') seen.add(id)
    if (e.length) errors.push(...e)
    else ok.push(p as Persona)
  }
  const names = ok.map((p) => p.name)
  if (new Set(names).size !== names.length) errors.push('duplicate names in this set')
  return { ok, errors }
}

export function validateThreads(list: unknown[]): { ok: Thread[]; errors: string[] } {
  const errors: string[] = []
  const ok: Thread[] = []
  for (const t of list as Thread[]) {
    if (!t || typeof t.threadId !== 'string' || ![1, 2, 3].includes(t.round) || !Number.isInteger(t.authorPersonaId) || !Array.isArray(t.influencedPersonaIds)) errors.push(`thread ${t?.threadId}: malformed`)
    else if (t.influencedPersonaIds.some((i) => !Number.isInteger(i) || i < 1 || i > 100)) errors.push(`thread ${t.threadId}: influenced id out of range`)
    else ok.push(t)
  }
  return { ok, errors }
}

export interface Telemetry {
  customerCount: number
  day1Adoption: number
  day14Active: number
  day30Active: number
  retentionLift: number
  day14Paying: number
  day30Paying: number
  topChurnTrigger: { feature: string; count: number }
  topViralHook: { feature: string; count: number }
  statusCounts: Record<Status, number>
}

function mostCommon(xs: Persona[], key: 'mostHatedFeature' | 'favoriteFeature') {
  const c = new Map<string, number>()
  for (const p of xs) c.set(p[key] || 'Unspecified', (c.get(p[key] || 'Unspecified') ?? 0) + 1)
  const [feature = 'None', count = 0] = [...c.entries()].sort((a, b) => b[1] - a[1])[0] ?? []
  return { feature, count }
}

/** V1's computeTelemetry, same definitions: "active" is ADOPT_AND_EVANGELIZE, ADOPT_PASSIVELY or CONVERT_TO_PAID. */
export function telemetry(personas: Persona[]): Telemetry {
  const n = personas.length
  const pct = (c: number) => (n ? Math.round((c / n) * 100) : 0)
  const day14 = personas.filter((p) => isActive(p.round2Day14Action))
  const status = (s: Status) => personas.filter((p) => p.finalLifecycleStatus === s).length
  const day30 = personas.filter((p) => p.finalLifecycleStatus !== 'CHURNED_PERMANENTLY').length
  return {
    customerCount: n,
    day1Adoption: pct(personas.filter((p) => isActive(p.round1Day1Action)).length),
    day14Active: pct(day14.length),
    day30Active: pct(day30),
    retentionLift: pct(day30) - pct(day14.length),
    day14Paying: personas.filter((p) => p.round2Day14Action === 'CONVERT_TO_PAID').length,
    day30Paying: status('PAYING_CHAMPION'),
    topChurnTrigger: mostCommon(personas.filter((p) => !isActive(p.round2Day14Action)), 'mostHatedFeature'),
    topViralHook: mostCommon(personas.filter((p) => isActive(p.round1Day1Action)), 'favoriteFeature'),
    statusCounts: { PAYING_CHAMPION: status('PAYING_CHAMPION'), FREE_ACTIVE_DATA_CONTRIBUTOR: status('FREE_ACTIVE_DATA_CONTRIBUTOR'), CHURNED_PERMANENTLY: status('CHURNED_PERMANENTLY') },
  }
}

export interface ArchetypeRow {
  archetype: Archetype
  n: number
  day1: number
  day14: number
  day30: number
}

export function byArchetype(personas: Persona[]): ArchetypeRow[] {
  return ARCHETYPES.map((a) => {
    const g = personas.filter((p) => p.archetype === a)
    return {
      archetype: a,
      n: g.length,
      day1: g.filter((p) => isActive(p.round1Day1Action)).length,
      day14: g.filter((p) => isActive(p.round2Day14Action)).length,
      day30: g.filter((p) => p.finalLifecycleStatus !== 'CHURNED_PERMANENTLY').length,
    }
  }).filter((r) => r.n > 0)
}

/** Counts of the stated reason a person disliked the product, among those who churned. */
export function churnReasons(personas: Persona[]): Array<{ reason: string; count: number }> {
  const c = new Map<string, number>()
  for (const p of personas) if (p.finalLifecycleStatus === 'CHURNED_PERMANENTLY') c.set(p.mostHatedFeature, (c.get(p.mostHatedFeature) ?? 0) + 1)
  return [...c.entries()].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count)
}

/** A consistency check that does not need any model: how far the written crowd sits from the numbers. */
export function crowdVsRules(personas: Persona[], rulesDay30: number): { personaDay30: number; rulesDay30: number; gapPoints: number; note: string } {
  const t = telemetry(personas)
  const gap = t.day30Active - rulesDay30 * 100
  return {
    personaDay30: t.day30Active,
    rulesDay30: Math.round(rulesDay30 * 100),
    gapPoints: Math.round(gap),
    note:
      gap > 15
        ? 'The written customers are much more positive than the rules. Earlier checks of model-written customers showed they tend to cluster near 42 to 49% active whatever the idea, so trust the rules number more.'
        : gap < -15
          ? 'The written customers are much more negative than the rules. Check whether the personas were written too harshly.'
          : 'The written customers and the rules are within 15 points of each other.',
  }
}
