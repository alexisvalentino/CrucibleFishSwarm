import '../scripts/isolatedRuns.js'
import assert from 'node:assert/strict'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { once } from 'node:events'
import { after, before, it } from 'node:test'
import { z } from 'zod'
import { app } from '../server/index.js'
import { getModelProvider } from '../server/providers.js'

const fakeKey = 'fixture-byok-secret'
const seen: Array<{ path: string; headers: IncomingMessage['headers']; body: Record<string, unknown> }> = []
const readyJson = JSON.stringify({ assumptions: ['Test one neighborhood before rollout.'], nextStep: 'Interview three customers.', confidence: 'assumption' })
const fixtureText = (res: ServerResponse, anthropic: boolean, content: string) => {
  res.setHeader('Content-Type', 'application/json')
  res.end(JSON.stringify(anthropic
    ? { content: [{ type: 'text', text: content }], usage: { input_tokens: 4, output_tokens: 2 } }
    : { choices: [{ message: { content } }], usage: { prompt_tokens: 4, completion_tokens: 2, total_tokens: 6 } }))
}
const upstream = createServer(async (req: IncomingMessage, res: ServerResponse) => {
  let raw = ''
  for await (const chunk of req) raw += chunk
  const body = JSON.parse(raw)
  seen.push({ path: req.url!, headers: req.headers, body })
  const count = seen.filter(item => item.body.model === body.model).length
  const anthropic = req.url?.endsWith('/messages') === true
  if (body.model === 'bad-model') {
    res.writeHead(404).end(`Upstream diagnostic including ${fakeKey}`)
  } else if (body.model === 'redirect-model') {
    res.writeHead(307, { Location: '/must-not-follow' }).end()
  } else if (body.model === 'legacy-probe' && 'max_completion_tokens' in body) {
    res.writeHead(400).end(JSON.stringify({ error: { param: 'max_completion_tokens', message: 'Unsupported parameter: max_completion_tokens' } }))
  } else if (body.model === 'truncated-stream') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream' })
    res.end('data: {"choices":[{"delta":{"content":"Partial fixture reply"},"finish_reason":"length"}]}\n\ndata: [DONE]\n\n')
  } else if (body.model === 'cancel-retry' || (['retry-429', 'retry-503'].includes(body.model) && count === 1)) {
    res.writeHead(body.model === 'retry-503' ? 503 : 429, { 'Retry-After': body.model === 'cancel-retry' ? '1' : '0' }).end('Temporary fixture issue')
  } else if (body.model === 'auth-error') {
    res.writeHead(401).end('Bad key')
  } else if (body.model === 'early-stream' && count === 1) {
    res.writeHead(200, { 'Content-Type': 'text/event-stream' }).end()
  } else if (body.model === 'broken-stream') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream' })
    res.end('data: {"choices":[{"delta":{"content":"Visible partial reply"}}]}\n\n')
  } else if (['ready', 'buffered-ready', 'no-stream-ready', 'invalid-ready', 'native-ready'].includes(body.model)) {
    if (body.model === 'no-stream-ready' && body.stream) {
      res.writeHead(400).end(JSON.stringify({ error: { param: 'stream', message: 'Streaming is not supported.' } }))
    } else if (body.model === 'native-ready' && body.response_format) {
      res.writeHead(400).end(JSON.stringify({ error: { param: 'response_format', message: 'Unsupported parameter: response_format' } }))
    } else if (body.stream && body.model !== 'buffered-ready') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream' })
      res.end(anthropic
        ? 'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"OK"}}\n\ndata: {"type":"message_stop"}\n\n'
        : 'data: {"choices":[{"delta":{"content":"OK"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n')
    } else {
      fixtureText(res, anthropic, body.messages.at(-1).content === 'Reply with OK.' ? 'OK' : body.model === 'invalid-ready' ? '{}' : readyJson)
    }
  } else if (body.model === 'legacy-probe') {
    fixtureText(res, false, 'OK')
  } else if (body.model === 'json-fixture') {
    fixtureText(res, false, count === 1 ? 'invalid json' : '{"verified":true}')
  } else if (body.model === 'fast-repair-primary') {
    fixtureText(res, false, '{"wrong":true}')
  } else if (body.model === 'fast-utility') {
    fixtureText(res, false, '{"verified":true}')
  } else if (body.model === 'repair-fields') {
    fixtureText(res, false, count === 1 ? '{"wrong":true}' : '{"verified":true}')
  } else if (body.stream && req.url?.endsWith('/messages')) {
    res.writeHead(200, { 'Content-Type': 'text/event-stream' })
    const sse = (event: object) => res.write(`data: ${JSON.stringify(event)}\n\n`)
    sse({ type: 'message_start', message: { usage: { input_tokens: 4 } } })
    sse({ type: 'content_block_delta', delta: { type: 'text_delta', text: 'Anthropic fixture-byok-' } })
    sse({ type: 'content_block_delta', delta: { type: 'text_delta', text: 'secret streamed.' } })
    sse({ type: 'message_delta', usage: { output_tokens: 2 } })
    sse({ type: 'message_stop' })
    res.end()
  } else if (body.stream) {
    res.writeHead(200, { 'Content-Type': 'text/event-stream' })
    res.write('data: {"choices":[{"delta":{"content":"Fixture streamed "}}]}\r\n\r\n')
    res.end('data: {"choices":[{"delta":{"content":"reply."},"finish_reason":"stop"}],"usage":{"prompt_tokens":4,"completion_tokens":2,"total_tokens":6}}\n\ndata: [DONE]\n\n')
  } else if (req.url?.endsWith('/messages')) {
    res.end(JSON.stringify({ content: [{ type: 'text', text: 'Anthropic fixture reply.' }], usage: { input_tokens: 4, output_tokens: 2 } }))
  } else {
    res.end(JSON.stringify({ choices: [{ message: { content: `OpenAI fixture reply. ${fakeKey}` } }], usage: { prompt_tokens: 4, completion_tokens: 2, total_tokens: 6 } }))
  }
})

const studio = app.listen(0, '127.0.0.1')
let studioUrl: string
let baseUrl: string
before(async () => {
  upstream.listen(0, '127.0.0.1')
  if (!studio.listening) await once(studio, 'listening')
  if (!upstream.listening) await once(upstream, 'listening')
  const addr = studio.address()
  const mockAddr = upstream.address()
  assert.ok(addr && typeof addr !== 'string' && mockAddr && typeof mockAddr !== 'string')
  studioUrl = `http://127.0.0.1:${addr.port}`
  baseUrl = `http://127.0.0.1:${mockAddr.port}/gateway/v1`
})
after(() => { studio.close(); upstream.close() })

const post = (route: string, body: object, origin = 'http://127.0.0.1:5173') => fetch(`${studioUrl}/api${route}`, {
  method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin }, body: JSON.stringify(body),
})
const backup = (mode = 'openai-compatible', model = 'fixture-model') => ({ mode, baseUrl, model, apiKey: fakeKey })
const chat = (sid: string, message = 'What should I consider?', path = 'message') =>
  post(`/chat/vera/${path}`, { sessionId: sid, message })


it('tests the exact endpoint without activating or returning the key, and rejects unsafe settings', async () => {
  const tested = await post('/provider/test', backup())
  assert.equal(tested.status, 200)
  assert.deepEqual(await tested.json(), { ok: true, model: 'fixture-model' })
  assert.equal(seen.at(-1)?.path, '/gateway/v1/chat/completions')
  assert.equal(seen.at(-1)?.headers.authorization, `Bearer ${fakeKey}`)
  assert.equal((await (await fetch(`${studioUrl}/api/health`)).json()).providerMode, 'offline')

  for (const url of [`${baseUrl}?token=abc`, 'http://example.invalid/v1', 'https://user:pass@example.invalid/v1']) {
    const count = seen.length
    assert.equal((await post('/provider/test', { ...backup(), baseUrl: url })).status, 400)
    assert.equal(seen.length, count)
  }
  const rejected = await post('/provider/test', backup('openai-compatible', 'bad-model'))
  assert.equal(rejected.status, 400)
  const error = await rejected.text()
  assert.match(error, /404/)
  assert.ok(!error.includes(fakeKey))
  const count = seen.length
  assert.equal((await post('/provider/test', backup('openai-compatible', 'redirect-model'))).status, 400)
  assert.equal(seen.length, count + 1)
  assert.notEqual((await post('/provider', backup(), 'https://unrelated.invalid')).status, 200)
  assert.notEqual((await post('/provider', backup(), '')).status, 200)
})

it('uses the selected provider for chat and streaming, and preserves explicit offline mode', async () => {
  const created = await post('/sessions', { forceNew: true })
  assert.equal(created.status, 200)
  const session = await created.json()
  const sid = session.sessionId
  const save = await post('/provider', backup())
  assert.equal(save.status, 200)
  assert.ok(!(await save.text()).includes(fakeKey))
  assert.match((await (await chat(sid)).json()).assistantMessage.content, /OpenAI fixture reply\. \[REDACTED_API_KEY\]/)
  const stream = await (await chat(sid, 'Stream a reply', 'stream')).text()
  assert.match(stream, /"type":"chunk".*Fixture streamed/)
  assert.match(stream, /Fixture streamed reply\./)

  assert.equal((await post('/provider', backup('anthropic-compatible'))).status, 200)
  assert.match((await (await chat(sid)).json()).assistantMessage.content, /Anthropic fixture reply/)
  assert.equal(seen.at(-1)?.path, '/gateway/v1/messages')
  assert.equal(seen.at(-1)?.headers['x-api-key'], fakeKey)
  assert.equal(seen.at(-1)?.headers.authorization, undefined)
  assert.equal(seen.at(-1)?.headers['anthropic-version'], '2023-06-01')
  const anthropicStream = await (await chat(sid, 'Stream an Anthropic reply', 'stream')).text()
  assert.match(anthropicStream, /Anthropic \[REDACTED_API_KEY\] streamed\./)
  assert.ok(!anthropicStream.includes(fakeKey))

  const run = await post('/runs', { sessionId: sid })
  assert.equal(run.status, 201)
  assert.equal((await run.json()).mode, 'byok')

  const count = seen.length
  assert.equal((await chat(sid, '/offline')).status, 200)
  assert.match((await (await chat(sid)).json()).assistantMessage.content, /Offline reference/)
  assert.equal(seen.length, count)
  assert.equal((await chat(sid, '/online')).status, 200)
  assert.match((await (await chat(sid)).json()).assistantMessage.content, /Anthropic fixture reply/)
  assert.equal((await post('/provider', { mode: 'offline' })).status, 200)
  assert.match((await (await chat(sid)).json()).assistantMessage.content, /Offline reference/)
})

it('keeps the provider snapshot through JSON retries and never reuses a saved key at a new URL', async () => {
  assert.equal((await post('/provider', backup('openai-compatible', 'json-fixture'))).status, 200)
  const captured = getModelProvider()
  assert.equal(captured.grounded, false)
  assert.equal((await post('/provider', { ...backup(), apiKey: '', baseUrl: `${baseUrl}/another` })).status, 400)
  assert.equal((await post('/provider', { mode: 'offline', forgetBackup: true })).status, 200)
  assert.equal(getModelProvider().live, false)
  const json = await captured.json({ model: 'gemini-ignored', systemInstruction: 'Return JSON.', prompt: 'Test schema' },
    z.object({ verified: z.literal(true) }))
  assert.deepEqual(json, { data: { verified: true }, tokens: 12 })
  assert.equal(seen.filter(item => item.body.model === 'json-fixture').length, 2)
  assert.equal((await post('/provider', { ...backup(), apiKey: '' })).status, 400)
})

it('probes compatible gateways that only support max_tokens and rejects truncated replies', async () => {
  const response = await post('/provider/test', backup('openai-compatible', 'legacy-probe'))
  assert.equal(response.status, 200, await response.text())
  const probes = seen.filter(item => item.body.model === 'legacy-probe')
  assert.equal(probes.length, 2)
  assert.equal(probes[1].body.max_tokens, 128)
  assert.equal(probes[1].body.max_completion_tokens, undefined)
  assert.equal((await post('/provider', backup('openai-compatible', 'truncated-stream'))).status, 200)
  const provider = getModelProvider()
  await assert.rejects(provider.stream({ model: 'ignored', systemInstruction: 'Answer briefly.', prompt: 'Give a reply.' }, () => {}), /output limit/i)
})

it('keeps an independent saved profile for each compatible API without exposing keys', async () => {
  const openai = backup('openai-compatible', 'openai-profile')
  const anthropic = { ...backup('anthropic-compatible', 'anthropic-profile'), apiKey: 'fixture-anthropic-key' }
  assert.equal((await post('/provider', openai)).status, 200)
  const saved = await post('/provider', anthropic)
  assert.equal(saved.status, 200)
  const state = await saved.text()
  assert.ok(!state.includes(fakeKey) && !state.includes(anthropic.apiKey))
  assert.deepEqual(JSON.parse(state).savedProviders, [
    { mode: openai.mode, baseUrl, model: openai.model }, { mode: anthropic.mode, baseUrl, model: anthropic.model },
  ])
  assert.equal((await post('/provider', { ...openai, apiKey: '' })).status, 200)
  await getModelProvider().generate({ model: 'ignored', systemInstruction: 'Reply briefly.', prompt: 'OpenAI profile' })
  assert.equal(seen.at(-1)?.headers.authorization, `Bearer ${fakeKey}`)
  assert.equal((await post('/provider', { ...anthropic, apiKey: '' })).status, 200)
  await getModelProvider().generate({ model: 'ignored', systemInstruction: 'Reply briefly.', prompt: 'Anthropic profile' })
  assert.equal(seen.at(-1)?.headers['x-api-key'], anthropic.apiKey)
  assert.equal((await post('/provider', { mode: 'offline', forgetProvider: openai.mode })).status, 200)
  assert.equal((await post('/provider', { ...openai, apiKey: '' })).status, 400)
  assert.equal((await post('/provider', { ...anthropic, apiKey: '' })).status, 200)
})

it('checks streaming and schema readiness with synthetic prompts without selecting a provider', async () => {
  assert.equal((await post('/provider', { mode: 'offline' })).status, 200)
  for (const mode of ['openai-compatible', 'anthropic-compatible']) {
    const tested = await post('/provider/readiness', backup(mode, 'ready'))
    assert.equal(tested.status, 200, await tested.clone().text())
    assert.deepEqual(await tested.json(), { model: 'ready', checks: { streaming: { status: 'passed' }, structuredOutput: { status: 'passed' } } })
  }
  const buffered = await (await post('/provider/readiness', backup('openai-compatible', 'buffered-ready'))).json()
  assert.equal(buffered.checks.streaming.status, 'buffered')
  assert.equal(buffered.checks.structuredOutput.status, 'passed')
  const noStream = await (await post('/provider/readiness', backup('anthropic-compatible', 'no-stream-ready'))).json()
  assert.equal(noStream.checks.streaming.status, 'buffered')
  assert.equal(noStream.checks.structuredOutput.status, 'passed')
  const invalid = await (await post('/provider/readiness', backup('anthropic-compatible', 'invalid-ready'))).json()
  assert.equal(invalid.checks.streaming.status, 'passed')
  assert.equal(invalid.checks.structuredOutput.status, 'failed')
  const native = await (await post('/provider/readiness', backup('openai-compatible', 'native-ready'))).json()
  assert.equal(native.checks.structuredOutput.status, 'passed')
  const formatAttempts = seen.filter(item => item.body.model === 'native-ready' && !item.body.stream)
  assert.equal(formatAttempts[0].body.response_format && (formatAttempts[0].body.response_format as { type: string }).type, 'json_object')
  assert.equal(formatAttempts.at(-1)?.body.response_format, undefined)
  const trailing = await post('/provider/readiness/', backup('openai-compatible', 'ready'))
  assert.equal((await trailing.json()).checks.streaming.status, 'passed')
  assert.equal(getModelProvider().mode, 'offline')
  assert.notEqual((await post('/provider/readiness', backup(), '')).status, 200)
})

it('retries bounded transient failures only before visible streaming output and honors cancellation', async () => {
  const opts = { model: 'ignored', systemInstruction: 'Answer briefly.', prompt: 'Give a reply.', timeoutMs: 5_000 }
  for (const model of ['retry-429', 'retry-503', 'early-stream']) {
    assert.equal((await post('/provider', backup('openai-compatible', model))).status, 200)
    const provider = getModelProvider()
    if (model === 'early-stream') {
      const chunks: string[] = []
      const result = await provider.stream(opts, chunk => chunks.push(chunk))
      assert.equal(chunks.join(''), result.text)
    } else {
      await provider.generate(opts)
    }
    assert.equal(seen.filter(item => item.body.model === model).length, 2)
  }
  for (const model of ['auth-error', 'broken-stream', 'cancel-retry']) {
    const before = seen.filter(item => item.body.model === model).length
    assert.equal((await post('/provider', backup('openai-compatible', model))).status, 200)
    const provider = getModelProvider()
    if (model === 'broken-stream') {
      const chunks: string[] = []
      await assert.rejects(provider.stream(opts, chunk => chunks.push(chunk)), /stream ended/i)
      assert.equal(chunks.join(''), 'Visible partial reply')
    } else if (model === 'cancel-retry') {
      const ctrl = new AbortController()
      await assert.rejects(provider.generate({ ...opts, signal: ctrl.signal, onStatus: () => ctrl.abort() }), /cancelled/i)
    } else {
      await assert.rejects(provider.generate(opts), /401/)
    }
    assert.equal(seen.filter(item => item.body.model === model).length - before, 1, 'Do not replay requests after a permanent failure, cancellation, or visible output')
  }
})

it('persists compatible model failures in Tin chat without RAG sources', async (t) => {
  t.after(async () => {
    await post('/provider', { mode: 'offline', forgetProvider: 'anthropic-compatible' })
    await post('/provider', { mode: 'offline', forgetProvider: 'openai-compatible' })
  })
  for (const mode of ['openai-compatible', 'anthropic-compatible']) {
    assert.equal((await post('/provider', backup(mode, 'auth-error'))).status, 200)
    const { sessionId } = await (await post('/sessions', { forceNew: true })).json()
    const events = (await (await chat(sessionId, 'Review the simulation assumptions', 'stream')).text()).trim().split('\n').map(line => JSON.parse(line))
    assert.equal(events.at(-1).type, 'done')
    const notice = events.at(-1).payload.assistantMessage
    assert.equal(notice.agentId, 'tin')
    assert.match(notice.content, /Model request failed/)
    assert.equal(notice.ragSources, undefined)
    const boot = await (await fetch(`${studioUrl}/api/chat/state?sessionId=${sessionId}`)).json()
    assert.ok(boot.threads.tin.some((message: { id: string }) => message.id === notice.id))
  }
})

it('repairs structured output using the failed field without leaking raw validation details to status', async () => {
  assert.equal((await post('/provider', backup('openai-compatible', 'repair-fields'))).status, 200)
  const statuses: string[] = []
  const repaired = await getModelProvider().json({ model: 'ignored', systemInstruction: 'Return JSON.', prompt: 'Give the result.', onStatus: value => statuses.push(value) }, z.object({ verified: z.literal(true) }))
  assert.deepEqual(repaired, { data: { verified: true }, tokens: 12 })
  const repair = seen.filter(item => item.body.model === 'repair-fields').at(-1)
  const messages = repair?.body.messages as Array<{ content: string }>
  assert.match(messages.at(-1)!.content, /verified/)
  assert.match(messages.at(-1)!.content, /"wrong":true/)
  assert.ok(statuses.every(value => !value.includes('"wrong"')))
})

it('uses a configured fallback model on the same endpoint, never another provider', async () => {
  const saved = await post('/provider', { ...backup('openai-compatible', 'bad-model'), fallbackModel: 'approved-alternative' })
  assert.equal(saved.status, 200)
  const count = seen.length
  const result = await getModelProvider().generate({ model: 'ignored', systemInstruction: 'Answer briefly.', prompt: 'Give a reply.' })
  assert.equal(result.model, 'approved-alternative')
  assert.deepEqual(seen.slice(count).map(item => [item.path, item.body.model, item.headers.authorization]), [
    ['/gateway/v1/chat/completions', 'bad-model', `Bearer ${fakeKey}`],
    ['/gateway/v1/chat/completions', 'approved-alternative', `Bearer ${fakeKey}`],
  ])
})

it('routes compatible utility calls and JSON repair to the optional fast model without changing the primary', async () => {
  const input = { ...backup('openai-compatible', 'fast-repair-primary'), fastModel: 'fast-utility', fallbackModel: 'approved-alternative' }
  const saved = await post('/provider', input)
  assert.equal(saved.status, 200)
  const state = await saved.json()
  assert.equal(state.savedProviders.find((profile: { mode: string }) => profile.mode === input.mode).fastModel, 'fast-utility')

  const provider = getModelProvider()
  const opts = { model: 'ignored', systemInstruction: 'Answer briefly.', prompt: 'Give a reply.' }
  const count = seen.length
  assert.equal((await provider.generate(opts)).model, input.model)
  assert.equal((await provider.generateFast(opts)).model, input.fastModel)
  assert.deepEqual(await provider.json(opts, z.object({ verified: z.literal(true) })), { data: { verified: true }, tokens: 12 })
  assert.deepEqual(seen.slice(count).map(item => item.body.model), [input.model, input.fastModel, input.model, input.fastModel])
  assert.ok(seen.slice(count).every(item => item.path === '/gateway/v1/chat/completions' && item.headers.authorization === `Bearer ${fakeKey}`))

  assert.equal((await post('/provider', { ...input, fastModel: fakeKey })).status, 400)
  assert.equal((await post('/provider', { ...input, apiKey: '', fastModel: '' })).status, 200)
  assert.equal((await getModelProvider().generateFast(opts)).model, input.model)
})