import { z } from 'zod'
import { mulberry32 } from '../engine/rng'
import { GEOGRAPHY_SCOPES } from '../engine/types'

const name = z.string().trim().min(1).max(180)
const key = z.string().regex(/^[a-zA-Z][a-zA-Z0-9_]{0,39}$/)
const weight = z.number().finite().positive().max(1e6)
const scalar = z.union([z.string().max(180), z.number().finite(), z.boolean()])
const option = z.object({ value: name, weight }).strict()
const fieldBase = { key, label: name }
export const StudyFieldZ = z.discriminatedUnion('kind', [
  z.object({ ...fieldBase, kind: z.literal('number'), min: z.number().finite(), max: z.number().finite(), step: z.number().finite().positive().default(1) }).strict(),
  z.object({ ...fieldBase, kind: z.literal('category'), options: z.array(option).min(1).max(30) }).strict(),
  z.object({ ...fieldBase, kind: z.literal('boolean'), probability: z.number().min(0).max(1) }).strict(),
])
const condition = z.object({ field: z.string().min(1).max(40), equals: scalar.optional(), min: z.number().finite().optional(), max: z.number().finite().optional() }).strict()
  .refine(c => c.equals !== undefined ? c.min === undefined && c.max === undefined : c.min !== undefined || c.max !== undefined, 'Use equals or a numeric range')
const populationMix = z.object({ field: key, when: condition.optional(), values: z.array(z.object({ value: scalar, weight }).strict()).min(1).max(100) }).strict()
const populationContext = z.object({
  unit: z.enum(['household', 'person', 'organization', 'other']),
  memberCountField: key.optional(),
  breakdowns: z.object({ rooms: key.optional(), property: key.optional(), sex: key.optional(), age: key.optional() }).strict().optional(),
  profileFields: z.array(key).max(8).optional(),
  note: name,
  roomNote: name.optional(),
  cohorts: z.array(z.object({ id: key, label: name, conditions: z.array(condition).min(1).max(12) }).strict()).max(8).default([]),
}).strict()
const edge = z.object({ to: key, weight, when: condition.optional(), reason: name.optional(), modifiers: z.array(z.object({ when: condition, multiplier: weight }).strict()).max(12).optional() }).strict()
const node = z.object({ id: key, label: name, terminal: z.boolean().default(false), captureTopic: z.boolean().default(false), delayDays: z.number().int().min(0).max(3650).default(0), edges: z.array(edge).max(20).default([]) }).strict()
const webUrl = z.string().url().refine(s => /^https?:\/\//i.test(s), 'Use an HTTP or HTTPS URL')
const source = z.object({ title: name, url: webUrl, accessedAt: z.string().datetime(), supports: name, limitations: name,
  retrievalId: z.string().optional(), quote: z.string().min(1).max(20000).optional(), locator: name.optional() }).strict()
const metric = z.object({ id: key, label: name, event: key, denominator: z.union([z.literal('all'), key]).default('all') }).strict()

/** A proposal from the Harness. All weights and rates are scenario assumptions. */
export const StudyPlanZ = z.object({
  ideaName: name,
  target: z.string().trim().min(1).max(400),
  geography: z.object({ scope: z.enum(GEOGRAPHY_SCOPES), place: name.optional(), locations: z.array(z.object({ name, weight }).strict()).min(1).max(100) }).strict(),
  populationBasis: z.object({ mode: z.enum(['assumptions', 'source_informed', 'user_supplied']), note: name, sources: z.array(source).max(30).default([]), assumptions: z.array(name).max(20).optional() }).strict(),
  profileSize: z.number().int().min(100).max(50000).default(100),
  fields: z.array(StudyFieldZ).min(1).max(20),
  profileRules: z.array(z.object({ when: condition, field: key, value: scalar }).strict()).max(30).default([]),
  populationMixes: z.array(populationMix).max(100).optional(),
  derivedSums: z.array(z.object({ field: key, inputs: z.array(key).min(2).max(10) }).strict()).max(10).optional(),
  populationContext: populationContext.optional(),
  segments: z.array(z.object({ field: key, label: name, bands: z.array(z.object({ label: name, max: z.number().finite() }).strict()).min(1).max(20).optional() }).strict()).max(10).default([]),
  channels: z.array(option).min(1).max(20),
  surface: z.object({ type: z.enum(['website', 'chat', 'marketplace', 'sales', 'app', 'other']), description: name, url: webUrl.optional() }).strict(),
  window: z.object({ label: name, days: z.number().int().min(0).max(3650) }).strict().default({ label: 'First contact', days: 0 }),
  start: key,
  nodes: z.array(node).min(2).max(30),
  metrics: z.array(metric).min(1).max(20),
  topics: z.array(z.object({ label: name, exampleQuestion: z.string().trim().min(1).max(400) }).strict()).max(30).default([]),
  topicField: key.optional(),
}).strict().superRefine((p, ctx) => {
  const issue = (message: string) => ctx.addIssue({ code: 'custom', message })
  const unique = (values: string[], what: string) => { if (new Set(values).size !== values.length) issue(`Duplicate ${what}`) }
  unique(p.geography.locations.map(x => x.name), 'locations')
  unique(p.fields.map(x => x.key), 'profile fields')
  unique(p.channels.map(x => x.value), 'channels')
  unique(p.nodes.map(x => x.id), 'nodes')
  unique(p.metrics.map(x => x.id), 'metrics')
  unique(p.topics.map(x => x.label), 'topics')
  if (p.topicField && !p.fields.some(f => f.key === p.topicField && f.kind === 'category')) issue('Topic field must be a category')
  if (p.populationBasis.mode === 'source_informed' && !p.populationBasis.sources.length) issue('Source-informed populations require cited sources')
  const nodes = new Map(p.nodes.map(n => [n.id, n]))
  if (nodes.get(p.start)?.delayDays) issue('The first event must occur on day zero')
  const fields = new Set([...p.fields.map(f => f.key), '@location', '@channel'])
  const validValue = (f: z.infer<typeof StudyFieldZ>, value: string | number | boolean) => f.kind === 'number'
    ? typeof value === 'number' && value >= f.min && value <= f.max && Math.abs((value - f.min) / f.step - Math.round((value - f.min) / f.step)) <= 1e-7
    : f.kind === 'boolean' ? typeof value === 'boolean' : f.options.some(o => o.value === value)
  for (const f of p.fields) {
    if (f.kind === 'number' && (f.max < f.min || (f.max - f.min) / f.step > 1e6)) issue(`Invalid numeric range for ${f.key}`)
    if (f.kind === 'category') unique(f.options.map(o => o.value), `options for ${f.key}`)
  }
  for (const rule of p.profileRules) {
    const f = p.fields.find(x => x.key === rule.field)
    if (!fields.has(rule.when.field) || !f) { issue('Unknown field in profile rule'); continue }
    if (f.kind === 'number' && (typeof rule.value !== 'number' || rule.value < f.min || rule.value > f.max || Math.abs((rule.value - f.min) / f.step - Math.round((rule.value - f.min) / f.step)) > 1e-7)) issue(`Invalid rule value for ${f.key}`)
    if (f.kind === 'boolean' && typeof rule.value !== 'boolean') issue(`Invalid rule value for ${f.key}`)
    if (f.kind === 'category' && !f.options.some(o => o.value === rule.value)) issue(`Invalid rule value for ${f.key}`)
  }
  for (const mix of p.populationMixes ?? []) {
    const f = p.fields.find(x => x.key === mix.field)
    if (!f || (mix.when && !fields.has(mix.when.field))) { issue('Unknown field in population mix'); continue }
    if (mix.values.some(v => !validValue(f, v.value))) issue(`Invalid population mix value for ${mix.field}`)
    unique(mix.values.map(v => JSON.stringify(v.value)), `mix values for ${mix.field}`)
  }
  unique((p.derivedSums ?? []).map(s => s.field), 'derived fields')
  const derivedFields = new Set((p.derivedSums ?? []).map(s => s.field))
  for (const sum of p.derivedSums ?? []) {
    const target = p.fields.find(f => f.key === sum.field)
    const inputs = sum.inputs.map(k => p.fields.find(f => f.key === k))
    if (target?.kind !== 'number' || inputs.some(f => f?.kind !== 'number' || derivedFields.has(f.key))) issue(`Invalid derived sum ${sum.field}`)
    else {
      const numeric = inputs.filter((f): f is Extract<typeof f, { kind: 'number' }> => f?.kind === 'number')
      const min = numeric.reduce((n, f) => n + f.min, 0), max = numeric.reduce((n, f) => n + f.max, 0)
      if (min < target.min || max > target.max) issue(`Derived sum ${sum.field} exceeds its range`)
    }
  }
  if (p.populationContext) {
    const member = p.fields.find(f => f.key === p.populationContext?.memberCountField)
    if (p.populationContext.memberCountField && (member?.kind !== 'number' || member.min < 1)) issue('Member count must be a positive numeric field')
    unique(p.populationContext.cohorts.map(c => c.id), 'population cohorts')
    for (const field of Object.values(p.populationContext.breakdowns ?? {})) if (field && !p.fields.some(f => f.key === field)) issue(`Unknown population breakdown ${field}`)
    for (const field of p.populationContext.profileFields ?? []) if (!p.fields.some(f => f.key === field)) issue(`Unknown population profile field ${field}`)
    const room = p.fields.find(f => f.key === p.populationContext?.breakdowns?.rooms)
    if (room && room.kind !== 'number') issue('Room count must be a numeric field')
    for (const c of p.populationContext.cohorts) for (const test of c.conditions) if (!fields.has(test.field)) issue(`Unknown field in cohort ${c.id}`)
  }
  unique(p.segments.map(s => s.field), 'segment fields')
  for (const s of p.segments) {
    const f = p.fields.find(x => x.key === s.field)
    if (!f) issue(`Unknown segment field ${s.field}`)
    if (f?.kind === 'number' && !s.bands) issue(`Numeric segment ${s.field} needs bands`)
    if (f && f.kind !== 'number' && s.bands) issue(`Only numeric segments use bands`)
    if (s.bands && (s.bands.some((b, i) => i > 0 && b.max <= s.bands![i - 1].max) || (f?.kind === 'number' && s.bands.at(-1)!.max < f.max))) issue(`Invalid bands for ${s.field}`)
  }
  for (const n of p.nodes) {
    if (n.terminal === (n.edges.length > 0)) issue(`Node ${n.id} must be terminal or have outgoing edges`)
    if (n.captureTopic && !p.topics.length) issue(`Node ${n.id} needs topics`)
    for (const e of n.edges) {
      if (!nodes.has(e.to)) issue(`Unknown destination ${e.to}`)
      if (e.when && !fields.has(e.when.field)) issue(`Unknown edge condition field ${e.when.field}`)
      for (const m of e.modifiers ?? []) if (!fields.has(m.when.field)) issue(`Unknown modifier field ${m.when.field}`)
    }
  }
  const seen = new Set<string>(), visiting = new Set<string>()
  const visit = (id: string) => {
    if (visiting.has(id)) { issue('Journey graph must not contain cycles'); return }
    if (seen.has(id)) return
    const n = nodes.get(id)
    if (!n) { issue(`Unknown start node ${id}`); return }
    visiting.add(id)
    for (const e of n.edges) visit(e.to)
    visiting.delete(id); seen.add(id)
  }
  visit(p.start)
  if (seen.size !== nodes.size) issue('Every node must be reachable from the start')
  for (const m of p.metrics) if (!nodes.has(m.event) || (m.denominator !== 'all' && !nodes.has(m.denominator))) issue(`Unknown event in metric ${m.id}`)
})

export type StudyPlan = z.infer<typeof StudyPlanZ>
export interface StudyProfile { id: number; location: string; channel: string; attributes: Record<string, string | number | boolean> }
export interface StudyJourney { profileId: number; events: string[]; terminal: string; elapsedDays: number; windowEnded: boolean; topic?: string; question?: string; hypotheses: string[] }
export interface StudyRepeatability {
  seeds: number[]
  matchesPrimary: boolean
  metrics: Array<{ id: string; runs: number; mean: number | null; p10: number | null; p90: number | null; mcStandardError: number | null }>
}
export interface AdaptiveStudy {
  version: 1
  seed: number
  plan: StudyPlan
  status: 'draft' | 'approved' | 'complete'
  approval?: 'user' | 'demo_preset' | 'run_update'
  profiles: StudyProfile[]
  journeys: StudyJourney[]
  repeatability?: StudyRepeatability
}

function choose<T>(items: readonly T[], getWeight: (item: T) => number, random: () => number): T {
  let draw = random() * items.reduce((sum, item) => sum + getWeight(item), 0)
  for (const item of items) { draw -= getWeight(item); if (draw < 0) return item }
  return items[items.length - 1]
}

/** Allocate the requested location mix by largest remainder, then shuffle. */
function locationsFor(plan: StudyPlan, random: () => number): string[] {
  const total = plan.geography.locations.reduce((s, x) => s + x.weight, 0)
  const allocations = plan.geography.locations.map((x, i) => {
    const exact = plan.profileSize * x.weight / total
    return { name: x.name, count: Math.floor(exact), remainder: exact % 1, i }
  })
  let remaining = plan.profileSize - allocations.reduce((s, x) => s + x.count, 0)
  for (const x of [...allocations].sort((a, b) => b.remainder - a.remainder || a.i - b.i)) {
    if (remaining-- > 0) x.count++
  }
  const locations = allocations.flatMap(x => Array<string>(x.count).fill(x.name))
  for (let i = locations.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1)); [locations[i], locations[j]] = [locations[j], locations[i]]
  }
  return locations
}

export function prepareStudy(input: unknown, seed: number): AdaptiveStudy {
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) throw new Error('Seed must be a 32-bit unsigned integer')
  const plan = StudyPlanZ.parse(input)
  const random = mulberry32(seed)
  const profiles = locationsFor(plan, random).map((location, i): StudyProfile => {
    const attributes: StudyProfile['attributes'] = {}
    for (const f of plan.fields) {
      if (f.kind === 'number') attributes[f.key] = Number((f.min + Math.floor(random() * (Math.floor((f.max - f.min) / f.step) + 1)) * f.step).toPrecision(12))
      else if (f.kind === 'boolean') attributes[f.key] = random() < f.probability
      else attributes[f.key] = choose(f.options, x => x.weight, random).value
    }
    const profile = { id: i + 1, location, channel: choose(plan.channels, x => x.weight, random).value, attributes }
    for (const mix of plan.populationMixes ?? []) if (!mix.when || matches(mix.when, profile)) {
      attributes[mix.field] = choose(mix.values, x => x.weight, random).value
    }
    for (const rule of plan.profileRules) if (matches(rule.when, profile)) attributes[rule.field] = rule.value
    for (const sum of plan.derivedSums ?? []) attributes[sum.field] = sum.inputs.reduce((n, k) => n + Number(attributes[k]), 0)
    return profile
  })
  return { version: 1, seed, plan, status: 'draft', profiles, journeys: [] }
}

export function approveStudy(study: AdaptiveStudy, approval: 'user' | 'demo_preset' | 'run_update' = 'user'): AdaptiveStudy {
  if (study.status === 'complete') return study
  return { ...study, status: 'approved', approval }
}

export function matchesStudyCondition(c: z.infer<typeof condition>, p: StudyProfile) {
  const v = c.field === '@location' ? p.location : c.field === '@channel' ? p.channel : p.attributes[c.field]
  if (c.equals !== undefined) return v === c.equals
  return typeof v === 'number' && (c.min === undefined || v >= c.min) && (c.max === undefined || v <= c.max)
}
const matches = matchesStudyCondition

/** One seeded path per exposed profile. Reasons remain synthetic hypotheses. */
export function runStudy(study: AdaptiveStudy, options: { paired?: boolean } = {}): AdaptiveStudy {
  if (study.status === 'draft') throw new Error('Review and approve the population and journey assumptions first')
  if (study.status === 'complete') return study
  const random = mulberry32((study.seed ^ 0x9e3779b9) >>> 0)
  const nodes = new Map(study.plan.nodes.map(n => [n.id, n]))
  const journeys = study.profiles.map((profile): StudyJourney => {
    const events: string[] = [], hypotheses: string[] = []
    let topic: string | undefined, question: string | undefined, elapsedDays = 0
    let current = nodes.get(study.plan.start)!
    for (let i = 0; i < nodes.size; i++) {
      // Paired comparisons use the same draw for a profile at the same step in both variants.
      const draw = (purpose: string) => {
        if (!options.paired) return random()
        let hash = (study.seed ^ 0x9e3779b9) >>> 0
        for (const ch of `${profile.id}:${current.id}:${purpose}`) hash = Math.imul(hash ^ ch.charCodeAt(0), 16777619) >>> 0
        return mulberry32(hash)()
      }
      if (elapsedDays + current.delayDays > study.plan.window.days) return { profileId: profile.id, events, terminal: 'window_end', elapsedDays: study.plan.window.days, windowEnded: true, ...(topic ? { topic, question } : {}), hypotheses }
      elapsedDays += current.delayDays
      events.push(current.id)
      if (current.captureTopic && !topic) {
        const t = study.plan.topics.find(t => t.label === (study.plan.topicField ? profile.attributes[study.plan.topicField] : undefined)) ?? study.plan.topics[Math.floor(draw('topic') * study.plan.topics.length)]
        topic = t.label; question = t.exampleQuestion
      }
      if (current.terminal) return { profileId: profile.id, events, terminal: current.id, elapsedDays, windowEnded: false, ...(topic ? { topic, question } : {}), hypotheses }
      const edgeWeight = (e: typeof current.edges[number]) => (e.modifiers ?? []).reduce((w, m) => matches(m.when, profile) ? w * m.multiplier : w, e.weight)
      const eligible = current.edges.filter(e => !e.when || matches(e.when, profile))
      if (!eligible.length) throw new Error(`No eligible transition from ${current.id} for profile ${profile.id}`)
      const next = choose(eligible, edgeWeight, () => draw('transition'))
      if (next.reason) hypotheses.push(next.reason)
      current = nodes.get(next.to)!
    }
    throw new Error('Journey did not terminate')
  })
  return { ...study, status: 'complete', journeys }
}

/** Repeat the same assumptions with independent seeds. The original paths stay intact. */
export function repeatStudy(study: AdaptiveStudy, repetitions = 12): AdaptiveStudy {
  if (study.status !== 'complete') throw new Error('Complete the study before checking repeatability')
  if (!Number.isInteger(repetitions) || repetitions < 2 || repetitions > 30) throw new Error('Use 2 to 30 repetitions')
  const seeds = Array.from({ length: repetitions }, (_, i) => (study.seed + Math.imul(i, 0x9e3779b9)) >>> 0)
  const perMetric: number[][] = study.plan.metrics.map(() => [])
  let matchesPrimary = false
  for (let i = 0; i < seeds.length; i++) {
    const run = runStudy(approveStudy(prepareStudy(study.plan, seeds[i])))
    if (i === 0) {
      matchesPrimary = JSON.stringify(run.profiles) === JSON.stringify(study.profiles) &&
        JSON.stringify(run.journeys) === JSON.stringify(study.journeys)
    }
    const counts = study.plan.metrics.map(() => ({ hit: 0, eligible: 0 }))
    for (const j of run.journeys) {
      const ev = new Set(j.events)
      for (let mIdx = 0; mIdx < study.plan.metrics.length; mIdx++) {
        const m = study.plan.metrics[mIdx]
        if (m.denominator === 'all' || ev.has(m.denominator)) {
          counts[mIdx].eligible++
          if (ev.has(m.event)) counts[mIdx].hit++
        }
      }
    }
    for (let mIdx = 0; mIdx < study.plan.metrics.length; mIdx++) {
      if (counts[mIdx].eligible > 0) perMetric[mIdx].push(counts[mIdx].hit / counts[mIdx].eligible)
    }
  }
  const percentile = (values: number[], q: number) => {
    if (!values.length) return null
    const index = (values.length - 1) * q, low = Math.floor(index)
    return values[low] + (values[Math.ceil(index)] - values[low]) * (index - low)
  }
  const metrics = study.plan.metrics.map((m, mIdx) => {
    const values = perMetric[mIdx].sort((a, b) => a - b)
    const mean = values.length ? values.reduce((a, b) => a + b, 0) / values.length : null
    const variance = mean !== null && values.length > 1 ? values.reduce((sum, v) => sum + (v - mean) ** 2, 0) / (values.length - 1) : null
    return { id: m.id, runs: values.length, mean, p10: percentile(values, .1), p90: percentile(values, .9),
      mcStandardError: variance === null ? null : Math.sqrt(variance / values.length) }
  })
  return { ...study, repeatability: { seeds, matchesPrimary, metrics } }
}

export function studyReport(study: AdaptiveStudy) {
  const counts = (values: string[]) => {
    const tally = new Map<string, number>()
    for (const value of values) tally.set(value, (tally.get(value) ?? 0) + 1)
    return [...tally].map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
  }
  const journeyEvents = new Map<number, Set<string>>()
  for (const j of study.journeys) journeyEvents.set(j.profileId, new Set(j.events))
  const summarizeProfiles = (profiles: readonly StudyProfile[]) => {
    const totals = study.plan.metrics.map(() => ({ hit: 0, eligible: 0 }))
    for (const p of profiles) {
      const ev = journeyEvents.get(p.id)
      if (!ev) continue
      for (let i = 0; i < study.plan.metrics.length; i++) {
        const m = study.plan.metrics[i]
        if (m.denominator === 'all' || ev.has(m.denominator)) {
          totals[i].eligible++
          if (ev.has(m.event)) totals[i].hit++
        }
      }
    }
    return study.plan.metrics.map((m, i) => ({
      id: m.id, label: m.label, count: totals[i].hit, denominator: totals[i].eligible,
      share: totals[i].eligible ? totals[i].hit / totals[i].eligible : null,
    }))
  }
  const groupBy = (labelFor: (p: StudyProfile) => string) => {
    const buckets = new Map<string, StudyProfile[]>()
    for (const p of study.profiles) {
      const key = labelFor(p)
      const list = buckets.get(key)
      if (list) list.push(p)
      else buckets.set(key, [p])
    }
    return [...buckets.entries()]
      .sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))
      .map(([label, list]) => ({ label, count: list.length, profiles: list }))
  }
  const locationBuckets = groupBy(p => p.location)
  const channelBuckets = groupBy(p => p.channel)
  const byLocation = locationBuckets.map(({ label, count, profiles }) => ({ label, count, metrics: study.status === 'complete' ? summarizeProfiles(profiles) : [] }))
  const byChannel = channelBuckets.map(({ label, count, profiles }) => ({ label, count, metrics: study.status === 'complete' ? summarizeProfiles(profiles) : [] }))
  const bySegment = study.plan.segments.map(s => {
    const labelFor = (p: StudyProfile) => s.bands?.find(b => Number(p.attributes[s.field]) <= b.max)?.label ?? String(p.attributes[s.field])
    return { field: s.field, label: s.label, groups: groupBy(labelFor).map(({ label, count, profiles }) => ({ label, count, metrics: study.status === 'complete' ? summarizeProfiles(profiles) : [] })) }
  })
  const memberField = study.plan.populationContext?.memberCountField
  const populationLocations = locationBuckets.map(({ label, count, profiles }) => {
    if (!memberField) return { label, count, members: null, averageMembers: null }
    const members = profiles.reduce((sum, p) => sum + Number(p.attributes[memberField] ?? 0), 0)
    return { label, count, members, averageMembers: count ? members / count : null }
  })
  const populationFields = study.plan.fields.map(f => {
    const values = study.profiles.map(p => p.attributes[f.key])
    const numbers = f.kind === 'number' ? values.filter((v): v is number => typeof v === 'number') : []
    return { key: f.key, label: f.label, kind: f.kind, values: counts(values.map(String)),
      mean: numbers.length ? numbers.reduce((a, b) => a + b, 0) / numbers.length : null }
  })
  const cohorts = (study.plan.populationContext?.cohorts ?? []).map(c => {
    const matched = study.profiles.filter(p => c.conditions.every(test => matches(test, p)))
    return { id: c.id, label: c.label, count: matched.length, share: study.profiles.length ? matched.length / study.profiles.length : null,
      metrics: study.status === 'complete' ? summarizeProfiles(matched) : [] }
  })
  const propertyField = study.plan.populationContext?.breakdowns?.property
  const properties = propertyField ? groupBy(p => String(p.attributes[propertyField])).map(({ label, count, profiles }) => {
    const members = memberField ? profiles.reduce((sum, p) => sum + Number(p.attributes[memberField] ?? 0), 0) : null
    return { label, count, members, averageMembers: members !== null && count ? members / count : null }
  }) : []
  const members = memberField ? study.profiles.reduce((sum, p) => sum + Number(p.attributes[memberField] ?? 0), 0) : null
  const profileIds = new Set(study.profiles.map(p => p.id))
  const journeyIds = new Set(study.journeys.map(j => j.profileId))
  const nodeIds = new Set(study.plan.nodes.map(n => n.id))
  const checks = [
    { label: 'Sample matches the configured size', passed: study.profiles.length === study.plan.profileSize && profileIds.size === study.profiles.length },
    { label: 'Location counts cover the sample', passed: populationLocations.reduce((n, g) => n + g.count, 0) === study.profiles.length },
    { label: 'Every profile has all configured attributes', passed: study.profiles.every(p => study.plan.fields.every(f => Object.hasOwn(p.attributes, f.key))) },
    ...(study.status === 'complete' ? [
      { label: 'One journey is recorded per profile', passed: study.journeys.length === profileIds.size && journeyIds.size === profileIds.size && [...journeyIds].every(id => profileIds.has(id)) },
      { label: 'Journey events belong to the study', passed: study.journeys.every(j => j.events.every(id => nodeIds.has(id))) },
    ] : []),
  ]
  const eventCounts = new Map<string, number>()
  if (study.status === 'complete') {
    for (const ev of journeyEvents.values()) for (const id of ev) eventCounts.set(id, (eventCounts.get(id) ?? 0) + 1)
  }
  return {
    repeatability: study.repeatability ?? null,
    checks,
    population: { size: study.profiles.length, locations: populationLocations, channels: channelBuckets.map(({ label, count }) => ({ label, count })),
      fields: populationFields, cohorts, properties, members, averageMembers: members !== null && study.profiles.length ? members / study.profiles.length : null },
    results: study.status !== 'complete' ? null : {
      metrics: summarizeProfiles(study.profiles),
      events: study.plan.nodes.map(n => ({ id: n.id, label: n.label, count: eventCounts.get(n.id) ?? 0 })),
      topics: counts(study.journeys.flatMap(j => j.topic ? [j.topic] : [])),
      hypotheses: counts(study.journeys.flatMap(j => j.hypotheses)),
      windowEnded: study.journeys.filter(j => j.windowEnded).length,
      byLocation, byChannel, bySegment,
    },
  }
}

export function compareStudies(a: AdaptiveStudy, b: AdaptiveStudy) {
  if (a.status !== 'complete' || b.status !== 'complete') throw new Error('Both studies must be complete')
  if (a.plan.ideaName.toLowerCase() !== b.plan.ideaName.toLowerCase()) throw new Error('Compare studies of the same idea')
  const first = studyReport(a).results!.metrics, second = studyReport(b).results!.metrics
  return a.plan.metrics.map((m, i) => {
    const j = b.plan.metrics.findIndex(x => x.id === m.id)
    const other = b.plan.metrics[j]
    const sameDefinition = Boolean(other && m.event === other.event && m.denominator === other.denominator && m.label === other.label && a.plan.window.days === b.plan.window.days &&
      a.plan.nodes.find(n => n.id === m.event)?.label === b.plan.nodes.find(n => n.id === other.event)?.label &&
      (m.denominator === 'all' || a.plan.nodes.find(n => n.id === m.denominator)?.label === b.plan.nodes.find(n => n.id === other.denominator)?.label))
    const left = first[i], right = j < 0 ? null : second[j]
    return { id: m.id, label: m.label, sameDefinition, before: left, after: right,
      changePoints: sameDefinition && left.share !== null && right?.share != null ? (right.share - left.share) * 100 : null }
  })
}
