import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { startAppServer, type AppServer } from './app-server'

const REF = path.resolve(import.meta.dirname, '../../data/reference/cases.json')
let app: AppServer
let client: Client

const call = async (name: string, args: Record<string, unknown> = {}) => {
  const r = (await client.callTool({ name, arguments: args })) as { content: Array<{ type: string; text: string }>; isError?: boolean }
  const t = r.content[0].text
  let data: any = t
  try { data = JSON.parse(t) } catch { /* plain text */ }
  return { data, isError: !!r.isError, text: t }
}

const persona = (id: number, over: Record<string, unknown> = {}) => {
  const arch = id <= 15 ? 'HAIR_ON_FIRE_POWER_USER' : id <= 50 ? 'PRAGMATIC_URBAN_MAINSTREAM' : id <= 70 ? 'SKEPTICAL_INCUMBENT_LOYALIST' : id <= 90 ? 'PRICE_SENSITIVE_FREE_RIDER' : 'B2B_SUPPLY_SIDE_PARTNER'
  return {
    id, name: `Person ${id}`, age: 25 + (id % 30), locationCity: 'Cebu City', occupation: 'Nurse', monthlyDisposableBudgetLocal: 'PHP 9,000', archetype: arch, socialInfluenceRole: 'SILENT_LURKER',
    specificIdentityContext: 'Owns an aircon.', incumbentToolsUsed: ['Hotline'], round1Day1Action: 'ADOPT_PASSIVELY', round1ReactionNote: 'Tried it.', round2Day14Action: id % 2 ? 'ADOPT_PASSIVELY' : 'BOUNCE_IMMEDIATELY',
    round2SocialContagionNote: 'None.', round3Day30Action: id % 2 ? 'ADOPT_PASSIVELY' : 'INFLUENCED_TO_CHURN', round3Day30ReactionNote: 'ok', episodicMemoryLog: ['a', 'b', 'c'], favoriteFeature: 'Booking',
    mostHatedFeature: 'Serial number up front', willingnessToPayMonthlyUsdDay14: 0, willingnessToPayMonthlyUsdDay30: 0, finalLifecycleStatus: id % 2 ? 'FREE_ACTIVE_DATA_CONTRIBUTOR' : 'CHURNED_PERMANENTLY', ...over,
  }
}

const RUN = {
  title: 'MCP test', mode: 'existing_initiative',
  brief: { ideaName: 'Bot', targetUsers: 'Appliance owners', coreOffer: 'A support bot that books visits and tracks tickets.', currentWorkaround: 'Hotline', region: 'Philippines' },
  answers: { buyer: 'consumer', frequency: 'rarely', trustKinds: ['data'], free: true },
  because: { frequency: 'A few times a year' },
  settings: { seeds: 3, profiles: 100, days: 30 },
}

beforeAll(async () => {
  app = await startAppServer({ dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'sc-mcp-')), referenceFile: REF, token: 'test-token-123' })
  client = new Client({ name: 'test', version: '0' })
  await client.connect(new StreamableHTTPClientTransport(new URL(`${app.url}/mcp`), { requestInit: { headers: { Authorization: 'Bearer test-token-123' } } }))
}, 60000)
afterAll(async () => { await client.close(); await app.close() })

describe('security', () => {
  it('rejects a missing or wrong token on /mcp and /api', async () => {
    expect((await fetch(`${app.url}/api/runs`)).status).toBe(401)
    expect((await fetch(`${app.url}/api/runs`, { headers: { Authorization: 'Bearer nope' } })).status).toBe(401)
    expect((await fetch(`${app.url}/mcp`, { method: 'POST' })).status).toBe(401)
  })
  it('rejects a foreign browser origin even with the token', async () => {
    const r = await fetch(`${app.url}/api/runs`, { headers: { Authorization: 'Bearer test-token-123', Origin: 'https://evil.example' } })
    expect(r.status).toBe(403)
  })
  it('does not serve a path traversal run id', async () => {
    const r = await fetch(`${app.url}/api/runs/..%2F..%2Fsecrets%2Ftoken`, { headers: { Authorization: 'Bearer test-token-123' } })
    expect(r.status).toBe(404)
  })
})

describe('tools over MCP', () => {
  let runId = ''
  it('lists the tools', async () => {
    const t = (await client.listTools()).tools.map((x) => x.name)
    for (const n of ['how_to_use', 'create_run', 'add_personas', 'show_chart', 'ask_run', 'answer_run', 'rerun_with', 'set_audit', 'validation_summary']) expect(t).toContain(n)
    for (const n of ['market_prepare', 'market_confirm', 'market_summary', 'market_rerun', 'replay_freeze', 'replay_reveal', 'replay_report']) expect(t).toContain(n)
    for (const n of ['experiment_plan', 'experiment_observe', 'experiment_summary']) expect(t).toContain(n)
  })
  it('creates a run and puts it on screen', async () => {
    const r = await call('create_run', RUN)
    expect(r.isError).toBe(false)
    runId = r.data.runId
    expect(r.data.nearestLaunches).toHaveLength(0)
    const ui = await (await fetch(`${app.url}/api/ui`, { headers: { Authorization: 'Bearer test-token-123' } })).json()
    expect(ui.runId).toBe(runId)
  }, 60000)
  it('rejects a bad run input with a readable error', async () => {
    const r = await call('create_run', { ...RUN, answers: { ...RUN.answers, buyer: 'aliens' } })
    expect(r.isError).toBe(true)
  })
  it('keeps valid personas and reports the invalid one', async () => {
    const batch = Array.from({ length: 20 }, (_, i) => persona(i + 1))
    batch[3] = persona(4, { round3Day30Action: 'CONVERT_TO_PAID' })
    const r = await call('add_personas', { runId, personas: batch })
    expect(r.data.added).toBe(19)
    expect(r.data.errors.join(' ')).toMatch(/free/)
    const rest = await call('add_personas', { runId, personas: [persona(4), ...Array.from({ length: 39 }, (_, i) => persona(i + 21))] })
    expect(rest.data.totalSoFar).toBe(59)
    await call('add_personas', { runId, personas: Array.from({ length: 40 }, (_, i) => persona(i + 60)) })
    const last = await call('add_personas', { runId, personas: [persona(100)] })
    expect(last.data.totalSoFar).toBe(100)
  }, 60000)
  it('shows a chart built only from run data, and refuses a bad spec', async () => {
    const ok = await call('show_chart', { runId, type: 'archetype_retention' })
    expect(ok.isError).toBe(false)
    expect(ok.data.rows.length).toBeGreaterThan(0)
    const bad = await call('show_chart', { runId, type: 'fan', options: { data: [1, 2] } })
    expect(bad.isError).toBe(true)
    const ui = await (await fetch(`${app.url}/api/ui`, { headers: { Authorization: 'Bearer test-token-123' } })).json()
    expect(ui.chart.type).toBe('archetype_retention') // the failed call must not change the screen
  }, 60000)
  it('answers a run question, rejects an invented number, and logs the accepted answer', async () => {
    const a = await call('ask_run', { runId, question: 'what is the day 30 active share in the simulation?' })
    expect(a.data.intent).toBe('answer')
    const sim = a.data.facts.find((f: { id: string }) => f.id === 'sim.p50')
    expect(sim).toBeTruthy()
    const real = sim.text.match(/(\d+(?:\.\d+)?)%/)[0]
    const bad = await call('answer_run', { runId, question: 'q', kind: 'answer', answer: 'It is 88.8% active.', citations: ['sim.p50'] })
    expect(bad.isError).toBe(true)
    const good = await call('answer_run', { runId, question: 'q', kind: 'answer', answer: `The simulation puts day-30 activity at ${real}.`, citations: ['sim.p50'] })
    expect(good.data.accepted).toBe(true)
    const run = await (await fetch(`${app.url}/api/runs/${runId}`, { headers: { Authorization: 'Bearer test-token-123' } })).json()
    expect(run.chat).toHaveLength(1)
  })
  it('refuses to answer a world question as if it came from the run', async () => {
    const a = await call('ask_run', { runId, question: 'who won the 2022 world cup?' })
    expect(a.data.intent).toBe('outside')
    expect(a.data.facts).toEqual([])
  })
  it('gives advice facts and requires the answer to say it is advice', async () => {
    const a = await call('ask_run', { runId, question: 'what should I do next?' })
    expect(a.data.intent).toBe('advice')
    expect(a.data.facts.length).toBeGreaterThan(3)
    const ids = a.data.facts.slice(0, 2).map((f: { id: string }) => f.id)
    const bad = await call('answer_run', { runId, question: 'next?', kind: 'advice', answer: 'Cut the serial number prompt.', citations: ids })
    expect(bad.isError).toBe(true)
  })
  it('drops audit items whose basis is not a real fact', async () => {
    const r = await call('set_audit', { runId, headline: 'h', findings: [{ text: 'a', basis: 'sim.p50', severity: 'info' }, { text: 'b', basis: 'made.up', severity: 'risk' }], risks: [], nextSteps: [{ action: 'x', why: 'y', basis: 'quant.idea' }] })
    expect(r.data.droppedFindings).toBe(1)
    expect(r.data.droppedNextSteps).toBe(0)
  })
  it('runs a what-if from an existing run', async () => {
    const r = await call('rerun_with', { runId, title: 'Paid at $5', answers: { free: false, pricePerMonthUsd: 5 }, because: 'test a paid tier' })
    expect(r.isError).toBe(false)
    expect(r.data.runId).not.toBe(runId)
  }, 60000)

  it('keeps the intake chat on its own page, then moves it into the run that create_run makes', async () => {
    const H = { headers: { Authorization: 'Bearer test-token-123' } }
    const get = async (u: string) => (await fetch(`${app.url}${u}`, H)).json() as Promise<{ messages: Array<{ text: string; runId?: string }> }>
    expect((await call('say', { messages: [{ role: 'user', text: '/runcrucible start' }, { role: 'agent', text: 'What is the idea?' }], startNew: true })).data).toMatchObject({ posted: 2 })
    await call('say', { messages: [{ role: 'user', text: 'A support bot' }] })
    expect((await get('/api/conversation')).messages.map((m) => m.text)).toEqual(['/runcrucible start', 'What is the idea?', 'A support bot'])
    expect((await get('/api/conversation?after=2')).messages).toHaveLength(1)
    expect(((await (await fetch(`${app.url}/api/ui`, H)).json()) as { view: string }).view).toBe('chat')

    const made = await call('create_run', RUN)
    const runId = made.data.runId as string
    expect((await get('/api/conversation')).messages).toHaveLength(0)
    expect((await get(`/api/runs/${runId}/conversation`)).messages.map((m) => m.text)).toEqual(['/runcrucible start', 'What is the idea?', 'A support bot'])

    await call('say', { runId, messages: [{ role: 'agent', text: 'Run created.' }] })
    const after = await get(`/api/runs/${runId}/conversation`)
    expect(after.messages.at(-1)).toMatchObject({ text: 'Run created.', runId })
    expect(((await (await fetch(`${app.url}/api/ui`, H)).json()) as { view: string }).view).toBe('run')
    expect((await call('say', { messages: [{ role: 'agent', text: '' }] })).isError).toBe(true)
    expect((await call('say', { runId: 'nope-nope-1', messages: [{ role: 'agent', text: 'x' }] })).isError).toBe(true)
  })
})
