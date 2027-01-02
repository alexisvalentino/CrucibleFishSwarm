import { test, expect, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { RunService } from '../src/core/service'
import { buildFacts } from '../src/core/facts'
import { validatePersonaSet } from '../src/core/personas'

test('persists an honest, complete scripted Ask Jojo fixture', async () => {
  const { seedSupportExample } = await import('./support-example')
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'support-example-'))
  const svc = new RunService(dir, path.resolve('data/reference/cases.json'))
  const run = seedSupportExample(svc)
  const saved = svc.get(run.id)!
  expect(svc.list()).toHaveLength(1)
  expect(saved.title).toBe('Ask Jojo')
  expect(saved.brief.ideaName).toBe(saved.title)
  expect(JSON.stringify(saved)).not.toMatch(/\bdemo\b/i)
  expect(saved.personas).toHaveLength(100)
  expect(validatePersonaSet(saved.personas, { paid: false }).errors).toEqual([])
  expect(Object.values(saved.brief.identity!)).toHaveLength(10)
  expect(Object.values(saved.brief.identity!).every(Boolean)).toBe(true)
  expect(saved.brief.market).toMatchObject({ buyer: 'consumer', currency: 'PHP', pricing: { model: 'commission', amount: 0, takeRate: 10 } })
  expect(saved.coding.every(c => c.because.startsWith('Example assumption'))).toBe(true)
  expect(saved.brief.notes).toMatch(/scripted fixture/i)
  expect(saved.brief.notes).toMatch(/prototype/i)
  expect(saved.personas.every(p => /scripted.*fictional/i.test(p.specificIdentityContext))).toBe(true)
  expect(saved.quant.evidence).toBeDefined()
  expect(saved.quant.suggestions!.length).toBeGreaterThan(0)
  expect(saved.audit!.risks.join(' ')).toMatch(/episodic/)
  const sources = new Set(buildFacts({ ...saved, audit: undefined }).map(f => f.source))
  for (const item of [...saved.audit!.findings, ...saved.audit!.nextSteps]) expect(sources.has(item.basis)).toBe(true)
  expect(saved.realworld).toBeUndefined()
}, 120000)

test('throws when persona ingestion is incomplete or reports errors', async () => {
  const { seedSupportExample } = await import('./support-example')
  const svc = { create: vi.fn(() => ({ id: 'fixture' })), addPersonas: vi.fn(() => ({ total: 99, added: 99, errors: ['invalid persona'] })) }
  expect(() => seedSupportExample(svc as unknown as RunService)).toThrow(/persona/i)
})
