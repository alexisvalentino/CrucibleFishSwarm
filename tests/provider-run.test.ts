import '../scripts/isolatedRuns.js'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'
import { after, before, it } from 'node:test'
import { app } from '../server/index.js'
import { fixtureBrief, fixtureFastModel, fixtureKey, fixtureModel, makeCompatibleRunProvider } from './fixtures/compatibleRunProvider.js'

const studio = app.listen(0, '127.0.0.1')
const { server: upstream, requests } = makeCompatibleRunProvider()
let studioUrl: string
let baseUrl: string
const loopbackFetch = globalThis.fetch
const searchKey = 'fixture-search-credential'
let searchRequests = 0
let searchOutage = false

before(async () => {
  upstream.listen(0, '127.0.0.1')
  if (!studio.listening) await once(studio, 'listening')
  if (!upstream.listening) await once(upstream, 'listening')
  const address = studio.address(), mock = upstream.address()
  assert.ok(address && typeof address !== 'string' && mock && typeof mock !== 'string')
  studioUrl = `http://127.0.0.1:${address.port}`
  baseUrl = `http://127.0.0.1:${mock.port}/v1`
  globalThis.fetch = (input, init) => {
    const target = new URL(input instanceof Request ? input.url : String(input))
    if (target.href === 'https://api.search.brave.com/res/v1/web/search') {
      searchRequests++
      assert.equal(new Headers(init?.headers).get('x-subscription-token'), searchKey)
      assert.equal(new Headers(init?.headers).get('authorization'), null)
      const body = JSON.parse(String(init?.body))
      assert.match(body.q, /laundry|pickup|public market research/i)
      assert.ok(!body.q.includes(fixtureKey) && !body.q.includes(searchKey))
      if (searchOutage) return Promise.resolve(new Response(null, { status: 503 }))
      return Promise.resolve(Response.json({ web: { results: [
        { title: 'Laundry market brief', url: 'https://evidence.example/market', description: 'Local laundries already offer scheduled pickup in London.' },
        { title: 'Example Laundry closing notice', url: 'https://evidence.example/closure', description: 'Example Laundry ceased operations after it could not sustain its pickup routes.' },
      ] } }))
    }
    assert.ok(target.origin === studioUrl || `${target.origin}/v1` === baseUrl, 'Unexpected non-fixture request')
    return loopbackFetch(input, init)
  }
})
after(() => {
  globalThis.fetch = loopbackFetch
  studio.close()
  upstream.close()
})

async function json(route: string, body?: object, expected = 200) {
  const res = await fetch(`${studioUrl}/api${route}`, body ? {
    method: 'POST', headers: { Origin: 'http://127.0.0.1:5173', 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  } : undefined)
  const text = await res.text()
  assert.equal(res.status, expected, `${route}: ${text.slice(0, 250)}`)
  assert.ok(!text.includes(fixtureKey), `${route} exposed the provider key`)
  assert.ok(!text.includes(searchKey), `${route} exposed the search key`)
  return JSON.parse(text)
}

for (const [protocol, outage, nativeSearch] of [
  ['openai', false, undefined], ['anthropic', false, undefined], ['openai', true, undefined],
  ['openai', false, 'openai-responses'], ['anthropic', false, 'anthropic-server-tool'], ['openai', false, 'openrouter-plugin'],
] as const) {
  it(`uses ${protocol} with ${nativeSearch ?? (outage ? 'unavailable search' : 'Brave Search')} from intake through both PDFs without Gemini`, { timeout: 180_000 }, async () => {
    searchOutage = outage
    const searchesBefore = searchRequests
    assert.equal((await json('/health')).geminiConfigured, false)
    const settings = { mode: `${protocol}-compatible`, baseUrl, model: fixtureModel, fastModel: fixtureFastModel, apiKey: fixtureKey, searchEnabled: true, searchApiKey: nativeSearch ? '' : searchKey, nativeSearch }
    if (nativeSearch) await json('/provider', { mode: 'offline', forgetProvider: settings.mode })
    assert.equal((await json('/provider/test', settings)).ok, true)
    const saved = await json('/provider', settings)
    assert.equal(saved.providerMode, settings.mode)
    assert.equal(saved.savedProviders.find((p: { mode: string }) => p.mode === settings.mode).searchConfigured, true)
    assert.equal(searchRequests, searchesBefore, 'Saving or testing model settings must not launch search')
    if (nativeSearch) {
      const before = requests.filter(item => item.stage === nativeSearch).length
      assert.equal((await json('/provider/search-test', { ...settings, apiKey: '' })).count, 2)
      assert.equal(requests.filter(item => item.stage === nativeSearch).length, before + 1)
    } else {
      assert.equal((await json('/provider/search-test', { mode: settings.mode, searchApiKey: '' }, outage ? 400 : 200)).ok, outage ? undefined : true)
      assert.equal((await json('/provider/search-test', { mode: settings.mode, searchApiKey: fixtureKey }, 400)).ok, undefined)
    }
    const nativeBeforeRun = requests.filter(item => item.stage === nativeSearch).length
    const requestsBefore = requests.length
    const { sessionId } = await json('/sessions', { forceNew: true })
    await json('/chat/settings', { sessionId, includeMaya: true })
    const send = (message: string, confirmationId?: string) => json('/chat/tin/message', { sessionId, message, confirmationId })
    const intake = await send(`${fixtureBrief} @Quinn check local context.`)
    assert.match(intake.assistantMessage.content, /Fixture Tin/)
    assert.match(intake.assistantMessage.delegations[0].reply, /Fixture specialist/)
    const review = await send('/defaults')
    assert.equal(review.assistantMessage.confirmationGateReady, true, review.assistantMessage.content)
    const { launchedRunId } = await send('approve', review.assistantMessage.id)
    assert.ok(launchedRunId, 'The reviewed brief did not launch')

    const route = `/runs/${encodeURIComponent(launchedRunId)}`
    let run = await json(route)
    const deadline = Date.now() + 145_000
    while (run.status === 'running' && Date.now() < deadline) {
      await delay(250)
      run = await json(route)
    }
    assert.equal(run.status, 'completed', JSON.stringify({ logs: run.logs.slice(-8), recoveries: run.recoveryNotes }))
    assert.equal(run.mode, 'byok')
    assert.ok(run.milestones.some((e: { kind: string }) => e.kind === (outage ? 'local' : 'web')))
    assert.ok(run.milestones.some((e: { kind: string; agentId: string }) => e.kind === 'batch' && e.agentId === 'maya'))
    assert.doesNotMatch(JSON.stringify(run.milestones), /Fixture Tin|Fixture research|laundry|fixture-key|https?:/i)
    assert.ok(run.qaVerdict === 'PASS WITH CAVEATS' || run.qaVerdict === 'PASS (SHIP)', JSON.stringify(run.logs.slice(-8)))
    assert.deepEqual(run.recoveryNotes ?? [], [], 'Provider work must not silently pass via deterministic recovery')
    for (const id of ['w1-research', 'w1-surface', 'w2-blueprint', 'w3-personas', 'w5-critique', 'w5-pilot', 'w5-copy', 'w5-gtm']) {
      const task = run.tasks.find((item: { id: string }) => item.id === id)
      assert.ok(task?.tokensUsed > 0, `${id} did not use the selected model`)
    }

    const workbench = await json(`${route}/workspace`)
    assert.equal(workbench.mode, 'byok')
    assert.equal(workbench.title, 'WashLoop')
    assert.equal(workbench.brief.ideaName, 'WashLoop')
    const blueprint = await fetch(`${studioUrl}/api${route}/artifacts/blueprint.json`)
    assert.equal(blueprint.status, 200)
    assert.equal((await blueprint.json()).ideaName, 'WashLoop')
    assert.equal(workbench.qaReport.runCompletion.ready, true)
    assert.ok(workbench.qaReport.checks.every((check: { passed: boolean }) => check.passed))
    assert.match(workbench.research.takeaway, /Fixture research/)
    if (nativeSearch) {
      assert.equal(searchRequests, searchesBefore, 'Native search must not use Brave without a key')
      assert.ok(requests.filter(item => item.stage === nativeSearch).length > nativeBeforeRun,
        `The approved run must use native search; seen=${JSON.stringify(requests.filter(item => item.protocol === protocol).map(item => item.stage))}`)
    } else {
      assert.ok(searchRequests > searchesBefore, 'The approved run must call the configured search provider')
    }
    assert.equal(workbench.research.provenance, outage ? 'LOCAL_RESEARCH' : 'APP_WEB_SEARCH')
    assert.equal(workbench.research.supportingEvidence[0].confidence, outage ? 'unverified_assumption' : 'estimated')
    assert.equal(workbench.research.supportingEvidence[0].url, outage ? 'unverified' : 'https://evidence.example/market')
    assert.equal(workbench.research.contraryEvidence[0].url, 'unverified', 'An invented quotation must not inherit a real citation')
    if (outage) {
      assert.equal(workbench.liveAnalogs, null)
      assert.ok(workbench.qaReport.caveats.some((note: string) => note.includes('Search did not return usable evidence')))
    } else {
      assert.equal(workbench.liveAnalogs.status, 'partial')
      assert.deepEqual(workbench.liveAnalogs.analogs.map((a: { sourceUrl: string }) => a.sourceUrl), ['https://evidence.example/closure'])
    }
    assert.equal(workbench.personas.length, 20)
    assert.ok(workbench.personas.every((p: { round3Day30ReactionNote: string }) => p.round3Day30ReactionNote.startsWith('Fixture customer')))
    assert.match(workbench.reportCopy.executiveHeadline, /WashLoop.*Fixture report/)
    assert.match(workbench.redTeamAudit.coreBet, /WashLoop/)
    assert.match(workbench.gtmPlayMd, /Fixture messaging test/)
    assert.ok(workbench.charts.length > 10)
    for (const artifact of [workbench.pdfUrl, workbench.briefPdfUrl, workbench.charts[0].url]) {
      const response = await fetch(`${studioUrl}${artifact}`)
      assert.equal(response.status, 200)
      const bytes = Buffer.from(await response.arrayBuffer())
      if (artifact.endsWith('.pdf')) {
        assert.ok(bytes.length > 5_000)
        assert.equal(bytes.subarray(0, 5).toString(), '%PDF-')
        assert.ok(bytes.subarray(-128).includes('%%EOF'))
      } else {
        assert.deepEqual(bytes.subarray(0, 8), Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
      }
    }
    const chatState = await json(`/chat/state?sessionId=${encodeURIComponent(sessionId)}`)
    assert.ok(chatState.threads.tin.some((message: { pdfUrl?: string; briefPdfUrl?: string }) => message.pdfUrl === workbench.pdfUrl && message.briefPdfUrl === workbench.briefPdfUrl), 'The chat handoff did not include both reports')
    assert.match((await send('/interview #1 What would make you book again?')).assistantMessage.content, /Fixture interview/)
    assert.match((await send('What should I prioritize based on these results?')).assistantMessage.content, /Fixture Tin/)
    const seen = requests.filter(item => item.protocol === protocol)
    const thisRun = requests.slice(requestsBefore).filter(item => item.protocol === protocol)
    for (const stage of ['research', 'surface', 'blueprint', 'threads', 'personas', 'critique', 'pilot', 'copy', 'gtm']) {
      const calls = thisRun.filter(item => item.stage === stage)
      assert.ok(calls.length > 0 && calls.every(item => item.subject === 'WashLoop'), `${stage} did not receive the approved subject`)
    }
    for (const stage of ['probe', 'chat', 'delegation', 'research', 'surface', 'blueprint', 'threads', 'personas', 'critique', 'pilot', 'copy', 'gtm', 'interview']) {
      assert.ok(seen.some(item => item.stage === stage), `Missing ${protocol} request for ${stage}`)
    }
    assert.ok(seen.some(item => item.stage === 'gtm' && item.stream), 'Optional Maya output should stream')
    assert.ok(seen.some(item => item.stage === 'chat' && item.model === fixtureModel), 'Main chat should use the primary model')
    assert.ok(seen.some(item => item.stage === 'interview' && item.model === fixtureFastModel), 'Synthetic interviews should use the fast model')
  })
}