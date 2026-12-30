import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { config, redactSecrets } from './config.js'
import { buildAgentSystemInstruction, getAgent, loadAgents } from './agents/registry.js'
import { crucibleRag, type RagSearchResult } from './rag/knowledgeBase.js'
import { GeminiBillingError } from './geminiClient.js'
import { describeRunProvider, getModelProvider, runProviderBinding } from './providers.js'
import {
  INTAKE_SECTIONS,
  acceptWebsiteSnapshot,
  adaptiveIntakeQuestion,
  applyIntakeExtraction,
  createInitialIntakeState,
  describePricing,
  formatPreRunSummaryFallback,
  getMissingSections,
  heuristicExtractIntake,
  isExplicitLaunchConfirmation,
  isNoisyIdeaName,
  isReRunOrChangeRequest,
  revenueClarification,
  sanitizeIntakePatch,
  type IntakeState,
} from './intake.js'
import { inspectPublicWebsite } from './websiteInspector.js'
import { orchestrator, type AgentChatterEvent } from './orchestrator.js'
import { atomicWriteFileSync, resolveSafeRunPath } from './sandbox.js'

export interface DelegationReply {
  fromAgentId: string
  toAgentId: string
  toAgentName: string
  toAgentRole: string
  toAgentAvatar: string
  task: string
  reply: string
  ragSources: Array<{ id: string; heading: string; docTitle: string; score: number }>
  timestamp: string
}

export interface ChatMessage {
  id: string
  agentId: string
  role: 'user' | 'assistant' | 'system'
  senderName: string
  senderAvatar?: string
  content: string
  timestamp: string
  ragSources?: Array<{ id: string; heading: string; docTitle: string; score: number }>
  delegations?: DelegationReply[]
  runId?: string
  pdfUrl?: string
  pdfFilename?: string
  briefPdfUrl?: string
  briefPdfFilename?: string
  chartUrls?: string[]
  confirmationGateReady?: boolean
  confirmationDraft?: string
  intakeFollowUp?: boolean
  qaVerdict?: string
  wave?: number
  badgeLabel?: string
  kind?: 'dispatch' | 'deliverable' | 'handoff'
}

export function userFacingProviderError(error: unknown): string {
  if (error instanceof GeminiBillingError) return 'Gemini API credits are exhausted. Switch to a compatible backup in Provider settings, type `/offline` to use the local engine, or top up your credits and try again.'
  const message = (error instanceof Error ? error.message : String(error ?? '')).replace(/\s+/g, ' ').slice(0, 240)
  if (/timed out|timeout/i.test(message)) return 'The selected model timed out before it finished. Try again, choose a faster model, or switch to Gemini for the most reliable run.'
  if (/401|403|api key|permission|unauthori[sz]ed/i.test(message)) return 'The selected model rejected the request. Check the API key, model ID, endpoint permissions, or switch to Gemini.'
  if (/404|model.*(unavailable|not found)|not found/i.test(message)) return 'The selected model or endpoint was not found. Check the base URL and model ID, or switch to Gemini.'
  if (/429|rate limit|quota|credits|billing/i.test(message)) return 'The selected model is rate-limited or out of quota. Wait and retry, choose another model, or switch to Gemini.'
  if (/output limit|no text|invalid API response|structured output/i.test(message)) return 'The selected model could not return the required response. Try a model with more output capacity or switch to Gemini.'
  return 'The selected model could not complete this request. Check Provider settings and try again, or switch to Gemini.'
}

export interface SavedSessionSummary {
  id: string
  title: string
  createdAt: string
  updatedAt: string
  activeRunId: string | null
  runStatus: 'draft' | 'running' | 'completed' | 'failed' | 'cancelled'
  verdict?: string
  pdfFilename?: string
  messageCount: number
}

interface ChatSessionStore {
  offlineMode: boolean
  id: string
  title: string
  titleOverride?: boolean
  createdAt: string
  updatedAt: string
  ephemeral: boolean
  includeMaya: boolean
  activeRunId: string | null
  intake: IntakeState
  threads: Map<string, ChatMessage[]>
}

const SESSIONS_DIR = path.join(config.runsRoot, '_sessions')

function ensureSessionsDir() {
  fs.mkdirSync(SESSIONS_DIR, { recursive: true })
}

function makeWelcomeMessages(): Map<string, ChatMessage[]> {
  const threads = new Map<string, ChatMessage[]>()
  const now = new Date().toISOString()

  for (const agent of loadAgents()) {
    const isTin = agent.id === 'tin'
    threads.set(agent.id, [
      {
        id: crypto.randomUUID(),
        agentId: agent.id,
        role: 'assistant',
        senderName: agent.name,
        senderAvatar: agent.avatar,
        timestamp: now,
        content: isTin
          ? `Hey — I'm **Tin**, your Chief of Staff for **Crucible Fish** multi-agent simulations.\n\n` +
            `Drop any **startup idea, product concept, one-line brain-dump, or public URL** below. Following the Crucible Fish Playbook (indexed in our live RAG), I'll guide you through our **8-section adaptive intake** (2–3 quick questions per turn) before pausing at the **Confirmation Gate** and dispatching our 9 core specialists (**Quinn, Milo, Edie, Ada, Vera, Sage, Clem, Nico, Tess** + optional **Maya**) across Waves 0–6.\n\n` +
            `You can also mention any teammate like \`@Quinn\` or \`@Sage\` for live delegation, click any bot on the left to chat directly, or type \`help\` for Crucible commands.`
          : `Hi — I'm **${agent.name}** (${agent.role}).\n\n` +
            `${agent.summary}\n\n` +
            `**Sole Purpose:** Dedicated exclusively to fulfilling **Crucible Fish simulations and runs**.\n` +
            `**Crucible Role:** ${agent.waveRole}\n` +
            `**Installed Skills (${agent.skills.length}):** ${agent.skills.map((s) => `\`${s.slug}\``).join(', ')}\n\n` +
            `Ask me anything related to your active Crucible brief, assumptions, artifacts, or wave deliverables, reference \`@Teammate\` to coordinate with another specialist, or message **Tin** to launch a new simulation run.`,
      },
    ])
  }
  return threads
}

function createBlankSessionRecord(ephemeral = config.ephemeralDefault, includeMaya = false): ChatSessionStore {
  const now = new Date().toISOString()
  return {
    id: `sess-${now.replace(/[-:T.Z]/g, '').slice(0, 14)}-${crypto.randomBytes(2).toString('hex')}`,
    title: 'New simulation',
    createdAt: now,
    updatedAt: now,
    ephemeral,
    includeMaya,
    activeRunId: null,
    offlineMode: false,
    intake: createInitialIntakeState(ephemeral, includeMaya),
    threads: makeWelcomeMessages(),
  }
}

function persistSession(sess: ChatSessionStore) {
  try {
    ensureSessionsDir()
    sess.updatedAt = new Date().toISOString()
    const threadsObj: Record<string, ChatMessage[]> = {}
    for (const [k, v] of sess.threads.entries()) threadsObj[k] = v
    const payload = {
      id: sess.id,
      title: sess.title,
      titleOverride: sess.titleOverride,
      createdAt: sess.createdAt,
      updatedAt: sess.updatedAt,
      ephemeral: sess.ephemeral,
      includeMaya: sess.includeMaya,
      activeRunId: sess.activeRunId,
      offlineMode: sess.offlineMode,
      intake: sess.intake,
      threads: threadsObj,
    }
    atomicWriteFileSync(path.join(SESSIONS_DIR, `${sess.id}.json`), JSON.stringify(payload, null, 2))
  } catch {
    // Non-fatal persistence error
  }
}

function backfillRunThreadsIfMissing(sess: ChatSessionStore, run: import('./orchestrator.js').CrucibleRunState) {
  const runDir = path.join(config.runsRoot, run.runId)
  const readJsonSafe = <T,>(rel: string): T | null => {
    try {
      const fp = path.join(runDir, rel)
      return fs.existsSync(fp) ? (JSON.parse(fs.readFileSync(fp, 'utf-8')) as T) : null
    } catch {
      return null
    }
  }
  const readTextSafe = (rel: string): string => {
    try {
      const fp = path.join(runDir, rel)
      return fs.existsSync(fp) ? fs.readFileSync(fp, 'utf-8') : ''
    } catch {
      return ''
    }
  }

  let changed = false

  // 1. Backfill Tin's brief context if Tin only has welcome + finalSummary (pre-session adopted run)
  const tinThread = sess.threads.get('tin') ?? []
  const hasTinBrief = tinThread.some((m) => m.role === 'user' || m.badgeLabel === 'Wave 0 · Brief Locked')
  if (!hasTinBrief && run.brief) {
    const b = run.brief
    const briefCard: ChatMessage = {
      id: `backfill-tin-brief-${run.runId}`,
      agentId: 'tin',
      role: 'assistant',
      senderName: 'Tin',
      senderAvatar: '/avatars/tin.png',
      wave: 0,
      kind: 'dispatch',
      badgeLabel: 'Wave 0 · Brief Locked',
      timestamp: run.createdAt,
      runId: run.runId,
      content:
        `**Restored Crucible Brief — ${b.ideaName || run.title}**\n\n` +
        `- **Core Offer:** ${b.coreOffer || 'Captured in run'}\n` +
        `- **Target Users:** ${b.targetUsers || b.coding?.buyer || 'Target audience'}\n` +
        `- **Geography:** ${b.region || 'Target market'} · **Scale:** Rules \`${b.rulesProfiles || 400}\`, Study \`${b.profileSize || 400}\`, Written \`${b.writtenProfileCount || 100}\` · **Seed:** \`${run.seed}\`\n` +
        (b.websiteUrl ? `- **URL:** ${b.websiteUrl}\n` : '') +
        (b.specialRequests && b.specialRequests.toLowerCase() !== 'none' ? `- **Special Requests:** ${b.specialRequests}\n` : ''),
    }
    const insertIdx = tinThread.length > 0 ? 1 : 0
    tinThread.splice(insertIdx, 0, briefCard)
    sess.threads.set('tin', tinThread)
    changed = true
  }

  // 2. Backfill every specialist's thread from saved handoffs + actual run artifacts if only the welcome message exists
  const handoffs = run.handoffs ?? []
  const byTarget = new Map<string, typeof handoffs>()
  for (const h of handoffs) {
    if (h.toAgentId === 'tin') continue
    if (!byTarget.has(h.toAgentId)) byTarget.set(h.toAgentId, [])
    byTarget.get(h.toAgentId)!.push(h)
  }

  const deliverableFor = (agentId: string): { wave: number; badge: string; content: string } | null => {
    if (agentId === 'quinn') {
      const r = readJsonSafe<{ takeaway?: string; supportingEvidence?: Array<{ claim: string; sourceName: string; date: string }>; contraryEvidence?: Array<{ claim: string; sourceName: string; date: string }> }>('research.json')
      if (!r) return null
      return {
        wave: 1,
        badge: 'Wave 1 · Delivered research.json',
        content:
          `**Completed dated market research (\`research.json\`).**\n\n` +
          `- **Takeaway:** ${r.takeaway ?? 'Compiled supporting & contrary evidence.'}\n` +
          `- **Evidence:** ${r.supportingEvidence?.length ?? 0} supporting · ${r.contraryEvidence?.length ?? 0} contrary citations.`,
      }
    }
    if (agentId === 'milo') {
      const s = readJsonSafe<{ segments?: unknown[]; clickableElements?: unknown[]; features?: unknown[] }>('surface_map.json')
      const bp = readJsonSafe<{ prioritySegments?: Array<{ name: string; share: number }>; cheapestRealityTest?: string }>('blueprint.json')
      if (!s && !bp) return null
      return {
        wave: 2,
        badge: 'Wave 1–2 · Delivered surface_map.json & blueprint.json',
        content:
          `**Completed surface teardown & simulation blueprint.**\n\n` +
          (s ? `- **Surface Map:** ${s.segments?.length ?? 0} segments, ${s.clickableElements?.length ?? 0} clickables, ${s.features?.length ?? 0} tracked features.\n` : '') +
          (bp?.prioritySegments ? `- **Priority Segments:** ${bp.prioritySegments.map((p) => `${p.name} (${Math.round(p.share * 100)}%)`).join(' · ')}\n` : '') +
          (bp?.cheapestRealityTest ? `- **Cheapest Reality Test:** ${bp.cheapestRealityTest}` : ''),
      }
    }
    if (agentId === 'edie') {
      const ps = readJsonSafe<unknown[]>('personas.json')
      const th = readJsonSafe<unknown[]>('threads.json')
      if (!ps) return null
      return {
        wave: 3,
        badge: 'Wave 3 · Delivered personas.json & threads.json',
        content: `**Authored ${ps.length} unique customer profiles (\`personas.json\`) and ${th?.length ?? 0} hyperlocal community threads (\`threads.json\`), plus executive report copy (\`report_copy.json\`).**`,
      }
    }
    if (agentId === 'ada') {
      const sim = readJsonSafe<{ modelA?: { action?: string; horizonDays?: number; day30P50?: number; day14P50?: number | null }; modelB?: { profileSize?: number }; modelC?: { fittedCases?: number; verdict?: string; probability?: number } }>('sim_results.json')
      if (!sim?.modelA) return null
      const horizon = sim.modelA.horizonDays ?? 30
      const day14Part = sim.modelA.day14P50 != null ? ` · Day-14 P50 \`${(sim.modelA.day14P50 * 100).toFixed(1)}%\`` : ''
      const pdfFile = run.pdfFilename || run.artifacts.find((a) => a.path.endsWith('.pdf'))?.path || 'Simulation_Report.pdf'
      return {
        wave: 4,
        badge: 'Wave 4–5 · Simulation, Charts & PDF Built',
        content:
          `**Completed deterministic sandbox simulation (\`sim_results.json\`), charts, and \`${pdfFile}\`.**\n\n` +
          `- **Rules Action (\`SIMULATED\`):** **${sim.modelA.action}**${day14Part} · Day-${horizon} P50 \`${((sim.modelA.day30P50 ?? 0) * 100).toFixed(1)}%\`\n` +
          `- **Adaptive Cohort:** \`${(sim.modelB?.profileSize ?? 0).toLocaleString()}\` profiles\n` +
          (sim.modelC ? `- **${sim.modelC.fittedCases ? `${sim.modelC.fittedCases.toLocaleString()}-Case ` : ''}Historical Check (\`FITTED\`):** **${sim.modelC.verdict}** (p=${sim.modelC.probability})` : ''),
      }
    }
    if (agentId === 'vera') {
      const da = readJsonSafe<{ checks?: Array<{ id: string; passed: boolean }>; writtenSummary?: { day30Active?: number; total?: number; gapVsRulesPts?: number } }>('data_audit.json')
      if (!da) return null
      const passed = da.checks?.filter((c) => c.passed).length ?? 0
      return {
        wave: 4,
        badge: 'Wave 4 · Delivered data_audit.json & verified_tables.md',
        content:
          `**Completed quantitative audit (\`data_audit.json\`) & single-source-of-truth \`verified_tables.md\`.**\n\n` +
          `- **Audit Checks:** ${passed}/${da.checks?.length ?? 0} passed\n` +
          (da.writtenSummary ? `- **Written Day-30:** ${da.writtenSummary.day30Active}/${da.writtenSummary.total} active (gap vs rules: ${da.writtenSummary.gapVsRulesPts == null ? 'N/A' : `${da.writtenSummary.gapVsRulesPts} pts`}).` : ''),
      }
    }
    if (agentId === 'sage') {
      const md = readTextSafe('critique.md')
      if (!md) return null
      return { wave: 5, badge: 'Wave 5 · Delivered critique.md', content: md.slice(0, 1400) + (md.length > 1400 ? '\n\n*(Full critique available in Artifacts → `critique.md` and the PDF report.)*' : '') }
    }
    if (agentId === 'clem') {
      const md = readTextSafe('pilot_plan.md')
      if (!md) return null
      return { wave: 5, badge: 'Wave 5 · Delivered pilot_plan.md', content: md.slice(0, 1400) + (md.length > 1400 ? '\n\n*(Full 4-phase pilot plan available in Artifacts → `pilot_plan.md` and the PDF report.)*' : '') }
    }
    if (agentId === 'nico') {
      const md = readTextSafe('PDF_LAYOUT_SPEC.md')
      if (!md) return null
      return { wave: 5, badge: 'Wave 5 · Delivered PDF_LAYOUT_SPEC.md', content: `**Published executive PDF design spec (\`PDF_LAYOUT_SPEC.md\`) and light-editorial chart system.**` }
    }
    if (agentId === 'maya') {
      const md = readTextSafe('gtm_play.md')
      if (!md) return null
      return { wave: 5, badge: 'Wave 5 · Delivered gtm_play.md', content: md.slice(0, 1200) }
    }
    if (agentId === 'tess') {
      const qa = readJsonSafe<{ verdict?: string; checks?: Array<{ passed: boolean }>; caveats?: string[] }>('qa_report.json')
      if (!qa) return null
      const passCnt = qa.checks?.filter((c) => c.passed).length ?? 0
      return {
        wave: 6,
        badge: `Wave 6 · QA ${qa.verdict ?? 'VERIFIED'}`,
        content:
          `**QA Release Gate Verdict: \`${qa.verdict ?? 'VERIFIED'}\`** (${passCnt}/${qa.checks?.length ?? 0} automated checks passed).\n\n` +
          (qa.caveats && qa.caveats.length > 0 ? `- **Caveats:** ${qa.caveats.join(' | ')}` : ''),
      }
    }
    return null
  }

  for (const agent of loadAgents()) {
    if (agent.id === 'tin') continue
    const list = sess.threads.get(agent.id) ?? []
    if (list.length > 1) continue // Already has real persisted chatter — leave untouched!
    const incoming = byTarget.get(agent.id) ?? []
    const deliv = deliverableFor(agent.id)
    if (incoming.length === 0 && !deliv) continue

    for (const h of incoming) {
      list.push({
        id: `backfill-h-${h.id}`,
        agentId: agent.id,
        role: 'user',
        senderName: h.fromName,
        senderAvatar: h.fromAvatar,
        wave: h.wave,
        kind: h.fromAgentId === 'tin' ? 'dispatch' : 'handoff',
        badgeLabel: `Wave ${h.wave} · ${h.fromAgentId === 'tin' ? 'Dispatch from Tin' : `Handoff from ${h.fromName}`}`,
        content: h.summary + (h.artifacts.length > 0 ? `\n\n**Attached Artifacts:** ${h.artifacts.map((a) => `\`${a}\``).join(', ')}` : ''),
        timestamp: h.timestamp,
        runId: run.runId,
      })
    }
    if (deliv) {
      list.push({
        id: `backfill-d-${agent.id}-${run.runId}`,
        agentId: agent.id,
        role: 'assistant',
        senderName: agent.name,
        senderAvatar: agent.avatar,
        wave: deliv.wave,
        kind: 'deliverable',
        badgeLabel: deliv.badge,
        content: deliv.content,
        timestamp: run.updatedAt,
        runId: run.runId,
      })
    }
    sess.threads.set(agent.id, list)
    changed = true
  }

  if (changed) persistSession(sess)
}

function hydrateSessionsFromDisk(): Map<string, ChatSessionStore> {
  const map = new Map<string, ChatSessionStore>()
  ensureSessionsDir()

  // 1. Load saved session JSON files
  for (const entry of fs.readdirSync(SESSIONS_DIR, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith('.json')) continue
    try {
      const raw = JSON.parse(fs.readFileSync(path.join(SESSIONS_DIR, entry.name), 'utf-8')) as {
        id: string
        title: string
        titleOverride?: boolean
        createdAt: string
        updatedAt: string
        ephemeral: boolean
        includeMaya: boolean
        activeRunId: string | null
        offlineMode?: boolean
        intake: IntakeState
        threads: Record<string, ChatMessage[]>
      }
      if (!raw?.id) continue
      const threads = new Map<string, ChatMessage[]>()
      const welcome = makeWelcomeMessages()
      for (const [agentId, defaultMsgs] of welcome.entries()) {
        threads.set(agentId, Array.isArray(raw.threads?.[agentId]) ? raw.threads[agentId] : defaultMsgs)
      }
      map.set(raw.id, {
        id: raw.id,
        title: raw.title || 'Untitled simulation',
        titleOverride: raw.titleOverride === true,
        createdAt: raw.createdAt || new Date().toISOString(),
        updatedAt: raw.updatedAt || raw.createdAt || new Date().toISOString(),
        ephemeral: Boolean(raw.ephemeral ?? config.ephemeralDefault),
        includeMaya: Boolean(raw.includeMaya ?? false),
        activeRunId: raw.activeRunId ?? null,
        offlineMode: raw.offlineMode === true,
        intake: raw.intake ?? createInitialIntakeState(Boolean(raw.ephemeral), Boolean(raw.includeMaya)),
        threads,
      })
    } catch {
      // Ignore corrupt session file
    }
  }

  // 2. Auto-adopt any saved run folder on disk that isn't yet linked to a session
  const linkedRunIds = new Set(Array.from(map.values()).map((s) => s.activeRunId).filter(Boolean))
  for (const run of orchestrator.listRuns()) {
    if (linkedRunIds.has(run.runId)) continue
    const adopted = createBlankSessionRecord(run.ephemeral, run.includeMaya)
    adopted.id = `sess-${run.runId}`
    adopted.title = run.title || run.runId
    adopted.createdAt = run.createdAt
    adopted.updatedAt = run.updatedAt
    adopted.activeRunId = run.runId
    if (run.brief) adopted.intake.draft = structuredClone(run.brief)
    if (run.finalSummary) {
      const pdfFile =
        run.artifacts.find((a) => a.path.endsWith('_Full_Simulation_Report.pdf'))?.path ||
        run.pdfFilename ||
        run.artifacts.find((a) => a.path.endsWith('_Simulation_Report.pdf'))?.path ||
        run.artifacts.find((a) => a.path.endsWith('.pdf'))?.path ||
        'Full_Simulation_Report.pdf'
      const briefFile =
        run.artifacts.find((a) => a.path.endsWith('_Brief_Report.pdf'))?.path ||
        run.briefPdfFilename ||
        run.artifacts.find((a) => a.path.endsWith('_Executive_Brief.pdf'))?.path
      const chartUrls = run.artifacts
        .filter((a) => a.path.startsWith('charts/') && a.path.endsWith('.png'))
        .map((a) => `/api/runs/${encodeURIComponent(run.runId)}/artifacts/${a.path}`)
      adopted.threads.get('tin')?.push({
        id: crypto.randomUUID(),
        agentId: 'tin',
        role: 'assistant',
        senderName: 'Tin',
        senderAvatar: '/avatars/tin.png',
        content: run.finalSummary,
        qaVerdict: run.qaVerdict,
        timestamp: run.updatedAt,
        runId: run.runId,
        pdfUrl: `/api/runs/${encodeURIComponent(run.runId)}/artifacts/${encodeURIComponent(pdfFile)}`,
        pdfFilename: pdfFile,
        briefPdfUrl: briefFile ? `/api/runs/${encodeURIComponent(run.runId)}/artifacts/${encodeURIComponent(briefFile)}` : undefined,
        briefPdfFilename: briefFile,
        chartUrls,
      })
    }
    map.set(adopted.id, adopted)
    backfillRunThreadsIfMissing(adopted, run)
    persistSession(adopted)
  }

  // Also backfill any previously adopted session whose specialist threads were empty before this upgrade
  for (const sess of map.values()) {
    if (sess.activeRunId) {
      const r = orchestrator.getRun(sess.activeRunId)
      if (r && r.status === 'completed') backfillRunThreadsIfMissing(sess, r)
    }
  }

  if (map.size === 0) {
    const fresh = createBlankSessionRecord()
    map.set(fresh.id, fresh)
    persistSession(fresh)
  }
  return map
}

const sessions = hydrateSessionsFromDisk()
let store: ChatSessionStore = Array.from(sessions.values()).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0]

function resolveSession(sessionId?: string): ChatSessionStore {
  if (sessionId === undefined) return store
  const sess = sessions.get(sessionId)
  if (!sess) throw new Error('Session no longer exists. Refresh before continuing.')
  return sess
}

function findSessionForRun(runId: string): ChatSessionStore | undefined {
  for (const s of sessions.values()) {
    if (s.activeRunId === runId) return s
  }
  // A subsequent launch can replace activeRunId before the earlier run finishes.
  return Array.from(sessions.values()).find(s => s.threads.get('tin')?.some(m => m.runId === runId))
}

function summarizeSession(sess: ChatSessionStore): SavedSessionSummary {
  const linkedRun = sess.activeRunId ? orchestrator.getRun(sess.activeRunId) : undefined
  const tinMsgs = sess.threads.get('tin') ?? []
  const userMsgs = tinMsgs.filter((m) => m.role === 'user').length
  return {
    id: sess.id,
    title:
      (sess.titleOverride ? sess.title : '') ||
      linkedRun?.title ||
      (!isNoisyIdeaName(sess.intake.draft.ideaName) ? sess.intake.draft.ideaName : '') ||
      'New simulation',
    createdAt: sess.createdAt,
    updatedAt: linkedRun?.updatedAt && linkedRun.updatedAt > sess.updatedAt ? linkedRun.updatedAt : sess.updatedAt,
    activeRunId: linkedRun ? linkedRun.runId : sess.activeRunId,
    runStatus: linkedRun ? (linkedRun.status === 'created' ? 'running' : linkedRun.status) : 'draft',
    verdict: linkedRun?.verdict,
    pdfFilename: linkedRun?.pdfFilename,
    messageCount: userMsgs,
  }
}

export function listSessions(): SavedSessionSummary[] {
  return Array.from(sessions.values())
    .map(summarizeSession)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
}

// Mirror every live Waves 1–6 specialist dispatch, deliverable & peer handoff into the EXACT owning session!
orchestrator.on('agentChatter', (evt: AgentChatterEvent) => {
  const targetSess = findSessionForRun(evt.runId)
  if (!targetSess) return
  const list = targetSess.threads.get(evt.threadAgentId) ?? []
  if (!list.some((m) => m.id === evt.id)) {
    list.push({
      id: evt.id,
      agentId: evt.threadAgentId,
      role: evt.role,
      senderName: evt.senderName,
      senderAvatar: evt.senderAvatar,
      content: evt.content,
      timestamp: evt.timestamp,
      runId: evt.runId,
      wave: evt.wave,
      badgeLabel: evt.badgeLabel,
      kind: evt.kind,
    })
    targetSess.threads.set(evt.threadAgentId, list)
    persistSession(targetSess)
  }
})

export function getChatBootstrap(sessionId?: string) {
  const sess = resolveSession(sessionId)
  const threadsObj: Record<string, ChatMessage[]> = {}
  for (const [k, v] of sess.threads.entries()) threadsObj[k] = v
  return {
    sessionId: sess.id,
    sessionTitle: summarizeSession(sess).title,
    sessions: listSessions(),
    ephemeral: sess.ephemeral,
    includeMaya: sess.includeMaya,
    offlineMode: sess.offlineMode,
    activeRunId: sess.activeRunId,
    intake: sess.intake,
    intakeSections: INTAKE_SECTIONS,
    threads: threadsObj,
  }
}

export function createNewSession(sessionId?: string, opts?: { forceNew?: boolean }) {
  // Always persist current session first so its full chat + run stay safely saved
  const current = resolveSession(sessionId)
  persistSession(current)

  // If caller's session is already a completely blank draft with 0 user messages and no run, reuse it cleanly
  const curTin = current.threads.get('tin') ?? []
  const isBlankDraft = !current.activeRunId && curTin.filter((m) => m.role === 'user').length === 0
  if (!opts?.forceNew && isBlankDraft) {
    current.intake = createInitialIntakeState(current.ephemeral, current.includeMaya)
    persistSession(current)
    return getChatBootstrap(current.id)
  }

  const fresh = createBlankSessionRecord(current.ephemeral, current.includeMaya)
  sessions.set(fresh.id, fresh)
  store = fresh
  persistSession(fresh)
  return getChatBootstrap(fresh.id)
}

export function selectSession(sessionId: string) {
  const target = sessions.get(sessionId)
  if (!target) throw new Error(`Session not found: ${sessionId}`)
  persistSession(store)
  store = target
  if (target.activeRunId) {
    const r = orchestrator.getRun(target.activeRunId)
    if (r && r.status === 'completed') backfillRunThreadsIfMissing(target, r)
  }
  return getChatBootstrap(target.id)
}

export function renameSession(sessionId: string, title: string, callerSessionId?: string) {
  const target = sessions.get(sessionId)
  if (!target) throw new Error(`Session not found: ${sessionId}`)
  const clean = title.trim().slice(0, 100)
  if (!clean) throw new Error('Title cannot be empty')
  target.title = clean
  target.titleOverride = true
  target.updatedAt = new Date().toISOString()
  if (target.activeRunId) {
    orchestrator.renameRun(target.activeRunId, clean)
  }
  persistSession(target)
  return getChatBootstrap(callerSessionId)
}

export function deleteSession(sessionId: string, callerSessionId?: string) {
  const target = sessions.get(sessionId)
  if (!target) return getChatBootstrap(callerSessionId)

  // Delete ONLY this session's linked run folder & abort if running (preserves all other saved runs!)
  if (target.activeRunId) {
    orchestrator.purgeRun(target.activeRunId)
  }
  sessions.delete(sessionId)
  try {
    const fp = path.join(SESSIONS_DIR, `${sessionId}.json`)
    if (fs.existsSync(fp)) fs.rmSync(fp, { force: true })
  } catch {
    // ignore
  }

  if (store.id === sessionId || sessions.size === 0 || !sessions.has(store.id)) {
    const remaining = Array.from(sessions.values()).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    if (remaining.length > 0) {
      store = remaining[0]
    } else {
      const fresh = createBlankSessionRecord(config.ephemeralDefault, false)
      sessions.set(fresh.id, fresh)
      store = fresh
      persistSession(fresh)
    }
  }

  const nextSessionId =
    callerSessionId && callerSessionId !== sessionId && sessions.has(callerSessionId)
      ? callerSessionId
      : store.id
  return getChatBootstrap(nextSessionId)
}

export function clearRunFromSessions(runId: string): void {
  for (const sess of sessions.values()) {
    if (sess.activeRunId === runId) {
      sess.activeRunId = null
      persistSession(sess)
    }
  }
}

export function updateSessionSettings(patch: { ephemeral?: boolean; includeMaya?: boolean }, sessionId?: string) {
  const sess = resolveSession(sessionId)
  if (typeof patch.ephemeral === 'boolean') {
    sess.ephemeral = patch.ephemeral
    sess.intake.draft.ephemeral = patch.ephemeral
  }
  if (typeof patch.includeMaya === 'boolean') {
    sess.includeMaya = patch.includeMaya
    sess.intake.draft.includeMaya = patch.includeMaya
  }
  persistSession(sess)
  return {
    ephemeral: sess.ephemeral,
    includeMaya: sess.includeMaya,
    intake: sess.intake,
  }
}

export function resetIntakeSession(
  preserveHistory = true,
  sessionId?: string,
): { intake: IntakeState; sessionId: string } {
  if (preserveHistory) {
    const boot = createNewSession(sessionId)
    return { intake: boot.intake, sessionId: boot.sessionId }
  }
  const sess = resolveSession(sessionId)
  sess.intake = createInitialIntakeState(sess.ephemeral, sess.includeMaya)
  sess.activeRunId = null
  persistSession(sess)
  return { intake: sess.intake, sessionId: sess.id }
}

export function clearAgentChat(agentId: string, sessionId?: string) {
  const sess = resolveSession(sessionId)
  const agent = getAgent(agentId)
  if (!agent) throw new Error(`Unknown agent: ${agentId}`)
  if (agent.id === 'tin') {
    // Clearing Tin's chat deletes ONLY the targeted session & its linked run (preserves all other saved runs!)
    return deleteSession(sess.id, sess.id)
  }
  // Clearing a specialist clears only that specialist's thread inside the targeted session
  sess.threads.set(agent.id, [])
  persistSession(sess)
  return getChatBootstrap(sess.id)
}

export function setActiveRun(runId: string | null, sessionId?: string) {
  const target = resolveSession(sessionId)
  target.activeRunId = runId
  if (runId) {
    const run = orchestrator.getRun(runId)
    if (run?.title && !target.titleOverride) target.title = run.title
    // Once a run is launched/linked, exit confirmation-gate mode and clear old launch buttons
    target.intake.reRunRequested = false
    target.intake.confirmed = false
    const tinThread = target.threads.get('tin')
    if (tinThread) {
      for (const m of tinThread) {
        if (m.confirmationGateReady) m.confirmationGateReady = false
      }
    }
  }
  persistSession(target)
}

export function pushAssistantNotice(
  agentId: string,
  content: string,
  extra?: Partial<ChatMessage>,
  sessionId?: string,
) {
  const targetSess = sessionId !== undefined ? resolveSession(sessionId) : (extra?.runId ? findSessionForRun(extra.runId) : store)
  if (!targetSess) throw new Error('Run has no owning session.')
  const agent = getAgent(agentId)
  const list = targetSess.threads.get(agentId) ?? []
  const msg: ChatMessage = {
    id: crypto.randomUUID(),
    agentId,
    role: 'assistant',
    senderName: agent?.name ?? agentId,
    senderAvatar: agent?.avatar,
    content,
    timestamp: new Date().toISOString(),
    ...extra,
  }
  list.push(msg)
  targetSess.threads.set(agentId, list)
  persistSession(targetSess)
  return msg
}

export async function executeAndNotifyRun(runId: string, resume: boolean, ownerId?: string, repairReport = false) {
  const owner = findSessionForRun(runId) ?? (ownerId ? resolveSession(ownerId) : undefined)
  let finished
  try {
    finished = await orchestrator.executeRun(runId, resume, repairReport)
  } catch (error) {
    if (owner && sessions.has(owner.id)) {
      const notice = pushAssistantNotice('tin', `### Model request failed\n\n${userFacingProviderError(error)}`, { runId }, owner.id)
      orchestrator.emit(`run:${runId}`, { type: 'chat_update', payload: { threadAgentId: 'tin', message: notice } })
    }
    throw error
  }
  if (!owner || !sessions.has(owner.id) || !finished.finalSummary || !orchestrator.getRun(runId)) return
  if (finished.status !== 'completed' && finished.qaVerdict !== 'REWORK REQUIRED') return
  const thread = owner.threads.get('tin') ?? []
  if (thread.some(m => m.runId === runId && m.pdfUrl && m.content === finished.finalSummary)) return
  const base = `/api/runs/${encodeURIComponent(runId)}/artifacts/`
  const brief = finished.briefPdfFilename || finished.artifacts.find(a => /_(Brief_Report|Executive_Brief)\.pdf$/.test(a.path))?.path
  const notice = pushAssistantNotice('tin', finished.finalSummary, {
    runId,
    pdfUrl: base + encodeURIComponent(finished.pdfFilename),
    pdfFilename: finished.pdfFilename,
    briefPdfUrl: brief ? base + encodeURIComponent(brief) : undefined,
    briefPdfFilename: brief,
    qaVerdict: finished.qaVerdict,
    chartUrls: finished.artifacts.filter(a => a.path.startsWith('charts/') && a.path.endsWith('.png')).map(a => base + a.path),
  }, owner.id)
  // The last state event may have reached the browser before the card existed.
  orchestrator.emit(`run:${runId}`, { type: 'chat_update', payload: { threadAgentId: 'tin', message: notice } })
}

export function draftFingerprint(state: IntakeState, offlineMode = false, provider = getModelProvider()) {
  return crypto.createHash('sha256').update(JSON.stringify([
    state.draft, offlineMode, state.inputSources, state.revenueChoice, runProviderBinding(offlineMode, provider).revision,
  ])).digest('hex')
}

export function runProviderReview(offlineMode = false, provider = getModelProvider()) {
  return `\n\n**Run provider:** ${describeRunProvider(runProviderBinding(offlineMode, provider))}\n`
}

function summarizeRag(results: RagSearchResult[]) {
  return results.map((r) => ({
    id: r.id,
    heading: r.heading,
    docTitle: r.docTitle,
    score: r.score,
  }))
}

function extractMentionedAgents(text: string, excludeId: string): string[] {
  const all = loadAgents()
  const found = new Set<string>()
  const rx = /@([a-zA-Z]+)/g
  let m: RegExpExecArray | null
  while ((m = rx.exec(text)) !== null) {
    const token = m[1].toLowerCase()
    const match = all.find((a) => a.id === token || a.name.toLowerCase() === token)
    if (match && match.id !== excludeId) found.add(match.id)
  }
  return Array.from(found)
}

function parseControlBlocks(raw: string): {
  cleanText: string
  requests: Array<{ agentId: string; task: string }>
  intakePatch: Record<string, unknown> | null
} {
  const requests: Array<{ agentId: string; task: string }> = []
  let intakePatch: Record<string, unknown> | null = null

  const cleanText = raw
    .replace(/```delegate\s*([\s\S]*?)```/gi, (_, jsonBody: string) => {
      try {
        const arr = JSON.parse(jsonBody.trim())
        if (Array.isArray(arr)) {
          for (const item of arr) {
            if (item && typeof item.agentId === 'string' && typeof item.task === 'string') {
              requests.push({ agentId: item.agentId.toLowerCase(), task: item.task.trim() })
            }
          }
        }
      } catch {
        // ignore malformed block
      }
      return ''
    })
    .replace(/```intake_state\s*([\s\S]*?)```/gi, (_, jsonBody: string) => {
      try {
        const parsed = JSON.parse(jsonBody.trim())
        if (parsed && typeof parsed === 'object') intakePatch = parsed as Record<string, unknown>
      } catch {
        // ignore malformed block
      }
      return ''
    })
    .trim()

  return { cleanText, requests, intakePatch }
}

function buildActiveRunContext(sess: ChatSessionStore = store): string {
  const lines: string[] = []
  const missing = getMissingSections(sess.intake)
  const activeRun = sess.activeRunId ? orchestrator.getRun(sess.activeRunId) : null
  const inPostRunQa = Boolean(
    activeRun &&
      (activeRun.status === 'completed' || activeRun.status === 'running') &&
      !sess.intake.reRunRequested,
  )

  lines.push(`Intake progress: ${8 - missing.length}/8 sections fulfilled.`)
  lines.push(
    `Missing sections: ${
      missing.map((m) => `${m.number}. ${m.title}`).join(', ') ||
      (inPostRunQa ? 'NONE (run active/completed — Post-Run Q&A Mode)' : 'NONE (ready for Confirmation Gate)')
    }`,
  )
  lines.push(`Current intake draft: ${JSON.stringify(sess.intake.draft)}`)
  const subject = (inPostRunQa ? activeRun?.brief.ideaName : sess.intake.draft.ideaName) ?? ''
  if (!isNoisyIdeaName(subject)) {
    lines.push(`Study subject: ${JSON.stringify(subject)}. Use this name when referring to the studied product or service.`)
  }

  if (activeRun) {
    lines.push(
      `Active Crucible Run: ${activeRun.runId} | Status: ${activeRun.status} | Wave: ${activeRun.currentWave}/6 | Verdict: ${activeRun.verdict ?? 'pending'} | QA: ${activeRun.qaVerdict ?? 'pending'}`,
    )
    if (activeRun.finalSummary) lines.push(`Run Summary:\n${activeRun.finalSummary}`)

    // Load verified run artifacts so Tin & specialists can answer deep continuous follow-up questions accurately
    if (activeRun.status === 'completed') {
      try {
        const runDir = resolveSafeRunPath(config.runsRoot, activeRun.runId)
        const readClip = (rel: string, maxChars: number): string => {
          try {
            const fp = resolveSafeRunPath(runDir, rel)
            if (!fs.existsSync(fp)) return ''
            return fs.readFileSync(fp, 'utf-8').slice(0, maxChars)
          } catch {
            return ''
          }
        }
        const tables = readClip('verified_tables.md', 3200)
        if (tables) lines.push(`\nVerified Audit & Simulation Tables (verified_tables.md):\n${tables}`)
        const critique = readClip('critique.md', 1200)
        if (critique) lines.push(`\nRed-Team Critique Excerpt (critique.md):\n${critique}`)
        const pilot = readClip('pilot_plan.md', 1200)
        if (pilot) lines.push(`\nAction & Pilot Plan Excerpt (pilot_plan.md):\n${pilot}`)
        const analogs = readClip('live_analogs.json', 1000)
        if (analogs) lines.push(`\nLive Web Industry Analogs Excerpt:\n${analogs}`)
      } catch {
        // ignore if ephemeral run folder was already purged
      }
    }
  }
  return lines.join('\n')
}

async function runSingleSpecialistReply(
  fromAgentId: string,
  targetAgentId: string,
  task: string,
  sess: ChatSessionStore = store,
  provider: ReturnType<typeof getModelProvider>,
): Promise<DelegationReply> {
  const target = getAgent(targetAgentId)
  if (!target) {
    throw new Error(`Unknown teammate: ${targetAgentId}`)
  }

  const tagBoostMap: Record<string, string[]> = {
    quinn: ['qa-audit', 'limits-safety'],
    milo: ['surface', 'rules-engine'],
    edie: ['personas'],
    ada: ['rules-engine', 'adaptive-study', 'charts-pdf'],
    vera: ['qa-audit', 'rules-engine'],
    sage: ['limits-safety', 'qa-audit'],
    clem: ['pilot-plan'],
    nico: ['charts-pdf'],
    tess: ['qa-audit'],
    maya: ['pilot-plan', 'personas'],
    tin: ['intake', 'swarm-waves'],
  }

  const ragHits = crucibleRag.query(`${target.role} ${task}`, {
    topK: 4,
    tagBoost: tagBoostMap[target.id] ?? ['general'],
  })

  let replyText = ''
  if (provider.live && !sess.offlineMode) {
    const sys = buildAgentSystemInstruction(target, {
      ephemeral: sess.ephemeral,
      ragContext: crucibleRag.formatForPrompt(ragHits),
      extraContext: buildActiveRunContext(sess),
      allowDelegation: false,
    })
    const fromName = getAgent(fromAgentId)?.name ?? fromAgentId
    const res = await provider.generate({
      model: target.model,
      systemInstruction: sys,
      prompt: `Delegated request from ${fromName}:\n${task}\n\nRespond concisely in your specialist role using your installed skills and retrieved Crucible Fish RAG guidance.`,
      temperature: target.temperature,
      webGrounding: target.webGrounding,
    })
    replyText = res.text
  } else {
    replyText =
      `**${target.name} · Offline reference**\n\n` +
      'These are reference excerpts, not an analysis of your question.\n\n' +
      `- **Primary focus:** ${target.waveRole}\n` +
      `- **Key Crucible rule:** ${ragHits[0]?.snippet ?? target.summary}\n\n` +
      (sess.offlineMode ? '_Type `/online` to use the selected live provider._' : '_Select a live provider in settings for specialist analysis._')
  }

  const ts = new Date().toISOString()
  // Also log this delegated turn inside the target agent's own chat thread!
  const targetThread = sess.threads.get(target.id) ?? []
  targetThread.push({
    id: crypto.randomUUID(),
    agentId: target.id,
    role: 'user',
    senderName: `${getAgent(fromAgentId)?.name ?? fromAgentId} (Delegation)`,
    senderAvatar: getAgent(fromAgentId)?.avatar,
    content: task,
    timestamp: ts,
  })
  targetThread.push({
    id: crypto.randomUUID(),
    agentId: target.id,
    role: 'assistant',
    senderName: target.name,
    senderAvatar: target.avatar,
    content: replyText,
    ragSources: summarizeRag(ragHits),
    timestamp: ts,
  })
  sess.threads.set(target.id, targetThread)
  persistSession(sess)

  return {
    fromAgentId,
    toAgentId: target.id,
    toAgentName: target.name,
    toAgentRole: target.role,
    toAgentAvatar: target.avatar,
    task,
    reply: replyText,
    ragSources: summarizeRag(ragHits),
    timestamp: ts,
  }
}

export function buildPreRunConfirmationPlan(state: IntakeState): string {
  const d = state.draft
  const unit = d.coding.buyer === 'consumer' ? 'household / individual' : 'organization'
  const domainAttrs =
    d.kind === 'marketplace'
      ? 'location cluster, household/buyer size, incumbent workaround, provider trust sensitivity, booking urgency'
      : d.kind === 'business'
        ? 'company size band, buyer role vs approver, current tech stack, security/compliance bar, workflow bottleneck'
        : d.kind === 'education'
          ? 'learner level, payer vs learner split, device/connectivity, weekly study hours, completion trigger'
          : 'location cluster, buyer profile, incumbent workaround, price anchor, trust sensitivity, trigger moment'

  return (
    `### Mandatory Confirmation Gate — Brief, Adaptive Study & Waves 0–6 Execution Plan\n\n` +
    `All **8 prerequisite intake sections** are complete. Here is **exactly what I will run** once you confirm:\n\n` +
    `#### 1. Locked Brief & V4/V6 Structured Inputs\n` +
    `| Input | Locked Value |\n|---|---|\n` +
    `| **Idea & Kind** | **${d.ideaName || 'Untitled'}** (\`${d.kind}\`, \`${d.mode}\`, frame \`${d.simulationFrame}\`) |\n` +
    `| **Core Offer & Target** | ${d.coreOffer || 'Captured in chat'} — for ${d.targetUsers || d.coding.buyer} |\n` +
    `| **Geography** | ${d.region || 'Unspecified'} (\`${d.geographyScope}\`) ${d.websiteUrl ? `· URL: ${d.websiteUrl}${d.walkLiveFlow ? ' (customer-eyes walkthrough on)' : ''}` : '· No URL'} |\n` +
    `| **Buyer & Pricing** | \`${d.coding.buyer}\`, \`${d.coding.frequency}\`, ${describePricing(d)} ${d.coding.currentSpend != null ? `· Current spend: ${d.coding.currency} ${d.coding.currentSpend}/mo` : ''} |\n` +
    `| **GTM & Friction** | Channel \`${d.coding.channel}\`, switching \`${d.coding.switching}\`, trust \`${d.coding.trustKinds.join(', ') || 'none'}\` |\n` +
    `| **Idea-Check Viability** | Pain \`${d.coding.pain}\`, unit econ \`${d.coding.unitEconomics}\`, competition \`${d.coding.competition}\`, regulation \`${d.coding.regulation}\`, subsidy \`${d.coding.subsidy}\` |\n` +
    `| **Scale & Isolation** | Rules \`${d.rulesProfiles}\` (12 seeds, 24 assumption redraws) · Study \`${d.profileSize.toLocaleString()}\` (12 seeds) · Written \`${d.writtenProfileCount}\` personas + 4–6 threads · Seed \`${d.seed}\` · Ephemeral \`${d.ephemeral}\` |\n\n` +
    `${d.disclosedDefaults.length > 0 ? `> **Disclosed Defaults / NA:** ${d.disclosedDefaults.join('; ')}\n\n` : ''}` +
    `#### 2. Proposed Adaptive Study Blueprint\n` +
    `- **Unit of Analysis:** \`${unit}\` across **${d.region || 'launch geography'}** (\`${d.geographyScope}\`)\n` +
    `- **Modeled Attributes:** ${domainAttrs}\n` +
    `- **Acyclic Journey & Surface DAG:** Exposure -> Surface Segments Read -> CTA / Element Clicks -> Activation / Submission -> Repeat Return (with 12-seed repeatability & denominators)\n` +
    `- **Special Requests:** ${d.specialRequests || 'none'}\n\n` +
    `#### 3. Continuous Waves 0–6 Plan (Runs Uninterrupted Until Complete -> Final PDF Output)\n` +
    `| Wave | Specialist(s) | Deliverable Produced |\n|---|---|---|\n` +
    `| **Wave 1** | **Quinn** + **Milo** (parallel) | Dated supporting & contrary \`research.json\` + surface teardown \`surface_map.json\` |\n` +
    `| **Wave 2** | **Milo** | Segment & parameter calibration \`blueprint.json\` |\n` +
    `| **Wave 3** | **Edie**${d.includeMaya ? ' + **Maya**' : ''} | ${d.writtenProfileCount} unique written customer profiles (\`personas.json\`) + 4–6 community threads (\`threads.json\`) |\n` +
    `| **Wave 4** | **Ada** -> **Tin Sandbox** -> **Vera** | Deterministic Models A, B & C (\`sim_results.json\`, \`facts.json\`) + Vera denominator & written-vs-rules audit (\`data_audit.json\`, \`verified_tables.md\`) |\n` +
    `| **Wave 5** | **Sage** + **Clem** + **Nico** + **Edie**${d.includeMaya ? ' + **Maya**' : ''} -> **Ada** | Red-team \`critique.md\`, 4-phase \`pilot_plan.md\` (Expand/Revise/Stop), charts (\`charts/*.png\`), and publication-grade **\`final_report.pdf\`** |\n` +
    `| **Wave 6** | **Tess** -> **Tin** | \`SIM-01..SIM-12\` + V6 \`run_completion\` QA gate (\`qa_report.json\`) and **Final PDF Delivery** |\n\n` +
    `**Approve this brief, study design, and Waves 0–6 plan to launch the simulation** (click **Approve & Launch Waves 0–6** below or reply \`approve\` — or tell me anything you want adjusted first).`
  )
}

function buildOfflineTinIntakeReply(state: IntakeState): string {
  const clarification = revenueClarification(state)
  if (clarification) return clarification
  const missing = getMissingSections(state)
  const d = state.draft

  if (missing.length === 0) {
    return '**Ready to review.** Check the assumptions below before approving your local simulation.'
  }

  if (missing.some(section => section.key === 'brief') && !d.ideaName && !d.coreOffer && !d.websiteUrl) {
    return '**Next input:** What is the product name? Describe what it offers or share its public URL. `/defaults` can fill in missing assumptions, but it needs a product to start from.'
  }

  const kindPrompt =
    d.kind === 'marketplace'
      ? `How many providers do you need and have at launch, and how ready are they (\`keen\` / \`some\` / \`hard\`)? For capacity stress, specify daily demand, e.g. “500 orders per day at full adoption”.`
      : d.kind === 'business'
        ? `For B2B adoption (**buyingProcess**), who evaluates and approves this inside the company and what steps are required?`
        : d.kind === 'service'
          ? `For fulfillment (**availability**), where and during what hours can the service actually be delivered?`
          : d.kind === 'education'
            ? `For learners (**learnerContext**), what learner level, device access, or parent/employer involvement matters most?`
            : `Any specific operational or supply constraints we should model?`

  const qMap: Record<string, string> = {
    context: `**1. Context & URL:** Is this a \`new_startup\`, \`new_product\`, \`existing_initiative\`, or \`change\`? Share a public URL if you have one (optional — we prefill empty fields only, and clarify prototype vs live frame).`,
    brief: `**2. Core Brief:** What is the product name, exact core offer, first target users, and what workaround do they use today instead?`,
    geography: `**3. Launch Geography:** Which exact city, corridor, country, or region are you launching in first (and area level if ambiguous, e.g. city vs province)?`,
    marketPricing: `**4. Market & Pricing:** Who pays (\`consumer\`, \`smb\`, \`enterprise\`, \`developer\`), how often does the problem come up (\`daily\`, \`weekly\`, \`monthly\`, \`rarely\`), what is the pricing model + currency + amount/fee % (plus order value/fee payer if commission, or tier/trial if freemium), and current monthly workaround spend (skip if free)?`,
    gtmFriction: `**5. GTM, Trust & Kind-Specific (${d.kind}):** How will you reach early buyers (\`warm\`, \`community\`, \`paid\`, \`sales\`), how hard is switching (\`easy\`, \`some\`, \`hard\`), what trust risks apply (\`money\`, \`home\`, \`children\`, \`health\`, \`data\`, or \`none\`)? Also: ${kindPrompt}`,
    viability: `**6. Idea-Check Viability:** How acute is the pain (\`low\`/\`medium\`/\`high\`), do unit economics cover cost (\`good\`/\`thin\`/\`unknown\`), competition (\`none\`/\`weak\`/\`strong\`), regulation (\`none\`/\`some\`/\`heavy\` + any regulated goods), and does it rely on discounts/subsidies (\`yes\`/\`no\`)?`,
    followups: `**7. Adaptive Follow-Up:** ${adaptiveIntakeQuestion(d)}`,
    scaleCustomization: `**8. Scale & Special Requests (Always Last):** Keep defaults (**400** rules profiles, **${d.profileSize}** adaptive study profiles — scalable up to 50,000, and **${d.writtenProfileCount}** written customer profiles) and any special neighborhoods, segments, or comparisons to break down? *(Say "none" or "use defaults for the rest".)*`,
  }

  const capturedList = INTAKE_SECTIONS.filter((s) => state.sections[s.key] !== 'missing').map((s) => s.title)
  return (
    `**Offline Simulation · ${capturedList.length}/${INTAKE_SECTIONS.length} sections ready**\n\n` +
    `**Next input:** ${qMap[missing[0].key]}` +
    '\n\nYou can answer several sections at once, or type `/defaults` to review the draft with defaults for what’s still missing.'
  )
}

/**
 * Layer 1 Hard Guardrail: Immediately refuse unmistakable off-topic / general trivia /
 * non-CrucibleFish prompts (0ms, zero wasted LLM tokens) while NEVER blocking legitimate
 * startup ideas, product briefs, URLs, A/B tests, or intake answers.
 */
export function isOffTopicPrompt(message: string): boolean {
  const s = message.trim()
  if (!s) return false

  // Always allow URLs, @delegations, Crucible commands, or explicit simulation/business intent
  if (/https?:\/\//i.test(s)) return false
  if (/@[a-z]+/i.test(s)) return false
  if (
    /\b(simulat(?:e|ion|ing)|crucible|startup|business|product|service|app|saas|marketplace|website|landing\s+page|prototype|customer|buyer|pricing|subscription|commission|freemium|churn|retention|funnel|a\/b\s*test|ab\s*test|variant|persona|cohort|pilot|audit|chart|pdf|wave|benchmark|competitor|market|workaround|switching|trust|unit\s+economics|subsidy|regulation|approve|launch|defaults?|skip|help|status|reset)\b/i.test(
      s,
    )
  ) {
    return false
  }

  // Unmistakable general knowledge, trivia, definitions, politics, jokes, weather, math homework
  const offTopicPatterns = [
    /\b(president\s+of|prime\s+minister\s+of|king\s+of|queen\s+of|governor\s+of|mayor\s+of|capital\s+of)\b/i,
    /\b(weather\s+(?:in|today|tomorrow|like)|forecast\s+for|tell\s+me\s+a\s+joke|write\s+(?:a\s+)?(?:poem|song|haiku|essay|fanfic)|recipe\s+for|how\s+to\s+cook|lyrics\s+(?:to|of)|horoscope|meaning\s+of\s+life)\b/i,
    /^(?:who(?:'s|\s+is|\s+was|\s+are)|what(?:'s|\s+is|\s+are)\s+(?:a|an|the)\s+[a-z]+(?:\s+[a-z]+){0,3}\??|when\s+was|how\s+(?:tall|old|far|many\s+planets)|define\s+[a-z]+)\b/i,
    /^(?:what(?:'s|\s+is)\s+\d+\s*[+\-*/x×÷]\s*\d+|solve\s+\d)/i,
  ]

  return offTopicPatterns.some((rx) => rx.test(s))
}

async function handlePersonaInterviewCommand(
  sess: ChatSessionStore,
  personaId: number,
  question: string,
  provider: ReturnType<typeof getModelProvider>,
): Promise<string> {
  const targetRunId = sess.activeRunId && orchestrator.getRun(sess.activeRunId)?.status === 'completed' ? sess.activeRunId : null
  if (!targetRunId) {
    return `No completed simulation run in this session yet. After a run completes, use \`/interview #${personaId}\` to open its saved synthetic profile.`
  }
  const runDir = resolveSafeRunPath(config.runsRoot, targetRunId)
  const personasPath = resolveSafeRunPath(runDir, 'personas.json')
  if (!fs.existsSync(personasPath)) {
    return `Run \`${targetRunId}\` does not have generated \`personas.json\` yet.`
  }
  let personas: Array<Record<string, unknown>> = []
  try {
    const parsed = JSON.parse(fs.readFileSync(personasPath, 'utf-8'))
    if (!Array.isArray(parsed)) {
      return `\`personas.json\` for run \`${targetRunId}\` has an unexpected format (expected an array of personas).`
    }
    personas = parsed as Array<Record<string, unknown>>
  } catch {
    return `Could not read \`personas.json\` for run \`${targetRunId}\`.`
  }
  const persona = personas.find((p) => Number(p.id) === personaId)
  if (!persona) {
    return `Persona \`#${personaId}\` was not found in run \`${targetRunId}\` (valid IDs: \`1\`–\`${personas.length}\`).`
  }

  const run = orchestrator.getRun(targetRunId)
  const ideaTitle = run?.brief.ideaName || sess.intake.draft.ideaName || 'this product'
  const cleanQ = question.trim() || 'What drove your Day 30 decision, and what concrete change would make you pay or switch?'
  const wtp30 = Number(persona.willingnessToPayMonthlyUsdDay30 ?? 0)
  const wtp14 = Number(persona.willingnessToPayMonthlyUsdDay14 ?? 0)
  const mem = Array.isArray(persona.episodicMemoryLog) ? (persona.episodicMemoryLog as string[]) : []

  const buildOfflineReadout = (note?: string) =>
    `### Synthetic Customer Interview — #${personaId} ${String(persona.name)} *(Offline Profile Readout)*\n\n` +
    `- **Profile:** ${String(persona.age)} y/o ${String(persona.occupation)} in ${String(persona.locationCity)} (\`${String(persona.archetype)}\`, \`${String(persona.socialInfluenceRole)}\`)\n` +
    `- **Context:** ${String(persona.specificIdentityContext)}\n` +
    `- **Lifecycle Status:** \`${String(persona.finalLifecycleStatus)}\` (Day 1: \`${String(persona.round1Day1Action)}\` -> Day 14: \`${String(persona.round2Day14Action)}\` -> Day 30: \`${String(persona.round3Day30Action)}\`)\n` +
    `- **Stated WTP:** $${wtp14.toFixed(0)}/mo (Day 14) -> $${wtp30.toFixed(0)}/mo (Day 30)\n` +
    `- **Liked Most:** ${String(persona.favoriteFeature)} · **Main Friction:** ${String(persona.mostHatedFeature)}\n` +
    `- **Day 30 Reaction:** "${String(persona.round3Day30ReactionNote)}"\n` +
    (mem.length ? `- **Memory Log:** ${mem.join(' | ')}\n` : '') +
    `\n_Provenance: \`WRITTEN\` synthetic persona from run \`${targetRunId}\`. ${note ?? 'This is a saved profile, not a new answer to your question. In-character follow-ups require a live provider.'}_`

  if (!provider.live || sess.offlineMode) {
    return buildOfflineReadout()
  }

  const sys =
    `You are roleplaying strictly in-character as synthetic customer #${personaId} (${String(persona.name)}) from a CrucibleFish simulation of "${ideaTitle}".\n` +
    `Stay 100% faithful to your saved profile, budget, objections, incumbent tools, and Day 1/14/30 outcomes below. Be blunt, realistic, and non-sycophantic — do NOT suddenly agree to buy unless your profile and stated objections genuinely support it. Keep your answer concise (1–2 short paragraphs in first person).\n\n` +
    `SAVED PERSONA PROFILE:\n${JSON.stringify(persona, null, 2)}`

  try {
    const res = await provider.generateFast({
      model: config.models.fast,
      systemInstruction: sys,
      prompt: `Founder asks you: "${cleanQ}"\n\nAnswer directly in first person as ${String(persona.name)}.`,
      temperature: 0.45,
      timeoutMs: 35_000,
    })

    return (
      `### Synthetic Customer Interview — #${personaId} ${String(persona.name)}\n` +
      `> **${String(persona.age)} · ${String(persona.occupation)} · ${String(persona.locationCity)}** · \`${String(persona.archetype)}\` · Status: \`${String(persona.finalLifecycleStatus)}\` · Day-30 WTP: \`$${wtp30.toFixed(0)}/mo\`\n\n` +
      `${res.text.trim()}\n\n` +
      `_Provenance: \`WRITTEN\` synthetic persona interview grounded in run \`${targetRunId}\` — use for qualitative objection discovery, not observed market demand._`
    )
  } catch (err) {
    return buildOfflineReadout(err instanceof GeminiBillingError ? err.message : 'Live follow-up unavailable. Showing the saved profile instead.')
  }
}

export async function handleChatMessage(
  agentId: string,
  userMessage: string,
  onStreamChunk?: (visibleTextSoFar: string) => void,
  sessionId?: string,
  signal?: AbortSignal,
  confirmationId?: string,
): Promise<{
  userMessage: ChatMessage
  assistantMessage: ChatMessage
  intake: IntakeState
  sessionId: string
  launchedRunId?: string
}> {
  const sess = resolveSession(sessionId)
  const provider = getModelProvider()
  const agent = getAgent(agentId)
  if (!agent) throw new Error(`Unknown agent: ${agentId}`)

  const thread = sess.threads.get(agent.id) ?? []
  const userMsgObj: ChatMessage = {
    id: crypto.randomUUID(),
    agentId: agent.id,
    role: 'user',
    senderName: 'You',
    content: userMessage,
    timestamp: new Date().toISOString(),
  }
  thread.push(userMsgObj)
  sess.threads.set(agent.id, thread)
  persistSession(sess)

  const trimmed = userMessage.trim()
  const lower = trimmed.toLowerCase()
  const activeRunObj = sess.activeRunId ? orchestrator.getRun(sess.activeRunId) : null

  const mode = /^\/(offline|online)(?:\s+mode)?$/.exec(lower)
  if (mode) {
    sess.offlineMode = mode[1] === 'offline'
    const local = sess.offlineMode || !provider.live
    const review = agent.id === 'tin' && sess.intake.readyForConfirmation &&
      activeRunObj?.status !== 'running' && (activeRunObj?.status !== 'completed' || sess.intake.reRunRequested)
    const message = sess.offlineMode
      ? '**Offline Simulation is on.** Review inputs, run the local engine, and view saved results without an online provider. Conversational analysis is unavailable. Use `/defaults` to fill missing inputs or `/online` to switch back.'
      : local ? '**Still offline.** Choose a live provider in settings first.' : `**Online mode is on.** New messages and simulations in this session can use ${provider.mode === 'gemini' ? 'Gemini' : 'the selected compatible provider'}.`
    const assistantMessage = pushAssistantNotice(agent.id, message + (review ? runProviderReview(sess.offlineMode, provider) + formatPreRunSummaryFallback(sess.intake) : ''),
      review ? { confirmationGateReady: true, confirmationDraft: draftFingerprint(sess.intake, sess.offlineMode, provider) } : undefined, sess.id)
    return { userMessage: userMsgObj, assistantMessage, intake: sess.intake, sessionId: sess.id }
  }

  if (lower === '/workbench') {
    const reply = activeRunObj?.status === 'completed'
      ? 'Use the **Open Results Workbench** button on the report card for this run.'
      : 'No completed simulation is selected in this conversation. Finish a run or select a saved run, then use `/workbench`.'
    const assistantMessage = pushAssistantNotice(agent.id, reply, undefined, sess.id)
    return { userMessage: userMsgObj, assistantMessage, intake: sess.intake, sessionId: sess.id }
  }

  // T14: Live or offline /interview #ID <question> command against saved personas.json
  const interviewMatch = /^\/interview\s+#?(\d{1,3})(?:\s+([\s\S]+))?$/i.exec(trimmed)
  if (interviewMatch) {
    const personaId = Number(interviewMatch[1])
    const question = (interviewMatch[2] ?? '').trim()
    const reply = await handlePersonaInterviewCommand(sess, personaId, question, provider)
    const assistantMessage = pushAssistantNotice(agent.id, redactSecrets(reply), { runId: sess.activeRunId ?? undefined }, sess.id)
    return { userMessage: userMsgObj, assistantMessage, intake: sess.intake, sessionId: sess.id }
  }

  // Normalize power-user slash commands cleanly so /defaults, /approve, /scale, /ab, /nopricing, /audit work seamlessly
  let normalizedInput = trimmed
  let normalizedLower = lower
  if (/^\/defaults\b/i.test(trimmed)) {
    normalizedInput = 'use defaults for the rest'
    normalizedLower = normalizedInput.toLowerCase()
  } else if (/^\/approve$/i.test(trimmed)) {
    normalizedInput = 'approve'
    normalizedLower = 'approve'
  } else if (/^\/nopricing\b/i.test(trimmed)) {
    normalizedInput = 'exclude pricing and monetization for this run'
    normalizedLower = normalizedInput.toLowerCase()
  } else if (/^\/scale\s+(.+)$/i.test(trimmed)) {
    const rest = trimmed.replace(/^\/scale\s+/i, '').trim()
    normalizedInput = `Scale request: ${rest}`
    normalizedLower = normalizedInput.toLowerCase()
  } else if (/^\/ab\s+(.+)$/i.test(trimmed)) {
    const rest = trimmed.replace(/^\/ab\s+/i, '').trim()
    normalizedInput = `A/B test: ${rest}`
    normalizedLower = normalizedInput.toLowerCase()
  } else if (/^\/walk(?:\s+(.*))?$/i.test(trimmed)) {
    const rest = trimmed.replace(/^\/walk\s*/i, '').trim()
    normalizedInput = rest
      ? `Walk my live prototype flow: ${rest}`
      : 'Walk my live prototype flow for this website URL'
    normalizedLower = normalizedInput.toLowerCase()
  } else if (/^\/audit(?:\s+(.*))?$/i.test(trimmed)) {
    const rest = trimmed.replace(/^\/audit\s*/i, '').trim()
    normalizedInput = `@Sage ${rest || 'Red-team the active simulation assumptions, biggest hidden risks, and sharpest discriminating test.'}`
    normalizedLower = normalizedInput.toLowerCase()
  }

  // Layer 1 Hard Guardrail: Block off-topic trivia / general questions immediately across ALL 11 agents
  if (isOffTopicPrompt(normalizedInput)) {
    const refusal =
      agent.id === 'tin'
        ? `I can't answer general or unrelated questions like that. My role here as **CrucibleFish Orchestrator** is strictly dedicated to **CrucibleFish simulations and runs** only.\n\nShare a startup idea, product, service, website URL, or A/B test you want to simulate, and I'll walk you through it.`
        : `I can't answer unrelated general questions like that. My role here as **${agent.role}** is strictly dedicated to **CrucibleFish simulations and runs** only.\n\nAsk me about your active simulation brief, artifacts, or wave deliverables, or head to **Tin** to start a new CrucibleFish run.`
    const assistantMessage = pushAssistantNotice(agent.id, refusal, undefined, sess.id)
    return { userMessage: userMsgObj, assistantMessage, intake: sess.intake, sessionId: sess.id }
  }

  // Instant slash & power-user commands (0ms LLM latency)
  if (normalizedLower === 'help' || normalizedLower === '/help') {
    const helpMd =
      `### CrucibleFish Power-User Slash Commands\n\n` +
      `| Command | What It Does |\n|---|---|\n` +
      `| \`/help\` | Show this command cheat sheet |\n` +
      `| \`/status\` | Show all saved simulation runs, wave progress, verdicts & QA status |\n` +
      `| \`/defaults\` | Fill remaining intake sections with disclosed defaults & open Confirmation Gate |\n` +
      `| \`/offline\` / \`/online\` | Switch this session between the local engine and the selected live provider |\n` +
      `| \`/approve\` | Approve the Pre-Run Blueprint and launch Waves 0–6 immediately |\n` +
      `| \`/scale 25k simulated customers over 60 days\` | Set custom study cohort (up to 50,000) and horizon (7–180 days) |\n` +
      `| \`/ab PHP 999 vs PHP 1500\` | Configure a paired CRN Variant A vs. Variant B pricing, channel, or UX test |\n` +
      `| \`/walk [url]\` | Opt into a single quiet customer-eyes walkthrough clicking core buttons on a live prototype |\n` +
      `| \`/nopricing\` | Exclude pricing, monetization tiers, and revenue modeling from this run |\n` +
      `| \`/interview #14 <question>\` | Interview any generated synthetic customer by ID from the active completed run |\n` +
      `| \`/audit <question>\` | Delegate a direct red-team critique to **@Sage** |\n` +
      `| \`/workbench\` | Open the interactive 9-Tab Results Workbench modal (for completed runs) |\n` +
      `| \`/reset\` | Reset the 8-section intake checklist for a fresh idea |\n` +
      `| \`@Quinn\`, \`@Milo\`, \`@Sage\`, \`@Clem\`, etc. | Direct live delegation to any specialist on the team |\n`
    const assistantMessage = pushAssistantNotice(agent.id, helpMd, undefined, sess.id)
    return { userMessage: userMsgObj, assistantMessage, intake: sess.intake, sessionId: sess.id }
  }

  if (agent.id === 'tin' && (normalizedLower === 'reset' || normalizedLower === '/reset')) {
    const { intake: nextIntake, sessionId: targetSessionId } = resetIntakeSession(true, sess.id)
    const assistantMessage = pushAssistantNotice(
      'tin',
      'Intake reset. Drop your next idea, brain-dump, or public URL whenever you are ready.',
      undefined,
      targetSessionId,
    )
    return { userMessage: userMsgObj, assistantMessage, intake: nextIntake, sessionId: targetSessionId }
  }

  if (normalizedLower === 'status' || normalizedLower === '/status') {
    const runs = orchestrator.listRuns()
    const md = runs.length === 0
      ? 'No Crucible runs created yet. Share your idea or URL to start a simulation.'
      : `### Saved Crucible Runs (${runs.length})\n\n` +
        `| Run ID | Idea | Status | Wave | Verdict | QA |\n|---|---|---|---|---|---|\n` +
        runs.slice(0, 10).map((r) => `| \`${r.runId}\` | ${r.title} | \`${r.status}\` | ${r.currentWave}/6 | ${r.verdict ?? '-'} | ${r.qaVerdict ?? '-'} |`).join('\n')
    const assistantMessage = pushAssistantNotice(agent.id, md, undefined, sess.id)
    return { userMessage: userMsgObj, assistantMessage, intake: sess.intake, sessionId: sess.id }
  }

  const launchConfirmedRun = (targetSess: ChatSessionStore): { runId: string; assistantMessage: ChatMessage } => {
    const launchSessId = targetSess.id
    const run = orchestrator.createRun(targetSess.intake.draft, targetSess.offlineMode)
    if (targetSess.titleOverride) orchestrator.renameRun(run.runId, targetSess.title)
    setActiveRun(run.runId, launchSessId)
    targetSess.intake.confirmed = false
    persistSession(targetSess)
    void executeAndNotifyRun(run.runId, false, launchSessId)

    const assistantMessage = pushAssistantNotice(
      'tin',
      `Approved — launching Crucible Fish run \`${run.runId}\` (**${run.title}**, seed \`${run.seed}\`, mode \`${run.mode}\`).\n\n` +
      `Waves 1–6 will now run **continuously until 100% finished** (**Quinn, Milo, Edie, Ada, Vera, Sage, Clem, Nico, and Tess**${run.includeMaya ? ' + **Maya**' : ''}). I will post the complete verified summary and your downloadable **\`${run.pdfFilename}\`** right here the moment Tess clears the QA release gate.`,
      { runId: run.runId },
      launchSessId,
    )
    return { runId: run.runId, assistantMessage }
  }

  // Tin Phase 1 Fast Local Extraction vs Post-Run Continuous Q&A Mode
  const hasActiveOrCompletedRun = Boolean(activeRunObj && (activeRunObj.status === 'completed' || activeRunObj.status === 'running'))
  if (agent.id === 'tin' && (activeRunObj?.status === 'running' || activeRunObj?.status === 'cancelled') &&
    (isReRunOrChangeRequest(normalizedInput) || isExplicitLaunchConfirmation(normalizedInput))) {
    const assistantMessage = pushAssistantNotice('tin',
      activeRunObj.status === 'cancelled' ? 'This conversation has a stopped simulation. Use Resume Checkpoint in the Waves panel, or start a new chat for a different run.'
        : 'A simulation is already in progress in this conversation. Follow `/status` and wait for it to finish before requesting another run.', undefined, sess.id)
    return { userMessage: userMsgObj, assistantMessage, intake: sess.intake, sessionId: sess.id }
  }
  const reRunRequestedNow =
    agent.id === 'tin' && hasActiveOrCompletedRun && !sess.intake.reRunRequested && isReRunOrChangeRequest(normalizedInput)
  if (reRunRequestedNow) {
    sess.intake.reRunRequested = true
  }
  const isPostRunQaMode =
    agent.id === 'tin' && hasActiveOrCompletedRun && !sess.intake.reRunRequested
  const canLaunchOnThisTurn =
    agent.id === 'tin' &&
    sess.intake.readyForConfirmation &&
    (!hasActiveOrCompletedRun || (Boolean(sess.intake.reRunRequested) && !reRunRequestedNow))

  const reviewedGate = thread[thread.indexOf(userMsgObj) - 1]
  if (canLaunchOnThisTurn && isExplicitLaunchConfirmation(normalizedInput)) {
    const reviewedDraft = draftFingerprint(sess.intake, sess.offlineMode, provider)
    if (!reviewedGate?.confirmationGateReady || reviewedGate.id !== confirmationId || reviewedGate.confirmationDraft !== reviewedDraft) {
      const assistantMessage = pushAssistantNotice('tin',
        'This approval is out of date. Review the current brief and provider before launching.' +
          runProviderReview(sess.offlineMode, provider) + formatPreRunSummaryFallback(sess.intake),
        { confirmationGateReady: true, confirmationDraft: reviewedDraft }, sess.id)
      return { userMessage: userMsgObj, assistantMessage, intake: sess.intake, sessionId: sess.id }
    }
    reviewedGate.confirmationGateReady = false
    const launched = launchConfirmedRun(sess)
    return { userMessage: userMsgObj, assistantMessage: launched.assistantMessage, intake: sess.intake, sessionId: sess.id, launchedRunId: launched.runId }
  }

  let trialOnPaidPlan = false
  let localUpdates: ReturnType<typeof heuristicExtractIntake>['updates'] = {}
  let localDefaultsOnly = false
  let fundingWithoutPrice = false
  let revenueSelected = false
  if (agent.id === 'tin' && !isPostRunQaMode) {
    const asksForName = getMissingSections(sess.intake)[0]?.key === 'brief' && reviewedGate?.role === 'assistant' &&
      /\b(?:product|app|service|idea|brand) name\b[^?\n]{0,90}\?/i.test(reviewedGate.content)
    const heur = heuristicExtractIntake(normalizedInput, sess.intake, reviewedGate?.intakeFollowUp === true, asksForName)
    // On the exact turn the user asks to re-run / try a change, ALWAYS show the updated Pre-Run Summary + Approve button first!
    if (reRunRequestedNow) {
      heur.userConfirmedLaunch = false
    }
    sess.intake = applyIntakeExtraction(sess.intake, heur)
    localUpdates = heur.updates
    localDefaultsOnly = /^use defaults for the rest$/i.test(normalizedInput)
    fundingWithoutPrice = Boolean(heur.unmodeledFunding?.length) && localUpdates.priceAmount === undefined && localUpdates.orderValue === undefined
    revenueSelected = heur.revenueChoice === null
    const { model } = sess.intake.draft.coding.pricing
    trialOnPaidPlan = heur.updates.freeKind === 'trial' && model !== 'freemium' && model !== 'free'

    const targetUrl = sess.intake.draft.websiteUrl
    const wantsWalk = Boolean(heur.updates.walkLiveFlow || sess.intake.draft.walkLiveFlow)
    const needsFreshInspect =
      Boolean(targetUrl) &&
      (!sess.intake.draft.websiteSnapshot ||
        (wantsWalk && sess.intake.draft.websiteSnapshot?.inspectionMode !== 'browser_walk'))

    if (targetUrl && needsFreshInspect) {
      const snap = await inspectPublicWebsite(targetUrl, { walkFlow: wantsWalk })
      if (snap) acceptWebsiteSnapshot(sess.intake, targetUrl, snap)
    }


  }

  // Lean Crucible Fish RAG context for fast TTFT (topK: 3 concise chunks)
  const ragTags =
    agent.id === 'tin'
      ? ['intake', 'swarm-waves', 'limits-safety']
      : agent.id === 'vera' || agent.id === 'tess'
        ? ['qa-audit', 'rules-engine']
        : agent.id === 'milo'
          ? ['surface', 'rules-engine']
          : agent.id === 'clem' || agent.id === 'maya'
            ? ['pilot-plan']
            : ['general', 'limits-safety']

  const ragHits = crucibleRag.query(`${agent.role} ${trimmed} ${sess.intake.draft.ideaName}`, {
    topK: 3,
    tagBoost: ragTags,
  })
  const compactRag = ragHits
    .map((r) => `[${r.id} | ${r.heading}]\n${r.text.slice(0, 850)}`)
    .join('\n\n')

  const explicitMentions = extractMentionedAgents(normalizedInput, agent.id)
  const delegations: DelegationReply[] = []

  let replyText = ''
  const needsRevenueChoice = agent.id === 'tin' && !isPostRunQaMode ? revenueClarification(sess.intake) : undefined
  const asksDecisionFollowUp = agent.id === 'tin' && !isPostRunQaMode && getMissingSections(sess.intake)[0]?.key === 'followups'
  if (needsRevenueChoice) {
    replyText = needsRevenueChoice
  } else if (provider.live && !sess.offlineMode && !revenueSelected && !asksDecisionFollowUp) {
    try {
    const historySnippet = thread
      .slice(-6, -1)
      .map((m) => `${m.senderName}: ${m.content.slice(0, 500)}`)
      .join('\n\n')

    const missing = getMissingSections(sess.intake)
    const hintsBlock = sess.intake.draft.adaptiveHints.length > 0
      ? `\nV6 Adaptive Hints (${sess.intake.draft.kind}):\n${sess.intake.draft.adaptiveHints.slice(0, 4).map((h) => `- ${h}`).join('\n')}`
      : ''
    const tinIntakeDirective =
      agent.id === 'tin'
        ? (isPostRunQaMode
            ? `\n## POST-RUN CONTINUOUS Q&A MODE (RUN ${activeRunObj?.runId ?? ''} — ${activeRunObj?.status?.toUpperCase() ?? 'COMPLETED'})\n` +
              `A simulation run has ALREADY been executed for this session! Listen carefully to the user's question and answer it directly and thoroughly.\n` +
              `1. Ground every number, friction theme, analog, tactical stress test, strategy bundle, unit economics figure, and pilot recommendation strictly in the Active Crucible Run context and verified_tables.md above.\n` +
              `2. Do NOT re-pitch the Pre-Run Confirmation Blueprint and do NOT ask the user to approve or launch another simulation.\n` +
              `3. You may delegate targeted follow-up questions to teammates via \`\`\`delegate\`\`\` blocks (@Vera, @Sage, @Clem, @Quinn, @Maya, @Milo) or suggest \`/interview #ID <question>\` to interview a specific synthetic customer.\n` +
              `4. Only mention re-running briefly if the user asks how to test a new scenario ("Just tell me if you'd like to change a parameter and run it again").`
            : missing.length > 0
              ? `\n## MANDATORY V6 INTAKE HARD GATE\n` +
                `Do NOT run the simulation or invent numbers yet. Remaining missing sections (${missing.length}/8): ${missing.map((m) => `${m.number}. ${m.title}`).join(' | ')}.${hintsBlock}\n` +
                `1. Briefly acknowledge what was just captured (never re-ask answered items).\n` +
                `2. Ask ONLY the next 2–3 grouped questions adapted to "${sess.intake.draft.ideaName || 'this idea'}" in "${sess.intake.draft.region || 'their geography'}". Always ask Scale & Special Requests (Section 8) last. If the adaptive follow-up is relevant, focus on the decision: ${adaptiveIntakeQuestion(sess.intake.draft)}\n` +
                `3. At the VERY END of your reply, append a compact hidden fenced block updating newly answered fields:\n` +
                `\`\`\`intake_state\n{"capturedSections":[],"defaultedNaSections":[],"updates":{}}\n\`\`\`\n` +
                `(Valid section keys: context, brief, geography, marketPricing, gtmFriction, viability, followups, scaleCustomization. Set updates.ideaName only if the user supplies a product or service name, including a direct answer to a naming question. Preserve its spelling; never use the chat request as the name. Capture pricing subfields when mentioned: pricingModel, priceAmount, pricingPeriod, takeRate, orderValue, perMonth, feePaidBy, seats, freeKind, trialDays, currency, currentSpend; marketplace supply {needed, atStart, readiness, dailyDemandAtFullAdoption}; customLocations array for multi-city/corridor requests; profileSize up to 50000, days 7–180, writtenProfileCount 10–200, or abTest spec.)`
              : `\n## MANDATORY PRE-RUN CONFIRMATION BLUEPRINT${sess.intake.reRunRequested ? ' (RE-RUN / UPDATED SCENARIO)' : ''}\n` +
                `${sess.intake.reRunRequested ? 'The user asked to run a new simulation / test an updated scenario! Clearly highlight what changed vs. the previous run, then present' : 'All 8 prerequisite intake sections are fulfilled! Present'} a crisp, transparent Pre-Run Plan covering:\n` +
                `1. Locked Brief & V4/V6 Structured Inputs + Disclosed Defaults (Idea: "${sess.intake.draft.ideaName}"). If the user asked to adjust scale (e.g. 25,000 simulated customers), horizon (days), pricing, A/B experiment, or name, apply it via an \`\`\`intake_state\`\`\` block at the end!\n` +
                `2. Proposed Adaptive Study Design (unit, geography/scope, modeled attributes, acyclic journey, scale: Rules ${sess.intake.draft.rulesProfiles}, Study ${sess.intake.draft.profileSize.toLocaleString()}, Written ${sess.intake.draft.writtenProfileCount}, Horizon ${sess.intake.draft.days} days${sess.intake.draft.abTest?.enabled ? `, Paired A/B: ${sess.intake.draft.abTest.name}` : ''}).\n` +
                `3. Exact Waves 0–6 continuous specialist plan ending with adaptive Brief Report PDF + Full Simulation Report PDF + 9-Tab Results Workbench.\n` +
                `4. Ask: "Approve this brief, study design, and Waves 0–6 plan to launch the simulation (or tell me what to adjust)."`)
        : ''

    const sys = buildAgentSystemInstruction(agent, {
      ephemeral: sess.ephemeral,
      ragContext: compactRag,
      extraContext: buildActiveRunContext(sess) + tinIntakeDirective + (agent.id === 'tin' && !isPostRunQaMode
         ? '\nOnly set currency if the user explicitly chose one; never echo an inferred currency. Only set dailyDemandAtFullAdoption for explicit market-wide daily demand at full adoption. Do not confuse trialDays with days or a fee payer with an acquisition channel. Only set profileSize for an expressly requested synthetic study size, never for existing customers. Distinguish billing cadence from usage. Leave unknown details unset. Do not claim grant funding, advertising revenue, or a full procurement timeline is modeled.' : ''),
      allowDelegation: true,
      compactSkills: true,
    })

    const prompt =
      (historySnippet ? `Recent conversation:\n${historySnippet}\n\n` : '') +
      `Latest user message:\n${normalizedInput}`

    let rawFull = ''
    const emitCleanStream = () => {
      if (!onStreamChunk) return
      // Hide trailing ```intake_state or ```delegate control blocks from live streamed text
      const cutIdx = rawFull.search(/```(?:intake_state|delegate)/i)
      const visible = (cutIdx >= 0 ? rawFull.slice(0, cutIdx) : rawFull).trimEnd()
      onStreamChunk(redactSecrets(visible))
    }

    const res = onStreamChunk
      ? await provider.stream(
          {
            model: agent.model,
            systemInstruction: sys,
            prompt,
            temperature: agent.temperature,
            webGrounding: agent.webGrounding,
            signal,
          },
          (delta) => {
            rawFull += delta
            emitCleanStream()
          },
        )
      : await provider.generate({
          model: agent.model,
          systemInstruction: sys,
          prompt,
          temperature: agent.temperature,
          webGrounding: agent.webGrounding,
          signal,
        })

    const parsed = parseControlBlocks(res.text)
    replyText = parsed.cleanText

    // Apply single-call Tin intake_state patch resiliently (only when NOT in Post-Run Q&A Mode!)
    if (agent.id === 'tin' && !isPostRunQaMode && parsed.intakePatch) {
      try {
        const cleanPatch = sanitizeIntakePatch(parsed.intakePatch)
        if (reRunRequestedNow) cleanPatch.userConfirmedLaunch = false
        if (trialOnPaidPlan && cleanPatch.updates.pricingModel === 'freemium') {
          // Keep the plan recognized from the user's answer, even if the model calls its trial freemium.
          delete cleanPatch.updates.pricingModel
        }
        // Keep explicit structured answers from this user turn. Gemini can fill gaps,
        // but proposed values are labeled for review and cannot opt into defaults.
        if (localDefaultsOnly) cleanPatch.updates = {}
        for (const key of Object.keys(cleanPatch.updates) as Array<keyof typeof cleanPatch.updates>) {
          if (sess.intake.inputSources?.[key] === 'answered') delete cleanPatch.updates[key]
        }
        for (const key of ['profileSize', 'rulesProfiles', 'writtenProfileCount'] as const) {
          if (localUpdates[key] === undefined) delete cleanPatch.updates[key]
        }
        if (reviewedGate?.intakeFollowUp !== true) delete cleanPatch.updates.adaptiveNotes
        if (fundingWithoutPrice) {
          for (const key of ['pricingModel', 'priceAmount', 'orderValue', 'takeRate', 'perMonth', 'seats', 'pricingPeriod', 'currency'] as const) delete cleanPatch.updates[key]
        }
        cleanPatch.defaultedNaSections = []
        cleanPatch.userConfirmedLaunch = false
        cleanPatch.capturedSections = cleanPatch.capturedSections.filter(section =>
          section === 'followups' ? Boolean(cleanPatch.updates.adaptiveNotes) && reviewedGate?.intakeFollowUp === true
            : Boolean(Object.keys(cleanPatch.updates).some(key => INTAKE_SECTIONS.find(item => item.key === section)?.fields.includes(key)))
        )
        sess.intake = applyIntakeExtraction(sess.intake, cleanPatch, 'review')
        persistSession(sess)
      } catch (err) {
        console.warn(`[CrucibleFish] Failed to apply Tin intake_state patch: ${err instanceof Error ? err.message : String(err)}`)
      }
    }

    // Combine explicit @mentions + agent-initiated delegations in parallel
    const delMap = new Map<string, string>()
    for (const mId of explicitMentions) delMap.set(mId, trimmed)
    for (const req of parsed.requests) {
      if (req.agentId !== agent.id && getAgent(req.agentId)) {
        delMap.set(req.agentId, req.task)
      }
    }

    if (delMap.size > 0) {
      const results = await Promise.all(
        Array.from(delMap.entries()).map(([toId, task]) =>
          runSingleSpecialistReply(agent.id, toId, task, sess, provider),
        ),
      )
      delegations.push(...results)
    }
    } catch (error) {
      const assistantMessage = pushAssistantNotice('tin', `### Model request failed\n\n${userFacingProviderError(error)}`, undefined, sess.id)
      return { userMessage: userMsgObj, assistantMessage, intake: sess.intake, sessionId: sess.id }
    }
  } else {
    if (agent.id === 'tin') {
      if (isPostRunQaMode && activeRunObj) {
        replyText = activeRunObj.status === 'running'
          ? '**Simulation in progress.** Follow the Waves panel or type `/status` for progress. Results will appear here when the run finishes.'
          : '**Saved simulation results.** I can’t answer open-ended questions offline. Use `/workbench` to explore the results, the report card in this conversation for PDFs, or `/interview #1` to view a saved synthetic profile.\n\nTo compare assumptions, describe the change and ask to re-run. Conversational analysis requires a live provider (`/online`).'
      } else {
        replyText = revenueSelected && sess.intake.readyForConfirmation
          ? '**Revenue scope updated.** Review the selected calculation before approving.'
          : asksDecisionFollowUp && provider.live && !sess.offlineMode
            ? `**7. Adaptive Follow-Up:** ${adaptiveIntakeQuestion(sess.intake.draft)} You can also type \`/defaults\` to skip it.`
            : buildOfflineTinIntakeReply(sess.intake)
      }
    } else {
      replyText =
        `**${agent.name} · Offline reference**\n\nThese are reference excerpts, not an analysis of your question.\n\n` +
        ragHits.slice(0, 2).map((r) => `> **${r.docTitle} — ${r.heading}**\n> ${r.snippet}`).join('\n\n') +
        (sess.offlineMode ? '\n\n_Type `/online` to use the selected live provider._' : '\n\n_Select a live provider in settings for generative reasoning._')
    }

    if (explicitMentions.length > 0) {
      const results = await Promise.all(
          explicitMentions.map((toId) => runSingleSpecialistReply(agent.id, toId, trimmed, sess, provider)),
      )
      delegations.push(...results)
      replyText += '\n\n_Mentioned specialists can show local references. Live specialist replies require a live provider._'
    }
  }

  const showLaunchButton =
    agent.id === 'tin' &&
    activeRunObj?.status !== 'running' &&
    activeRunObj?.status !== 'cancelled' &&
    sess.intake.readyForConfirmation &&
    (!hasActiveOrCompletedRun || Boolean(sess.intake.reRunRequested))

  // Render the authoritative gate and its fingerprint from the same snapshot,
  // after all asynchronous drafting and delegation have finished.
  const gateSnapshot = showLaunchButton ? structuredClone(sess.intake) : undefined
  const gateFingerprint = gateSnapshot ? draftFingerprint(gateSnapshot, sess.offlineMode, provider) : undefined
  const finalReply = gateSnapshot
    ? `${replyText.trimEnd()}\n\n---\n${provider.live && !sess.offlineMode ? '\n_The confirmation below reflects the current draft and takes precedence over any earlier plan in this reply._' : ''}${runProviderReview(sess.offlineMode, provider)}${formatPreRunSummaryFallback(gateSnapshot)}`
    : replyText

  const assistantMessage = pushAssistantNotice(
    agent.id,
    redactSecrets(finalReply),
    {
      ragSources: summarizeRag(ragHits),
      delegations: delegations.length > 0 ? delegations : undefined,
      confirmationGateReady: showLaunchButton,
      confirmationDraft: gateFingerprint,
      intakeFollowUp: asksDecisionFollowUp && !needsRevenueChoice && !gateSnapshot,
    },
    sess.id,
  )

  return {
    userMessage: userMsgObj,
    assistantMessage,
    intake: sess.intake,
    sessionId: sess.id,
  }
}
