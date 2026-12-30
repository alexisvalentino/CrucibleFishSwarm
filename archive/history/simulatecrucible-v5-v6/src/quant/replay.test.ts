import { afterEach, expect, test } from 'vitest'
import { mkdtempSync, rmSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ReplayStore, replayMetrics } from './replay'
import type { CodedInputs } from './calibrate'
const dirs: string[] = []
afterEach(() => dirs.splice(0).forEach(d => rmSync(d, { recursive: true, force: true })))
const inputs: CodedInputs = { buyer: 'consumer', frequency: 'daily', pain: 'high', switching: 'easy', channel: 'warm', trustKinds: [], free: false, competition: 'weak', regulation: 'none', subsidy: false, unitEconomics: 'good' }
const target = { caseId: 'target', companyGroup: 'target-co', domain: 'software', cutoff: '2020-01-01', brief: 'Generic workflow tool', inputs, featureSources: [{ publishedAt: '2019-01-01', quote: 'A workflow tool' }] }
const rows = () => Array.from({ length: 22 }, (_, i) => ({ caseId: `r${i}`, companyGroup: `co${i}`, name: 'ignored result name', market: 'software', launch: '2018-01-01', featureCutoff: '2017-01-01', outcomeKnownAt: '2019-01-01', inputs: { ...inputs, pricePerMonth: 10 }, direction: i % 2 ? 'positive' as const : 'negative' as const, outcomeSummary: 'ignored results' }))
function store() { const d = mkdtempSync(join(tmpdir(), 'replay-')); dirs.push(d); return new ReplayStore(d) }
test('freeze is durable, idempotent and never changes with references or reveal', () => {
 const s = store(); const a = s.freeze(target, rows()); expect(a.prediction.probability).toBeTypeOf('number')
 const bytes = readFileSync(join(s.directory, 'target.snapshot.json'), 'utf8')
 expect(new ReplayStore(s.directory).freeze(target, [])).toEqual(a)
 expect(() => s.freeze({ ...target, brief: 'changed' }, rows())).toThrow()
 s.reveal('target', { direction: 'positive', publishedAt: '2021-01-01', url: 'https://example.org/outcome', quote: 'Observed outcome' })
 expect(readFileSync(join(s.directory, 'target.snapshot.json'), 'utf8')).toBe(bytes)
 expect(s.report().overall.evaluated).toBe(1)
 expect(s.report().overall.auc).toBeNull()
})
test('strict target rejects results, invalid dates and postcutoff evidence', () => {
 const s = store()
 for (const t of [{ ...target, direction: 'positive' }, { ...target, cutoff: '2020-02-30' }, { ...target, featureSources: [{ publishedAt: '2020-01-02', quote: 'late' }] }]) expect(() => s.freeze(t, rows())).toThrow()
})
test('related, unknown metadata and temporally invalid references excluded; abstains', () => {
 const s = store(); const r = rows(); r[0].companyGroup = target.companyGroup; r[1].caseId = target.caseId
 r[2].outcomeKnownAt = '2021-01-01'; r[3].featureCutoff = '2019-02-01'
 const a = s.freeze(target, [...r, { ...r[4], caseId: 'missing', companyGroup: undefined }])
 expect(a.training.rows).toHaveLength(18); expect(a.prediction.probability).toBeNull(); expect(a.warnings.length).toBeGreaterThan(0)
 expect(store().freeze(target, rows().map(r => ({ ...r, direction: 'positive' }))).prediction.probability).toBeNull()
})
test('reveal requires freeze and postcutoff source; immutable outcome', () => {
 const s = store(); const outcome = { direction: 'negative', publishedAt: '2021-01-01', url: 'https://example.org', quote: 'Outcome' }
 expect(() => s.reveal('target', outcome)).toThrow(); s.freeze(target, [])
 expect(() => s.reveal('target', { ...outcome, publishedAt: target.cutoff })).toThrow()
 const a = s.reveal('target', outcome); expect(s.reveal('target', outcome)).toEqual(a)
 expect(() => s.reveal('target', { ...outcome, direction: 'positive' })).toThrow()
 expect(a.recordedAt).toMatch(/T/)
})
test('scores use safe ties, reject invalid probabilities, and require meaningful AUC', () => {
 const r = Array.from({ length: 10 }, (_, i) => ({ probability: 0.5, baseline: 0.25, y: i % 2 as 0 | 1 }))
 expect(replayMetrics(r).auc).toBe(0.5); expect(replayMetrics(r).brier).toBe(0.25)
 expect(replayMetrics(r).baselineBrier).toBe(0.3125)
 expect(() => replayMetrics([{ probability: NaN, baseline: 0.5, y: 1 }])).toThrow()
 expect(replayMetrics([{ probability: null, baseline: null, y: 1 }]).committedCoverage).toBe(0)
})

test('result names and text cannot affect scores; feature cutoff after outcome excluded', () => {
 const a = store().freeze(target, rows())
 const changed = rows().map(r => ({ ...r, name: 'opposite outcome', outcomeSummary: 'opposite result' }))
 expect(store().freeze(target, changed).prediction).toEqual(a.prediction)
 const temporal = rows(); temporal[0].launch = '2019-12-01'; temporal[0].featureCutoff = '2019-02-01'
 expect(store().freeze(target, temporal).training.ids).not.toContain('r0')
})
