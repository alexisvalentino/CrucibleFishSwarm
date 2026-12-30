import { it, expect } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { RunService } from '../core/service'

const REF = path.resolve(import.meta.dirname, '../../data/reference/cases.json')
const CIC = {
  title: 'CIC support assistant (customer)',
  mode: 'existing_initiative',
  brief: { ideaName: 'CIC Support Assistant', targetUsers: 'Filipino owners of Carrier, Condura and Midea appliances', coreOffer: 'A 24/7 support bot that answers questions, books service visits and tracks tickets.', currentWorkaround: 'Hotline, Facebook pages, the dealer', region: 'Philippines' },
  answers: { buyer: 'consumer', frequency: 'rarely', pain: 'medium', switching: 'easy', channel: 'warm', trustKinds: ['data', 'home'], competition: 'weak', regulation: 'some', unitEconomics: 'unknown', subsidy: false, free: true, pricePerMonthUsd: 0 },
  because: { frequency: 'Support is needed a few times a year', free: 'CIC pays; owners pay nothing' },
  settings: { seeds: 12, profiles: 400, days: 30 },
}

it('creates a run, with idea check, analogs and monte carlo', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sc-'))
  const svc = new RunService(dir, REF)
  const r = svc.create(CIC)
  console.log('P50', (r.result.final.p50 * 100).toFixed(1), 'action', r.result.verdict.action, 'idea', r.quant.idea.verdict, 'p', r.quant.probability.p.toFixed(2), r.quant.probability.low.toFixed(2), r.quant.probability.high.toFixed(2))
  console.log('analogs', r.quant.analogs.map((a) => `${a.name} [${a.direction}] d=${a.distance}`).join(' | '))
  console.log('MC', r.quant.monteCarlo.p10, r.quant.monteCarlo.p50, r.quant.monteCarlo.p90)
  expect(svc.list().length).toBe(1)
  expect(svc.get(r.id)?.id).toBe(r.id)
  expect(r.quant.analogs).toHaveLength(0)
})

const mk = () => new RunService(fs.mkdtempSync(path.join(os.tmpdir(), 'sc-')), REF)
const QUICK = { settings: { seeds: 3, profiles: 100, days: 30 } }

it('treats NA as unanswered, lists every intake field, and says so in the coding table', () => {
  const r = mk().create({ ...CIC, ...QUICK, answers: { buyer: 'consumer', frequency: 'weekly', pain: null, competition: null, unitEconomics: null, free: true }, because: {} })
  expect(r.coding.map((c) => c.field)).toEqual(['buyer', 'frequency', 'pricing', 'currency', 'currentSpend', 'pain', 'unitEconomics', 'competition', 'regulation', 'subsidy', 'switching', 'channel', 'trustKinds', 'supply', 'regulated'])
  expect(r.coding.find((c) => c.field === 'pain')).toMatchObject({ value: 'NA' })
  expect(r.quant.idea.unanswered).toEqual(expect.arrayContaining(['how painful the problem is', 'competition']))
})

it('takes a commission model, a currency, what they pay today, supply and regulated goods', () => {
  const r = mk().create({
    ...CIC, ...QUICK,
    answers: {
      buyer: 'consumer', frequency: 'monthly', pain: 'high', competition: 'strong', unitEconomics: 'thin', currency: 'PHP', currentSpend: 800,
      pricing: { model: 'commission', amount: 0, takeRate: 12, orderValue: 1500, perMonth: 2, feePaidBy: 'buyer' },
      supply: { needed: 30, atStart: 6, readiness: 'some' }, regulated: ['finance'],
    },
    because: { currency: 'Philippine pesos', pricing: '12% fee paid by the customer' },
  })
  const m = r.brief.market!
  expect(m.pricing).toMatchObject({ model: 'commission', takeRate: 12 })
  expect(m.currency).toBe('PHP')
  expect(m.currentSpend).toBe(800)
  expect(m.supply).toMatchObject({ needed: 30 })
  expect(m.regulated).toEqual(['finance'])
  expect(r.coding.find((c) => c.field === 'pricing')?.value).toMatch(/12% of each/)
  expect(r.coding.find((c) => c.field === 'currency')?.because).toBe('Philippine pesos')
})

it('still accepts the older free / pricePerMonthUsd form', () => {
  const r = mk().create({ ...CIC, ...QUICK, answers: { buyer: 'smb', frequency: 'weekly', free: false, pricePerMonthUsd: 12 } })
  expect(r.brief.market?.pricing).toMatchObject({ model: 'subscription', amount: 12 })
})

it('persists the final run-specific special request without treating it as a model input', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sc-'))
  const service = new RunService(dir, REF)
  const request = 'Show outcomes by barangay, research local alternatives, and compare weekday versus weekend demand.'
  const r = service.create({ ...CIC, ...QUICK, brief: { ...CIC.brief, specialRequests: request } })
  expect(r.brief.specialRequests).toBe(request)
  expect(new RunService(dir, REF).get(r.id)?.brief.specialRequests).toBe(request)
  expect(r.answers).not.toHaveProperty('specialRequests')
})

it('requires and records an explicit resolution for a special request', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sc-'))
  try {
    const service = new RunService(dir, REF)
    const r = service.create({ ...CIC, ...QUICK, brief: { ...CIC.brief, specialRequests: 'Show results by neighborhood.' } })
    expect(service.runCompletion(r.id).ready).toBe(false)
    expect(service.runCompletion(r.id).missing).toContain('special request resolution')
    expect(() => service.resolveSpecialRequest(r.id, 'fulfilled', '  ')).toThrow()
    service.resolveSpecialRequest(r.id, 'partial', 'Neighborhood breakdown was included; observed demand was unavailable.')
    expect(service.runCompletion(r.id).specialRequest?.resolution).toMatchObject({ status: 'partial' })
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

it('persists a valid public websiteUrl and rejects local, IP, or non-http URLs without affecting older runs', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sc-'))
  try {
    const service = new RunService(dir, REF)
    const saved = service.create({ ...CIC, ...QUICK, brief: { ...CIC.brief, websiteUrl: 'https://trustmop.example.com' } })
    expect(saved.brief.websiteUrl).toBe('https://trustmop.example.com')
    expect(new RunService(dir, REF).get(saved.id)?.brief.websiteUrl).toBe('https://trustmop.example.com')
    const empty = service.create({ ...CIC, ...QUICK, brief: { ...CIC.brief, websiteUrl: '' } })
    expect(empty.brief.websiteUrl).toBe('')
    for (const bad of ['javascript:alert(1)', 'http://localhost:4740', 'http://127.0.0.1/test', 'https://user:pass@example.com']) {
      expect(() => service.create({ ...CIC, ...QUICK, brief: { ...CIC.brief, websiteUrl: bad } })).toThrow(/public/i)
    }
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})