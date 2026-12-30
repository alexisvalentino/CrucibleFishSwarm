import { afterAll, beforeAll, expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { startAppServer, type AppServer } from './app-server'
import { askJojoStudyPlan } from '../core/ask-jojo-study'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'adaptive-api-'))
let app: AppServer
const token = 'example_test_token'
async function request(route: string, body?: unknown) {
  const response = await fetch(`${app.url}/api${route}`, { method: body === undefined ? 'GET' : 'POST',
    headers: { Authorization: `Bearer ${token}`, 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
  return { status: response.status, body: await response.json() as any }
}
beforeAll(async () => { app = await startAppServer({ dataDir: dir, referenceFile: path.resolve('data/reference/cases.json'), token }) }, 60000)
afterAll(async () => { await app?.close(); fs.rmSync(dir, { recursive: true, force: true }) })

it('organizes runs and duplicates a snapshot without losing the source or copying chat', async () => {
  const original = app.service.create({ title: 'Original', mode: 'new_product', answers: {}, settings: { profiles: 10, days: 7, seeds: 2 },
    brief: { ideaName: 'Example', targetUsers: 'Customers', coreOffer: 'Customer support' } })
  const path = `/runs/${original.id}/history`
  expect((await request(path, { title: '   ' })).status).toBe(400)
  expect((await request(path, { title: 'New name', favorite: true })).status).toBe(200)
  expect(app.service.list().find(r => r.id === original.id)).toMatchObject({ title: 'New name', favorite: true })
  app.service.logChat(original.id, { kind: 'refused', question: 'Example', answer: 'Unknown', citations: [] })
  const before = app.service.get(original.id)
  const copy = await request(`/runs/${original.id}/duplicate`, {})
  expect(copy.status).toBe(200)
  expect(app.service.get(copy.body.runId)).toMatchObject({ duplicateOf: original.id, chat: [], result: before!.result })
  expect(app.service.get(original.id)).toEqual(before)
  await request(path, { inArchive: true })
  expect(app.service.list().some(r => r.id === original.id)).toBe(false)
  expect((await request('/runs?history=all')).body.find((r: { id: string }) => r.id === original.id).inArchive).toBe(true)
  await request(path, { inArchive: false })
  expect(app.service.get(original.id)?.result).toEqual(before?.result)
})

it('supports the desktop review, approval and linked comparison flow', async () => {
  const run = app.service.create({ title: 'Ask Jojo', mode: 'new_product', brief: {
    ideaName: 'Ask Jojo', targetUsers: 'Homeowners', coreOffer: 'Guidance for home-care questions.',
  }, answers: { free: true }, settings: { seeds: 2, profiles: 10, days: 7 } })
  const route = `/runs/${run.id}/study`
  expect((await request(route)).body).toBeNull()
  const draft = await request(`${route}/ask-jojo`, {})
  expect(draft.body.study.status).toBe('draft')
  expect(draft.body.report.results).toBeNull()
  const completed = await request(`${route}/approve-run`, {})
  expect(completed.body.study.status).toBe('complete')
  expect(completed.body.report.results.metrics[0].denominator).toBe(100)
  const customers = await request(`/runs/${run.id}/customers`)
  expect(customers.body.kind).toBe('study')
  expect(customers.body.journeys).toHaveLength(100)
  const chart = await request(`/runs/${run.id}/chart`, { type: 'study_metrics' })
  expect(chart.status).toBe(200)
  expect(chart.body.table.rows[0][1]).toBe(completed.body.report.results.metrics[0].count)
  const legacyChart = await request(`/runs/${run.id}/chart`, { type: 'fan' })
  expect(legacyChart.status).toBe(200)
  expect(legacyChart.body.caveat).toContain('hand-set rates')
  expect(legacyChart.body.caveat).toContain('random variation only')
  expect(legacyChart.body.caveat).not.toContain('Saved baseline or historical reference')
  const written = await request(`/runs/${run.id}/customers?source=written`)
  expect(written.body).toHaveProperty('telemetry')
  const template = await request(`/runs/${run.id}/synthetic-comparisons/template`)
  expect(template.status).toBe(200)
  const comparison = await request(`/runs/${run.id}/synthetic-comparisons`, template.body)
  expect(comparison.status).toBe(200)
  expect(comparison.body.profiles).toBe(100)
  const saved = await request(`/runs/${run.id}`)
  expect(saved.body.syntheticComparisons[0].id).toBe(comparison.body.id)
  expect(saved.body.adaptiveStudy).toEqual(completed.body.study)
  const fork = await request(`${route}/fork`, {})
  const variant = `/runs/${fork.body.runId}/study`
  const plan = askJojoStudyPlan({ target: run.brief.targetUsers, region: run.brief.region, days: run.settings.days, profiles: run.settings.profiles }); plan.nodes[0].edges[0].weight *= 2
  expect((await request(variant, { plan, seed: 20261218 })).status).toBe(200)
  const compared = await request(`${variant}/approve-run`, {})
  expect(compared.body.comparison.parentId).toBe(run.id)
  expect(compared.body.comparison.metrics[0].sameDefinition).toBe(true)
  expect((await request(route, { plan, seed: 1 })).status).toBe(400)
}, 60000)
