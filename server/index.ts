import express from 'express'
import cors from 'cors'
import fs from 'node:fs'
import path from 'node:path'
import { timingSafeEqual } from 'node:crypto'
import { z } from 'zod'
import { PROJECT_ROOT, config, ensureRunsRoot, getHealthStatus, redactSecrets } from './config.js'
import { getAgent, loadAgents } from './agents/registry.js'
import { crucibleRag } from './rag/knowledgeBase.js'
import {
  buildPreRunConfirmationPlan,
  clearAgentChat,
  clearRunFromSessions,
  createNewSession,
  deleteSession,
  draftFingerprint,
  executeAndNotifyRun,
  getChatBootstrap,
  handleChatMessage,
  listSessions,
  pushAssistantNotice,
  renameSession,
  resetIntakeSession,
  runProviderReview,
  selectSession,
  setActiveRun,
  updateSessionSettings,
} from './chat.js'
import {
  applyIntakeExtraction,
  createInitialIntakeState,
  type CrucibleBriefDraft,
} from './intake.js'
import { orchestrator } from './orchestrator.js'
import { atomicWriteFileSync, resolveSafeRunPath, runPythonInSandbox } from './sandbox.js'
import { compatibleSettings, providerStatus, selectProvider, testProviderSearch } from './providers.js'
import { checkCompatibleReadiness, testCompatibleConnection } from './compatibleProvider.js'

const PilotUpdateInputSchema = z
  .object({
    invited: z.number().int().min(0).optional(),
    submitted: z.number().int().min(0).optional(),
    landed: z.number().int().min(0).optional(),
    engaged: z.number().int().min(0).optional(),
    tried: z.number().int().min(0).optional(),
    activeDay14: z.number().int().min(0).optional(),
    activeDay30: z.number().int().min(0).optional(),
    paid: z.number().int().min(0).optional(),
    notes: z.string().max(2000).optional(),
  })
  .refine(
    (data) =>
      data.invited !== undefined ||
      data.submitted !== undefined ||
      data.landed !== undefined ||
      data.engaged !== undefined ||
      data.tried !== undefined ||
      data.activeDay14 !== undefined ||
      data.activeDay30 !== undefined ||
      data.paid !== undefined,
    {
      message:
        'At least one observed stage count (invited, landed, engaged, submitted, tried, activeDay14, activeDay30, or paid) is required.',
    },
  )

type PilotUpdateInput = z.infer<typeof PilotUpdateInputSchema>

function buildPilotObservationsPayload(input: PilotUpdateInput): {
  observations?: Record<string, { k: number; n: number }>
  error?: string
} {
  const orderedStages = ['landed', 'engaged', 'submitted', 'tried', 'activeDay14', 'activeDay30', 'paid'] as const
  const presentStages = orderedStages.filter((k) => input[k] !== undefined)

  if (input.invited !== undefined) {
    if (input.invited <= 0) {
      return { error: 'Cohort denominator "invited" must be a positive integer.' }
    }
    if (presentStages.length === 0) {
      return {
        error:
          'Provide at least one outcome stage (landed, engaged, submitted, tried, activeDay14, activeDay30, or paid) alongside "invited".',
      }
    }
    // These are nested milestones on the same journey, not independent lifecycle snapshots.
    let reached: { stage: 'landed' | 'engaged' | 'submitted'; count: number } | undefined
    for (const stage of ['landed', 'engaged', 'submitted'] as const) {
      const count = input[stage]
      if (count === undefined) continue
      if (reached && count > reached.count) {
        return { error: `Observed stage "${stage}" (${count}) cannot exceed "${reached.stage}" (${reached.count}) in the same journey cohort.` }
      }
      reached = { stage, count }
    }
    const observations: Record<string, { k: number; n: number }> = {}
    for (const stage of presentStages) {
      const count = input[stage]!
      if (count > input.invited) {
        return { error: `Observed stage "${stage}" (${count}) cannot exceed "invited" (${input.invited}).` }
      }
      observations[stage] = { k: count, n: input.invited }
    }
    return { observations }
  }

  return { error: 'Include "invited" (total cohort size). Conditional funnel rates cannot update cohort-wide priors.' }
}

const app = express()
app.disable('x-powered-by')
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Referrer-Policy', 'no-referrer')
  res.setHeader('X-Frame-Options', 'SAMEORIGIN')
  next()
})
const ALLOWED_LOCAL_ORIGINS = new Set([
  'http://127.0.0.1:5173',
  'http://localhost:5173',
  `http://127.0.0.1:${config.port}`,
  `http://localhost:${config.port}`,
  `http://${config.host}:${config.port}`,
])
app.use(
  cors({
    origin(origin, callback) {
      // Allow same-origin / non-browser requests (no Origin header) and local studio origins only
      if (!origin || ALLOWED_LOCAL_ORIGINS.has(origin)) {
        callback(null, true)
      } else {
        callback(new Error(`Origin not allowed by local CORS policy: ${origin}`))
      }
    },
  }),
)
app.use(express.json({ limit: '2mb' }))

ensureRunsRoot()
crucibleRag.ensureLoaded()
loadAgents()

// ========================================================================= Health & Config (APP-01, APP-12)
app.get('/api/health', (_req, res) => {
  res.json({
    ...getHealthStatus(),
    ...providerStatus(),
    rag: crucibleRag.getStats(),
    agentCount: loadAgents().length,
    skillCount: loadAgents().reduce((s, a) => s + a.skills.length, 0),
  })
})

// This is a single-user local studio setting, not a public network proxy.
app.post(['/api/provider', '/api/provider/test', '/api/provider/readiness', '/api/provider/search-test'], async (req, res) => {
  const loopback = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress ?? '')
  const origin = req.get('origin')
  const localHost = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(req.get('host') ?? '')
  if (providerStatus().providerSettings !== 'web' || !loopback || !localHost || !origin || !ALLOWED_LOCAL_ORIGINS.has(origin) || !req.is('application/json')) {
    return res.status(403).json({ error: 'Provider settings are available only in the local web studio. In the EXE, use the desktop Settings menu.' })
  }
  try {
    const input = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {}
    const route = req.path.toLowerCase().replace(/\/$/, '')
    if (route.endsWith('/search-test')) return res.json(await testProviderSearch(input))
    if (route.endsWith('/test')) return res.json(await testCompatibleConnection(compatibleSettings(input)))
    if (route.endsWith('/readiness')) {
      const profile = compatibleSettings(input)
      const controller = new AbortController()
      const abort = () => controller.abort()
      res.once('close', abort)
      try {
        const result = await checkCompatibleReadiness(profile, controller.signal)
        if (!controller.signal.aborted) return res.json(result)
        return
      } finally {
        res.off('close', abort)
      }
    }
    return res.json(selectProvider(input))
  } catch (err) {
    return res.status(400).json({ error: err instanceof Error ? err.message : 'Provider settings could not be applied.' })
  }
})

// ========================================================================= Agents & Skills Registry
app.get('/api/agents', (_req, res) => {
  res.json({
    agents: loadAgents(),
  })
})

app.get('/api/agents/:id', (req, res) => {
  const agent = getAgent(req.params.id)
  if (!agent) return res.status(404).json({ error: 'Agent not found' })
  return res.json(agent)
})

// ========================================================================= Crucible Fish RAG API
app.get('/api/rag/stats', (_req, res) => {
  res.json(crucibleRag.getStats())
})

app.get('/api/rag/query', (req, res) => {
  const q = String(req.query.q ?? '').trim()
  const topK = Math.min(20, Math.max(1, Number(req.query.topK ?? 6) || 6))
  const tag = req.query.tag ? String(req.query.tag) : undefined
  if (!q) {
    return res.json({ query: '', results: [], stats: crucibleRag.getStats() })
  }
  const results = crucibleRag.query(q, {
    topK,
    tagBoost: tag ? [tag] : undefined,
  })
  return res.json({ query: q, results })
})

// ========================================================================= Chat, Intake & Delegation API
app.get('/api/chat/state', (req, res) => {
  const sid = typeof req.query.sessionId === 'string' ? req.query.sessionId : undefined
  // Only initial read-only bootstrap may recover a stale sessionStorage selection.
  res.json(getChatBootstrap(sid && listSessions().some(s => s.id === sid) ? sid : undefined))
})

app.use('/api', (req, res, next) => {
  const sid = req.body?.sessionId ?? req.query.sessionId
  if (req.method !== 'GET' && sid !== undefined && !listSessions().some(s => s.id === sid)) {
    return res.status(404).json({ error: 'Session no longer exists. Refresh before continuing.' })
  }
  next()
})

app.post('/api/chat/settings', (req, res) => {
  const { ephemeral, includeMaya, sessionId } = req.body ?? {}
  res.json(updateSessionSettings({ ephemeral, includeMaya }, typeof sessionId === 'string' ? sessionId : undefined))
})

app.get('/api/sessions', (_req, res) => {
  res.json({ sessions: listSessions() })
})

app.post('/api/sessions', (req, res) => {
  const sid = typeof req.body?.sessionId === 'string' ? req.body.sessionId : undefined
  const forceNew = Boolean(req.body?.forceNew)
  res.json(createNewSession(sid, { forceNew }))
})

app.post('/api/sessions/:sessionId/select', (req, res) => {
  try {
    res.json(selectSession(req.params.sessionId))
  } catch (err) {
    res.status(404).json({ error: err instanceof Error ? err.message : String(err) })
  }
})

app.patch('/api/sessions/:sessionId', (req, res) => {
  try {
    const title = String(req.body?.title ?? '')
    const callerSid =
      typeof req.body?.sessionId === 'string'
        ? req.body.sessionId
        : (typeof req.query.sessionId === 'string' ? req.query.sessionId : undefined)
    res.json(renameSession(req.params.sessionId, title, callerSid))
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) })
  }
})

app.delete('/api/sessions/:sessionId', (req, res) => {
  const callerSid =
    typeof req.query.sessionId === 'string'
      ? req.query.sessionId
      : (typeof req.body?.sessionId === 'string' ? req.body.sessionId : undefined)
  res.json(deleteSession(req.params.sessionId, callerSid))
})

app.post('/api/chat/reset-intake', (req, res) => {
  const sid =
    typeof req.body?.sessionId === 'string'
      ? req.body.sessionId
      : (typeof req.query.sessionId === 'string' ? req.query.sessionId : undefined)
  const { sessionId: nextSid } = resetIntakeSession(true, sid)
  res.json(getChatBootstrap(nextSid))
})

app.post('/api/chat/load-demo', (req, res) => {
  // Loads the canonical FixFinder Singapore home-services marketplace example from experimentalcrucible_v2v4!
  const sid =
    typeof req.body?.sessionId === 'string'
      ? req.body.sessionId
      : (typeof req.query.sessionId === 'string' ? req.query.sessionId : undefined)
  const boot = getChatBootstrap(sid)
  const base = createInitialIntakeState(boot.ephemeral, boot.includeMaya)
  const filled = applyIntakeExtraction(base, {
    capturedSections: ['context', 'brief', 'geography', 'marketPricing', 'gtmFriction', 'viability', 'followups', 'scaleCustomization'],
    defaultedNaSections: [],
    updates: {
      mode: 'new_startup',
      websiteUrl: null,
      simulationFrame: 'treated_as_live',
      ideaName: 'FixFinder Singapore',
      coreOffer: 'On-demand verified home-services marketplace matching Singapore homeowners with vetted plumbers, electricians, and aircon techs at transparent upfront quotes.',
      targetUsers: 'Busy HDB and condo households in Singapore needing reliable urgent repairs',
      currentWorkaround: 'Carousell listings, WhatsApp referrals, and calling unknown neighbourhood contractors',
      region: 'Singapore',
      geographyScope: 'city',
      buyer: 'consumer',
      frequency: 'monthly',
      pricingModel: 'commission',
      priceAmount: 120,
      currency: 'SGD',
      currentSpend: 140,
      channel: 'community',
      switching: 'some',
      trustKinds: ['home', 'money'],
      pain: 'high',
      unitEconomics: 'good',
      competition: 'weak',
      regulation: 'some',
      subsidy: false,
      kindSpecificNotes: 'Two-sided supply: needs 25 vetted techs across central/east Singapore; 15% provider commission.',
      adaptiveNotes: 'Home-entry trust and transparent fixed pricing before arrival are the make-or-break hurdles.',
      specialRequests: 'Include HDB vs condo household breakdowns and written-vs-rules coherence audit.',
      profileSize: 1000,
      writtenProfileCount: 20,
      seed: 42,
    },
    userConfirmedLaunch: false,
  })
  filled.draft.coding.pricing = {
    model: 'commission',
    amount: 120,
    takeRate: 15,
    orderValue: 120,
    perMonth: 1,
    feePaidBy: 'provider',
  }
  filled.draft.coding.supply = { needed: 25, atStart: 8, readiness: 'some' }
  // Sync into caller's chat session
  setActiveRun(null, boot.sessionId)
  const st = getChatBootstrap(boot.sessionId)
  Object.assign(st.intake, filled)
  const msg = pushAssistantNotice(
    'tin',
    buildPreRunConfirmationPlan(st.intake) + runProviderReview(st.offlineMode),
    { confirmationGateReady: true, confirmationDraft: draftFingerprint(st.intake, st.offlineMode) },
    boot.sessionId,
  )
  res.json({ sessionId: boot.sessionId, intake: st.intake, assistantMessage: msg })
})

app.post('/api/chat/:agentId/clear', (req, res) => {
  try {
    const sid = typeof req.body?.sessionId === 'string' ? req.body.sessionId : undefined
    if (!sid) return res.status(400).json({ error: 'Select a session before clearing chat.' })
    return res.json(clearAgentChat(req.params.agentId, sid))
  } catch (err) {
    return res.status(404).json({ error: redactSecrets(err instanceof Error ? err.message : String(err)) })
  }
})

app.post('/api/chat/:agentId/message', async (req, res) => {
  try {
    const message = String(req.body?.message ?? '').trim()
    if (!message) return res.status(400).json({ error: 'Message cannot be empty.' })
    const sid = typeof req.body?.sessionId === 'string' ? req.body.sessionId : undefined
    const result = await handleChatMessage(req.params.agentId, message, undefined, sid, undefined, req.body?.confirmationId)
    return res.json(result)
  } catch (err) {
    return res.status(500).json({ error: redactSecrets(err instanceof Error ? err.message : String(err)) })
  }
})

// Real-time NDJSON token stream for instant ChatGPT-style first-token latency
app.post('/api/chat/:agentId/stream', async (req, res) => {
  const message = String(req.body?.message ?? '').trim()
  if (!message) return res.status(400).json({ error: 'Message cannot be empty.' })
  const sid = typeof req.body?.sessionId === 'string' ? req.body.sessionId : undefined

  const abortController = new AbortController()
  const onDisconnect = () => {
    if (!res.writableEnded) {
      abortController.abort()
    }
  }
  res.on('close', onDisconnect)
  req.on('aborted', onDisconnect)

  res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8')
  res.setHeader('Cache-Control', 'no-cache')
  res.setHeader('Connection', 'keep-alive')
  res.flushHeaders()

  try {
    const result = await handleChatMessage(
      req.params.agentId,
      message,
      (visibleText) => {
        if (!res.writableEnded && !abortController.signal.aborted) {
          res.write(JSON.stringify({ type: 'chunk', text: visibleText }) + '\n')
        }
      },
      sid,
      abortController.signal,
      req.body?.confirmationId,
    )
    if (!res.writableEnded && !abortController.signal.aborted) {
      res.write(JSON.stringify({ type: 'done', payload: result }) + '\n')
      res.end()
    }
  } catch (err) {
    if (!res.writableEnded && !abortController.signal.aborted) {
      res.write(JSON.stringify({ type: 'error', source: 'studio', error: 'The studio couldn’t finish this chat turn.' }) + '\n')
      res.end()
    }
  }
})

// ========================================================================= Crucible Runs Orchestration API
app.get('/api/runs', (_req, res) => {
  res.json({ runs: orchestrator.listRuns() })
})

app.post('/api/runs', (req, res) => {
  try {
    if (req.body?.brief !== undefined && (!req.body.brief || typeof req.body.brief !== 'object' || Array.isArray(req.body.brief))) {
      return res.status(400).json({ error: 'The simulation brief must be an object.' })
    }
    if (['ephemeral', 'includeMaya'].some(key => req.body?.[key] !== undefined && typeof req.body[key] !== 'boolean')) {
      return res.status(400).json({ error: 'Ephemeral and Include Maya must be booleans.' })
    }
    const boot = getChatBootstrap(typeof req.body?.sessionId === 'string' ? req.body.sessionId : undefined)
    const bodyBrief = req.body?.brief as Partial<CrucibleBriefDraft> | undefined
    const merged: CrucibleBriefDraft = {
      ...boot.intake.draft,
      ...(bodyBrief ?? {}),
      ephemeral: typeof req.body?.ephemeral === 'boolean' ? req.body.ephemeral : (bodyBrief?.ephemeral ?? boot.ephemeral),
      includeMaya: typeof req.body?.includeMaya === 'boolean' ? req.body.includeMaya : (bodyBrief?.includeMaya ?? boot.includeMaya),
      seed: req.body?.seed !== undefined ? req.body.seed : bodyBrief?.seed !== undefined ? bodyBrief.seed : boot.intake.draft.seed,
    }
    const run = orchestrator.createRun(merged, boot.offlineMode)
    setActiveRun(run.runId, boot.sessionId)
    return res.status(201).json(run)
  } catch (err) {
    return res.status(400).json({ error: redactSecrets(err instanceof Error ? err.message : String(err)) })
  }
})

app.get('/api/runs/:runId', (req, res) => {
  const run = orchestrator.getRun(req.params.runId)
  if (!run) return res.status(404).json({ error: 'Run not found' })
  return res.json(run)
})

// Structured workspace payload powering the interactive Tabbed Results Explorer
app.get('/api/runs/:runId/workspace', (req, res) => {
  try {
    const run = orchestrator.getRun(req.params.runId)
    if (!run) return res.status(404).json({ error: 'Run not found' })
    const runDir = resolveSafeRunPath(config.runsRoot, run.runId)
    const readJson = (name: string) => {
      try {
        const fp = resolveSafeRunPath(runDir, name)
        return fs.existsSync(fp) ? JSON.parse(fs.readFileSync(fp, 'utf-8')) : null
      } catch {
        return null
      }
    }
    const readText = (name: string) => {
      try {
        const fp = resolveSafeRunPath(runDir, name)
        return fs.existsSync(fp) ? fs.readFileSync(fp, 'utf-8') : ''
      } catch {
        return ''
      }
    }
    const brief = readJson('brief.json')
    const pdfFilename =
      run.artifacts.find((a) => a.path.endsWith('_Full_Simulation_Report.pdf'))?.path ||
      run.pdfFilename ||
      run.artifacts.find((a) => a.path.endsWith('_Simulation_Report.pdf'))?.path ||
      run.artifacts.find((a) => a.path.endsWith('.pdf'))?.path ||
      null
    const briefPdfFilename =
      run.artifacts.find((a) => a.path.endsWith('_Brief_Report.pdf'))?.path ||
      run.briefPdfFilename ||
      run.artifacts.find((a) => a.path.endsWith('_Executive_Brief.pdf'))?.path ||
      null
    const charts = run.artifacts
      .filter((a) => a.path.startsWith('charts/') && a.path.endsWith('.png'))
      .map((a) => ({
        name: a.path.replace(/^charts\//, ''),
        url: `/api/runs/${encodeURIComponent(run.runId)}/artifacts/${a.path}`,
      }))

    return res.json({
      runId: run.runId,
      title: run.title,
      status: run.status,
      mode: run.mode,
      seed: run.seed,
      totalTokens: run.totalTokens ?? 0,
      createdAt: run.createdAt,
      verdict: run.verdict,
      qaVerdict: run.qaVerdict,
      pdfFilename,
      pdfUrl: pdfFilename ? `/api/runs/${encodeURIComponent(run.runId)}/artifacts/${encodeURIComponent(pdfFilename)}` : null,
      briefPdfFilename,
      briefPdfUrl: briefPdfFilename ? `/api/runs/${encodeURIComponent(run.runId)}/artifacts/${encodeURIComponent(briefPdfFilename)}` : null,
      brief,
      simResults: readJson('sim_results.json'),
      dataAudit: readJson('data_audit.json'),
      surfaceMap: readJson('surface_map.json'),
      research: readJson('research.json'),
      liveAnalogs: readJson('live_analogs.json'),
      personas: readJson('personas.json') ?? [],
      threads: readJson('threads.json') ?? [],
      reportCopy: readJson('report_copy.json'),
      redTeamAudit: readJson('red_team_audit.json'),
      actionPlan: readJson('action_plan.json'),
      qaReport: readJson('qa_report.json'),
      pilotPosterior: readJson('pilot_posterior.json'),
      critiqueMd: readText('critique.md'),
      pilotPlanMd: readText('pilot_plan.md'),
      gtmPlayMd: readText('gtm_play.md'),
      specialRequestMd: readText('special_request_analysis.md'),
      charts,
    })
  } catch (err) {
    return res.status(500).json({ error: redactSecrets(err instanceof Error ? err.message : String(err)) })
  }
})

app.post('/api/runs/:runId/start', (req, res) => {
  const run = orchestrator.getRun(req.params.runId)
  if (!run) return res.status(404).json({ error: 'Run not found' })
  if (run.status !== 'created') return res.status(409).json({ error: 'Run already started. Resume a failed run instead.' })
  const blocked = orchestrator.executionBlock(run)
  if (blocked) return res.status(409).json({ error: blocked })
  const ownerSessId = getChatBootstrap(typeof req.body?.sessionId === 'string' ? req.body.sessionId : undefined).sessionId
  setActiveRun(run.runId, ownerSessId)
  pushAssistantNotice(
    'tin',
    `Approved — launching Crucible Fish run \`${run.runId}\` (**${run.title}**, seed \`${run.seed}\`, mode \`${run.mode}\`).\n\n` +
    `Waves 1–6 are now running **continuously until complete**. Your verified summary and **\`${run.pdfFilename}\`** will be delivered right here once Tess clears the QA release gate.`,
    { runId: run.runId },
    ownerSessId,
  )
  void executeAndNotifyRun(run.runId, false, ownerSessId)
  return res.json({ started: true, runId: run.runId, status: 'running' })
})

app.post('/api/runs/:runId/resume', (req, res) => {
  const run = orchestrator.getRun(req.params.runId)
  if (!run) return res.status(404).json({ error: 'Run not found' })
  if (run.status !== 'failed' && run.status !== 'cancelled') return res.status(409).json({ error: 'No interrupted checkpoint to resume.' })
  const blocked = orchestrator.executionBlock(run)
  if (blocked) return res.status(409).json({ error: blocked })
  const ownerSid = typeof req.body?.sessionId === 'string' ? req.body.sessionId : undefined
  void executeAndNotifyRun(run.runId, true, ownerSid, true)
  return res.json({ resumed: true, runId: run.runId })
})

app.post('/api/runs/:runId/cancel', (req, res) => {
  const run = orchestrator.getRun(req.params.runId)
  if (!run) return res.status(404).json({ error: 'Run not found' })
  if (run.status !== 'running') return res.status(409).json({ error: 'Only a running simulation can be cancelled.' })
  if (!orchestrator.cancelRun(req.params.runId)) return res.status(409).json({ error: 'Unable to stop the active run.' })
  return res.json({ cancelled: true, checkpointRetained: true, runId: req.params.runId })
})

app.post('/api/runs/:runId/tasks/:taskId/retry', (req, res) => {
  const run = orchestrator.getRun(req.params.runId)
  if (!run) return res.status(404).json({ error: 'Run not found' })
  const task = run.tasks.find((t) => t.id === req.params.taskId)
  if (!task) return res.status(404).json({ error: 'Task not found' })
  if (run.status !== 'failed' || task.status !== 'failed') return res.status(409).json({ error: 'Only failed tasks can be retried.' })
  const blocked = orchestrator.executionBlock(run)
  if (blocked) return res.status(409).json({ error: blocked })
  task.status = 'pending'
  task.error = undefined
  const ownerSid = typeof req.body?.sessionId === 'string' ? req.body.sessionId : undefined
  void executeAndNotifyRun(run.runId, true, ownerSid, task.id === 'w6-qa')
  return res.json({ retrying: true, taskId: task.id })
})

// SSE stream for live UI progress
app.get('/api/runs/:runId/events', (req, res) => {
  const run = orchestrator.getRun(req.params.runId)
  if (!run) return res.status(404).json({ error: 'Run not found' })

  res.setHeader('Content-Type', 'text/event-stream')
  res.setHeader('Cache-Control', 'no-cache')
  res.setHeader('Connection', 'keep-alive')
  res.flushHeaders()

  res.write(`data: ${JSON.stringify({ type: 'state', payload: run })}\n\n`)

  const onEvent = (evt: unknown) => {
    res.write(`data: ${JSON.stringify(evt)}\n\n`)
  }
  orchestrator.on(`run:${run.runId}`, onEvent)

  const keepAlive = setInterval(() => {
    res.write(': ping\n\n')
  }, 15000)

  req.on('close', () => {
    clearInterval(keepAlive)
    orchestrator.off(`run:${run.runId}`, onEvent)
  })
})

// Closed-loop Bayesian pilot calibration endpoints
app.get('/api/runs/:runId/pilot-update', (req, res) => {
  try {
    const run = orchestrator.getRun(req.params.runId)
    if (!run) return res.status(404).json({ error: 'Run not found' })
    const runDir = resolveSafeRunPath(config.runsRoot, run.runId)
    const posteriorPath = resolveSafeRunPath(runDir, 'pilot_posterior.json')
    if (!fs.existsSync(posteriorPath)) {
      return res.json(null)
    }
    const parsed = JSON.parse(fs.readFileSync(posteriorPath, 'utf-8'))
    return res.json(parsed)
  } catch (err) {
    return res.status(500).json({ error: redactSecrets(err instanceof Error ? err.message : String(err)) })
  }
})

const pendingPilotUpdates = new Set<string>()

app.post('/api/runs/:runId/pilot-update', async (req, res) => {
  const runId = req.params.runId
  if (pendingPilotUpdates.has(runId)) {
    return res.status(409).json({ error: 'A pilot update is already running for this run. Try again after it completes.' })
  }
  pendingPilotUpdates.add(runId)
  try {
    const run = orchestrator.getRun(req.params.runId)
    if (!run) return res.status(404).json({ error: 'Run not found' })

    const parsedBody = PilotUpdateInputSchema.safeParse(req.body ?? {})
    if (!parsedBody.success) {
      return res.status(400).json({
        error: parsedBody.error.issues[0]?.message ?? 'Invalid pilot update input.',
        issues: parsedBody.error.issues,
      })
    }

    const runDir = resolveSafeRunPath(config.runsRoot, run.runId)
    const simPath = resolveSafeRunPath(runDir, 'sim_results.json')
    if (!fs.existsSync(simPath)) {
      return res.status(400).json({ error: 'Run does not have sim_results.json yet.' })
    }

    const engineDir = path.join(PROJECT_ROOT, 'server', 'engine')
    for (const helper of ['crucible_common.py', 'crucible_bayesian.py']) {
      const destPath = resolveSafeRunPath(runDir, helper)
      const srcPath = path.join(engineDir, helper)
      if (!fs.existsSync(destPath) && fs.existsSync(srcPath)) {
        atomicWriteFileSync(destPath, fs.readFileSync(srcPath, 'utf-8'))
      }
    }

    const bayesianPath = resolveSafeRunPath(runDir, 'crucible_bayesian.py')
    if (!fs.existsSync(bayesianPath)) {
      return res.status(503).json({ error: 'Bayesian pilot updater (crucible_bayesian.py) is not available.' })
    }

    const obsBuilt = buildPilotObservationsPayload(parsedBody.data)
    if (obsBuilt.error || !obsBuilt.observations) {
      return res.status(400).json({ error: obsBuilt.error ?? 'Could not construct pilot stage observations.' })
    }
    const simulation = JSON.parse(fs.readFileSync(simPath, 'utf8'))
    if (obsBuilt.observations.activeDay30 && (simulation.days !== 30 || !Number.isFinite(simulation.modelA?.day30P50))) {
      return res.status(400).json({ error: 'Day-30 pilot activity requires a 30-day simulation prior.' })
    }
    if (obsBuilt.observations.activeDay14 && !(simulation.days >= 14 && Number.isFinite(simulation.modelA?.day14P50))) {
      return res.status(400).json({ error: 'Day-14 pilot activity requires a simulation covering at least 14 days.' })
    }

    const pilotInputPath = resolveSafeRunPath(runDir, 'pilot_input.json')
    const pilotInputPayload = {
      observations: obsBuilt.observations,
      rawCounts: parsedBody.data,
      ...(parsedBody.data.notes ? { notes: parsedBody.data.notes } : {}),
    }
    atomicWriteFileSync(pilotInputPath, JSON.stringify(pilotInputPayload, null, 2))

    const execRes = await runPythonInSandbox(runDir, 'crucible_bayesian.py', ['pilot_input.json'])
    if (execRes.policyBlocked || execRes.exitCode !== 0) {
      return res.status(500).json({
        error: redactSecrets(execRes.stderr || execRes.stdout || `crucible_bayesian.py failed (exit ${execRes.exitCode})`),
        exitCode: execRes.exitCode,
      })
    }

    const posteriorPath = resolveSafeRunPath(runDir, 'pilot_posterior.json')
    if (!fs.existsSync(posteriorPath)) {
      return res.status(500).json({ error: 'Bayesian updater completed without producing pilot_posterior.json.' })
    }

    const posterior = JSON.parse(fs.readFileSync(posteriorPath, 'utf-8'))
    orchestrator.syncArtifacts(run)
    return res.json(posterior)
  } catch (err) {
    return res.status(500).json({ error: redactSecrets(err instanceof Error ? err.message : String(err)) })
  } finally {
    pendingPilotUpdates.delete(runId)
  }
})

// APP-03: Safe path-checked artifact download / preview
app.get('/api/runs/:runId/artifacts/*artifactPath', (req, res) => {
  try {
    const run = orchestrator.getRun(req.params.runId)
    if (!run) return res.status(404).json({ error: 'Run not found' })
    const rawParam = (req.params as Record<string, string | string[]>).artifactPath
    const relPath = Array.isArray(rawParam) ? rawParam.join('/') : String(rawParam ?? '')
    const runDir = resolveSafeRunPath(config.runsRoot, run.runId)
    const target = resolveSafeRunPath(runDir, relPath)
    if (!fs.existsSync(target) || !fs.statSync(target).isFile()) {
      return res.status(404).json({ error: 'Artifact not found' })
    }
    return res.sendFile(target)
  } catch (err) {
    return res.status(403).json({ error: redactSecrets(err instanceof Error ? err.message : 'Forbidden path') })
  }
})

// APP-04: Purge run folder completely for ephemeral hygiene
app.delete('/api/runs/:runId', (req, res) => {
  try {
    if (!orchestrator.purgeRun(req.params.runId)) return res.status(404).json({ error: 'Run not found' })
    clearRunFromSessions(req.params.runId)
    return res.json({ purged: true, runId: req.params.runId })
  } catch (err) {
    return res.status(400).json({ error: redactSecrets(err instanceof Error ? err.message : String(err)) })
  }
})

async function purgeEphemeralRuns(): Promise<number> {
  const purged = await orchestrator.purgeEphemeralRuns()
  for (const runId of purged) clearRunFromSessions(runId)
  return purged.length
}

// Localhost-only graceful shutdown purge (invoked by Windows Electron before TerminateProcess)
app.post('/api/admin/shutdown-purge', async (req, res) => {
  const addr = req.socket.remoteAddress ?? ''
  const isLocal = addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1'
  const expected = Buffer.from(process.env.CRUCIBLE_SHUTDOWN_TOKEN ?? '')
  const supplied = Buffer.from(req.get('X-Crucible-Shutdown-Token') ?? '')
  if (!isLocal || !expected.length || expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) {
    return res.status(403).json({ error: 'Forbidden: desktop shutdown authorization required' })
  }
  const purgedCount = config.autoPurgeOnClose ? await purgeEphemeralRuns() : 0
  return res.json({ ok: true, autoPurgeOnClose: config.autoPurgeOnClose, purgedCount })
})

// Serve built Vite frontend if dist/ exists (production mode)
const distDir = path.join(PROJECT_ROOT, 'dist')
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir))
  app.get('/{*splat}', (_req, res) => {
    res.sendFile(path.join(distDir, 'index.html'))
  })
}

let autoPurgeWired = false
function wireAutoPurgeOnExit() {
  if (autoPurgeWired || !config.autoPurgeOnClose) return
  autoPurgeWired = true
  const stop = () => { void purgeEphemeralRuns().then(() => process.exit(0), () => process.exit(1)) }
  process.once('SIGINT', stop)
  process.once('SIGTERM', stop)
  process.once('beforeExit', () => {
    void purgeEphemeralRuns().catch(() => {})
  })
}

export function startServer() {
  wireAutoPurgeOnExit()
  return app.listen(config.port, config.host, () => {
    console.log(`[Crucible API] Listening on http://${config.host}:${config.port} | Gemini=${config.hasGeminiKey ? 'CONNECTED' : 'OFFLINE_MODE'} | RAG=${crucibleRag.getStats().chunkCount} chunks | Agents=${loadAgents().length}`)
  })
}

// Only auto-start when run directly (not imported by verify script)
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(PROJECT_ROOT, 'server', 'index.ts')) {
  startServer()
}

export { app }
