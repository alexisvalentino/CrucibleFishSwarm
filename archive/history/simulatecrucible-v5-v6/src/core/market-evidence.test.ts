import { it, expect } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { RunService } from './service'
import { buildFacts } from './facts'

const draft = () => ({ sources: [{ id: 's1', url: 'https://example.org/prices', title: 'Prices', publishedAt: '2025-01-01', retrievedAt: '2026-01-01', quote: '$20 monthly', extractedText: 'Plans: $20 monthly.' }], findings: [{ id: 'f1', sourceId: 's1', kind: 'competitor_price', statement: 'Competitor charges $20 monthly', locator: 'Plans', limitations: 'Not our willingness to pay' }] })
const setup = () => {
 const svc = new RunService(fs.mkdtempSync(path.join(os.tmpdir(), 'market-test-')), path.resolve('data/reference/cases.json'))
 const r = svc.create({ title: 'Market test', mode: 'new_startup', brief: { ideaName: 'Test idea', targetUsers: 'Small teams', coreOffer: 'Help small teams organize their tasks' }, answers: { free: true }, settings: { seeds: 2, profiles: 10, days: 7 } })
 return { svc, r }
}
it('rejects invalid source URLs, dates and nonmatching quotes', () => {
 const { svc, r } = setup()
 for (const change of [{ url: 'file:///tmp/a' }, { retrievedAt: '2025-02-30' }, { publishedAt: '2025-2-01' }, { quote: 'not in text' }]) {
 const d = draft(); Object.assign(d.sources[0], change)
 expect(() => svc.marketPrepare(r.id, d)).toThrow()
 }
 expect(() => svc.marketPrepare(r.id, { ...draft(), cutoff: '2024-01-01' })).toThrow()
})
it('keeps drafts out of facts, deduplicates and confirms append-only without modifying baseline', () => {
 const { svc, r } = setup(); const e = svc.marketPrepare(r.id, draft()).evidence
 expect(svc.marketPrepare(r.id, draft()).duplicate).toBe(true)
 expect(buildFacts(svc.get(r.id)!).filter(f => f.topic === 'market')).toHaveLength(0)
 svc.marketConfirm(r.id, e.id)
 expect(buildFacts(svc.get(r.id)!).find(f => f.id === `market.${e.id}.f1`)?.text).toContain('not observed conversion')
 expect(svc.get(r.id)!.input).toEqual(r.input)
 expect(svc.get(r.id)!.result).toEqual(r.result)
})
it('requires confirmation and exact supported mapped changes, creates a cited child without personas', () => {
 const { svc, r } = setup(); const e = svc.marketPrepare(r.id, draft()).evidence
 const changes = { answers: { competition: 'strong' }, because: { competition: 'Approved scenario informed by competitor price, not causal validation' }, mappings: { competition: ['f1'] } }
 expect(() => svc.marketRerun(r.id, e.id, changes)).toThrow()
 svc.marketConfirm(r.id, e.id)
 expect(() => svc.marketRerun(r.id, e.id, { ...changes, answers: { surprise: 1 } })).toThrow()
 expect(() => svc.marketRerun(r.id, e.id, { ...changes, answers: { competition: 'invalid' } })).toThrow()
 const child = svc.marketRerun(r.id, e.id, changes)
 expect(child.parent?.id).toBe(r.id)
 expect(child.personas).toEqual([])
 expect(child.notes.join(' ')).toContain('https://example.org/prices')
 expect((child.input as any).answers.free).toBe(true)
 expect(svc.get(r.id)!.input).toEqual(r.input)
})
