import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { RunService } from '../core/service'
import { askJojoStudyPlan } from '../core/ask-jojo-study'
import { registerTools } from './tools'
import { UiState } from './ui-state'
import { updateAskJojoRun } from '../../electron/ask-jojo-update'
import { buildFacts } from '../core/facts'
import { askJojoActionPlan } from '../../electron/ask-jojo-action-plan'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'adaptive-study-'))
const ref = path.resolve('data/reference/cases.json')
let service: RunService
let client: Client
let server: McpServer
const call = async (name: string, args: Record<string, unknown> = {}) => {
  const result = await client.callTool({ name, arguments: args })
  const content = result.content as Array<{ type: string; text: string }>
  let data: unknown = content[0].text
  try { data = JSON.parse(content[0].text) } catch { /* Plain error */ }
  return { error: Boolean(result.isError), data: data as Record<string, any> }
}
const brief = {
  title: 'Ask Jojo', mode: 'new_product',
  brief: { ideaName: 'Ask Jojo', targetUsers: 'Homeowners', coreOffer: 'A guide to help with home-care questions.', region: 'Philippines' },
  answers: { buyer: 'consumer', frequency: 'rarely', free: true },
  settings: { seeds: 2, profiles: 10, days: 7 },
}

beforeAll(async () => {
  service = new RunService(dir, ref)
  server = new McpServer({ name: 'adaptive-test', version: '1' })
  registerTools(server, service, new UiState(), () => { throw new Error('Not needed for this test') })
  const [a, b] = InMemoryTransport.createLinkedPair()
  await server.connect(a)
  client = new Client({ name: 'test', version: '1' })
  await client.connect(b)
})
afterAll(async () => { await client?.close(); await server?.close(); fs.rmSync(dir, { recursive: true, force: true }) })

describe('adaptive Harness workflow', () => {
  it('holds a deep review until its audit and plan address the completed journeys', async () => {
    const created = await call('create_run', { ...brief, reviewDepth: 'deep', study: { seed: 42, plan: askJojoStudyPlan() } })
    const runId = created.data.runId
    expect(service.get(runId)?.reviewDepth).toBe('deep')
    await call('study_approve', { runId })
    await call('study_run', { runId })
    const sections = askJojoActionPlan(service.get(runId)!)
    const audit = { runId, headline: 'Test repair handoffs', risks: ['Missing service records'],
      nextSteps: [{ action: 'Check repair status', why: 'Confirm resolution', basis: 'study.metric.resolvedShare' }] }
    await call('set_audit', { ...audit, findings: [] })
    await call('set_action_plan', { runId, sections: sections.map(s => ({ ...s, basis: ['sim.p50'] })) })
    expect((await call('run_completion', { runId })).data.missing).toEqual(expect.arrayContaining(['journey finding', 'journey-based action plan']))
    await call('set_audit', { ...audit, findings: [{ severity: 'watch', text: 'Useful outcomes are synthetic', basis: 'study.metric.resolvedShare' }] })
    await call('set_action_plan', { runId, sections })
    expect((await call('run_completion', { runId })).data.ready).toBe(true)
  })
  it('creates, reviews, approves, runs and reloads a linked study through MCP', async () => {
    const tools = (await client.listTools()).tools.map(t => t.name)
    for (const name of ['study_intake', 'study_preset', 'study_prepare', 'study_review', 'study_approve', 'study_run', 'study_repeat', 'study_fork', 'study_compare', 'research_search', 'research_read', 'research_indicator', 'synthetic_comparison_template', 'synthetic_comparison_run', 'synthetic_comparison_list']) expect(tools).toContain(name)
    const intake = await call('study_intake', { idea: 'Ask Jojo home care', kind: 'service', facts: { target: 'Owners' } })
    expect(intake.data.questions.map((q: { id: string }) => q.id)).not.toContain('target')
    const completeIntake = await call('study_intake', {
      idea: 'Ask Jojo home care', kind: 'service',
      facts: {
        mode: 'new_product', websiteUrl: 'none', target: 'Owners', geography: 'Metro Manila', geographyScope: 'city',
        offer: 'Support', availability: 'Business hours', workaround: 'Hotline',
        buyer: 'consumer', frequency: 'Rarely', pricing: 'Free', channel: 'Warm referrals',
        switching: 'easy', trustKinds: 'data', pain: 'medium', unitEconomics: 'unknown',
        competition: 'weak', regulation: 'some', subsidy: 'no', specialRequests: '',
      },
    })
    expect(completeIntake.data.questions.map((q: { id: string }) => q.id)).toEqual(['specialRequests'])
    const preset = await call('study_preset', { preset: 'ask_jojo' })
    expect(preset.data.ideaName).toBe('Ask Jojo')
    const created = await call('create_run', { ...brief, study: { seed: 19, plan: preset.data } })
    expect(created.error).toBe(false)
    const runId = created.data.runId as string
    expect((await call('study_run', { runId })).error).toBe(true)
    const draft = await call('study_review', { runId, offset: 20 })
    expect(draft.data.profiles).toHaveLength(20)
    expect(draft.data.status).toBe('draft')
    expect((await call('study_approve', { runId })).error).toBe(false)
    const complete = await call('study_run', { runId })
    expect(complete.data.results.metrics[0].denominator).toBe(100)
    expect((await call('study_prepare', { runId, seed: 20, plan: preset.data })).error).toBe(true)
    const loaded = new RunService(dir, ref).get(runId)!
    expect(loaded.adaptiveStudy?.status).toBe('complete')
    expect(loaded.adaptiveStudy?.journeys).toHaveLength(100)
    expect(buildFacts(loaded).some(f => f.id === 'study.metric.resolvedShare')).toBe(true)
    const comparison = await call('synthetic_comparison_template', { runId })
    expect(comparison.error).toBe(false)
    const result = await call('synthetic_comparison_run', { runId, comparison: comparison.data })
    expect(result.error).toBe(false)
    expect((await call('synthetic_comparison_list', { runId })).data).toHaveLength(1)
  }, 60000)

  it('updates and reruns the original Ask Jojo study without creating a revision', () => {
    const source = service.create({ ...brief, title: 'Source Ask Jojo' })
    const originalResult = JSON.stringify(source.result)
    const runCount = service.list().length
    const updated = updateAskJojoRun(service, source.id)
    expect(updated.id).toBe(source.id)
    expect(updated.operationalContext?.status).toBe('live')
    expect(updated.adaptiveStudy?.approval).toBe('run_update')
    expect(updated.adaptiveStudy?.journeys).toHaveLength(100)
    expect(JSON.stringify(updated.result)).toBe(originalResult)
    expect(fs.existsSync(path.join(dir, 'history', source.id, 'before-customer-study.json'))).toBe(true)
    expect(service.list()).toHaveLength(runCount)
    expect(updated.adaptiveStudy?.plan.geography.locations.length).toBeGreaterThan(1)
    expect(updateAskJojoRun(service, source.id).id).toBe(source.id)
  }, 60000)

  it('rejects a study for a different idea without changing the run', () => {
    const source = service.create({ ...brief, title: 'Other idea', brief: { ...brief.brief, ideaName: 'Other' } })
    expect(() => service.studyPrepare(source.id, askJojoStudyPlan(), 3)).toThrow(/match/i)
    expect(service.get(source.id)?.adaptiveStudy).toBeUndefined()
  }, 60000)

  it('adapts a different idea and compares a linked variant', async () => {
    const other = service.create({ ...brief, title: 'StudyBuddy', brief: { ...brief.brief, ideaName: 'StudyBuddy', targetUsers: 'Senior high students' } })
    const plan = {
      ideaName: 'StudyBuddy', target: 'Senior high students', geography: { scope: 'city', locations: [{ name: 'Quezon City', weight: 1 }] },
      populationBasis: { mode: 'assumptions', note: 'Illustrative student mix', sources: [] }, profileSize: 100,
      fields: [{ key: 'studyHours', label: 'Weekly study hours', kind: 'number', min: 1, max: 20 }],
      channels: [{ value: 'School group', weight: 1 }], surface: { type: 'app', description: 'A tutoring app preview' },
      window: { label: 'First session', days: 0 }, start: 'exposed',
      nodes: [{ id: 'exposed', label: 'Exposed', edges: [{ to: 'tried', weight: 3 }, { to: 'ignored', weight: 2 }] },
        { id: 'tried', label: 'Tried a lesson', terminal: true }, { id: 'ignored', label: 'Ignored', terminal: true }],
      metrics: [{ id: 'trial', label: 'Tried a lesson', event: 'tried', denominator: 'all' }],
    }
    expect((await call('study_prepare', { runId: other.id, seed: 42, plan })).error).toBe(false)
    await call('study_approve', { runId: other.id }); await call('study_run', { runId: other.id })
    const variantPlan = structuredClone(plan); variantPlan.nodes[0].edges![0].weight = 6
    const fork = await call('study_fork', { runId: other.id, title: 'StudyBuddy variant', plan: variantPlan })
    const childId = fork.data.runId as string
    expect(service.get(childId)?.adaptiveStudy?.status).toBe('draft')
    await call('study_approve', { runId: childId }); await call('study_run', { runId: childId })
    const comparison = await call('study_compare', { beforeId: other.id, afterId: childId })
    expect(comparison.data.metrics[0].sameDefinition).toBe(true)
    expect(comparison.data.metrics[0].changePoints).toBeGreaterThan(0)
    expect(service.studyView(childId)?.comparison?.parentId).toBe(other.id)
  }, 60000)
})
