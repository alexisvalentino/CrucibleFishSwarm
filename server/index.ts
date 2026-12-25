import express from 'express'
import cors from 'cors'
import fs from 'node:fs'
import path from 'node:path'
import { PROJECT_ROOT, config, ensureRunsRoot, getHealthStatus, redactSecrets } from './config.js'
import { getAgent, loadAgents } from './agents/registry.js'
import { crucibleRag } from './rag/knowledgeBase.js'
import {
  buildPreRunConfirmationPlan,
  clearAgentChat,
  createNewSession,
  deleteSession,
  getChatBootstrap,
  handleChatMessage,
  listSessions,
  pushAssistantNotice,
  renameSession,
  resetIntakeSession,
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
import { resolveSafeRunPath } from './sandbox.js'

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
    rag: crucibleRag.getStats(),
    agentCount: loadAgents().length,
    skillCount: loadAgents().reduce((s, a) => s + a.skills.length, 0),
  })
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
app.get('/api/chat/state', (_req, res) => {
  res.json(getChatBootstrap())
})

app.post('/api/chat/settings', (req, res) => {
  const { ephemeral, includeMaya } = req.body ?? {}
  res.json(updateSessionSettings({ ephemeral, includeMaya }))
})

app.get('/api/sessions', (_req, res) => {
  res.json({ sessions: listSessions() })
})

app.post('/api/sessions', (_req, res) => {
  res.json(createNewSession())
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
    res.json(renameSession(req.params.sessionId, title))
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) })
  }
})

app.delete('/api/sessions/:sessionId', (req, res) => {
  res.json(deleteSession(req.params.sessionId))
})

app.post('/api/chat/reset-intake', (_req, res) => {
  resetIntakeSession(true)
  res.json(getChatBootstrap())
})

app.post('/api/chat/load-demo', (_req, res) => {
  // Loads the canonical FixFinder Singapore home-services marketplace example from experimentalcrucible_v2v4!
  const boot = getChatBootstrap()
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
  // Sync into chat store
  const st = getChatBootstrap()
  Object.assign(st.intake, filled)
  const msg = pushAssistantNotice(
    'tin',
    buildPreRunConfirmationPlan(st.intake),
    { confirmationGateReady: true },
  )
  res.json({ intake: st.intake, assistantMessage: msg })
})

app.post('/api/chat/:agentId/clear', (req, res) => {
  try {
    return res.json(clearAgentChat(req.params.agentId))
  } catch (err) {
    return res.status(404).json({ error: redactSecrets(err instanceof Error ? err.message : String(err)) })
  }
})

app.post('/api/chat/:agentId/message', async (req, res) => {
  try {
    const message = String(req.body?.message ?? '').trim()
    if (!message) return res.status(400).json({ error: 'Message cannot be empty.' })
    const result = await handleChatMessage(req.params.agentId, message)
    return res.json(result)
  } catch (err) {
    return res.status(500).json({ error: redactSecrets(err instanceof Error ? err.message : String(err)) })
  }
})

// Real-time NDJSON token stream for instant ChatGPT-style first-token latency
app.post('/api/chat/:agentId/stream', async (req, res) => {
  const message = String(req.body?.message ?? '').trim()
  if (!message) return res.status(400).json({ error: 'Message cannot be empty.' })

  res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8')
  res.setHeader('Cache-Control', 'no-cache')
  res.setHeader('Connection', 'keep-alive')
  res.flushHeaders()

  try {
    const result = await handleChatMessage(req.params.agentId, message, (visibleText) => {
      res.write(JSON.stringify({ type: 'chunk', text: visibleText }) + '\n')
    })
    res.write(JSON.stringify({ type: 'done', payload: result }) + '\n')
    res.end()
  } catch (err) {
    res.write(JSON.stringify({ type: 'error', error: redactSecrets(err instanceof Error ? err.message : String(err)) }) + '\n')
    res.end()
  }
})

// ========================================================================= Crucible Runs Orchestration API
app.get('/api/runs', (_req, res) => {
  res.json({ runs: orchestrator.listRuns() })
})

app.post('/api/runs', (req, res) => {
  try {
    const boot = getChatBootstrap()
    const bodyBrief = req.body?.brief as Partial<CrucibleBriefDraft> | undefined
    const merged: CrucibleBriefDraft = {
      ...boot.intake.draft,
      ...(bodyBrief ?? {}),
      ephemeral: typeof req.body?.ephemeral === 'boolean' ? req.body.ephemeral : (bodyBrief?.ephemeral ?? boot.ephemeral),
      includeMaya: typeof req.body?.includeMaya === 'boolean' ? req.body.includeMaya : (bodyBrief?.includeMaya ?? boot.includeMaya),
      seed: Number(req.body?.seed ?? bodyBrief?.seed ?? boot.intake.draft.seed ?? 20261204),
    }
    const run = orchestrator.createRun(merged)
    setActiveRun(run.runId)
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
  const ownerSessId = getChatBootstrap().sessionId
  setActiveRun(run.runId, ownerSessId)
  pushAssistantNotice(
    'tin',
    `Approved — launching Crucible Fish run \`${run.runId}\` (**${run.title}**, seed \`${run.seed}\`, mode \`${run.mode}\`).\n\n` +
    `Waves 1–6 are now running **continuously until complete**. Your verified summary and **\`${run.pdfFilename}\`** will be delivered right here once Tess clears the QA release gate.`,
    { runId: run.runId },
    ownerSessId,
  )
  void orchestrator.executeRun(run.runId, false).then((finished) => {
    if (finished.status === 'completed' && finished.finalSummary) {
      const chartUrls = finished.artifacts
        .filter((a) => a.path.startsWith('charts/') && a.path.endsWith('.png'))
        .map((a) => `/api/runs/${encodeURIComponent(finished.runId)}/artifacts/${a.path}`)
      const briefFile =
        finished.briefPdfFilename ||
        finished.artifacts.find((a) => a.path.endsWith('_Brief_Report.pdf'))?.path ||
        finished.artifacts.find((a) => a.path.endsWith('_Executive_Brief.pdf'))?.path
      pushAssistantNotice(
        'tin',
        finished.finalSummary,
        {
          runId: finished.runId,
          pdfUrl: `/api/runs/${encodeURIComponent(finished.runId)}/artifacts/${encodeURIComponent(finished.pdfFilename)}`,
          pdfFilename: finished.pdfFilename,
          briefPdfUrl: briefFile ? `/api/runs/${encodeURIComponent(finished.runId)}/artifacts/${encodeURIComponent(briefFile)}` : undefined,
          briefPdfFilename: briefFile,
          chartUrls,
        },
        ownerSessId,
      )
    }
  })
  return res.json({ started: true, runId: run.runId, status: 'running' })
})

app.post('/api/runs/:runId/resume', (req, res) => {
  const run = orchestrator.getRun(req.params.runId)
  if (!run) return res.status(404).json({ error: 'Run not found' })
  void orchestrator.executeRun(run.runId, true)
  return res.json({ resumed: true, runId: run.runId })
})

app.post('/api/runs/:runId/cancel', (req, res) => {
  const purgedCount = orchestrator.cancelActiveRunsOnly(req.params.runId)
  const latestCompleted = orchestrator.listRuns().find((r) => r.status === 'completed')
  setActiveRun(latestCompleted ? latestCompleted.runId : null)
  resetIntakeSession(false)
  return res.json({ cancelled: true, clearedRuns: purgedCount, runId: req.params.runId })
})

app.post('/api/runs/:runId/tasks/:taskId/retry', (req, res) => {
  const run = orchestrator.getRun(req.params.runId)
  if (!run) return res.status(404).json({ error: 'Run not found' })
  const task = run.tasks.find((t) => t.id === req.params.taskId)
  if (!task) return res.status(404).json({ error: 'Task not found' })
  task.status = 'pending'
  task.error = undefined
  void orchestrator.executeRun(run.runId, true)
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
    orchestrator.purgeRun(req.params.runId)
    return res.json({ purged: true, runId: req.params.runId })
  } catch (err) {
    return res.status(400).json({ error: redactSecrets(err instanceof Error ? err.message : String(err)) })
  }
})

// Serve built Vite frontend if dist/ exists (production mode)
const distDir = path.join(PROJECT_ROOT, 'dist')
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir))
  app.get('/{*splat}', (_req, res) => {
    res.sendFile(path.join(distDir, 'index.html'))
  })
}

export function startServer() {
  return app.listen(config.port, config.host, () => {
    console.log(`[Crucible API] Listening on http://${config.host}:${config.port} | Gemini=${config.hasGeminiKey ? 'CONNECTED' : 'OFFLINE_MODE'} | RAG=${crucibleRag.getStats().chunkCount} chunks | Agents=${loadAgents().length}`)
  })
}

// Only auto-start when run directly (not imported by verify script)
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(PROJECT_ROOT, 'server', 'index.ts')) {
  startServer()
}

export { app }
