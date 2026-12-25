import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { config, redactSecrets } from './config.js'
import { buildAgentSystemInstruction, getAgent, loadAgents } from './agents/registry.js'
import { crucibleRag, type RagSearchResult } from './rag/knowledgeBase.js'
import { generateStreamWithGemini, generateWithGemini } from './geminiClient.js'
import {
  INTAKE_SECTIONS,
  IntakeExtractionSchema,
  applyIntakeExtraction,
  createInitialIntakeState,
  deriveCleanIdeaName,
  getMissingSections,
  heuristicExtractIntake,
  isNoisyIdeaName,
  type IntakeState,
} from './intake.js'
import { inspectPublicWebsite } from './websiteInspector.js'
import { orchestrator, type AgentChatterEvent } from './orchestrator.js'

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
  wave?: number
  badgeLabel?: string
  kind?: 'dispatch' | 'deliverable' | 'handoff'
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
  id: string
  title: string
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
    intake: createInitialIntakeState(ephemeral, includeMaya),
    threads: makeWelcomeMessages(),
  }
}

function persistSession(sess: ChatSessionStore) {
  try {
    ensureSessionsDir()
    sess.updatedAt = new Date().toISOString()
    if (sess.intake.draft.ideaName && sess.intake.draft.ideaName.trim() && (sess.title === 'New simulation' || isNoisyIdeaName(sess.title))) {
      sess.title = sess.intake.draft.ideaName.trim().slice(0, 64)
    }
    const threadsObj: Record<string, ChatMessage[]> = {}
    for (const [k, v] of sess.threads.entries()) threadsObj[k] = v
    const payload = {
      id: sess.id,
      title: sess.title,
      createdAt: sess.createdAt,
      updatedAt: sess.updatedAt,
      ephemeral: sess.ephemeral,
      includeMaya: sess.includeMaya,
      activeRunId: sess.activeRunId,
      intake: sess.intake,
      threads: threadsObj,
    }
    fs.writeFileSync(path.join(SESSIONS_DIR, `${sess.id}.json`), JSON.stringify(payload, null, 2), 'utf-8')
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
      const sim = readJsonSafe<{ modelA?: { action?: string; day30P50?: number; day14P50?: number }; modelB?: { profileSize?: number }; modelC?: { cases?: number; verdict?: string; probability?: number } }>('sim_results.json')
      if (!sim?.modelA) return null
      const pdfFile = run.pdfFilename || run.artifacts.find((a) => a.path.endsWith('.pdf'))?.path || 'Simulation_Report.pdf'
      return {
        wave: 4,
        badge: 'Wave 4–5 · Simulation, Charts & PDF Built',
        content:
          `**Completed deterministic sandbox simulation (\`sim_results.json\`), charts, and \`${pdfFile}\`.**\n\n` +
          `- **Rules Action (\`SIMULATED\`):** **${sim.modelA.action}** · Day-14 P50 \`${((sim.modelA.day14P50 ?? 0) * 100).toFixed(1)}%\` · Day-30 P50 \`${((sim.modelA.day30P50 ?? 0) * 100).toFixed(1)}%\`\n` +
          `- **Adaptive Cohort:** \`${(sim.modelB?.profileSize ?? 0).toLocaleString()}\` profiles\n` +
          (sim.modelC ? `- **${sim.modelC.cases ? `${sim.modelC.cases.toLocaleString()}-Case ` : ''}Historical Check (\`FITTED\`):** **${sim.modelC.verdict}** (p=${sim.modelC.probability})` : ''),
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
          (da.writtenSummary ? `- **Written Coherence:** ${da.writtenSummary.day30Active}/${da.writtenSummary.total} active (gap \`${da.writtenSummary.gapVsRulesPts} pts\` vs rules).` : ''),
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
          (qa.caveats && qa.caveats.length > 0 ? `- **Caveats:** ${qa.caveats.join(' | ')}` : '- All release gates passed cleanly.'),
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
        createdAt: string
        updatedAt: string
        ephemeral: boolean
        includeMaya: boolean
        activeRunId: string | null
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
        createdAt: raw.createdAt || new Date().toISOString(),
        updatedAt: raw.updatedAt || raw.createdAt || new Date().toISOString(),
        ephemeral: Boolean(raw.ephemeral ?? config.ephemeralDefault),
        includeMaya: Boolean(raw.includeMaya ?? false),
        activeRunId: raw.activeRunId ?? null,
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
    if (run.brief) adopted.intake.draft = run.brief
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

function findSessionForRun(runId: string): ChatSessionStore {
  for (const s of sessions.values()) {
    if (s.activeRunId === runId) return s
  }
  return store
}

function summarizeSession(sess: ChatSessionStore): SavedSessionSummary {
  const linkedRun = sess.activeRunId ? orchestrator.getRun(sess.activeRunId) : undefined
  const tinMsgs = sess.threads.get('tin') ?? []
  const userMsgs = tinMsgs.filter((m) => m.role === 'user').length
  return {
    id: sess.id,
    title:
      (sess.title && sess.title !== 'New simulation' ? sess.title : '') ||
      linkedRun?.title ||
      sess.intake.draft.ideaName ||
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

export function getChatBootstrap() {
  const threadsObj: Record<string, ChatMessage[]> = {}
  for (const [k, v] of store.threads.entries()) threadsObj[k] = v
  return {
    sessionId: store.id,
    sessionTitle: summarizeSession(store).title,
    sessions: listSessions(),
    ephemeral: store.ephemeral,
    includeMaya: store.includeMaya,
    activeRunId: store.activeRunId,
    intake: store.intake,
    intakeSections: INTAKE_SECTIONS,
    threads: threadsObj,
  }
}

export function createNewSession() {
  // Always persist current session first so its full chat + run stay safely saved
  persistSession(store)

  // If current session is already a completely blank draft with 0 user messages and no run, reuse it cleanly
  const curTin = store.threads.get('tin') ?? []
  const isBlankDraft = !store.activeRunId && curTin.filter((m) => m.role === 'user').length === 0
  if (isBlankDraft) {
    store.intake = createInitialIntakeState(store.ephemeral, store.includeMaya)
    return getChatBootstrap()
  }

  const fresh = createBlankSessionRecord(store.ephemeral, store.includeMaya)
  sessions.set(fresh.id, fresh)
  store = fresh
  persistSession(fresh)
  return getChatBootstrap()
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
  return getChatBootstrap()
}

export function renameSession(sessionId: string, title: string) {
  const target = sessions.get(sessionId)
  if (!target) throw new Error(`Session not found: ${sessionId}`)
  const clean = title.trim().slice(0, 100)
  if (!clean) throw new Error('Title cannot be empty')
  target.title = clean
  target.intake.draft.ideaName = clean
  target.updatedAt = new Date().toISOString()
  if (target.activeRunId) {
    orchestrator.renameRun(target.activeRunId, clean)
  }
  persistSession(target)
  return getChatBootstrap()
}

export function deleteSession(sessionId: string) {
  const target = sessions.get(sessionId)
  if (!target) return getChatBootstrap()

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

  if (store.id === sessionId) {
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
  return getChatBootstrap()
}

export function updateSessionSettings(patch: { ephemeral?: boolean; includeMaya?: boolean }) {
  if (typeof patch.ephemeral === 'boolean') {
    store.ephemeral = patch.ephemeral
    store.intake.draft.ephemeral = patch.ephemeral
  }
  if (typeof patch.includeMaya === 'boolean') {
    store.includeMaya = patch.includeMaya
    store.intake.draft.includeMaya = patch.includeMaya
  }
  persistSession(store)
  return {
    ephemeral: store.ephemeral,
    includeMaya: store.includeMaya,
    intake: store.intake,
  }
}

export function resetIntakeSession(preserveHistory = true) {
  if (preserveHistory) {
    createNewSession()
    return store.intake
  }
  store.intake = createInitialIntakeState(store.ephemeral, store.includeMaya)
  store.activeRunId = null
  persistSession(store)
  return store.intake
}

export function clearAgentChat(agentId: string) {
  const agent = getAgent(agentId)
  if (!agent) throw new Error(`Unknown agent: ${agentId}`)
  if (agent.id === 'tin') {
    // Clearing Tin's chat deletes ONLY the currently selected session & its linked run (preserves all other saved runs!)
    return deleteSession(store.id)
  }
  // Clearing a specialist clears only that specialist's thread inside the current session
  store.threads.set(agent.id, [])
  persistSession(store)
  return getChatBootstrap()
}

export function setActiveRun(runId: string | null, sessionId?: string) {
  const target = sessionId ? sessions.get(sessionId) ?? store : store
  target.activeRunId = runId
  if (runId) {
    const run = orchestrator.getRun(runId)
    if (run?.title) target.title = run.title
  }
  persistSession(target)
}

export function pushAssistantNotice(
  agentId: string,
  content: string,
  extra?: Partial<ChatMessage>,
  sessionId?: string,
) {
  const targetSess = sessionId ? sessions.get(sessionId) ?? store : (extra?.runId ? findSessionForRun(extra.runId) : store)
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

function buildActiveRunContext(): string {
  const lines: string[] = []
  const missing = getMissingSections(store.intake)
  lines.push(`Intake progress: ${8 - missing.length}/8 sections fulfilled.`)
  lines.push(`Missing sections: ${missing.map((m) => `${m.number}. ${m.title}`).join(', ') || 'NONE (ready for Confirmation Gate)'}`)
  lines.push(`Current intake draft: ${JSON.stringify(store.intake.draft)}`)

  if (store.activeRunId) {
    const run = orchestrator.getRun(store.activeRunId)
    if (run) {
      lines.push(
        `Active Crucible Run: ${run.runId} | Status: ${run.status} | Wave: ${run.currentWave}/6 | Verdict: ${run.verdict ?? 'pending'} | QA: ${run.qaVerdict ?? 'pending'}`,
      )
      if (run.finalSummary) lines.push(`Run Summary:\n${run.finalSummary}`)
    }
  }
  return lines.join('\n')
}

async function runSingleSpecialistReply(
  fromAgentId: string,
  targetAgentId: string,
  task: string,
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
  if (config.hasGeminiKey) {
    const sys = buildAgentSystemInstruction(target, {
      ephemeral: store.ephemeral,
      ragContext: crucibleRag.formatForPrompt(ragHits),
      extraContext: buildActiveRunContext(),
      allowDelegation: false,
    })
    const fromName = getAgent(fromAgentId)?.name ?? fromAgentId
    const res = await generateWithGemini({
      model: target.model,
      systemInstruction: sys,
      prompt: `Delegated request from ${fromName}:\n${task}\n\nRespond concisely in your specialist role using your installed skills and retrieved Crucible Fish RAG guidance.`,
      temperature: target.temperature,
      webGrounding: target.webGrounding,
    })
    replyText = res.text
  } else {
    replyText =
      `**[${target.name} — ${target.role} | Offline RAG Mode]**\n` +
      `Received delegation from **${getAgent(fromAgentId)?.name ?? fromAgentId}**: _"${task}"_\n\n` +
      `Using my installed skills (${target.skills.map((s) => `\`${s.slug}\``).join(', ')}) and retrieved Crucible Fish RAG sections (${ragHits.map((r) => `\`${r.id}\``).join(', ')}):\n` +
      `- **Primary focus:** ${target.waveRole}\n` +
      `- **Key Crucible rule:** ${ragHits[0]?.snippet ?? target.summary}\n\n` +
      `_Add \`GEMINI_API_KEY\` to \`.env\` for full live Gemini specialist analysis._`
  }

  const ts = new Date().toISOString()
  // Also log this delegated turn inside the target agent's own chat thread!
  const targetThread = store.threads.get(target.id) ?? []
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
  store.threads.set(target.id, targetThread)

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
    `| **Buyer & Pricing** | \`${d.coding.buyer}\`, \`${d.coding.frequency}\`, \`${d.coding.pricing.model}\` (${d.coding.currency} ${d.coding.pricing.amount}) ${d.coding.currentSpend != null ? `· Current spend: ${d.coding.currency} ${d.coding.currentSpend}/mo` : ''} |\n` +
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

function buildOfflineTinIntakeReply(state: IntakeState, _userMsg: string): string {
  const missing = getMissingSections(state)
  const d = state.draft

  if (missing.length === 0) {
    return buildPreRunConfirmationPlan(state)
  }

  const nextBatch = missing.slice(0, 3)
  const kindPrompt =
    d.kind === 'marketplace'
      ? `For this two-sided marketplace (**supply**), how many providers are needed for your first area, how many are signed up at start, and how ready are they (\`keen\` / \`some\` / \`hard\`)?`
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
    followups: `**7. Adaptive Follow-Up:** ${d.adaptiveHints[0] ?? `What is the single biggest real-world friction or trust hurdle unique to **${d.ideaName || 'this idea'}** in **${d.region || 'your target market'}**?`}`,
    scaleCustomization: `**8. Scale & Special Requests (Always Last):** Keep defaults (**400** rules profiles, **${d.profileSize}** adaptive study profiles — scalable up to 50,000, and **${d.writtenProfileCount}** written customer profiles) and any special neighborhoods, segments, or comparisons to break down? *(Say "none" or "use defaults for the rest".)*`,
  }

  const capturedList = INTAKE_SECTIONS.filter((s) => state.sections[s.key] !== 'missing').map((s) => s.title)
  return (
    `Got it — **Intake Progress: ${capturedList.length}/8 prerequisite sections locked**${capturedList.length > 0 ? ` (${capturedList.join(', ')})` : ''} · Detected type: \`${d.kind}\`.\n\n` +
    `Following the Crucible Fish V6 **Intake-First Hard Gate**, every prerequisite must be answered (or explicitly marked \`NA\`/default) before I show you the full execution plan and ask to confirm.\n\n` +
    `Next **${nextBatch.length} adaptive questions**${d.ideaName ? ` for **${d.ideaName}**` : ''}:\n\n` +
    nextBatch.map((s) => `- ${qMap[s.key]}`).join('\n') +
    `\n\n*(Answer naturally in one message, mention \`@Quinn\` / \`@Milo\` to consult a specialist first, or type \`use defaults for the rest\` to lock defaults and preview the Confirmation Plan.)*`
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

export async function handleChatMessage(
  agentId: string,
  userMessage: string,
  onStreamChunk?: (visibleTextSoFar: string) => void,
): Promise<{
  userMessage: ChatMessage
  assistantMessage: ChatMessage
  intake: IntakeState
  launchedRunId?: string
}> {
  const agent = getAgent(agentId)
  if (!agent) throw new Error(`Unknown agent: ${agentId}`)

  const thread = store.threads.get(agent.id) ?? []
  const userMsgObj: ChatMessage = {
    id: crypto.randomUUID(),
    agentId: agent.id,
    role: 'user',
    senderName: 'You',
    content: userMessage,
    timestamp: new Date().toISOString(),
  }
  thread.push(userMsgObj)
  store.threads.set(agent.id, thread)
  if (agent.id === 'tin' && store.title === 'New simulation' && userMessage.trim().length > 3 && !/^(help|status|hi|hello|hey)$/i.test(userMessage.trim())) {
    store.title = userMessage.trim().replace(/\s+/g, ' ').slice(0, 56)
  }
  persistSession(store)

  const trimmed = userMessage.trim()
  const lower = trimmed.toLowerCase()

  // Normalize power-user slash commands cleanly so /defaults, /approve, /scale, /ab, /nopricing, /audit work seamlessly
  let normalizedInput = trimmed
  let normalizedLower = lower
  if (/^\/defaults\b/i.test(trimmed)) {
    normalizedInput = 'use defaults for the rest'
    normalizedLower = normalizedInput.toLowerCase()
  } else if (/^\/approve\b/i.test(trimmed)) {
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
    const assistantMessage = pushAssistantNotice(agent.id, refusal)
    return { userMessage: userMsgObj, assistantMessage, intake: store.intake }
  }

  // Instant slash & power-user commands (0ms LLM latency)
  if (normalizedLower === 'help' || normalizedLower === '/help') {
    const helpMd =
      `### CrucibleFish Power-User Slash Commands\n\n` +
      `| Command | What It Does |\n|---|---|\n` +
      `| \`/help\` | Show this command cheat sheet |\n` +
      `| \`/status\` | Show all saved simulation runs, wave progress, verdicts & QA status |\n` +
      `| \`/defaults\` | Fill remaining intake sections with disclosed defaults & open Confirmation Gate |\n` +
      `| \`/approve\` | Approve the Pre-Run Blueprint and launch Waves 0–6 immediately |\n` +
      `| \`/scale 25k simulated customers over 60 days\` | Set custom study cohort (up to 50,000) and horizon (7–180 days) |\n` +
      `| \`/ab PHP 999 vs PHP 1500\` | Configure a paired CRN Variant A vs. Variant B pricing, channel, or UX test |\n` +
      `| \`/walk [url]\` | Opt into a single quiet customer-eyes walkthrough clicking core buttons on a live prototype |\n` +
      `| \`/nopricing\` | Exclude pricing, monetization tiers, and revenue modeling from this run |\n` +
      `| \`/audit <question>\` | Delegate a direct red-team critique to **@Sage** |\n` +
      `| \`/workbench\` | Open the interactive 9-Tab Results Workbench modal (for completed runs) |\n` +
      `| \`/reset\` | Reset the 8-section intake checklist for a fresh idea |\n` +
      `| \`@Quinn\`, \`@Milo\`, \`@Sage\`, \`@Clem\`, etc. | Direct live delegation to any specialist on the team |\n`
    const assistantMessage = pushAssistantNotice(agent.id, helpMd)
    return { userMessage: userMsgObj, assistantMessage, intake: store.intake }
  }

  if (agent.id === 'tin' && (normalizedLower === 'reset' || normalizedLower === '/reset')) {
    resetIntakeSession()
    const assistantMessage = pushAssistantNotice('tin', 'Intake reset. Drop your next idea, brain-dump, or public URL whenever you are ready.')
    return { userMessage: userMsgObj, assistantMessage, intake: store.intake }
  }

  if (normalizedLower === 'status' || normalizedLower === '/status') {
    const runs = orchestrator.listRuns()
    const md = runs.length === 0
      ? 'No Crucible runs created yet. Share your idea or URL to start a simulation.'
      : `### Saved Crucible Runs (${runs.length})\n\n` +
        `| Run ID | Idea | Status | Wave | Verdict | QA |\n|---|---|---|---|---|---|\n` +
        runs.slice(0, 10).map((r) => `| \`${r.runId}\` | ${r.title} | \`${r.status}\` | ${r.currentWave}/6 | ${r.verdict ?? '-'} | ${r.qaVerdict ?? '-'} |`).join('\n')
    const assistantMessage = pushAssistantNotice(agent.id, md)
    return { userMessage: userMsgObj, assistantMessage, intake: store.intake }
  }

  // Tin Phase 1 Fast Local Extraction (runs in <2ms — eliminates redundant 1st Gemini call!)
  let launchedRunId: string | undefined
  if (agent.id === 'tin') {
    const heur = heuristicExtractIntake(normalizedInput, store.intake)
    store.intake = applyIntakeExtraction(store.intake, heur)

    const urlInMsg = /https?:\/\/[^\s)>"']+/i.exec(normalizedInput)?.[0]
    const targetUrl = urlInMsg || store.intake.draft.websiteUrl
    const wantsWalk = Boolean(heur.updates.walkLiveFlow || store.intake.draft.walkLiveFlow)
    const needsFreshInspect =
      Boolean(targetUrl) &&
      (Boolean(urlInMsg && store.intake.draft.websiteSnapshot?.url !== urlInMsg) ||
        !store.intake.draft.websiteSnapshot ||
        (wantsWalk && store.intake.draft.websiteSnapshot?.inspectionMode !== 'browser_walk'))

    if (targetUrl && needsFreshInspect) {
      const snap = await inspectPublicWebsite(targetUrl, { walkFlow: wantsWalk })
      if (snap) {
        store.intake.draft.websiteSnapshot = snap
        store.intake.draft.urlPreviewSnippet = snap.extractedText
        if (urlInMsg) store.intake.draft.websiteUrl = urlInMsg
      }
    }

    if (store.intake.draft.ideaName && (store.title === 'New simulation' || isNoisyIdeaName(store.title))) {
      store.title = store.intake.draft.ideaName.slice(0, 64)
    }

    // If confirmed at the Confirmation Gate, launch Waves 0-6 immediately and run continuously to completion!
    if (store.intake.confirmed) {
      const launchSessId = store.id
      const run = orchestrator.createRun(store.intake.draft)
      setActiveRun(run.runId, launchSessId)
      launchedRunId = run.runId
      store.intake.confirmed = false
      persistSession(store)
      void orchestrator.executeRun(run.runId).then((finished) => {
        if (finished.status === 'completed' && finished.finalSummary) {
          const chartPaths = finished.artifacts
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
              chartUrls: chartPaths,
            },
            launchSessId,
          )
        }
      })

      const assistantMessage = pushAssistantNotice(
        'tin',
        `Approved — launching Crucible Fish run \`${run.runId}\` (**${run.title}**, seed \`${run.seed}\`, mode \`${run.mode}\`).\n\n` +
        `Waves 1–6 will now run **continuously until 100% finished** (**Quinn, Milo, Edie, Ada, Vera, Sage, Clem, Nico, and Tess**${run.includeMaya ? ' + **Maya**' : ''}). I will post the complete verified summary and your downloadable **\`${run.pdfFilename}\`** right here the moment Tess clears the QA release gate.`,
        { runId: run.runId },
        launchSessId,
      )
      return { userMessage: userMsgObj, assistantMessage, intake: store.intake, launchedRunId }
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

  const ragHits = crucibleRag.query(`${agent.role} ${trimmed} ${store.intake.draft.ideaName}`, {
    topK: 3,
    tagBoost: ragTags,
  })
  const compactRag = ragHits
    .map((r) => `[${r.id} | ${r.heading}]\n${r.text.slice(0, 850)}`)
    .join('\n\n')

  const explicitMentions = extractMentionedAgents(normalizedInput, agent.id)
  const delegations: DelegationReply[] = []

  let replyText = ''
  if (config.hasGeminiKey) {
    const historySnippet = thread
      .slice(-6, -1)
      .map((m) => `${m.senderName}: ${m.content.slice(0, 500)}`)
      .join('\n\n')

    const missing = getMissingSections(store.intake)
    const hintsBlock = store.intake.draft.adaptiveHints.length > 0
      ? `\nV6 Adaptive Hints (${store.intake.draft.kind}):\n${store.intake.draft.adaptiveHints.slice(0, 4).map((h) => `- ${h}`).join('\n')}`
      : ''
    const tinIntakeDirective =
      agent.id === 'tin'
        ? (missing.length > 0
            ? `\n## MANDATORY V6 INTAKE HARD GATE\n` +
              `Do NOT run the simulation or invent numbers yet. Remaining missing sections (${missing.length}/8): ${missing.map((m) => `${m.number}. ${m.title}`).join(' | ')}.${hintsBlock}\n` +
              `1. Briefly acknowledge what was just captured (never re-ask answered items).\n` +
              `2. Ask ONLY the next 2–3 grouped questions adapted to "${store.intake.draft.ideaName || 'this idea'}" in "${store.intake.draft.region || 'their geography'}". Always ask Scale & Special Requests (Section 8) last.\n` +
              `3. At the VERY END of your reply, append a compact hidden fenced block updating newly answered fields:\n` +
              `\`\`\`intake_state\n{"capturedSections":[],"defaultedNaSections":[],"updates":{}}\n\`\`\`\n` +
              `(Valid section keys: context, brief, geography, marketPricing, gtmFriction, viability, followups, scaleCustomization. ALWAYS set updates.ideaName to a clean short 2–5 word brand/product name — NEVER a chat phrase like "Try this idea...". Honor any user-requested profileSize up to 50000, days 7–180, writtenProfileCount 10–300, or abTest spec.)`
            : `\n## MANDATORY PRE-RUN CONFIRMATION BLUEPRINT\n` +
              `All 8 prerequisite intake sections are fulfilled! Present a crisp, transparent Pre-Run Plan covering:\n` +
              `1. Locked Brief & V4/V6 Structured Inputs + Disclosed Defaults (Idea: "${store.intake.draft.ideaName}"). If the user asked to adjust scale (e.g. 25,000 simulated customers), horizon (days), pricing, A/B experiment, or name, apply it via an \`\`\`intake_state\`\`\` block at the end!\n` +
              `2. Proposed Adaptive Study Design (unit, geography/scope, modeled attributes, acyclic journey, scale: Rules ${store.intake.draft.rulesProfiles}, Study ${store.intake.draft.profileSize.toLocaleString()}, Written ${store.intake.draft.writtenProfileCount}, Horizon ${store.intake.draft.days} days${store.intake.draft.abTest?.enabled ? `, Paired A/B: ${store.intake.draft.abTest.name}` : ''}).\n` +
              `3. Exact Waves 0–6 continuous specialist plan ending with adaptive Brief Report PDF + Full Simulation Report PDF + 9-Tab Results Workbench.\n` +
              `4. Ask: "Approve this brief, study design, and Waves 0–6 plan to launch the simulation (or tell me what to adjust)."`)
        : ''

    const sys = buildAgentSystemInstruction(agent, {
      ephemeral: store.ephemeral,
      ragContext: compactRag,
      extraContext: buildActiveRunContext() + tinIntakeDirective,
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
      ? await generateStreamWithGemini(
          {
            model: agent.model,
            systemInstruction: sys,
            prompt,
            temperature: agent.temperature,
            webGrounding: agent.webGrounding,
          },
          (delta) => {
            rawFull += delta
            emitCleanStream()
          },
        )
      : await generateWithGemini({
          model: agent.model,
          systemInstruction: sys,
          prompt,
          temperature: agent.temperature,
          webGrounding: agent.webGrounding,
        })

    const parsed = parseControlBlocks(res.text)
    replyText = parsed.cleanText

    // Apply single-call Tin intake_state patch cleanly!
    if (agent.id === 'tin' && parsed.intakePatch) {
      const safePatch = IntakeExtractionSchema.safeParse(parsed.intakePatch)
      if (safePatch.success) {
        store.intake = applyIntakeExtraction(store.intake, safePatch.data)
        if (store.intake.draft.ideaName && !isNoisyIdeaName(store.intake.draft.ideaName)) {
          store.title = deriveCleanIdeaName(store.intake.draft.ideaName, store.intake.draft.websiteSnapshot).slice(0, 64)
        }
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
          runSingleSpecialistReply(agent.id, toId, task),
        ),
      )
      delegations.push(...results)
    }
  } else {
    if (agent.id === 'tin') {
      replyText = buildOfflineTinIntakeReply(store.intake, trimmed)
    } else {
      replyText =
        `**${agent.name} (${agent.role})**\n\n` +
        ragHits.slice(0, 2).map((r) => `> **${r.docTitle} — ${r.heading}**\n> ${r.snippet}`).join('\n\n') +
        `\n\n_Add your Gemini API key to \`.env\` and restart for live generative reasoning._`
    }

    if (explicitMentions.length > 0) {
      const results = await Promise.all(
        explicitMentions.map((toId) => runSingleSpecialistReply(agent.id, toId, trimmed)),
      )
      delegations.push(...results)
    }
  }

  const assistantMessage = pushAssistantNotice(agent.id, redactSecrets(replyText), {
    ragSources: summarizeRag(ragHits),
    delegations: delegations.length > 0 ? delegations : undefined,
    confirmationGateReady: agent.id === 'tin' && store.intake.readyForConfirmation,
  })

  return {
    userMessage: userMsgObj,
    assistantMessage,
    intake: store.intake,
    launchedRunId,
  }
}
