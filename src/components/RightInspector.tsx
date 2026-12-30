import { useEffect, useRef, useState } from 'react'
import {
  CheckCircle2,
  Clock,
  AlertCircle,
  Loader2,
  Trash2,
  RefreshCw,
  StopCircle,
  Download,
  Search,
  FileText,
  Image as ImageIcon,
  Layers,
  BookOpen,
  Terminal,
  ChevronDown,
  ChevronRight,
} from 'lucide-react'
import type {
  AgentProfile,
  CrucibleRunState,
  HealthResponse,
  RagChunkResult,
} from '../types'
import { api } from '../api'
import type { ReportActionError } from '../actionFeedback'
import { MarkdownView } from './MarkdownView'

export type InspectorTab = 'details' | 'waves' | 'rag' | 'artifacts' | 'logs'

interface RightInspectorProps {
  agent: AgentProfile
  tab: InspectorTab
  onTabChange: (t: InspectorTab) => void
  activeRun: CrucibleRunState | null
  allRuns: CrucibleRunState[]
  health: HealthResponse | null
  onSelectRun: (runId: string) => void
  onCancelRun: (runId: string) => void
  onResumeRun: (runId: string) => void
  onRetryTask: (runId: string, taskId: string) => void
  onPurgeRun: (runId: string) => void
  onError: ReportActionError
}

export function RightInspector({
  agent,
  tab,
  onTabChange,
  activeRun,
  allRuns,
  health,
  onSelectRun,
  onCancelRun,
  onResumeRun,
  onRetryTask,
  onPurgeRun,
  onError,
}: RightInspectorProps) {
  const [expandedSkill, setExpandedSkill] = useState<string | null>(null)

  // RAG search state
  const [ragQuery, setRagQuery] = useState('intake hard gate 8 sections')
  const [ragResults, setRagResults] = useState<RagChunkResult[]>([])
  const [ragLoading, setRagLoading] = useState(false)

  // Artifact preview state
  const [selectedArtifact, setSelectedArtifact] = useState<string | null>(null)
  const [artifactText, setArtifactText] = useState<string>('')
  const [artifactLoading, setArtifactLoading] = useState(false)
  const artifactRequest = useRef(0)

  useEffect(() => {
    if (tab === 'rag' && ragResults.length === 0) {
      void runRagSearch(ragQuery)
    }
  }, [tab])

  useEffect(() => {
    setSelectedArtifact(null)
    setArtifactText('')
    setArtifactLoading(false)
    return () => { artifactRequest.current++ }
  }, [activeRun?.runId])

  useEffect(() => {
    if (!activeRun) {
      setSelectedArtifact(null)
      setArtifactText('')
      return
    }
    if (selectedArtifact && !activeRun.artifacts.some((a) => a.path === selectedArtifact)) {
      setSelectedArtifact(null)
    }
  }, [activeRun?.runId, activeRun?.artifacts.length])

  const runRagSearch = async (q: string) => {
    if (!q.trim()) return
    setRagLoading(true)
    try {
      const res = await api.queryRag(q)
      setRagResults(res.results)
    } catch (error) {
      onError('search library', error)
    } finally {
      setRagLoading(false)
    }
  }

  const openArtifact = async (relPath: string) => {
    if (!activeRun) return
    const request = ++artifactRequest.current
    setSelectedArtifact(relPath)
    setArtifactText('')
    if (relPath.endsWith('.png') || relPath.endsWith('.pdf')) {
      setArtifactLoading(false)
      return
    }
    setArtifactLoading(true)
    try {
      const text = await api.fetchArtifactText(activeRun.runId, relPath)
      if (artifactRequest.current === request) setArtifactText(text)
    } catch (e) {
      if (artifactRequest.current === request) {
        onError('open artifact', e)
        setSelectedArtifact(null)
      }
    } finally {
      if (artifactRequest.current === request) setArtifactLoading(false)
    }
  }

  const tabs: Array<{ id: InspectorTab; label: string }> = [
    { id: 'details', label: 'Details' },
    { id: 'waves', label: 'Waves' },
    { id: 'rag', label: 'RAG' },
    { id: 'artifacts', label: 'Artifacts' },
    { id: 'logs', label: 'Logs' },
  ]

  return (
    <aside className="flex h-full w-[360px] max-w-[40vw] shrink-0 flex-col overflow-hidden border-l border-[#23262e] bg-[#121316]">
      {/* Agent Profile Header (matching screenshot aesthetic) */}
      <div className="flex flex-col items-center border-b border-[#22252d] px-5 pt-5 pb-3 text-center">
        <div className="mb-2.5 flex h-16 w-16 items-center justify-center">
          <img src={agent.avatar} alt={agent.name} className="pixel-art h-full w-full object-contain" />
        </div>
        <h2 className="text-base font-semibold text-white">{agent.name}</h2>
        <p className="mt-0.5 text-xs text-[#8b93a4]">
          {agent.role} · Pixel {agent.animal}
        </p>

        {/* Tab Switcher */}
        <div className="mt-4 flex w-full items-center justify-between gap-1 rounded-xl bg-[#181a1f] p-1">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => onTabChange(t.id)}
              className={`flex-1 rounded-lg py-1.5 text-[11px] font-medium transition ${
                tab === t.id
                  ? 'bg-[#252933] text-white shadow-sm'
                  : 'text-[#838b9d] hover:text-white'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* Tab Content */}
      <div className="min-w-0 flex-1 overflow-y-auto overflow-x-hidden p-4">
        {/* ============================================================ DETAILS & SKILLS */}
        {tab === 'details' && (
          <div className="space-y-4">
            <p className="text-xs leading-relaxed text-[#9ca4b4]">{agent.summary}</p>

            {/* Model Card (matching screenshot) */}
            <div className="space-y-2 rounded-xl border border-[#242832] bg-[#17191e] p-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-[#838b9d]">Model</span>
                <span className="rounded-md bg-[#222630] px-2 py-0.5 font-mono text-[11px] text-emerald-300">
                  {agent.model}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[#838b9d]">Sole Mission</span>
                <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300">
                  Crucible Runs Only
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[#838b9d]">Crucible Waves</span>
                <span className="font-medium text-white">
                  {agent.waves.map((w) => `W${w}`).join(', ')}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[#838b9d]">Web Grounding</span>
                <span className={agent.webGrounding ? 'text-blue-300' : 'text-[#6c7486]'}>
                  {agent.webGrounding ? 'Enabled (Quinn)' : 'Disabled'}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[#838b9d]">Artifacts</span>
                <span className="max-w-[190px] truncate text-right font-mono text-[10px] text-[#b4bccb]">
                  {agent.primaryArtifacts.join(', ')}
                </span>
              </div>
            </div>

            {/* Installed Skills */}
            <div>
              <div className="mb-2 flex items-center justify-between">
                <span className="text-xs font-semibold text-white">
                  Installed Skills ({agent.skills.length})
                </span>
                <span className="text-[10px] text-emerald-400">Active in prompt</span>
              </div>

              {agent.skills.length === 0 ? (
                <div className="rounded-xl border border-[#242832] bg-[#17191e] p-3 text-xs text-[#8b93a4]">
                  Tin runs the Crucible Fish Orchestrator standing rules + Phase 1 Intake Hard Gate + Waves 0–6 dispatch & Python sandbox runner.
                </div>
              ) : (
                <div className="space-y-2">
                  {agent.skills.map((sk) => {
                    const open = expandedSkill === sk.slug
                    return (
                      <div
                        key={sk.slug}
                        className="rounded-xl border border-[#242832] bg-[#17191e] overflow-hidden"
                      >
                        <button
                          type="button"
                          onClick={() => setExpandedSkill(open ? null : sk.slug)}
                          className="flex w-full items-start justify-between gap-2 p-3 text-left hover:bg-[#1d2027]"
                        >
                          <div className="min-w-0">
                            <div className="font-mono text-xs font-semibold text-emerald-300">
                              {sk.slug}
                            </div>
                            <div className="mt-0.5 text-[11px] text-[#8d96a8]">{sk.description}</div>
                          </div>
                          {open ? (
                            <ChevronDown className="h-4 w-4 shrink-0 text-[#7c8496]" />
                          ) : (
                            <ChevronRight className="h-4 w-4 shrink-0 text-[#7c8496]" />
                          )}
                        </button>
                        {open && (
                          <div className="border-t border-[#242832] bg-[#111317] p-3 text-xs">
                            <MarkdownView content={sk.content} />
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {/* ============================================================ WAVE BOARD */}
        {tab === 'waves' && (
          <div className="space-y-3">
            {/* Run Selector */}
            {allRuns.length > 0 && (
              <div className="min-w-0">
                <label className="mb-1 block text-[11px] text-[#838b9d]">Simulation Run</label>
                <select
                  value={activeRun?.runId ?? ''}
                  onChange={(e) => onSelectRun(e.target.value)}
                  className="w-full min-w-0 truncate rounded-xl border border-[#2a2e38] bg-[#17191e] px-2.5 py-2 text-xs text-white outline-none"
                >
                  {allRuns.map((r) => (
                    <option key={r.runId} value={r.runId}>
                      {r.title.slice(0, 36)}{r.title.length > 36 ? '...' : ''} ({r.status} · W{r.currentWave}/6)
                    </option>
                  ))}
                </select>
              </div>
            )}

            {!activeRun ? (
              <div className="rounded-xl border border-[#242832] bg-[#17191e] p-4 text-center text-xs text-[#8b93a4]">
                <Layers className="mx-auto mb-2 h-6 w-6 text-[#586070]" />
                No active Crucible run yet. Share your idea or URL with <strong>Tin</strong> to complete the 8-section intake and launch Waves 0–6.
              </div>
            ) : (
              <>
                {/* Run Summary Strip */}
                <div className="rounded-xl border border-[#242832] bg-[#17191e] p-3 text-xs space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-white truncate">{activeRun.title}</span>
                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                      activeRun.status === 'completed'
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : activeRun.status === 'running'
                          ? 'bg-amber-500/20 text-amber-300'
                          : activeRun.status === 'failed'
                            ? 'bg-rose-500/20 text-rose-300'
                            : 'bg-[#252933] text-[#a0a8b8]'
                    }`}>
                      {activeRun.status === 'cancelled' ? 'Stopped' : activeRun.status}
                    </span>
                  </div>
                  <div className="space-y-1.5 text-[11px]">
                    {activeRun.providerBinding && (
                      <div className="flex items-center justify-between gap-2 rounded-lg bg-[#101218] px-2.5 py-1.5">
                        <span className="shrink-0 text-[#7c8496]">Run provider</span>
                        <span className="min-w-0 truncate text-right text-[#e2e8f0]" title={activeRun.providerBinding.model ?? 'Offline'}>
                          {activeRun.providerBinding.mode === 'offline' ? 'Offline' : `${activeRun.providerBinding.mode === 'gemini' ? 'Gemini' : activeRun.providerBinding.mode} · ${activeRun.providerBinding.model ?? ''}`}
                        </span>
                      </div>
                    )}
                    <div className="grid grid-cols-2 gap-1.5">
                      <div className="flex items-center justify-between gap-1 rounded-lg bg-[#101218] px-2.5 py-1.5">
                        <span className="text-[#7c8496]">Seed</span>
                        <code className="truncate font-mono text-white">{activeRun.seed}</code>
                      </div>
                      <div className="flex items-center justify-between gap-1 rounded-lg bg-[#101218] px-2.5 py-1.5">
                        <span className="text-[#7c8496]">Tokens</span>
                        <code className="truncate font-mono text-white">{activeRun.totalTokens.toLocaleString()}</code>
                      </div>
                    </div>
                    <div className="flex items-center justify-between gap-2 rounded-lg bg-[#101218] px-2.5 py-1.5">
                      <span className="shrink-0 text-[#7c8496]">Verdict</span>
                      <span className="truncate text-right font-semibold text-emerald-300">
                        {({ PROTOTYPE: 'GO — READY TO PILOT', 'WAIT BEFORE PIVOT': 'GAINING TRACTION', 'TEST FIRST': 'TOO UNCERTAIN', HOLD: 'STALLED — FIX FIRST', TRIM: 'WEAK — RETHINK' } as Record<string, string>)[activeRun.verdict ?? ''] ?? activeRun.verdict ?? '—'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 rounded-lg bg-[#101218] px-2.5 py-1.5">
                      <span className="shrink-0 text-[#7c8496]">QA Gate</span>
                      <span className="truncate text-right font-semibold text-[#e2e8f0]">
                        {activeRun.qaVerdict ?? '—'}
                      </span>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {activeRun.status === 'running' && (
                      <button
                        type="button"
                        onClick={() => onCancelRun(activeRun.runId)}
                        title="Stop the run and keep its checkpoint"
                        className="flex items-center gap-1 rounded-lg bg-rose-500/20 px-2.5 py-1 text-[11px] font-medium text-rose-300 hover:bg-rose-500/30"
                      >
                        <StopCircle className="h-3.5 w-3.5" /> Stop run
                      </button>
                    )}
                    {(activeRun.status === 'failed' || activeRun.status === 'cancelled') && (
                      <button
                        type="button"
                        onClick={() => onResumeRun(activeRun.runId)}
                        className="flex items-center gap-1 rounded-lg bg-emerald-500/20 px-2.5 py-1 text-[11px] font-medium text-emerald-300 hover:bg-emerald-500/30"
                      >
                        <RefreshCw className="h-3.5 w-3.5" /> Resume Checkpoint
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onPurgeRun(activeRun.runId)}
                      disabled={activeRun.status === 'running'}
                      className="flex items-center gap-1 rounded-lg border border-rose-500/30 bg-[#1a1518] px-2.5 py-1 text-[11px] font-medium text-rose-300 hover:bg-rose-500/20 disabled:opacity-50"
                      title={activeRun.status === 'running' ? 'Stop the run before deleting it' : 'Permanently delete this run and its saved files'}
                    >
                      <Trash2 className="h-3.5 w-3.5" /> Delete run
                    </button>
                  </div>
                </div>

                {/* Waves 0..6 Task List */}
                <div className="space-y-2">
                  {activeRun.tasks.map((t) => (
                    <div
                      key={t.id}
                      className="rounded-xl border border-[#23262e] bg-[#16181d] p-2.5 text-xs"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="rounded bg-[#222630] px-1.5 py-0.5 text-[10px] font-semibold text-[#b4bccb]">
                              W{t.wave}
                            </span>
                            <span className="font-semibold text-white">{t.agentName}</span>
                          </div>
                          <p className="mt-1 text-[11px] text-[#98a1b3]">{t.label}</p>
                        </div>
                        <div className="shrink-0">
                          {t.status === 'done' && <CheckCircle2 className="h-4 w-4 text-emerald-400" />}
                          {t.status === 'running' && <Loader2 className="h-4 w-4 animate-spin text-amber-400" />}
                          {t.status === 'failed' && <AlertCircle className="h-4 w-4 text-rose-400" />}
                          {t.status === 'pending' && <Clock className="h-4 w-4 text-[#5e6677]" />}
                        </div>
                      </div>
                      {t.status === 'failed' && (
                        <div className="mt-2 flex items-center justify-between gap-2 rounded-lg bg-rose-500/10 p-2 text-[11px] text-rose-300">
                          <span>Task didn’t finish</span>
                          <button
                            type="button"
                            onClick={() => onRetryTask(activeRun.runId, t.id)}
                            className="shrink-0 rounded bg-rose-500/25 px-2 py-0.5 text-[10px] font-semibold text-white"
                          >
                            Retry
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        )}

        {/* ============================================================ CRUCIBLE FISH RAG */}
        {tab === 'rag' && (
          <div className="space-y-3">
            <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 p-3 text-xs text-emerald-200">
              <div className="flex items-center gap-1.5 font-semibold text-emerald-300">
                <BookOpen className="h-4 w-4" />
                Crucible Fish Live RAG Knowledge Base
              </div>
              <p className="mt-1 text-[11px] text-emerald-200/80">
                {health?.rag.documentCount ?? 0} authoritative documents · {health?.rag.chunkCount ?? 0} indexed chunks powering all 11 agents on every turn.
              </p>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault()
                void runRagSearch(ragQuery)
              }}
              className="flex gap-1.5"
            >
              <input
                value={ragQuery}
                onChange={(e) => setRagQuery(e.target.value)}
                aria-label="Search knowledge base"
                placeholder="Search the knowledge base…"
                className="flex-1 rounded-xl border border-[#2a2e38] bg-[#17191e] px-3 py-2 text-xs text-white placeholder-[#687182] outline-none focus:border-emerald-500/50"
              />
              <button
                type="submit"
                aria-label="Search knowledge base"
                disabled={ragLoading || !ragQuery.trim()}
                className="rounded-xl bg-emerald-500 px-3 text-[#052010] hover:bg-emerald-400"
              >
                <Search className="h-3.5 w-3.5" />
              </button>
            </form>

            {ragLoading ? (
              <div className="py-4 text-center text-xs text-[#838b9d]">Searching Crucible corpus...</div>
            ) : (
              <div className="space-y-2">
                {ragResults.map((r) => (
                  <div key={r.id} className="rounded-xl border border-[#23262e] bg-[#16181d] p-3 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[10px] text-emerald-400">{r.id}</span>
                      <span className="rounded bg-[#222630] px-1.5 py-0.5 text-[10px] text-[#98a1b3]">
                        score {r.score}
                      </span>
                    </div>
                    <div className="mt-1 font-semibold text-white">{r.heading}</div>
                    <div className="text-[10px] text-[#7c8496]">{r.docTitle}</div>
                    <p className="mt-1.5 text-[11px] leading-relaxed text-[#b2bac8]">{r.snippet}</p>
                  </div>
                ))}
              </div>
            )}

            {health?.rag.documents && (
              <div className="pt-2">
                <div className="mb-1.5 text-[11px] font-semibold text-[#8c95a6]">Indexed Documents</div>
                <div className="space-y-1">
                  {health.rag.documents.map((doc) => (
                    <div
                      key={doc.docId}
                      className="flex items-center justify-between rounded-lg bg-[#16181d] px-2.5 py-1.5 text-[11px]"
                    >
                      <span className="truncate text-[#d4d8e2]">{doc.title}</span>
                      <span className="shrink-0 font-mono text-[10px] text-[#7c8496]">
                        {doc.chunkCount} chunks
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* ============================================================ ARTIFACTS & CHARTS */}
        {tab === 'artifacts' && (
          <div className="space-y-3">
            {allRuns.length > 1 && (
              <div className="min-w-0">
                <label className="mb-1 block text-[11px] text-[#838b9d]">Run History ({allRuns.length})</label>
                <select
                  value={activeRun?.runId ?? ''}
                  onChange={(e) => onSelectRun(e.target.value)}
                  className="w-full min-w-0 truncate rounded-xl border border-[#2a2e38] bg-[#17191e] px-2.5 py-2 text-xs text-white outline-none"
                >
                  {allRuns.map((r) => (
                    <option key={r.runId} value={r.runId}>
                      {r.title.slice(0, 36)}{r.title.length > 36 ? '...' : ''} ({r.status} · W{r.currentWave}/6)
                    </option>
                  ))}
                </select>
              </div>
            )}
            {!activeRun ? (
              <div className="rounded-xl border border-[#242832] bg-[#17191e] p-4 text-center text-xs text-[#8b93a4]">
                Run a simulation to inspect generated charts, verified tables, personas, QA report, and PDF.
              </div>
            ) : (
              <>
                {/* Quick PDF downloads (adaptive Brief + Full Simulation Report) */}
                {(() => {
                  const briefArt =
                    activeRun.artifacts.find((a) => a.path.endsWith('_Brief_Report.pdf')) ||
                    activeRun.artifacts.find((a) => a.path.endsWith('_Executive_Brief.pdf'))
                  const fullArt =
                    activeRun.artifacts.find((a) => a.path.endsWith('_Full_Simulation_Report.pdf')) ||
                    activeRun.artifacts.find((a) => a.path.endsWith('_Simulation_Report.pdf')) ||
                    activeRun.artifacts.find((a) => a.path.endsWith('.pdf') && a.path !== briefArt?.path)
                  if (!briefArt && !fullArt) return null
                  return (
                    <div className="space-y-1.5">
                      {briefArt && (
                        <a
                          href={api.artifactUrl(activeRun.runId, briefArt.path)}
                          target="_blank"
                          rel="noreferrer"
                          download={briefArt.path}
                          className="flex items-center justify-center gap-2 rounded-xl bg-emerald-500 px-3 py-2 text-xs font-semibold text-[#052010] transition hover:bg-emerald-400"
                        >
                          <Download className="h-3.5 w-3.5 shrink-0" />
                          <span className="truncate">{briefArt.path}</span>
                        </a>
                      )}
                      {fullArt && (
                        <a
                          href={api.artifactUrl(activeRun.runId, fullArt.path)}
                          target="_blank"
                          rel="noreferrer"
                          download={fullArt.path}
                          className="flex items-center justify-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs font-semibold text-emerald-200 transition hover:bg-emerald-500/20"
                        >
                          <Download className="h-3.5 w-3.5 shrink-0" />
                          <span className="truncate">{fullArt.path}</span>
                        </a>
                      )}
                    </div>
                  )
                })()}

                {/* File List */}
                <div className="max-h-56 space-y-1 overflow-y-auto rounded-xl border border-[#23262e] bg-[#15171c] p-2">
                  {activeRun.artifacts
                    .filter((a) => !a.path.startsWith('_'))
                    .map((a) => (
                      <button
                        key={a.path}
                        type="button"
                        onClick={() => void openArtifact(a.path)}
                        className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs transition ${
                          selectedArtifact === a.path
                            ? 'bg-[#232732] text-emerald-300'
                            : 'text-[#c8cedb] hover:bg-[#1c1f26]'
                        }`}
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          {a.type === 'png' ? (
                            <ImageIcon className="h-3.5 w-3.5 shrink-0 text-violet-400" />
                          ) : (
                            <FileText className="h-3.5 w-3.5 shrink-0 text-[#7c8496]" />
                          )}
                          <span className="truncate font-mono text-[11px]">{a.path}</span>
                        </span>
                        <span className="shrink-0 text-[10px] text-[#6d7586]">
                          {(a.size / 1024).toFixed(1)} KB
                        </span>
                      </button>
                    ))}
                </div>

                {/* Inline Preview */}
                {selectedArtifact && (
                  <div className="rounded-xl border border-[#242832] bg-[#111317] p-3">
                    <div className="mb-2 flex items-center justify-between">
                      <span className="truncate font-mono text-[11px] font-semibold text-white">
                        {selectedArtifact}
                      </span>
                      <a
                        href={api.artifactUrl(activeRun.runId, selectedArtifact)}
                        target="_blank"
                        rel="noreferrer"
                        className="text-[11px] text-emerald-400 hover:underline"
                      >
                        Raw
                      </a>
                    </div>
                    {selectedArtifact.endsWith('.png') ? (
                      <img
                        src={api.artifactUrl(activeRun.runId, selectedArtifact)}
                        onError={() => { setSelectedArtifact(null); onError('open artifact') }}
                        alt={selectedArtifact}
                        className="w-full rounded-lg border border-[#262a33]"
                      />
                    ) : selectedArtifact.endsWith('.pdf') ? (
                      <div className="space-y-2 py-4 text-center text-xs text-[#9ca4b4]">
                        <p>PDF reports open in your browser viewer.</p>
                        <a
                          href={api.artifactUrl(activeRun.runId, selectedArtifact)}
                          target="_blank"
                          rel="noreferrer"
                          download={selectedArtifact}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1.5 font-semibold text-[#052010] hover:bg-emerald-400"
                        >
                          <Download className="h-3.5 w-3.5" /> Open {selectedArtifact}
                        </a>
                      </div>
                    ) : artifactLoading ? (
                      <div className="py-4 text-center text-xs text-[#838b9d]">Loading...</div>
                    ) : selectedArtifact.endsWith('.md') ? (
                      <div className="max-h-80 overflow-y-auto">
                        <MarkdownView content={artifactText} />
                      </div>
                    ) : (
                      <pre className="max-h-80 overflow-auto text-[11px] text-[#c7cdd9]">
                        {artifactText.slice(0, 12000)}
                      </pre>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* ============================================================ LOGS */}
        {tab === 'logs' && (
          <div className="space-y-2">
            <div className="flex items-center gap-1.5 text-[11px] text-[#838b9d]">
              <Terminal className="h-3.5 w-3.5 text-emerald-400" />
              Secret-free sandbox & orchestrator logs
            </div>
            {!activeRun || activeRun.logs.length === 0 ? (
              <div className="rounded-xl border border-[#242832] bg-[#17191e] p-4 text-center text-xs text-[#7c8496]">
                No execution logs yet.
              </div>
            ) : (
              <div className="space-y-1.5 font-mono text-[11px]">
                {activeRun.logs.map((lg, i) => (
                  <div
                    key={i}
                    className={`rounded-lg border p-2 ${
                      lg.level === 'error'
                        ? 'border-rose-500/30 bg-rose-500/10 text-rose-200'
                        : lg.level === 'warn'
                          ? 'border-amber-500/30 bg-amber-500/10 text-amber-200'
                          : 'border-[#22252d] bg-[#15171c] text-[#c4cbd8]'
                    }`}
                  >
                    <div className="flex items-center justify-between text-[10px] text-[#788092]">
                      <span>
                        {lg.wave !== undefined ? `W${lg.wave} ` : ''}
                        {lg.agentId ? `[${lg.agentId}]` : ''}
                      </span>
                      <span>{new Date(lg.timestamp).toLocaleTimeString()}</span>
                    </div>
                    <div className="mt-0.5 break-words">{lg.message}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </aside>
  )
}
