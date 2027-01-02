import '../scripts/isolatedRuns.js'
import assert from 'node:assert/strict'
import dns from 'node:dns/promises'
import fs from 'node:fs'
import path from 'node:path'
import { it, after, before } from 'node:test'
import { once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'
import { app } from '../server/index.js'
import { config } from '../server/config.js'
import { createNewSession, deleteSession, getChatBootstrap, renameSession, setActiveRun } from '../server/chat.js'
import { createInitialIntakeState, applyIntakeExtraction, heuristicExtractIntake, formatPreRunSummaryFallback } from '../server/intake.js'
import { orchestrator, buildWave5PhysicsContext, adaptivePdfFilename, normalizeJourneyPlan } from '../server/orchestrator.js'
import { selectProvider } from '../server/providers.js'

const server = app.listen(0, '127.0.0.1')
let url: string
before(async () => {
  if (!server.listening) await once(server, 'listening')
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  url = `http://127.0.0.1:${address.port}/api`
})
after(() => { server.close() })
const post = (route: string, body: object = {}) => fetch(url + route, {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
})
const session = () => createNewSession(undefined, { forceNew: true }).sessionId
const extract = (message: string, state = createInitialIntakeState()) =>
  applyIntakeExtraction(state, heuristicExtractIntake(message, state))

it('shows the pricing calculation and distinguishes answered and assumed inputs at approval', () => {
  const state = extract('Scheduling software for SMBs called DeskSlot in London. We charge USD 25 per seat per month for 10 seats with a 14-day free trial. Use defaults.')
  const review = formatPreRunSummaryFallback(state)
  assert.match(review, /USD 25 × 10 seats = USD 250\/month/)
  assert.match(review, /\*\*Answered:\*\*.*seat count/)
  assert.match(review, /\*\*Assumed:\*\*.*usage frequency/)
  assert.match(review, /\*\*Still unknown:\*\*.*current workaround/)
  assert.match(review, /\*\*Not applicable:\*\*.*commission rate/)
})

it('does not treat existing traction as scale or acquisition as an adaptive answer', () => {
  const start = extract('Existing business: our scheduling app for teams in London has 12,000 customers.')
  assert.equal(start.draft.profileSize, 400)
  assert.equal(extract('We have 12k customers, simulate 2,000 users.', start).draft.profileSize, 2000)
  const next = extract('Community, easy switching, home.', { ...start, turnsCompleted: 3 })
  assert.equal(next.sections.followups, 'missing')
  assert.match(formatPreRunSummaryFallback(extract('A subscription tool for shops. Launch nationwide in France. Use defaults.')), /France \(country\)/)
})

it('accepts the offered context code and none at the final question', () => {
  const start = extract('A bookkeeping app for freelancers.')
  assert.equal(extract('new_startup', start).sections.context, 'captured')
  const finalQuestion = { ...start, sections: { ...start.sections } }
  for (const key of Object.keys(finalQuestion.sections) as Array<keyof typeof start.sections>) {
    if (key !== 'scaleCustomization') finalQuestion.sections[key] = 'captured'
  }
  assert.equal(extract('none', finalQuestion).readyForConfirmation, true)
})

it('adapts the follow-up to a B2B provider customer without treating it as marketplace supply', async () => {
  const sid = session()
  const start = extract('An enterprise scheduling app for healthcare providers in London. GBP 500 monthly.')
  assert.equal(start.draft.kind, 'business')
  const state = getChatBootstrap(sid).intake
  Object.assign(state, start)
  for (const key of ['context', 'brief', 'geography', 'marketPricing', 'gtmFriction', 'viability'] as const) state.sections[key] = 'captured'
  const ask = await (await post('/chat/tin/message', { sessionId: sid, message: 'What else?' })).json()
  assert.match(ask.assistantMessage.content, /who signs.*how long/i)
  const answered = await (await post('/chat/tin/message', { sessionId: sid, message: 'Nurses use it; the clinic owner approves in 90 days.' })).json()
  assert.equal(answered.intake.sections.followups, 'captured')
  assert.equal(answered.intake.draft.days, 30)
  assert.match(answered.assistantMessage.content, /8\. Scale/)
})

it('requires a deliberate choice of revenue stream before approving mixed economics', async (t) => {
  const sid = session()
  const send = async (message: string, confirmationId?: string) =>
    (await post('/chat/tin/message', { sessionId: sid, message, confirmationId })).json()
  t.mock.method(orchestrator, 'executeRun', async (id: string) => orchestrator.getRun(id))
  const mixed = await send('A booking marketplace in London charges a USD 49 monthly subscription plus 15% commission paid by providers on USD 100 order value. Use defaults.')
  assert.match(mixed.assistantMessage.content, /which revenue stream/i)
  assert.ok(!mixed.assistantMessage.confirmationGateReady)
  assert.ok(!(await send('/defaults')).assistantMessage.confirmationGateReady)
  const review = await send('Model commission only')
  assert.ok(review.assistantMessage.confirmationGateReady)
  assert.match(review.assistantMessage.content, /USD 100 per order/)
  const approved = await send('/approve', review.assistantMessage.id)
  assert.equal(orchestrator.getRun(approved.launchedRunId)?.brief.coding.pricing.orderValue, 100)
})

it('discloses unsupported funding separately from adoption modeling', () => {
  const review = formatPreRunSummaryFallback(extract('A nonprofit volunteer app for schools in London, free to users and funded by municipal grants. Use defaults.'))
  assert.match(review, /adoption.*grant funding.*not modeled/i)
  const unsupported = extract('A nonprofit volunteer app in London funded by a USD 5000 grant. Use defaults.')
  assert.doesNotMatch(formatPreRunSummaryFallback(unsupported), /Pricing calculation/)
})

it('uses the proposed price instead of the baseline in a clearly labeled price change', () => {
  const state = extract('Existing business: scheduling software for teams in London. Our current price is GBP 30/month. Test a change to GBP 45/month. Use defaults.')
  assert.equal(state.draft.coding.pricing.amount, 45)
  assert.equal(state.draft.coding.currentSpend, null)
})

it('keeps the shared review authoritative over mocked Gemini intake patches', async (t) => {
  const original = { hasGeminiKey: config.hasGeminiKey, geminiApiKey: config.geminiApiKey }
  Object.assign(config, { hasGeminiKey: true, geminiApiKey: 'test-only-key' })
  t.after(() => { Object.assign(config, original) })
  const sid = session()
  const realFetch = globalThis.fetch
  let calls = 0
  t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input).startsWith(url)) return realFetch(input, init)
    assert.match(String(input), /googleapis\.com/)
    calls++
    const text = 'Here are the details.\n```intake_state\n' + JSON.stringify({
      capturedSections: ['followups', 'viability'], defaultedNaSections: ['context', 'geography'], userConfirmedLaunch: true,
      updates: { profileSize: 12000, geographyScope: 'city', priceAmount: 999, adaptiveNotes: 'Unasked', switching: 'hard' },
    }) + '\n```'
    return Response.json({ candidates: [{ content: { role: 'model', parts: [{ text }] } }] })
  })
  const send = async (message: string) => (await post('/chat/tin/message', { sessionId: sid, message })).json()
  const first = await send('An enterprise scheduling app for teams. Launch nationwide in France. We have 12,000 customers. GBP 25 per seat per month for 10 seats.')
  assert.equal(first.intake.draft.profileSize, 400)
  assert.equal(first.intake.draft.geographyScope, 'country')
  assert.equal(first.intake.sections.followups, 'missing')
  assert.equal(first.intake.sections.viability, 'missing')
  assert.equal(first.intake.sections.context, 'missing')
  assert.ok(!first.intake.readyForConfirmation)
  const review = await send('/defaults')
  assert.match(review.assistantMessage.content, /GBP 25 × 10 seats = GBP 250\/month/)
  assert.match(review.assistantMessage.content, /\*\*Check extracted values:\*\*.*switching: hard/)
  assert.equal(review.launchedRunId, undefined)
  const mixed = await send('We charge GBP 30 monthly subscription plus 15% commission on GBP 100 orders.')
  assert.match(mixed.assistantMessage.content, /which revenue stream/i)
  assert.ok(!mixed.assistantMessage.confirmationGateReady)
  assert.equal(calls, 2, 'A local financial ambiguity does not require another provider call')
})

it('guides offline intake, approval and saved results without simulating a chat answer', async () => {
  const sessionId = session()
  const send = async (message: string, agent = 'tin') => {
    const response = await post(`/chat/${agent}/message`, { sessionId, message })
    assert.equal(response.status, 200)
    return (await response.json()).assistantMessage
  }
  assert.match((await send('/offline')).content, /Offline Simulation/)
  const blank = await send('/defaults')
  assert.notEqual(blank.confirmationGateReady, true)
  assert.match(blank.content, /describe.*(?:idea|offer)/i)
  assert.equal(getChatBootstrap(sessionId).intake.draft.ideaName, '')
  assert.match((await send('/workbench')).content, /no completed/i)
  const intake = await send('A laundry pickup service for families.')
  assert.match(intake.content, /Next input/)
  assert.match(intake.content, /\/defaults/)
  const gate = await send('Launch in London. Use defaults.')
  assert.equal(gate.confirmationGateReady, true)
  assert.match(gate.content, /London/)
  assert.doesNotMatch(gate.content, /Wave 3/)
  const run = orchestrator.createRun(getChatBootstrap(sessionId).intake.draft, true)
  setActiveRun(run.runId, sessionId)
  run.status = 'running'
  const running = await send('How are the results looking?')
  assert.match(running.content, /\/status/)
  assert.doesNotMatch(running.content, /\/workbench/)
  const rerunWhileBusy = await send('Change the price to GBP 30 and re-run')
  assert.notEqual(rerunWhileBusy.confirmationGateReady, true)
  assert.match(rerunWhileBusy.content, /in progress/i)
  run.status = 'completed'
  run.finalSummary = 'A saved summary that should not be repeated as an answer.'
  const results = await send('Why did buyers drop off?')
  assert.match(results.content, /\/workbench/)
  assert.match(results.content, /can.t answer.*offline/i)
  assert.doesNotMatch(results.content, /A saved summary/)
  assert.match((await send('Why did buyers drop off?', 'vera')).content, /reference excerpts, not an analysis/i)
})

it('does not turn a standalone defaults instruction into a product brief', () => {
  const draft = extract('use defaults for the rest')
  assert.equal(draft.draft.ideaName, '')
  assert.equal(draft.draft.coreOffer, '')
  assert.equal(draft.sections.brief, 'missing')
  assert.equal(draft.readyForConfirmation, false)
  const completed = extract('A laundry pickup service for families in London. Use defaults.', draft)
  assert.match(completed.draft.ideaName, /laundry/i)
  assert.equal(completed.readyForConfirmation, true)
})

it('uses the product name in draft history and in the approved run, not the chat wording', async (t) => {
  const sid = session()
  const send = async (message: string, confirmationId?: string) => {
    const response = await post('/chat/tin/message', { sessionId: sid, message, confirmationId })
    assert.equal(response.status, 200)
    return response.json()
  }
  t.mock.method(orchestrator, 'executeRun', async (id: string) => orchestrator.getRun(id))
  await send('/offline')
  await send('Could you help me evaluate an idea?')
  assert.equal(getChatBootstrap(sid).sessionTitle, 'New simulation')
  await send('Launch in London')
  await send('Monthly subscription GBP 19.99')
  assert.equal(getChatBootstrap(sid).sessionTitle, 'New simulation')
  const gate = await send('A laundry pickup service called WashLoop for busy families in London. GBP 19.99 per month. Use defaults.')
  assert.equal(gate.intake.draft.ideaName, 'WashLoop')
  assert.equal(getChatBootstrap(sid).sessionTitle, 'WashLoop')
  const launched = await send('yes', gate.assistantMessage.id)
  const run = orchestrator.getRun(launched.launchedRunId)
  assert.equal(run?.title, 'WashLoop')
  assert.equal(getChatBootstrap(sid).sessions.find(s => s.id === sid)?.title, 'WashLoop')
  assert.equal(run?.brief.coding.pricing.amount, 19.99)
  renameSession(sid, 'London pilot notes', sid)
  assert.equal(getChatBootstrap(sid).sessionTitle, 'London pilot notes')
  assert.equal(run?.title, 'London pilot notes')
  assert.equal(run?.brief.ideaName, 'WashLoop')
})

it('titles unnamed products without pricing or parenthetical market notes', () => {
  const state = extract('A laundry pickup service (London) at GBP 19.99 per month. Use defaults.')
  assert.equal(state.draft.ideaName, 'laundry pickup service')
  assert.equal(state.draft.coding.pricing.amount, 19.99)
  const named = extract('My product is called "Nube & Co." for independent retailers. Use defaults.')
  assert.equal(named.draft.ideaName, 'Nube & Co.')
  assert.equal(extract('A tutoring app with a $25/month subscription. Use defaults.').draft.ideaName, 'tutoring app')
  assert.equal(extract('A tutoring app. I called parents yesterday. Use defaults.').draft.ideaName, 'tutoring app')
})

it('carries the inspected brand from a bare-domain chat through the finished run and both reports', async (t) => {
  const sid = session()
  const host = 'marahuyostudios.com'
  const fetchLocal = globalThis.fetch
  t.mock.method(dns, 'lookup', async () => [{ address: '93.184.216.34', family: 4 }])
  t.mock.method(globalThis, 'fetch', async (input: string | URL | Request, init?: RequestInit) => {
    const target = new URL(input instanceof Request ? input.url : input)
    if (target.hostname === host) return new Response(
      '<title>Marahuyo Studios | AI-First Software &amp; Automation</title><h1>Marahuyo Studios</h1><p>We build custom AI systems and automate workflows for businesses.</p>',
      { headers: { 'content-type': 'text/html' } },
    )
    assert.equal(target.hostname, '127.0.0.1')
    return fetchLocal(input, init)
  })
  const send = async (message: string, confirmationId?: string) => {
    const response = await post('/chat/tin/message', { sessionId: sid, message, confirmationId })
    assert.equal(response.status, 200)
    return response.json()
  }
  await send('/offline')
  await send(`I want to simulate an idea and analyze customer behaviors, analyze ${host} and what it does for agencies in the UK.`)
  const gate = await send('Use defaults. Simulate 100 profiles with 20 written profiles for 7 days.')
  assert.equal(gate.intake.draft.ideaName, 'Marahuyo Studios')
  assert.equal(getChatBootstrap(sid).sessionTitle, 'Marahuyo Studios')
  assert.match(gate.assistantMessage.content, /Marahuyo Studios/)
  const { launchedRunId } = await send('/approve', gate.assistantMessage.id)
  const run = orchestrator.getRun(launchedRunId)!
  assert.equal(run.title, 'Marahuyo Studios')
  for (let i = 0; i < 450 && run.status === 'running'; i++) await delay(100)
  assert.equal(run.status, 'completed', run.tasks.find(task => task.status === 'failed')?.error)
  const dir = path.join(config.runsRoot, run.runId)
  const read = (file: string) => fs.readFileSync(path.join(dir, file), 'utf8')
  assert.equal(JSON.parse(read('brief.json')).ideaName, 'Marahuyo Studios')
  assert.equal(JSON.parse(read('blueprint.json')).ideaName, 'Marahuyo Studios')
  assert.equal(JSON.parse(read('qa_report.json')).ideaName, 'Marahuyo Studios')
  const workbench = await (await fetch(`${url}/runs/${run.runId}/workspace`)).json()
  assert.equal(workbench.title, 'Marahuyo Studios')
  assert.equal(workbench.brief.ideaName, 'Marahuyo Studios')
  assert.match(read('verified_tables.md'), /^# Verified Simulation & Audit Tables — Marahuyo Studios/m)
  assert.match(JSON.parse(read('red_team_audit.json')).coreBet, /Marahuyo Studios/)
  assert.match(read('critique.md'), /Marahuyo Studios/)
  assert.match(read('pilot_plan.md'), /Marahuyo Studios/)
  assert.match(run.finalSummary!, /Marahuyo Studios/)
  assert.equal(run.pdfFilename, 'Marahuyo_Studios_Full_Simulation_Report.pdf')
  assert.equal(run.briefPdfFilename, 'Marahuyo_Studios_Brief_Report.pdf')
  for (const pdf of [run.pdfFilename, run.briefPdfFilename!]) {
    const data = fs.readFileSync(path.join(dir, pdf))
    assert.equal(data.subarray(0, 5).toString(), '%PDF-')
    assert.match(data.toString('latin1'), /\/Title \([^)]*Marahuyo Studios\)/)
  }
  const other = session()
  await post('/chat/tin/message', { sessionId: other, message: '/offline' })
  const custom = await (await post('/chat/tin/message', { sessionId: other,
    message: `Analyze ${host}. Product name: "Marahuya Automation". Use defaults.` })).json()
  assert.equal(custom.intake.draft.ideaName, 'Marahuya Automation')
  assert.equal(getChatBootstrap(other).sessionTitle, 'Marahuya Automation')
  const customRun = await (await post('/chat/tin/message', { sessionId: other, message: '/approve', confirmationId: custom.assistantMessage.id })).json()
  assert.equal(orchestrator.getRun(customRun.launchedRunId)?.brief.ideaName, 'Marahuya Automation')
  orchestrator.cancelRun(customRun.launchedRunId)
})

it('does not use chat instructions as a name when a site cannot be inspected', () => {
  const state = extract('I want to simulate an idea and analyze customer behaviors, analyze https://marahuyostudios.com and what it does.')
  assert.equal(state.draft.ideaName, 'marahuyostudios.com')
  const named = extract('Analyze https://example.com. "Ask Jojo" is a customer support bot.')
  assert.equal(named.draft.ideaName, 'Ask Jojo')
})

it('keeps a direct answer to Tin’s product-name question as user supplied', async () => {
  const sid = session()
  const send = async (message: string) => (await (await post('/chat/tin/message', { sessionId: sid, message })).json())
  await send('/offline')
  const question = await send('new_product')
  assert.match(question.assistantMessage.content, /What is the product name/)
  const answer = await send('Marahuyo Studios')
  assert.equal(answer.intake.draft.ideaName, 'Marahuyo Studios')
  assert.equal(answer.intake.inputSources.ideaName, 'answered')
  assert.equal(getChatBootstrap(sid).sessionTitle, 'Marahuyo Studios')
})

it('keeps billing errors in chat and lets a funded configuration switch one session offline', async (t) => {
  const original = { hasGeminiKey: config.hasGeminiKey, geminiApiKey: config.geminiApiKey }
  Object.assign(config, { hasGeminiKey: true, geminiApiKey: 'test-only-key' })
  t.after(() => { Object.assign(config, original) })
  const sid = session()
  const other = session()
  const realFetch = globalThis.fetch
  let providerCalls = 0
  t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input).startsWith(url)) return realFetch(input, init)
    providerCalls++
    return Response.json({ error: { code: 402, status: 'RESOURCE_EXHAUSTED', message: 'Your prepayment credits are depleted. Raw provider details.' } }, { status: 402 })
  })
  const send = (message: string, confirmationId?: string) => post('/chat/tin/message', { sessionId: sid, message, confirmationId })
  const blocked = await send('A laundry service for families in London. Use defaults.')
  assert.equal(blocked.status, 200)
  const failure = await blocked.json()
  assert.match(failure.assistantMessage.content, /credits.*\/offline/s)
  assert.doesNotMatch(failure.assistantMessage.content, /Raw provider details|RESOURCE_EXHAUSTED/)
  const stream = await post('/chat/tin/stream', { sessionId: sid, message: 'What else do you need?' })
  const events = (await stream.text()).trim().split('\n').map(line => JSON.parse(line))
  assert.equal(events.at(-1).type, 'done')
  assert.match(events.at(-1).payload.assistantMessage.content, /credits.*\/offline/s)
  assert.doesNotMatch(JSON.stringify(events), /Raw provider details|RESOURCE_EXHAUSTED/)
  const before = providerCalls
  const switched = await (await send('/offline mode')).json()
  assert.equal(getChatBootstrap(sid).offlineMode, true)
  assert.equal(getChatBootstrap(other).offlineMode, false)
  assert.equal(switched.intake.draft.region, 'London')
  t.mock.method(orchestrator, 'executeRun', async (id: string) => orchestrator.getRun(id))
  const started = await (await send('yes', switched.assistantMessage.id)).json()
  assert.equal(orchestrator.getRun(started.launchedRunId)?.mode, 'deterministic_offline')
  assert.equal(providerCalls, before)
  await send('/online')
  assert.equal(getChatBootstrap(sid).offlineMode, false)
  assert.equal(providerCalls, before)
})

it('rejects a stale clear without deleting the selected conversation', async () => {
  const stale = session()
  const keep = session()
  deleteSession(stale, keep)
  const response = await post('/chat/tin/clear', { sessionId: stale })
  assert.equal(response.status, 404)
  assert.equal(getChatBootstrap(keep).sessionId, keep)
})

it('rejects a late cancel without touching completed artifacts', async () => {
  const run = orchestrator.createRun(createInitialIntakeState().draft)
  run.status = 'completed'
  const res = await post(`/runs/${run.runId}/cancel`)
  assert.equal(res.status, 409)
  assert.ok(fs.existsSync(path.join(config.runsRoot, run.runId, 'brief.json')))
})

it('refuses to purge folders that are not registered simulation runs', async () => {
  const dir = path.join(config.runsRoot, 'not-a-run')
  fs.mkdirSync(dir)
  const response = await fetch(url + '/runs/not-a-run', { method: 'DELETE' })
  assert.equal(response.status, 404)
  assert.ok(fs.existsSync(dir))
})

it('does not allow anonymous or stale clear requests to delete a saved session', async () => {
  const sid = session()
  const response = await post('/chat/tin/clear')
  assert.equal(response.status, 400)
  assert.equal(getChatBootstrap(sid).sessionId, sid)
})

it('makes interrupted checkpoints resumable on fresh load', () => {
  const run = orchestrator.createRun(createInitialIntakeState().draft)
  const runId = 'interrupted-checkpoint'
  const dir = path.join(config.runsRoot, runId)
  fs.mkdirSync(dir)
  run.tasks[1].status = 'running'
  fs.writeFileSync(path.join(dir, '_run_state.json'), JSON.stringify({ ...run, runId, status: 'running' }))
  const restored = orchestrator.getRun(runId)!
  assert.equal(restored.status, 'failed')
  assert.equal(restored.tasks[1].status, 'failed')
  assert.equal(restored.tasks[0].status, 'done')
})

it('keeps the approved brief and PDF names stable when renaming the history item', () => {
  const sid = session()
  const run = orchestrator.createRun({ ...createInitialIntakeState().draft, ideaName: 'Original Idea' })
  setActiveRun(run.runId, sid)
  renameSession(sid, 'Another label')
  assert.equal(run.title, 'Another label')
  assert.equal(run.brief.ideaName, 'Original Idea')
  assert.equal(JSON.parse(fs.readFileSync(path.join(config.runsRoot, run.runId, 'brief.json'), 'utf8')).ideaName, 'Original Idea')
})

it('matches the Python PDF stem for a long second word and avoids dangling prepositions', () => {
  const brand = 'Quick Supercalifragilisticexpialidocious App'
  assert.equal(adaptivePdfFilename(brand), 'Quick_Supercalifragilisticexpialidocious_Full_Simulation_Report.pdf')
  const d = extract('Laundry pickup service for families in London.').draft
  assert.doesNotMatch(d.ideaName, /\s(?:in|for)$/i)
})

it('accepts zero seeds, rejects negative seeds before execution', async () => {
  assert.equal((await post('/runs', { seed: -1 })).status, 400)
  assert.equal((await (await post('/runs', { seed: 0 })).json()).seed, 0)
})

it('does not interpret a fee payer as the acquisition channel', () => {
  const state = extract('15% commission paid by provider on £120 average order value')
  assert.equal(state.draft.coding.channel, 'unsure')
  assert.equal(state.draft.coding.pricing.feePaidBy, 'provider')
  assert.equal(extract('paid advertising', state).draft.coding.channel, 'paid')
})

it('parses US$ separately from S$', () => {
  assert.equal(extract('US$49 per month').draft.coding.currency, 'USD')
  assert.equal(extract('S$49 per month').draft.coding.currency, 'SGD')
  assert.equal(extract('Launch in Nairobi. 1000 KES per month. Use defaults.').draft.coding.pricing.amount, 1000)
  assert.equal(extract('Price in USD 49', extract('London')).draft.region, 'London')
})

it('distinguishes per-buyer order frequency from full market capacity demand', () => {
  const state = extract('We need 40 providers. 500 orders per day at full adoption. 15% commission paid by provider on S$100 orders, 10 orders per month.')
  assert.equal(state.draft.coding.supply?.dailyDemandAtFullAdoption, 500)
  assert.equal(state.draft.coding.pricing.perMonth, 10)
  assert.equal(extract('Change to 600 daily bookings at full adoption', state).draft.coding.supply?.dailyDemandAtFullAdoption, 600)
  assert.equal(extract('Need 30 providers and 200 orders per day').draft.coding.supply?.dailyDemandAtFullAdoption, undefined)
})

it('keeps per-seat trial billing through review and approval without changing questionnaire defaults', async (t) => {
  const sid = session()
  const send = async (message: string, confirmationId?: string) =>
    (await post('/chat/tin/message', { sessionId: sid, message, confirmationId })).json()
  t.mock.method(orchestrator, 'executeRun', async (id: string) => orchestrator.getRun(id))
  await send('/offline')
  const idea = 'Scheduling software for SMBs called DeskSlot in London. We charge USD 25 per seat per month for 10 seats'
  const review = await send(`${idea} with a 14-day free trial. Use defaults.`)
  const control = extract(`${idea}. Use defaults.`)
  assert.deepEqual(review.intake.sections, control.sections)
  assert.deepEqual(review.intake.draft.disclosedDefaults, control.draft.disclosedDefaults)
  assert.equal(Object.keys(review.intake.sections).length, 8)
  assert.equal(review.intake.readyForConfirmation, true)
  assert.equal(review.launchedRunId, undefined)
  const { profileSize, rulesProfiles, writtenProfileCount, days } = review.intake.draft
  assert.deepEqual([profileSize, rulesProfiles, writtenProfileCount, days], [400, 400, 100, 30])
  assert.match(review.assistantMessage.content, /USD 25\/seat\/month.*10 seats.*14-day trial/)
  const approved = await send('/approve', review.assistantMessage.id)
  assert.deepEqual(orchestrator.getRun(approved.launchedRunId)?.brief.coding.pricing, {
    model: 'per_seat', amount: 25, seats: 10, period: 'month', freeKind: 'trial', trialDays: 14,
  })
})

it('does not let a provider trial classification erase explicit seat billing', async (t) => {
  const original = { hasGeminiKey: config.hasGeminiKey, geminiApiKey: config.geminiApiKey }
  Object.assign(config, { hasGeminiKey: true, geminiApiKey: 'test-only-key' })
  t.after(() => { Object.assign(config, original) })
  const sid = session()
  const realFetch = globalThis.fetch
  t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input).startsWith(url)) return realFetch(input, init)
    const text = 'Review the plan.\n```intake_state\n{"updates":{"pricingModel":"freemium","freeKind":"trial","trialDays":14}}\n```'
    return Response.json({ candidates: [{ content: { role: 'model', parts: [{ text }] } }] })
  })
  const response = await post('/chat/tin/message', { sessionId: sid, message: 'Scheduling app in London. USD 25 per seat for 10 seats with a 14-day trial. Use defaults.' })
  assert.equal(response.status, 200)
  const review = await response.json()
  assert.match(review.assistantMessage.content, /Review the plan/)
  assert.equal(review.intake.draft.coding.pricing.model, 'per_seat')
  assert.equal(review.intake.draft.coding.pricing.seats, 10)
})

it('adds trials to explicit or previously captured billing terms without replacing them', () => {
  const annual = extract('USD 300 per seat per year for 10 seats')
  const edited = extract('Add a 14-day free trial', annual)
  assert.deepEqual(edited.draft.coding.pricing, { ...annual.draft.coding.pricing, freeKind: 'trial', trialDays: 14 })
  assert.equal(extract('Subscription at USD 49 per month with a 14-day free trial').draft.coding.pricing.model, 'subscription')
  assert.equal(extract('USD 5 per use with a 7-day trial').draft.coding.pricing.model, 'per_use')
  assert.equal(extract('One-time USD 50 after a free trial').draft.coding.pricing.model, 'one_time')
  assert.equal(extract('USD 25/seat/month for 10 seats with a free trial').draft.coding.pricing.model, 'per_seat')
  assert.equal(extract('Freemium with a free tier and USD 25/month').draft.coding.pricing.freeKind, 'tier')
})

it('separates a trial duration from the simulation window', () => {
  const state = extract('Run a 14-day free trial for 60 days')
  assert.equal(state.draft.coding.pricing.trialDays, 14)
  assert.equal(state.draft.days, 60)
  assert.equal(extract('Run a 7-day trial').draft.days, 30)
})

it('does not change use frequency when editing only the full-market demand', () => {
  const start = extract('Weekly service. We need 20 drivers.')
  const changed = extract('600 daily bookings at full adoption', start)
  assert.equal(changed.draft.coding.frequency, 'weekly')
  assert.equal(changed.draft.coding.supply?.dailyDemandAtFullAdoption, 600)
})

it('separates geographic hints from product names and global scope', () => {
  const london = extract('Launch in London.')
  assert.equal(extract('Worldwide', london).draft.coding.currency, 'USD')
  assert.equal(extract('Price in US$49 per month', london).draft.region, 'London')
})

it('preserves annual billing when the amount is yearly and resets it when changing to a monthly subscription', () => {
  const yearly = extract('Subscription US$120 per year')
  const monthly = extract('Change to US$20/month', yearly)
  assert.equal(monthly.draft.coding.pricing.period, 'month')
  assert.equal(extract('Subscription at 120 USD/year').draft.coding.pricing.period, 'year')
})

it('clears obsolete locations and weights but keeps explicitly expanded cohorts', () => {
  const initial = extract('Launch across London, Manchester and Bristol')
  initial.draft.locationWeights = { London: 90, Manchester: 5, Bristol: 5 }
  const tokyo = extract('Switch to Tokyo only', initial).draft
  assert.equal(tokyo.coding.currency, 'JPY')
  assert.equal(tokyo.customLocations, undefined)
  assert.equal(tokyo.locationWeights, undefined)
  assert.deepEqual(extract('Also expand to Tokyo', initial).draft.customLocations, ['London', 'Manchester', 'Bristol', 'Tokyo'])
  const narrowed = extract('Switch to London only.', initial).draft
  assert.equal(narrowed.customLocations, undefined)
  assert.equal(narrowed.locationWeights, undefined)
  assert.deepEqual(extract('Keep London and use defaults', initial).draft.customLocations, initial.draft.customLocations)
})

it('honors explicit pricing changes after an exclusion without reviving prices on unrelated turns', async () => {
  const sid = session()
  const send = async (message: string) => (await (await post('/chat/tin/message', { sessionId: sid, message })).json()).intake.draft
  await send('A subscription in London priced at US$65 per month. Use defaults.')
  assert.equal((await send('/nopricing')).excludePricing, true)
  assert.equal((await send('Customers currently spend USD 100 per month')).excludePricing, true)
  const changed = await send('We now charge USD 25 monthly for the subscription.')
  assert.equal(changed.excludePricing, false)
  assert.equal(changed.coding.pricing.amount, 25)
})

it('does not treat commission as a paid channel or lose order terms on defaulting', () => {
  const state = extract('A marketplace in London. 15% commission paid by provider on £120 order value and 10 orders per month. Use defaults.')
  assert.equal(state.draft.coding.pricing.orderValue, 120)
  assert.equal(state.draft.coding.pricing.perMonth, 10)
  assert.equal(state.draft.coding.channel, 'unsure')
  assert.ok(!state.draft.excludePricing)
})

it('discards site evidence on URL replacement but not unrelated updates', () => {
  const start = createInitialIntakeState()
  start.draft.websiteUrl = 'https://old.example/'
  start.draft.websiteSnapshot = { url: start.draft.websiteUrl, extractedText: 'Old site' } as any
  start.draft.urlPreviewSnippet = 'Old site'
  const next = extract('Use https://new.example/', start)
  assert.equal(next.draft.websiteSnapshot, null)
  assert.equal(next.draft.urlPreviewSnippet, undefined)
  assert.equal(extract('London', start).draft.websiteSnapshot?.extractedText, 'Old site')
})

it('rejects the older approval ID even when the newer confirmation is valid', async (t) => {
  const sid = session()
  const send = async (message: string, confirmationId?: string) => (await post('/chat/tin/message', { sessionId: sid, message, confirmationId })).json()
  const first = await send('Laundry pickup for customers in London at £25/month. Use defaults.')
  const second = await send('Set subscription price to £50')
  assert.ok(first.assistantMessage.confirmationGateReady && second.assistantMessage.confirmationGateReady)
  const execute = t.mock.method(orchestrator, 'executeRun', async (id: string) => orchestrator.getRun(id))
  const stale = await send('/approve', first.assistantMessage.id)
  assert.equal(stale.launchedRunId, undefined)
  assert.equal(execute.mock.callCount(), 0)
  const gate = getChatBootstrap(sid).threads.tin.at(-1)!
  assert.ok(gate.confirmationGateReady)
  const valid = await send('/approve', gate.id)
  assert.equal(execute.mock.callCount(), 1)
  assert.equal(orchestrator.getRun(valid.launchedRunId)?.brief.coding.pricing.amount, 50)
})

it('posts one chat handoff with both PDFs on resume and retry', async (t) => {
  for (const retry of [false, true]) {
    const sid = session()
    const run = orchestrator.createRun(createInitialIntakeState().draft)
    setActiveRun(run.runId, sid)
    run.status = 'failed'
    run.tasks[1].status = 'failed'
    session()
    const execute = t.mock.method(orchestrator, 'executeRun', async () => {
      run.status = 'completed'
      run.finalSummary = 'Recovered result'
      return run
    })
    const res = await post(`/runs/${run.runId}/${retry ? `tasks/${run.tasks[1].id}/retry` : 'resume'}`)
    execute.mock.restore()
    assert.equal(res.status, 200)
    const cards = getChatBootstrap(sid).threads.tin.filter(m => m.runId === run.runId && m.pdfUrl && m.briefPdfUrl)
    assert.equal(cards.length, 1)
  }
})

it('labels the actual scenario window and LTV sensitivity in the writer context', () => {
  const ctx = buildWave5PhysicsContext({ days: 60, modelA: { tacticalScenarios: [{ name: 'Shock', day30: .1 }] }, unitEconomicsSim: {} })
  assert.match(ctx, /Day-60/)
  assert.doesNotMatch(ctx, /P10\/P50\/P90/)
})

it('defaulted pricing generates no paying personas; rework is inspectable but not cleared', async () => {
  const sid = session()
  const draft = extract('Use defaults').draft
  const run = orchestrator.createRun({ ...draft, ideaName: 'Defaulted Study', days: 7, rulesProfiles: 100, profileSize: 100, writtenProfileCount: 20 })
  setActiveRun(run.runId, sid)
  const dir = path.join(config.runsRoot, run.runId)
  const read = (file: string) => JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'))
  await orchestrator.executeRun(run.runId)
  assert.equal(run.status, 'completed', run.logs.at(-1)?.message)
  assert.equal(read('qa_report.json').runCompletion.ready, true)
  const recorded = read('_run_state.json').milestones
  assert.ok(Array.isArray(recorded), 'Office milestones persist inside the checkpoint')
  assert.equal(run.totalTokens, 0)
  assert.ok(recorded.some(e => e.kind === 'profiles' && e.count === 20))
  assert.ok(recorded.some(e => e.kind === 'local' && e.agentId === 'quinn'))
  assert.ok(recorded.some(e => e.kind === 'stamp'))
  assert.ok(!JSON.stringify(recorded).includes('Defaulted Study'))
  const audit = read('data_audit.json')
  assert.ok(audit.checks.find((c: any) => c.id === 'SIM-02B').passed)
  assert.ok(!read('personas.json').some((p: any) => p.finalLifecycleStatus === 'PAYING_CHAMPION'))
  assert.equal(audit.writtenSummary.wtpSummary, null)
  const qa = run.tasks.find(t => t.id === 'w6-qa')!
  const resumeQA = async () => {
    qa.status = 'pending'
    run.status = 'failed'
    await orchestrator.executeRun(run.runId, true)
  }
  const research = read('research.json')
  const simulation = read('sim_results.json')
  const copy = read('report_copy.json')
  const files = (file: string, value: unknown) => fs.writeFileSync(path.join(dir, file), JSON.stringify(value))
  files('research.json', { ...research, contraryEvidence: [...research.contraryEvidence, {
    claim: 'An unverified hypothesis claims 313.789% active.', url: 'unverified', date: 'Unknown', confidence: 'unverified_assumption',
  }] })
  files('report_copy.json', { ...copy, executiveHeadline: 'The simulation found 313.789% of customers stayed active.' })
  await resumeQA()
  assert.equal(read('qa_report.json').runCompletion.ready, false)
  assert.ok(read('_run_state.json').milestones.some((e: { kind: string }) => e.kind === 'resume'))
  assert.equal(read('qa_report.json').checks.find((c: {id: string}) => c.id === 'SIM-09B').passed, false)
  files('research.json', research)
  // A plausible percentage from another metric must not validate an explicit Rules baseline claim.
  const measured = Number(simulation.modelA.day30P50) * 100
  const different = Math.abs(100 - measured) > 3 ? 100 : 0
  files('report_copy.json', { ...copy, executiveHeadline: `The simulation found ${different}% of customers stayed active.` })
  await resumeQA()
  assert.equal(read('qa_report.json').checks.find((c: {id: string}) => c.id === 'SIM-09B').passed, false)
  const retryStart = run.milestones!.length
  const retry = await post(`/runs/${run.runId}/tasks/w6-qa/retry`, { sessionId: sid })
  assert.equal(retry.status, 200, await retry.text())
  for (let i = 0; i < 400 && run.status === 'running'; i++) await delay(100)
  assert.equal(run.status, 'completed', qa.error)
  assert.equal(read('qa_report.json').runCompletion.ready, true)
  assert.notEqual(read('report_copy.json').executiveHeadline, `The simulation found ${different}% of customers stayed active.`)
  assert.deepEqual(run.milestones!.slice(retryStart).filter(e => e.kind === 'start').map(e => e.taskId), ['w5-copy', 'w6-qa'])
  files('report_copy.json', copy)
  const verifiedPath = path.join(dir, 'verified_tables.md')
  const tables = fs.readFileSync(verifiedPath, 'utf8')
  fs.writeFileSync(verifiedPath, tables.replace(/(\| Rules Day-7 Active \(P50\) \|[^|]*\|[^|]*\| )[^|]+/, `$1${different}.0% `))
  await resumeQA()
  assert.equal(read('qa_report.json').checks.find((c: {id: string}) => c.id === 'SIM-09').passed, false)
  fs.writeFileSync(verifiedPath, tables)
  audit.checks[0].passed = false
  fs.writeFileSync(path.join(dir, 'data_audit.json'), JSON.stringify(audit))
  await resumeQA()
  assert.equal(run.qaVerdict, 'REWORK REQUIRED')
  assert.equal(run.status, 'failed')
  assert.equal(qa.status, 'failed')
  assert.equal(read('qa_report.json').runCompletion.ready, false)
  assert.doesNotMatch(run.finalSummary!, /deliverables ready|zero skipped gates/i)
  assert.doesNotMatch(run.handoffs.at(-1)!.summary, /QA Release Gate cleared|ready for user delivery/i)
  // Simulate a renderer failure after the first successful render, in the test run only.
  audit.checks[0].passed = true
  fs.writeFileSync(path.join(dir, 'data_audit.json'), JSON.stringify(audit))
  fs.writeFileSync(path.join(dir, 'build_pdf.py'), 'raise ValueError("test stamp failure")')
  await resumeQA()
  assert.equal(run.status, 'failed')
  assert.equal(qa.status, 'failed')
  assert.equal(read('qa_report.json').runCompletion.ready, false)
  assert.match(qa.error!, /PDF/i)
  assert.equal(run.finalSummary, undefined)
})

it('preserves the original owner when retrying from a different selected session', async (t) => {
  const owner = session()
  const run = orchestrator.createRun(createInitialIntakeState().draft)
  setActiveRun(run.runId, owner)
  run.status = 'failed'
  const other = session()
  t.mock.method(orchestrator, 'executeRun', async () => {
    run.status = 'completed'
    run.finalSummary = 'Recovered result'
    return run
  })
  await post(`/runs/${run.runId}/resume`, { sessionId: other })
  assert.ok(!getChatBootstrap(other).threads.tin.some(m => m.runId === run.runId))
  assert.ok(getChatBootstrap(owner).threads.tin.some(m => m.pdfUrl))
})

it('keeps pilot updates separate and refreshes the artifact list', async () => {
  const run = orchestrator.createRun(createInitialIntakeState().draft)
  const dir = path.join(config.runsRoot, run.runId)
  fs.writeFileSync(path.join(dir, 'sim_results.json'), JSON.stringify({ days: 30, modelA: { day30P50: .15 } }))
  run.status = 'completed'
  const route = `/runs/${run.runId}/pilot-update`
  assert.equal((await post(route, { engaged: 40, activeDay30: 12 })).status, 400)
  const counts = [15, 75]
  const replies = await Promise.all(counts.map(activeDay30 => post(route, { invited: 100, activeDay30 })))
  assert.deepEqual(replies.map(r => r.status).sort(), [200, 409])
  const winner = replies.findIndex(r => r.status === 200)
  assert.equal((await replies[winner].json()).stages.activeDay30.observedK, counts[winner])
  const saved = await (await fetch(url + route)).json()
  assert.equal(saved.stages.activeDay30.observedK, counts[winner])
  assert.ok(run.artifacts.some(a => a.path === 'pilot_posterior.json'))
  const followup = await post(route, { invited: 100, submitted: 45 })
  assert.equal(followup.status, 200)
  assert.notEqual((await followup.json()).updatedVerdict, 'GO')
})

it('does not reset an explicit commission to excluded when generic amount is zero', () => {
  const start = extract('A marketplace for local contractors in London. Use defaults.')
  assert.equal(start.draft.excludePricing, true)
  const next = applyIntakeExtraction(start, {
    updates: { pricingModel: 'commission', orderValue: 120, takeRate: 15 }, capturedSections: ['marketPricing'],
    defaultedNaSections: [], userConfirmedLaunch: false,
  })
  assert.equal(next.draft.excludePricing, false)
})

it('loads an approval-ready demo and refuses a mismatched revision', async () => {
  const sid = session()
  const demo = await (await post('/chat/load-demo', { sessionId: sid })).json()
  const gate = demo.assistantMessage
  assert.ok(gate.confirmationDraft)
  await post('/chat/settings', { sessionId: sid, includeMaya: true })
  const result = await (await post('/chat/tin/message', { sessionId: sid, message: 'yes', confirmationId: gate.id })).json()
  assert.equal(result.launchedRunId, undefined)
  assert.notEqual(result.assistantMessage.confirmationDraft, gate.confirmationDraft)
  assert.match(result.assistantMessage.content, /Maya included/)
})

const auditCompatible = { mode: 'openai-compatible', baseUrl: 'http://127.0.0.1:9/v1', model: 'audit-model', apiKey: 'fixture-model-key' }

it('requires a fresh review after changing provider, gateway, or external search consent', async (t) => {
  t.after(() => { selectProvider({ mode: 'offline', forgetBackup: true }) })
  const execute = t.mock.method(orchestrator, 'executeRun', async (id: string) => orchestrator.getRun(id))
  const sid = session()
  const send = async (confirmationId: string) => (await post('/chat/tin/message', { sessionId: sid, message: '/approve', confirmationId })).json()
  selectProvider({ mode: 'offline' })
  const { assistantMessage: gate } = await (await post('/chat/load-demo', { sessionId: sid })).json()
  selectProvider(auditCompatible)
  const refreshed = await send(gate.id)
  assert.equal(refreshed.launchedRunId, undefined)
  assert.match(refreshed.assistantMessage.content, /OpenAI-compatible/i)
  selectProvider({ ...auditCompatible, baseUrl: 'http://127.0.0.1:9/other' })
  const changed = await send(refreshed.assistantMessage.id)
  assert.equal(changed.launchedRunId, undefined)
  selectProvider({ ...auditCompatible, baseUrl: 'http://127.0.0.1:9/other', searchEnabled: true, searchApiKey: 'fixture-search-key' })
  const search = await send(changed.assistantMessage.id)
  assert.equal(search.launchedRunId, undefined)
  assert.equal(execute.mock.callCount(), 0)
  assert.match(search.assistantMessage.content, /Brave Search/i)
  assert.doesNotMatch(JSON.stringify(search), /fixture-(?:model|search)-key/)
  assert.ok((await send(search.assistantMessage.id)).launchedRunId)
})

it('blocks checkpoint resume and retry under a different provider without changing the saved run', async (t) => {
  t.after(() => { selectProvider({ mode: 'offline', forgetBackup: true }) })
  selectProvider(auditCompatible)
  const sid = session()
  const run = orchestrator.createRun(createInitialIntakeState().draft)
  setActiveRun(run.runId, sid)
  run.status = 'failed'
  run.tasks[1].status = 'failed'
  run.tasks[1].error = 'Original failure'
  orchestrator.syncArtifacts(run)
  const dir = path.join(config.runsRoot, run.runId)
  const checkpoint = fs.readFileSync(path.join(dir, '_run_state.json'), 'utf8')
  const execute = t.mock.method(orchestrator, 'executeRun', async () => run)
  selectProvider({ mode: 'offline' })
  const resume = await post(`/runs/${run.runId}/resume`, { sessionId: sid })
  assert.equal(resume.status, 409)
  assert.match((await resume.json()).error, /original.*provider/i)
  const retry = await post(`/runs/${run.runId}/tasks/${run.tasks[1].id}/retry`, { sessionId: sid })
  assert.equal(retry.status, 409)
  assert.equal(execute.mock.callCount(), 0)
  assert.equal(run.mode, 'byok')
  assert.equal(run.tasks[1].error, 'Original failure')
  assert.equal(fs.readFileSync(path.join(dir, '_run_state.json'), 'utf8'), checkpoint)
  selectProvider({ ...auditCompatible, apiKey: 'rotated-fixture-key' })
  assert.equal((await post(`/runs/${run.runId}/resume`, { sessionId: sid })).status, 200)
  assert.equal(execute.mock.callCount(), 1)
})

it('stops a running simulation without deleting its checkpoint or unlinking its chat', async (t) => {
  const sid = session()
  const run = orchestrator.createRun(createInitialIntakeState().draft, true)
  setActiveRun(run.runId, sid)
  run.status = 'running'
  run.tasks[1].status = 'running'
  orchestrator.syncArtifacts(run)
  assert.equal((await post(`/runs/${run.runId}/cancel`, { sessionId: sid })).status, 200)
  const res = await fetch(url + `/runs/${run.runId}`)
  assert.equal(res.status, 200)
  const checkpoint = await res.json()
  assert.equal(checkpoint.status, 'cancelled')
  assert.equal(checkpoint.tasks[0].status, 'done')
  assert.equal(checkpoint.tasks[1].status, 'pending')
  assert.equal(getChatBootstrap(sid).activeRunId, run.runId)
  assert.ok(fs.existsSync(path.join(config.runsRoot, run.runId, 'brief.json')))
  const execute = t.mock.method(orchestrator, 'executeRun', async () => run)
  assert.equal((await post(`/runs/${run.runId}/resume`, { sessionId: sid })).status, 200)
  assert.equal(execute.mock.callCount(), 1)
  assert.equal((await fetch(url + `/runs/${run.runId}`, { method: 'DELETE' })).status, 200)
  assert.equal((await fetch(url + `/runs/${run.runId}`)).status, 404)
  assert.equal(getChatBootstrap(sid).sessionId, sid)
})

it('keeps a stopped checkpoint locked until all pending waves settle', { timeout: 20_000 }, async (t) => {
  t.after(() => { selectProvider({ mode: 'offline', forgetBackup: true }) })
  selectProvider(auditCompatible)
  const localFetch = globalThis.fetch
  const pending: Array<() => void> = []
  t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    if (!String(input).startsWith(auditCompatible.baseUrl + '/')) return localFetch(input, init)
    return new Promise<Response>((_, reject) => {
      pending.push(() => reject(new Error('Fixture request stopped')))
    })
  })
  const run = orchestrator.createRun(createInitialIntakeState().draft)
  const execution = orchestrator.executeRun(run.runId)
  try {
    const deadline = Date.now() + 4_000
    while (pending.length < 2 && Date.now() < deadline) await delay(10)
    assert.equal(pending.length, 2)
    assert.equal((await post(`/runs/${run.runId}/cancel`)).status, 200)
    pending[0]()
    await delay(15)
    const blocked = await post(`/runs/${run.runId}/resume`)
    assert.equal(blocked.status, 409)
    assert.match((await blocked.json()).error, /still stopping/)
    assert.equal((await fetch(url + `/runs/${run.runId}`, { method: 'DELETE' })).status, 400)
    assert.equal(run.status, 'cancelled')
  } finally {
    for (const release of pending) release()
    await execution
  }
  assert.equal(orchestrator.executionBlock(run), undefined)
  assert.equal(run.tasks[0].status, 'done')
  assert.ok(run.tasks.every(task => task.status !== 'running'))
})

it('preserves a parallel journey edge without treating it as exclusive probability', () => {
  const parsed = normalizeJourneyPlan({ entry: 'landed', stages: { landed: 'landed', engaged: 'engaged', submitted: 'submitted', returned: 'returned' }, nodes: [
    { id: 'landed', edges: [{ to: 'engaged', probability: 0.6 }, { to: 'faq', probability: 0.8, parallel: true }] },
    { id: 'engaged', edges: [{ to: 'submitted', probability: 1 }] },
    { id: 'submitted', edges: [{ to: 'returned', probability: 1 }] },
    { id: 'returned' }, { id: 'faq' },
  ] })
  assert.ok(parsed.journeyPlan, parsed.error)
  assert.deepEqual(parsed.journeyPlan.nodes.find(n => n.id === 'landed')?.edges,
    [{ to: 'engaged', probability: 0.6 }, { to: 'faq', probability: 0.8, parallel: true }])
})

it('rejects impossible nested pilot counts before writing input or posterior', async () => {
  const run = orchestrator.createRun(createInitialIntakeState().draft)
  const dir = path.join(config.runsRoot, run.runId)
  fs.writeFileSync(path.join(dir, 'sim_results.json'), JSON.stringify({ days: 30, modelA: { day14P50: 0.15, day30P50: 0.2 } }))
  run.status = 'completed'
  const route = `/runs/${run.runId}/pilot-update`
  const bad = await post(route, { invited: 100, landed: 10, submitted: 95 })
  assert.equal(bad.status, 400)
  assert.match((await bad.json()).error, /submitted.*landed/i)
  assert.ok(!fs.existsSync(path.join(dir, 'pilot_input.json')))
  assert.ok(!fs.existsSync(path.join(dir, 'pilot_posterior.json')))
  assert.equal((await post(route, { invited: 100, activeDay14: 10, activeDay30: 20 })).status, 200)
})

it('rejects invalid direct-run dimensions and nested coding without persisting a run', async () => {
  const rootCount = orchestrator.listRuns().length
  for (const brief of [{ days: 181 }, { profileSize: 50001 }, { rulesProfiles: 5001 },
    { days: '30' }, { writtenProfileCount: 10.5 }, { coding: { currency: 'USD' } }]) {
    const response = await post('/runs', { sessionId: session(), brief })
    assert.equal(response.status, 400, JSON.stringify(brief))
  }
  assert.equal(orchestrator.listRuns().length, rootCount)
  const valid = await post('/runs', { sessionId: session(), brief: { days: 180, profileSize: 50000, rulesProfiles: 5000, writtenProfileCount: 10 } })
  assert.equal(valid.status, 201)
  assert.equal((await valid.json()).brief.days, 180)
})