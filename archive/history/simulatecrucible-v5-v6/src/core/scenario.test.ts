import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { RunService, CreateRunZ } from './service'

import { it, expect } from 'vitest'
import { prepareScenario } from './scenario'
import type { RunRecord } from './types'
const r = { id: 'parent', input: { brief: { ideaName: 'Test', coreOffer: 'Useful offering', targetUsers: 'Users' } }, realworld: { extractions: [{ id: 'e', contentSha256: 'hash', items: [{ kind: 'survey_intent', quote: 'Survey', locator: 'p1' }] }], confirmations: [{ evidenceId: 'e' }] } } as unknown as RunRecord
const input = { evidenceId: 'e', reportContext: { ideaName: 'Test', coreOffer: 'Useful offering', targetUsers: 'Users' }, mappings: [], completeness: { missing: [], truncated: [], conflicts: [] } }
it('requires confirmed evidence, complete extraction and valid source IDs', () => {
 expect(() => prepareScenario(r, input)).not.toThrow()
 expect(() => prepareScenario(r, { ...input, completeness: { ...input.completeness, missing: ['page 2'] } })).toThrow()
 expect(() => prepareScenario(r, { ...input, mappings: [{ field: 'pain', value: 'high', sourceItemIds: ['bad'], rationale: 'Survey' }] })).toThrow()
 expect(() => prepareScenario(r, { ...input, evidenceId: 'unknown' })).toThrow()
})
it('requires explicit contextual relevance for a different idea', () => {
 expect(() => prepareScenario(r, { ...input, reportContext: { ...input.reportContext, ideaName: 'Other' } })).toThrow()
})
it('does not fabricate population from surveys', () => {
 const d = prepareScenario(r, input)
 expect(d.populationStatus).toContain('unsupported')
 expect(() => prepareScenario(r, { ...input, population: { cells: [{ status: 'heard', activity: '0', features: '0', count: 4, sourceItemIds: ['realworld.e.0'] }] } })).toThrow()
})


it('creates approved reproducible children and preserves baseline', () => {
 const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scenario-test-'))
 const svc = new RunService(dir, path.resolve('data/reference/cases.json'))
 const parent = svc.create({ title: 'Scenario test', mode: 'new_startup', brief: input.reportContext, answers: {}, because: {}, settings: { seeds: 3, profiles: 100, days: 30 } })
 const evidence = svc.realworldPrepare(parent.id, { document: { name: 'test.pdf', format: 'pdf' }, extractedText: 'Five heard', items: [{ kind: 'observed', metric: 'heard/0/0', quote: 'Five heard', locator: 'p1', numerator: 5, denominator: 5 }] })
 svc.realworldConfirm(parent.id, evidence.evidence.id)
 const sourceItemIds = [`realworld.${evidence.evidence.id}.0`]
 const draft = svc.evidenceScenarioPrepare(parent.id, { ...input, evidenceId: evidence.evidence.id, population: { cells: [{ status: 'heard', activity: '0', features: '0', count: 5, sourceItemIds, measuredFields: 'joint status × activity days × feature count', verified: true }] } })
 const before = svc.get(parent.id)!
 expect(() => svc.evidenceScenarioRun(parent.id, draft.id, false)).toThrow()
 const child = svc.evidenceScenarioRun(parent.id, draft.id, 'explicit_user_approval')
 expect(svc.get(parent.id)).toEqual(before)
 expect(child.personas).toEqual([]); expect(child.threads).toEqual([])
 expect(child.populationConfig?.stateShares.heard).toBe(1)
 expect(Object.values(child.populationConfig!.stateShares).reduce((a,b) => a+b,0)).toBe(1)
 expect(svc.evidenceScenarioRun(parent.id, draft.id, 'explicit_user_approval').result).toEqual(child.result)
 expect(CreateRunZ.parse(child.input)).toEqual(CreateRunZ.parse(parent.input))
 // Temporary fixtures retained; no run deletion.
})
