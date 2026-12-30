import { createServer, type ServerResponse } from 'node:http'

export const fixtureKey = 'fixture-compatible-run-key'
export const fixtureModel = 'fixture-compatible-run-model'
export const fixtureFastModel = 'fixture-compatible-fast-model'
export const fixtureBrief = 'A laundry pickup service for families called WashLoop in London, using local laundries. Charge GBP 25 per month. Simulate 200 synthetic profiles and 20 written profiles over 30 days.'

const touchpoints = ['Offer', 'Trust proof', 'Booking', 'Follow-up']
const surface = {
  url: null, simulationFrame: 'treated_as_live', capturedAt: '2026-01-01', unitOfAnalysis: 'household',
  domainContextFields: ['propertyType', 'householdSize', 'decisionMaker'],
  segments: touchpoints.map((title, i) => ({ id: `S${i}`, order: i + 1, title, summary: `Walk through ${title.toLowerCase()}.`, trustOrValueHook: `Clear ${title.toLowerCase()}.` })),
  clickableElements: touchpoints.map((label, i) => ({ id: `C${i}`, segmentId: `S${i}`, label, type: 'cta' })),
  features: touchpoints.map((name, i) => ({ id: `F${i}`, segmentId: `S${i}`, name, category: 'core', description: `Review ${name.toLowerCase()}.` })),
  claimsAndTrustAnchors: ['A scheduled pickup shows the price before booking.'],
  gapsOrDisclaimers: ['Test whether customers can change a pickup time.'],
}

const journeyPlan = {
  entry: 'landed', stages: { landed: 'landed', engaged: 'engaged', submitted: 'submitted', returned: 'returned' },
  nodes: ['landed', 'engaged', 'submitted', 'returned'].map((id, i, stages) => ({
    id, label: touchpoints[i], surfaceId: `S${i}`, edges: i === 3 ? [] : [{ to: stages[i + 1], probability: 0.55 }],
  })),
}

function reply(prompt: string): { stage: string; text: string } {
  const json = (stage: string, data: object) => ({ stage, text: JSON.stringify(data) })
  if (prompt === 'Reply with OK.') return { stage: 'probe', text: 'OK' }
  if (prompt.startsWith('For a fictional neighborhood laundry pickup service')) return json('readiness', {
    assumptions: ['Residents can schedule pickup online.'], nextStep: 'Run a small pickup pilot.', confidence: 'assumption',
  })
  if (prompt.startsWith('Synthesize research.json')) {
    const claim = (text: string) => ({ claim: text, sourceName: 'Fixture claim', url: 'https://not-verified.invalid/article', date: '2025-01-02', confidence: 'verified', limitation: 'Not observed in a pilot.' })
    if (prompt.includes('RETRIEVED WEB EXCERPTS:')) return json('research', {
      takeaway: 'Fixture research identifies pickup reliability as a question to test.',
      supportingEvidence: [{ ...claim('Local laundries already offer scheduled pickup in London.'), sourceId: 'S1', quote: 'Local laundries already offer scheduled pickup in London.' }],
      contraryEvidence: [{ ...claim('Existing laundries may already be convenient.'), sourceId: 'S1', quote: 'This quotation does not exist in the retrieved excerpt.' }],
      openGaps: ['Measure how often customers need to move their pickup.'],
      analogs: [
        { company: 'Example Laundry', category: 'Laundry pickup', region: 'London', outcome: 'shut_down', sourceId: 'S2', quote: 'Example Laundry ceased operations after it could not sustain its pickup routes.', outcomeSummary: 'The company shut down.', keyLessonForThisIdea: 'Test unit economics at the route level.' },
        { company: 'Unverified competitor', outcome: 'scaled', sourceId: 'S3', quote: 'Imaginary evidence.' },
      ],
    })
    return json('research', {
      takeaway: 'Fixture research identifies pickup reliability as a question to test.',
      supportingEvidence: [claim('Scheduled pickup could reduce errands.')],
      contraryEvidence: [claim('Existing laundries may already be convenient.')],
      openGaps: ['Measure how often customers need to move their pickup.'],
    })
  }
  if (prompt.startsWith('Build surface_map.json')) return json('surface', surface)
  if (prompt.startsWith('Build blueprint.json')) return json('blueprint', {
    ideaName: 'WashLoop', marketSlice: 'Households in London',
    prioritySegments: ['Core Urban', 'Power User', 'Budget', 'Late Majority'].map(name => ({
      name, share: 0.25, archetype: name, painTrigger: 'No time for errands.', incumbentWorkaround: 'Local laundry', switchingBarrier: 'some',
    })),
    calibratedAssumptions: ['daily_aware_rate', 'daily_try_rate', 'daily_adopt_rate'].map(parameter => ({ parameter, low: 0.04, base: 0.06, high: 0.09, confidence: 'assumption', basis: 'Compare with pilot results.' })),
    cheapestRealityTest: 'Ask customers to book a timed pickup.', journeyPlan,
  })
  if (prompt.startsWith('Fix ONLY the invalid journeyPlan')) return json('journey-repair', { journeyPlan })
  if (prompt.startsWith('Write 4 realistic hyperlocal community threads')) {
    const authors = JSON.parse(prompt.split('\n')[1]) as Array<{ threadId: string; sentiment: string; id: number; name: string }>
    return json('threads', { threads: authors.map((author, i) => ({
      threadId: author.threadId, sentiment: author.sentiment, authorPersonaId: author.id, authorName: author.name,
      round: i ? 2 : 1, channel: 'London neighborhood group', postTitleOrHook: `Fixture thread ${i + 1}`,
      postBody: 'I checked the pickup schedule and the price. My neighbor asked if weekend windows move at short notice.',
      triggeredByFeature: 'Booking', influencedPersonaIds: [i + 6],
    })) })
  }
  if (prompt.startsWith('Generate JSON {"personas"')) {
    const ids = /\(IDs (\d+) to (\d+)\)/.exec(prompt)!
    const first = Number(ids[1])
    return json('personas', { personas: Array.from({ length: Number(ids[2]) - first + 1 }, (_, i) => {
      const id = first + i
      const active = id % 4 === 0
      return {
        id, name: `Fixture Customer ${id}`, locationCity: 'London', occupation: 'Shop worker',
        archetype: id % 2 ? 'PRAGMATIC_URBAN_MAINSTREAM' : 'SKEPTICAL_INCUMBENT_LOYALIST',
        round1Day1Action: 'ADOPT_PASSIVELY', round2Day14Action: active ? 'ADOPT_PASSIVELY' : 'POST_FRICTION_COMPLAINT',
        round3Day30Action: active ? 'CONVERT_TO_PAID' : 'INFLUENCED_TO_CHURN',
        round3Day30ReactionNote: active ? 'Fixture customer kept the regular pickup.' : 'Fixture customer returned to a familiar shop.',
        mostHatedFeature: 'Pickup timing', favoriteFeature: 'Upfront price',
        willingnessToPayMonthlyUsdDay14: 15, willingnessToPayMonthlyUsdDay30: active ? 20 : 5,
        surfaceInteraction: { segmentsRead: ['S0', 'S1'], clickedElements: active ? ['C0'] : [] },
      }
    }) })
  }
  if (prompt.startsWith('Return strict JSON for a crisp executive Red-Team Audit')) return json('critique', {
    headline: 'Fixture critique: verify repeat pickup before expanding.',
    coreBet: 'Households want a predictable pickup.', competingHypothesis: 'People stick with local shops.',
    hiddenAssumptions: ['Timing', 'Trust', 'Price'].map(assumption => ({ assumption, ifWrong: 'Fewer bookings.', earlySignal: 'Cancelled bookings.' })),
    cognitiveTraps: ['Do not confuse interest with usage.', 'Do not extrapolate beyond the pilot.'],
    discriminatingTest: 'Offer a regular pickup and measure rebooking.', whatTestWontProve: 'It will not prove broad demand.',
  })
  if (prompt.startsWith('Return strict JSON for the ONE canonical')) return json('pilot', {
    recommendation: 'Fixture pilot: measure rebooking.', mondayAction: 'Recruit households who already use a laundry service.',
    phases: ['Prepare', 'Run the pilot', 'Review', 'Follow up'].map(title => ({ title, owner: 'Founder', goal: 'Record completed pickups.' })),
  })
  if (prompt.startsWith('Create report_copy.json')) return json('copy', {
    executiveHeadline: 'Fixture report: test pickup reliability before scaling.',
    keyTakeaways: ['Start with regular users.', 'Measure schedule changes.', 'Track completed repeat pickups.'],
    provenanceNote: 'The model and written profiles are synthetic.', nextStepCallout: 'Pilot a small recurring route.',
  })
  if (prompt.startsWith('Draft a tight, actionable Go-To-Market')) return { stage: 'gtm', text: '# Fixture messaging test\nCompare scheduled pickups with the current workaround. All drafts remain unsent.' }
  if (prompt.startsWith('The user submitted a custom Special Request')) return { stage: 'special', text: '## Fixture special request\nMeasure repeated pickups and schedule changes.' }
  if (prompt.startsWith('Founder asks you:')) return { stage: 'interview', text: 'Fixture interview: I need a pickup time I can count on.' }
  if (prompt.startsWith('Delegated request from')) return { stage: 'delegation', text: 'Fixture specialist: compare existing laundry routines.' }
  return { stage: 'chat', text: 'Fixture Tin: compare the planned pickup with the existing laundry routine.' }
}

function event(res: ServerResponse, data: object | '[DONE]') {
  res.write(`data: ${typeof data === 'string' ? data : JSON.stringify(data)}\n\n`)
}

export function makeCompatibleRunProvider() {
  const requests: Array<{ protocol: 'openai' | 'anthropic'; stage: string; stream: boolean; model: string; subject?: string }> = []
  const server = createServer(async (req, res) => {
    try {
      const anthropic = req.url === '/v1/messages'
      const responses = req.url === '/v1/responses'
      if (req.method !== 'POST' || (!anthropic && !responses && req.url !== '/v1/chat/completions')) return res.writeHead(404).end()
      if (anthropic ? req.headers['x-api-key'] !== fixtureKey || req.headers['anthropic-version'] !== '2023-06-01'
        : req.headers.authorization !== `Bearer ${fixtureKey}`) return res.writeHead(401).end()
      let raw = ''
      for await (const part of req) raw += part
      const body = JSON.parse(raw)
      if (body.model !== fixtureModel && body.model !== fixtureFastModel) return res.writeHead(404).end()
      const native = responses ? 'openai-responses' : body.plugins ? 'openrouter-plugin' : body.tools ? 'anthropic-server-tool' : undefined
      if (native) {
        const prompt = responses ? body.input : body.messages.at(-1).content
        if (typeof prompt !== 'string' || prompt.includes(fixtureKey)
          || (responses && (body.tools[0]?.type !== 'web_search' || body.store !== false))
          || (anthropic && (body.tools[0]?.type !== 'web_search_20250305' || body.tools[0]?.max_uses !== 3))
          || (body.plugins && body.plugins[0]?.id !== 'web')) return res.writeHead(400).end()
        requests.push({ protocol: anthropic ? 'anthropic' : 'openai', stage: native, stream: false, model: body.model })
        const text = 'Local laundries already offer scheduled pickup in London.'
        const closed = 'Example Laundry ceased operations after it could not sustain its pickup routes.'
        const market = { url: 'https://evidence.example/market', title: 'Laundry market brief' }
        const closure = { url: 'https://evidence.example/closure', title: 'Example Laundry closing notice' }
        const usage = { input_tokens: 10, output_tokens: 6 }
        res.setHeader('Content-Type', 'application/json')
        return res.end(JSON.stringify(responses ? { status: 'completed', output: [
          { type: 'web_search_call', status: 'completed' },
          { type: 'message', role: 'assistant', content: [
            { type: 'output_text', text, annotations: [{ type: 'url_citation', ...market, start_index: 0, end_index: text.length }] },
            { type: 'output_text', text: closed, annotations: [{ type: 'url_citation', ...closure, start_index: 0, end_index: closed.length }] },
          ] },
        ], usage } : anthropic ? { content: [
          { type: 'server_tool_use', name: 'web_search', id: 'srvtool_1' },
          { type: 'web_search_tool_result', tool_use_id: 'srvtool_1', content: [market, closure].map(source => ({ type: 'web_search_result', ...source })) },
          { type: 'text', text, citations: [{ type: 'web_search_result_location', ...market, cited_text: text }, { type: 'web_search_result_location', ...closure, cited_text: closed }] },
        ], usage } : { choices: [{ message: { content: text, annotations: [
          { type: 'url_citation', url_citation: { ...market, content: text } },
          { type: 'url_citation', url_citation: { ...closure, content: closed } },
        ] }, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 6, total_tokens: 16 } }))
      }
      const { stage, text } = reply(body.messages.at(-1).content)
      const instruction = anthropic ? body.system : body.messages.find((message: { role: string }) => message.role === 'system')?.content
      const subject = typeof instruction === 'string' ? /Approved study subject: ("(?:[^"\\]|\\.)*")/.exec(instruction)?.[1] : undefined
      requests.push({ protocol: anthropic ? 'anthropic' : 'openai', stage, stream: body.stream, model: body.model, subject: subject && JSON.parse(subject) })
      if (body.stream) {
        res.writeHead(200, { 'Content-Type': 'text/event-stream' })
        const chunks = [text.slice(0, 18), text.slice(18)]
        if (anthropic) {
          event(res, { type: 'message_start', message: { usage: { input_tokens: 10 } } })
          for (const delta of chunks) event(res, { type: 'content_block_delta', delta: { type: 'text_delta', text: delta } })
          event(res, { type: 'message_delta', usage: { output_tokens: 6 } })
          event(res, { type: 'message_stop' })
        } else {
          for (const content of chunks) event(res, { choices: [{ delta: { content } }] })
          event(res, { choices: [{ finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 6, total_tokens: 16 } })
          event(res, '[DONE]')
        }
        return res.end()
      }
      res.setHeader('Content-Type', 'application/json')
      return res.end(JSON.stringify(anthropic
        ? { content: [{ type: 'text', text }], usage: { input_tokens: 10, output_tokens: 6 } }
        : { choices: [{ message: { content: text }, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 6, total_tokens: 16 } }))
    } catch {
      if (!res.headersSent) res.writeHead(500)
      res.end()
    }
  })
  return { server, requests }
}