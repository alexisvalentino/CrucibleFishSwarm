import { z } from 'zod'
import { randomUUID } from 'node:crypto'
import { hash } from './market-evidence'
import { CreateRunZ } from './service'
import { STATES, type CohortPriors } from '../engine/types'
import type { RunRecord } from './types'
const text = z.string().trim().min(1).max(2000)
const sources = z.array(text).min(1)
export const ScenarioZ = z.object({
 evidenceId: text,
 reportContext: z.object({ ideaName: text, coreOffer: text, targetUsers: text }).strict(),
 contextualRelevance: z.object({ approval: z.literal('explicit_user_approval'), rationale: text }).strict().optional(),
 mappings: z.array(z.object({ field: text, value: z.unknown(), sourceItemIds: sources, rationale: text }).strict()).max(40),
 completeness: z.object({ missing: z.array(text), truncated: z.array(text), conflicts: z.array(text) }).strict(),
 population: z.object({ cells: z.array(z.object({ status: z.enum(STATES), activity: z.enum(['0', '1-7', '8-15', '16-30']), features: z.enum(['0', '1-2', '3+']), count: z.number().int().min(5).max(100000000), sourceItemIds: sources,
 measuredFields: z.literal('joint status × activity days × feature count'), verified: z.literal(true)
 }).strict()).min(1).max(84) }).strict().optional(),
}).strict()
export function prepareScenario(r: RunRecord, raw: unknown) {
 const p = ScenarioZ.parse(raw)
 if (Object.values(p.completeness).some(a => a.length)) throw new Error('Incomplete, truncated or conflicting extraction requires clarification')
 const e = r.realworld?.extractions.find(e => e.id === p.evidenceId)
 if (!e || !r.realworld?.confirmations.some(c => c.evidenceId === e.id)) throw new Error('Confirmed realworld evidence required')
 const baseline = r.input as { brief: Record<string, unknown> }
 if (!baseline?.brief) throw new Error('Saved baseline input required')
 if (Object.entries(p.reportContext).some(([k,v]) => baseline.brief[k] !== v) && !p.contextualRelevance) throw new Error('Context differs: explicit user-approved contextual relevance required; no lexical relevance inference')
 const source = (ids: string[]) => ids.map(id => {
 const index = e.items.findIndex((_, n) => id === `realworld.${e.id}.${n}`)
 if (index < 0) throw new Error('Invalid source item ID')
 return { id, ...e.items[index] }
 })
 const answers: Record<string, unknown> = {}; const because: Record<string,string> = {}
 for (const m of p.mappings) {
 if (Object.hasOwn(answers, m.field)) throw new Error('Duplicate mapping')
 source(m.sourceItemIds)
 const parsed = CreateRunZ.shape.answers.partial().strict().parse({ [m.field]: m.value }) as Record<string,unknown>
 if (m.value === undefined || hash(parsed[m.field]) !== hash(m.value)) throw new Error('Answer requires exact supported value')
 answers[m.field] = m.value; because[m.field] = m.rationale
 }
 let priors: CohortPriors | undefined
 if (p.population) {
 const cells = p.population.cells; const seen = new Set<string>()
 for (const c of cells) {
 const key = `${c.status}/${c.activity}/${c.features}`
 if (seen.has(key)) throw new Error('Duplicate joint cell'); seen.add(key)
 const items = source(c.sourceItemIds)
 if (items.some(i => i.kind !== 'observed') || !items.some(i => i.metric === key && i.numerator === c.count)) throw new Error('Joint cell requires observed exact count and status/activity/features metric mapping; survey intent unsupported')
 }
 const rowCount = cells.reduce((s,c) => s+c.count,0)
 priors = { rowCount, suppressedRows: 0, joint3: cells.map(({status,activity,features,count}) => ({status,activity,features,count})), stateShares: Object.fromEntries(STATES.map(s => [s, cells.filter(c => c.status === s).reduce((n,c) => n+c.count,0)/rowCount])) as CohortPriors['stateShares'] }
 }
 return { id: randomUUID(), parentId: r.id, baselineHash: hash(r.input), evidenceHash: hash(e), ...p, answers, because, priors, sourceReview: [...new Set([...p.mappings.flatMap(m => m.sourceItemIds), ...(p.population?.cells.flatMap(c => c.sourceItemIds) ?? [])])].map(id => source([id])[0]), populationStatus: priors ? 'Supported supplied joint cells initialize states and engagement only' : 'unsupported: no measured joint population supplied; default synthetic population retained', limitations: ['User-supplied extraction, not independently verified; no PDF parser.', 'No learned traits or calibration. Engine segment mix remains synthetic; narrative archetypes are not engine cohorts.', 'Population covers supplied cells only; not evidence of representativeness. Written customers unavailable until separately authored.'] }
}
export type ScenarioDraft = ReturnType<typeof prepareScenario>
