import { it, expect, afterEach } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { RunService } from './service'
import { buildFacts } from './facts'

const dirs: string[] = []
afterEach(() => dirs.forEach(d => fs.rmSync(d, { recursive: true, force: true })))
function setup() {
  const dir = fs.mkdtempSync(path.resolve('data/rw-test-')); dirs.push(dir)
  const svc = new RunService(dir, path.resolve('data/reference/cases.json'))
  const run = svc.create({ title: 'Evidence test', mode: 'new_startup', brief: { ideaName: 'Test', targetUsers: 'Users', coreOffer: 'A useful test offering' }, answers: {}, because: {}, settings: { seeds: 3, profiles: 100, days: 30 } })
  return { svc, run }
}
const item = { kind: 'observed', metric: 'active_share', quote: '20 of 100 using', locator: 'page 1', numerator: 20, denominator: 100, day: 30, activeDefinition: 'using or paying', cohort: 'all simulated profiles' }
const input = { document: { name: 'report.pdf', format: 'pdf' }, extractedText: '20 of 100 using', items: [item] }
it('persists drafts, confirms explicitly, cites facts and leaves baseline unchanged', () => {
  const { svc, run } = setup()
  const draft = svc.realworldPrepare(run.id, input)
  expect(draft.evidence.status).toBe('draft')
  expect(svc.realworldSummary(run.id).observed).toEqual([])
  expect(buildFacts(svc.get(run.id)!).filter(f => f.topic === 'realworld')).toEqual([])
  svc.realworldConfirm(run.id, draft.evidence.id)
  expect(svc.realworldSummary(run.id).observed[0].comparison).toMatchObject({ observedShare: .2, day: 30 })
  expect(buildFacts(svc.get(run.id)!).find(f => f.topic === 'realworld')?.source).toContain('page 1')
  const stored = svc.get(run.id)!
  for (const key of ['result', 'quant', 'personas', 'settings', 'brief'] as const) expect(stored[key]).toEqual(run[key])
  expect(svc.realworldConfirm(run.id, draft.evidence.id).status).toBe('confirmed')
})
it('rejects quotes and invalid paired counts without attaching evidence', () => {
  const { svc, run } = setup()
  for (const change of [{ quote: 'absent' }, { numerator: 101 }, { denominator: 0 }, { numerator: 1.5 }, { denominator: undefined }]) {
    expect(() => svc.realworldPrepare(run.id, { ...input, items: [{ ...item, ...change }] })).toThrow()
  }
  expect(svc.get(run.id)!.realworld).toBeUndefined()
})
it('never compares intent, mismatched horizons, unknown definitions or uncounted percentages', () => {
  for (const change of [{ kind: 'survey_intent' }, { day: 31 }, { activeDefinition: undefined }, { cohort: 'respondents' }, { numerator: undefined, denominator: undefined }]) {
    const { svc, run } = setup()
    const d = svc.realworldPrepare(run.id, { ...input, items: [{ ...item, ...change }] })
    svc.realworldConfirm(run.id, d.evidence.id)
    const s = svc.realworldSummary(run.id)
    expect([...s.observed, ...s.surveyIntent].every(x => x.comparison === null)).toBe(true)
  }
})
it('deduplicates content and hash without replacing snapshots; requests conflict clarification', () => {
  const { svc, run } = setup()
  const d = svc.realworldPrepare(run.id, input)
  expect(svc.realworldPrepare(run.id, input).evidence).toEqual(d.evidence)
  expect(svc.realworldPrepare(run.id, { ...input, items: [{ ...item, day: 14 }] }).clarification).toBeTruthy()
  const hashed = { ...input, document: { ...input.document, sha256: 'a'.repeat(64) } }
  expect(svc.realworldPrepare(run.id, hashed).evidence.id).toBe(d.evidence.id)
  expect(svc.get(run.id)!.realworld!.extractions).toHaveLength(1)
  const other = setup()
  other.svc.realworldPrepare(other.run.id, hashed)
  expect(other.svc.realworldPrepare(other.run.id, { ...hashed, extractedText: 'Other 20 of 100 using' }).clarification).toBeTruthy()
})
