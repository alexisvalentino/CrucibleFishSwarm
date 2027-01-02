import { mkdirSync, readFileSync, readdirSync, openSync, writeFileSync, fsyncSync, closeSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { z } from 'zod'
import { checkVector } from '../engine/reference'
import { ANSWERS, fitLogistic, predictLogistic, toCheck } from './calibrate'
import type { RefCase } from './quant'
const text = z.string().trim().min(1)
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(s => { const d = new Date(s); return Number.isFinite(+d) && d.toISOString().slice(0, 10) === s })
const id = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,119}$/)
const inputsSchema = z.object({ buyer: z.enum(['consumer','smb','enterprise','developer']), frequency: z.enum(['daily','weekly','monthly','rarely']), pain: z.enum(['low','medium','high']), switching: z.enum(['easy','some','hard']), channel: z.enum(['unsure','warm','community','paid','sales']), trustKinds: z.array(text), free: z.boolean(), competition: z.enum(['none','weak','strong']), regulation: z.enum(['none','some','heavy']), subsidy: z.boolean(), unitEconomics: z.enum(['good','thin','unknown']) }).strict()
export const replayTargetSchema = z.object({ caseId: id, companyGroup: text, domain: text, cutoff: date, brief: text, inputs: inputsSchema, featureSources: z.array(z.object({ publishedAt: date, quote: text, url: z.string().url().optional() }).strict()).min(1) }).strict().refine(t => t.featureSources.every(s => s.publishedAt <= t.cutoff), 'Feature source after cutoff')
export type ReplayTarget = z.infer<typeof replayTargetSchema>
export type ReplayReference = RefCase & { companyGroup?: string; featureCutoff?: string; outcomeKnownAt?: string }
const outcomeSchema = z.object({ direction: z.enum(['positive','negative']), publishedAt: date, url: z.string().url().refine(s => /^https?:\/\//.test(s)), quote: text }).strict()
export const REPLAY_MODEL_VERSION = 'historical-answers-logistic-v1'
const canonical = (v: unknown): string => JSON.stringify(v, (_k, x) => x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map(k => [k, x[k]])) : x)
const hash = (v: unknown) => createHash('sha256').update(canonical(v)).digest('hex')
const group = (s: string) => s.trim().toLowerCase()
type TrainingRow = { caseId: string; companyGroup: string; launch: string; featureCutoff: string; outcomeKnownAt: string; inputs: ReplayTarget['inputs']; y: 0 | 1; hash: string }
export interface ReplaySnapshot {
 modelVersion: string; frozenAt: string; target: ReplayTarget; targetHash: string
 training: { rows: TrainingRow[]; ids: string[]; hash: string; prevalence: number | null; considered: number; excluded: number }
 prediction: { probability: number | null; abstention: string | null }; warnings: string[]
}
export interface RevealedOutcome { caseId: string; snapshotHash: string; recordedAt: string; outcome: z.infer<typeof outcomeSchema> }
/** Append-only local benchmark; source annotations are not independently verified. */
export class ReplayStore {
 constructor(public readonly directory: string) { mkdirSync(directory, { recursive: true }) }
 private path(caseId: string, kind: string) { return join(this.directory, `${id.parse(caseId)}.${kind}.json`) }
 private read<T>(caseId: string, kind: string): T { return JSON.parse(readFileSync(this.path(caseId, kind), 'utf8')) }
 private existing<T>(caseId: string, kind: string): T | undefined {
  try { return this.read<T>(caseId, kind) } catch (e) { if ((e as NodeJS.ErrnoException).code === 'ENOENT') return undefined; throw e }
 }
 private write<T>(caseId: string, kind: string, value: T, compatible: (old: T) => boolean): T {
  let fd: number
  try { fd = openSync(this.path(caseId, kind), 'wx') } catch (e) {
   if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e
   const old = this.read<T>(caseId, kind); if (!compatible(old)) throw new Error('Immutable record conflict'); return old
  }
  try { writeFileSync(fd, JSON.stringify(value, null, 2)); fsyncSync(fd) } finally { closeSync(fd) }
  return value
 }
 freeze(raw: unknown, references: readonly ReplayReference[]): ReplaySnapshot {
  const target = replayTargetSchema.parse(raw), targetHash = hash(target)
  const old = this.existing<ReplaySnapshot>(target.caseId, 'snapshot')
  if (old) { if (old.targetHash !== targetHash) throw new Error('Immutable target conflict'); return old }
  const rows: TrainingRow[] = [], warnings: string[] = [], seen = new Set<string>()
  for (const r of references) {
   if (r.caseId === target.caseId || (r.companyGroup && group(r.companyGroup) === group(target.companyGroup))) continue
   if (!r.companyGroup?.trim() || !date.safeParse(r.featureCutoff).success || !date.safeParse(r.outcomeKnownAt).success || !date.safeParse(r.launch).success) { warnings.push(`${r.caseId}: missing/invalid explicit temporal or company metadata`); continue }
   if (r.outcomeKnownAt! > target.cutoff || r.featureCutoff! > r.launch || r.featureCutoff! > r.outcomeKnownAt!) continue
   if (seen.has(r.caseId)) throw new Error(`Duplicate training case: ${r.caseId}`)
   seen.add(r.caseId)
   const coded = inputsSchema.parse(Object.fromEntries(Object.keys(inputsSchema.shape).map(k => [k, r.inputs[k as keyof typeof r.inputs]])))
   if (r.direction !== 'positive' && r.direction !== 'negative') throw new Error('Invalid training direction')
   const row = { caseId: r.caseId, companyGroup: r.companyGroup!, launch: r.launch, featureCutoff: r.featureCutoff!, outcomeKnownAt: r.outcomeKnownAt!, inputs: coded, y: (r.direction === 'positive' ? 1 : 0) as 0 | 1 }
   rows.push({ ...row, hash: hash(row) })
  }

  rows.sort((a,b) => a.caseId.localeCompare(b.caseId))
  const prevalence = rows.length ? rows.reduce((s,r) => s+r.y,0)/rows.length : null
  const abstention = rows.length < 20 ? 'Fewer than 20 eligible training cases' : prevalence === 0 || prevalence === 1 ? 'Single-class training data' : null
  const probability = abstention ? null : predictLogistic(fitLogistic(rows.map(r => checkVector(toCheck(r.inputs))),rows.map(r => r.y),ANSWERS.lambda),checkVector(toCheck(target.inputs)))
  if (probability !== null && (!Number.isFinite(probability) || probability < 0 || probability > 1)) throw new Error('Invalid score')
  const snapshot: ReplaySnapshot = { modelVersion: REPLAY_MODEL_VERSION, frozenAt: new Date().toISOString(), target, targetHash, training: { rows, ids: rows.map(r => r.caseId), hash: hash(rows), prevalence, considered: references.length, excluded: references.length-rows.length }, prediction: { probability, abstention }, warnings: [...warnings,'Historical replay, not prospective proof; annotations unverified.'] }
  return this.write(target.caseId,'snapshot',snapshot,x => x.targetHash === targetHash)
 }
 get(caseId: string): ReplaySnapshot { return this.read(caseId,'snapshot') }
 reveal(caseId: string, raw: unknown): RevealedOutcome {
  const snapshot = this.get(caseId), outcome = outcomeSchema.parse(raw)
  if (outcome.publishedAt <= snapshot.target.cutoff) throw new Error('Outcome source must be after cutoff')
  const record = { caseId, snapshotHash: hash(snapshot), recordedAt: new Date().toISOString(), outcome }
  return this.write(caseId,'outcome',record,old => old.snapshotHash === record.snapshotHash && canonical(old.outcome) === canonical(outcome))
 }
 report() {
  const snapshots = readdirSync(this.directory).filter(f => f.endsWith('.snapshot.json')).map(f => this.get(f.slice(0,-14)))
  const evaluated = snapshots.flatMap(s => {
   const o = this.existing<RevealedOutcome>(s.target.caseId,'outcome'); if (!o) return []
   if (o.snapshotHash !== hash(s)) throw new Error('Snapshot integrity mismatch')
   return [{ domain: s.target.domain, probability: s.prediction.probability, baseline: s.training.prevalence, y: (o.outcome.direction === 'positive' ? 1 : 0) as 0 | 1 }]
  })
  return { note: 'Historical replay, not prospective proof; annotations unverified. Accuracy threshold fixed at 0.5.', frozen: snapshots.length, pending: snapshots.length-evaluated.length, abstentions: snapshots.filter(s => s.prediction.probability === null).length, overall: replayMetrics(evaluated), byDomain: [...new Set(snapshots.map(s => s.target.domain))].sort().map(domain => ({ domain, ...replayMetrics(evaluated.filter(r => r.domain === domain)) })) }
 }
}
export interface ReplayScore { probability: number | null; baseline: number | null; y: 0 | 1 }
export function replayMetrics(rows: readonly ReplayScore[]) {
 for (const r of rows) {
  if (r.y !== 0 && r.y !== 1) throw new Error('Invalid label')
  for (const p of [r.probability,r.baseline]) if (p !== null && (!Number.isFinite(p) || p < 0 || p > 1)) throw new Error('Invalid probability')
 }
 const committed = rows.filter(r => r.probability !== null), base = rows.filter(r => r.baseline !== null)
 const positives = committed.filter(r => r.y === 1), negatives = committed.filter(r => r.y === 0)
 const sufficient = committed.length >= 10 && positives.length > 0 && negatives.length > 0
 let wins = 0
 if (sufficient) for (const p of positives) for (const n of negatives) wins += p.probability! > n.probability! ? 1 : p.probability === n.probability ? 0.5 : 0
 return { evaluated: rows.length, committed: committed.length, abstentions: rows.length-committed.length, committedCoverage: rows.length ? committed.length/rows.length : 0,
 committedAccuracy: committed.length ? committed.filter(r => Number(r.probability! >= 0.5) === r.y).length/committed.length : null,
 brier: committed.length ? committed.reduce((s,r) => s+(r.probability!-r.y)**2,0)/committed.length : null,
 baselineBrier: base.length ? base.reduce((s,r) => s+(r.baseline!-r.y)**2,0)/base.length : null,
 baselineEvaluated: base.length, auc: sufficient ? wins/(positives.length*negatives.length) : null, aucStatus: sufficient ? 'sufficient' : 'insufficient (requires >=10 committed cases and both classes)' }
}
