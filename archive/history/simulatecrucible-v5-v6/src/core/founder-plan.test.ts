import { it, expect } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { RunService } from './service'
import { FOUNDER_PLAN_KEYS } from './founder-plan'

it('persists a complete plan for future callers, rejecting unknown citations and incomplete replacements atomically', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'founder-'))
  try {
    const ref = path.resolve('data/reference/cases.json')
    const svc = new RunService(dir, ref)
    const r = svc.create({ title: 'Plan test', mode: 'new_startup', answers: {}, brief: { ideaName: 'Test', targetUsers: 'Founders', coreOffer: 'Help founders validate an offering' }, settings: { seeds: 3, profiles: 100, days: 30 } })
    const sections = FOUNDER_PLAN_KEYS.map(key => ({ key, title: key, summary: `Advice for ${key} based on simulated results, not observed demand.`, steps: [`Review ${key} with prospective buyers and document the specific decision and evidence needed.`], basis: ['sim.p50'], status: 'ready' }))
    expect(svc.runCompletion(r.id).missing).toContain('action plan')
    expect(() => svc.setFounderPlan(r.id, sections.filter(s => s.key !== 'experiment'))).toThrow()
    expect(() => svc.setFounderPlan(r.id, sections.map(s => ({ ...s, summary: 'Review the same generic recommendation.' })))).toThrow(/summaries/)
    expect(() => svc.setFounderPlan(r.id, sections.map(s => ({ ...s, basis: ['sim.nonexistent'] })))).toThrow()
    expect(svc.get(r.id)?.founderPlan).toBeUndefined()
    expect(() => svc.setFounderPlan(r.id, sections.map(s => ({ ...s, steps: ['Interview prospective buyers about their current workaround.'] })))).toThrow(/repeated/i)
    svc.setFounderPlan(r.id, sections)
    const saved = new RunService(dir, ref).get(r.id)?.founderPlan
    expect(saved).toMatchObject({ writer: 'Harness', sections })
    expect(Number.isNaN(Date.parse(saved!.writtenAt))).toBe(false)
    expect(() => svc.setFounderPlan(r.id, sections.map(() => sections[0]))).toThrow()
    expect(() => svc.setFounderPlan(r.id, sections.map(s => ({ ...s, steps: ['TBD'] })))).toThrow()
    expect(() => svc.setFounderPlan(r.id, sections.map(s => ({ ...s, status: 'unavailable' })))).toThrow()
    expect(svc.get(r.id)?.founderPlan).toEqual(saved)
    expect(svc.runCompletion(r.id).ready).toBe(false)
    svc.setAudit(r.id, { headline: 'Reviewed', findings: [], risks: [], nextSteps: [] })
    svc.setFounderPlan(r.id, sections.map(s => s.key === 'customer' ? { ...s, status: 'unavailable', unavailableReason: 'Customer narratives have not been authored.' } : s.key === 'limitations' ? { ...s, status: 'unavailable', unavailableReason: 'No comparable historical launches are available in this test fixture.' } : s))
    expect(new RunService(dir, ref).runCompletion(r.id)).toMatchObject({ ready: true, missing: [], explicitlyUnavailable: ['historical baseline', 'authored customers'] })
    expect(() => svc.setFounderPlan('missing', sections)).toThrow()
  } finally { fs.rmSync(dir, { recursive: true }) }
})
