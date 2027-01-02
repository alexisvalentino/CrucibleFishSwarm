import '../scripts/isolatedRuns.js'
import assert from 'node:assert/strict'
import { it } from 'node:test'
import { compileSearchResearch, type SearchExcerpt } from '../server/orchestrator.js'
import { normalizeCompatibleResearch } from '../server/orchestrator.js'
import { nativeSearchFor, parseCompatibleProvider, retrieveNativeResearch } from '../server/compatibleProvider.js'
import { getModelProvider, runProviderBinding, selectProvider } from '../server/providers.js'

const sources: SearchExcerpt[] = [
  { id: 'S1', title: 'Market brief', url: 'https://evidence.example/market', excerpt: 'Scheduled pickup services reduce errands for London households.' },
  { id: 'S2', title: 'Closure notice', url: 'https://evidence.example/closure', excerpt: 'Example Laundry ceased operations after route costs increased.' },
]

it('accepts web claims only when the model quote matches a retrieved excerpt', () => {
  const compiled = compileSearchResearch({
    takeaway: 'Test pickup reliability.',
    supportingEvidence: [{ claim: 'Pickup reduces errands.', limitation: 'Estimate.', sourceId: 'S1', quote: sources[0].excerpt }],
    contraryEvidence: [{ claim: 'Existing routes may be convenient.', limitation: 'Estimate.', sourceId: 'S1', quote: 'Invented quote not in excerpt.' }],
    openGaps: ['Pilot required.'],
    analogs: [{ company: 'Example Laundry', category: 'laundry', region: 'London', outcome: 'shut_down', outcomeSummary: 'Closed.', keyLessonForThisIdea: 'Test routes.', sourceId: 'S2', quote: sources[1].excerpt },
      { company: 'Unverified Laundry', category: 'laundry', region: 'London', outcome: 'scaled', outcomeSummary: 'Unknown.', keyLessonForThisIdea: 'Unknown.', sourceId: 'S2', quote: 'Invented quote.' }],
  }, sources, 'London', '2026-12-29')
  assert.ok(compiled)
  assert.equal(compiled!.research.provenance, 'APP_WEB_SEARCH')
  assert.equal(compiled!.research.supportingEvidence[0].url, sources[0].url)
  assert.equal(compiled!.research.contraryEvidence[0].url, 'unverified')
  assert.deepEqual(compiled!.analogs?.analogs.map(a => a.company), ['Example Laundry'])
})

it('keeps compatible research explicitly unverified without web evidence', () => {
  const result = normalizeCompatibleResearch({
    takeaway: 'A hypothesis.', supportingEvidence: [{ claim: 'Could help.', limitation: 'Needs test.' }],
    contraryEvidence: [{ claim: 'Could fail.', limitation: 'Needs test.' }], openGaps: [],
  }, 'London', '2026-12-29')
  assert.equal(result.provenance, 'LOCAL_RESEARCH')
  assert.equal(result.supportingEvidence[0].confidence, 'unverified_assumption')
  assert.equal(result.supportingEvidence[0].url, 'unverified')
})

const profile = { mode: 'openai-compatible' as const, baseUrl: 'http://127.0.0.1:9/v1', model: 'fixture-model', apiKey: 'fixture-model-secret', searchEnabled: true, nativeSearch: 'openai-responses' as const }

it('uses official native search in Automatic mode and does not guess a custom gateway capability', () => {
  const parsed = (baseUrl: string, mode = 'openai-compatible', extra = {}) => parseCompatibleProvider({ ...profile, baseUrl, mode, nativeSearch: 'auto', ...extra })
  assert.equal(nativeSearchFor(parsed('https://api.openai.com/v1')), 'openai-responses')
  assert.equal(nativeSearchFor(parsed('https://api.anthropic.com/v1', 'anthropic-compatible')), 'anthropic-server-tool')
  assert.equal(nativeSearchFor(parsed('https://openrouter.ai/api/v1')), 'openrouter-plugin')
  assert.equal(nativeSearchFor(parsed('https://api.openai.com/v1', undefined, { searchApiKey: 'fixture-brave-secret' })), 'openai-responses')
  assert.equal(nativeSearchFor(parsed('https://edo.iwhalecloud.com/dmpp/ai/llmProxy/openai', undefined, { searchApiKey: 'fixture-brave-secret' })), undefined)
  assert.equal(nativeSearchFor(parsed('https://api.openai.com.example/v1')), undefined)
  assert.equal(nativeSearchFor(parsed('https://edo.iwhalecloud.com/dmpp/ai/llmProxy/anthropic', 'anthropic-compatible')), undefined)
  assert.throws(() => parseCompatibleProvider({ ...profile, mode: 'anthropic-compatible' }), /matches your model provider/)
})

it('does not trust a naked model URL and does not follow citation URLs', async (t) => {
  const url = 'https://evidence.example/market'
  const finding = 'A supplier publishes scheduled pickup rates in London.'
  const marker = ` ([source](${url}))`
  const text = `- ${finding}${marker}`
  const citation = { type: 'url_citation', title: 'Supplier', url, start_index: text.indexOf(marker) + 1, end_index: text.length }
  let completedSearch = false
  const fetch = t.mock.method(globalThis, 'fetch', async (input: string, init: RequestInit) => {
    assert.equal(input, `${profile.baseUrl}/responses`)
    assert.equal(init.redirect, 'manual')
    assert.doesNotMatch(String(init.body), /fixture-model-secret/)
    return Response.json({ output: [
      { type: 'web_search_call', status: completedSearch ? 'completed' : 'failed' },
      { type: 'message', role: 'assistant', content: [{ type: 'output_text', text, annotations: [citation] }] },
    ], usage: { input_tokens: 10, output_tokens: 8 } })
  })
  const usage: number[] = []
  const options = { budget: { beforeRequest: () => {}, recordUsage: (tokens: number) => usage.push(tokens) } }
  assert.deepEqual((await retrieveNativeResearch(profile, `Laundry ${profile.apiKey}`, 'London', options)).sources, [])
  completedSearch = true
  assert.deepEqual((await retrieveNativeResearch(profile, 'Laundry', 'London', options)).sources, [
    { id: 'S1', title: 'Supplier', url, excerpt: finding, kind: 'provider_finding' },
  ])
  assert.deepEqual(usage, [18, 18])
  const aborted = AbortSignal.abort(new Error('Cancelled test'))
  await assert.rejects(retrieveNativeResearch(profile, 'Laundry', 'London', { signal: aborted }), /Cancelled test/)
  assert.equal(fetch.mock.callCount(), 2)
})

it('falls back to the configured Brave key without changing the captured provider or reusing an old search binding', async (t) => {
  t.after(() => selectProvider({ mode: 'offline', forgetProvider: profile.mode }))
  const searchApiKey = 'fixture-brave-secret'
  const fetch = t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    const headers = new Headers(init.headers)
    if (url === `${profile.baseUrl}/responses`) {
      assert.equal(headers.get('authorization'), `Bearer ${profile.apiKey}`)
      assert.equal(headers.get('x-subscription-token'), null)
      return new Response(null, { status: 503 })
    }
    assert.equal(url, 'https://api.search.brave.com/res/v1/web/search')
    assert.equal(headers.get('authorization'), null)
    assert.equal(headers.get('x-subscription-token'), searchApiKey)
    return Response.json({ web: { results: [{ title: 'Supplier', url: sources[0].url, description: sources[0].excerpt }] } })
  })
  selectProvider({ ...profile, searchApiKey })
  const active = getModelProvider()
  const nativeBinding = runProviderBinding(false, active)
  selectProvider({ ...profile, nativeSearch: 'auto', searchApiKey })
  assert.notEqual(nativeBinding.revision, runProviderBinding(false).revision)
  assert.match(nativeBinding.searchLabel ?? '', /OpenAI web search with Brave Search fallback/)
  let notices = 0
  const result = await active.researchSearch!('Laundry', 'London', {}, () => notices++)
  assert.deepEqual(result.sources, [{ ...sources[0], title: 'Supplier' }])
  assert.equal(notices, 1)
  assert.equal(fetch.mock.callCount(), 3)
  selectProvider({ ...profile, searchEnabled: false })
  assert.equal(getModelProvider().researchSearch, undefined)
})