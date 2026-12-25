import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { api } from './api'
import type {
  AgentProfile,
  AgentWorkStream,
  ChatBootstrap,
  ChatMessage,
  CrucibleRunState,
  HealthResponse,
  IntakeSectionDef,
  IntakeState,
  SavedSessionSummary,
} from './types'
import { Sidebar } from './components/Sidebar'
import { ChatPanel } from './components/ChatPanel'
import { RightInspector } from './components/RightInspector'
import { ResultsWorkbench } from './components/ResultsWorkbench'

export default function App() {
  const [health, setHealth] = useState<HealthResponse | null>(null)
  const [agents, setAgents] = useState<AgentProfile[]>([])
  const [selectedAgentId, setSelectedAgentId] = useState<string>('tin')
  const selectedAgentIdRef = useRef<string>('tin')
  selectedAgentIdRef.current = selectedAgentId

  const [sessionId, setSessionId] = useState<string>('')
  const [sessions, setSessions] = useState<SavedSessionSummary[]>([])
  const [threads, setThreads] = useState<Record<string, ChatMessage[]>>({})
  const [intake, setIntake] = useState<IntakeState | null>(null)
  const [intakeSections, setIntakeSections] = useState<IntakeSectionDef[]>([])
  const [ephemeral, setEphemeral] = useState(true)
  const [includeMaya, setIncludeMaya] = useState(false)

  const [runs, setRuns] = useState<CrucibleRunState[]>([])
  const [activeRunId, setActiveRunId] = useState<string | null>(null)
  const [unreadCounts, setUnreadCounts] = useState<Record<string, number>>({})
  const [agentWorkStreams, setAgentWorkStreams] = useState<Record<string, AgentWorkStream>>({})

  const [sending, setSending] = useState(false)
  const [streamingText, setStreamingText] = useState<string>('')
  const [inspectorOpen, setInspectorOpen] = useState(false)
  const [inspectorTab, setInspectorTab] = useState<'details' | 'waves' | 'rag' | 'artifacts' | 'logs'>('details')
  const [workbenchRunId, setWorkbenchRunId] = useState<string | null>(null)
  const [errorBanner, setErrorBanner] = useState<string | null>(null)
  const [bootError, setBootError] = useState<string | null>(null)

  const applyBootstrap = useCallback((boot: ChatBootstrap) => {
    setSessionId(boot.sessionId)
    setSessions(boot.sessions ?? [])
    setThreads(boot.threads)
    setIntake(boot.intake)
    setIntakeSections(boot.intakeSections)
    setEphemeral(boot.ephemeral)
    setIncludeMaya(boot.includeMaya)
    setActiveRunId(boot.activeRunId ?? null)
  }, [])

  const refreshRuns = useCallback(async () => {
    const r = await api.listRuns()
    setRuns(r.runs)
  }, [])

  // Initial boot
  useEffect(() => {
    let alive = true
    ;(async () => {
      try {
        const [h, ag, boot, r] = await Promise.all([
          api.health(),
          api.agents(),
          api.chatState(),
          api.listRuns(),
        ])
        if (!alive) return
        setHealth(h)
        setAgents(ag.agents)
        applyBootstrap(boot)
        setRuns(r.runs)
        setBootError(null)
      } catch (err) {
        if (!alive) return
        setBootError(err instanceof Error ? err.message : String(err))
      }
    })()
    return () => {
      alive = false
    }
  }, [applyBootstrap])

  // Subscribe to SSE for activeRun (stable across agent switches using selectedAgentIdRef!)
  useEffect(() => {
    if (!activeRunId) {
      setAgentWorkStreams({})
      return
    }
    const es = new EventSource(`/api/runs/${encodeURIComponent(activeRunId)}/events`)
    es.onmessage = (evt) => {
      try {
        const parsed = JSON.parse(evt.data) as {
          type: string
          payload: CrucibleRunState | AgentWorkStream | { threadAgentId: string; message: ChatMessage }
        }
        if (parsed.type === 'state' && parsed.payload && 'runId' in parsed.payload && 'tasks' in parsed.payload) {
          const updated = parsed.payload as CrucibleRunState
          setRuns((prev) => {
            const exists = prev.some((r) => r.runId === updated.runId)
            return exists ? prev.map((r) => (r.runId === updated.runId ? updated : r)) : [updated, ...prev]
          })
          if (updated.status === 'completed' || updated.status === 'failed') {
            setAgentWorkStreams({})
            void api.chatState().then((b) => {
              setThreads(b.threads)
              setSessions(b.sessions ?? [])
            })
          }
        } else if (parsed.type === 'agent_stream' && parsed.payload && 'agentId' in parsed.payload) {
          const streamEvt = parsed.payload as AgentWorkStream
          setAgentWorkStreams((prev) => {
            if (!streamEvt.active) {
              const next = { ...prev }
              delete next[streamEvt.agentId]
              return next
            }
            return { ...prev, [streamEvt.agentId]: streamEvt }
          })
        } else if (parsed.type === 'chat_update' && parsed.payload && 'threadAgentId' in parsed.payload) {
          const raw = parsed.payload as Record<string, unknown>
          const threadAgentId = String(raw.threadAgentId ?? '')
          const msgObj = (
            raw.message && typeof raw.message === 'object'
              ? raw.message
              : {
                  id: String(raw.id ?? ''),
                  agentId: threadAgentId,
                  role: (raw.role === 'user' || raw.role === 'system' ? raw.role : 'assistant') as ChatMessage['role'],
                  senderName: String(raw.senderName ?? threadAgentId),
                  senderAvatar: typeof raw.senderAvatar === 'string' ? raw.senderAvatar : undefined,
                  content: typeof raw.content === 'string' ? raw.content : '',
                  timestamp: typeof raw.timestamp === 'string' ? raw.timestamp : new Date().toISOString(),
                  runId: typeof raw.runId === 'string' ? raw.runId : undefined,
                  wave: typeof raw.wave === 'number' ? raw.wave : undefined,
                  badgeLabel: typeof raw.badgeLabel === 'string' ? raw.badgeLabel : undefined,
                  kind: (raw.kind === 'dispatch' || raw.kind === 'deliverable' || raw.kind === 'handoff'
                    ? raw.kind
                    : undefined) as ChatMessage['kind'],
                }
          ) as ChatMessage
          if (!threadAgentId || !msgObj?.id) return
          setThreads((prev) => {
            const cur = (prev[threadAgentId] ?? []).filter(Boolean)
            if (cur.some((m) => m.id === msgObj.id)) return prev
            return { ...prev, [threadAgentId]: [...cur, msgObj] }
          })
          if (threadAgentId !== selectedAgentIdRef.current) {
            setUnreadCounts((prev) => ({ ...prev, [threadAgentId]: (prev[threadAgentId] ?? 0) + 1 }))
          }
        }
      } catch {
        // ignore keepalive
      }
    }
    return () => {
      es.close()
    }
  }, [activeRunId])

  const selectedAgent = useMemo(
    () => agents.find((a) => a.id === selectedAgentId) ?? agents[0] ?? null,
    [agents, selectedAgentId],
  )
  const activeRun = useMemo(
    () => runs.find((r) => r.runId === activeRunId) ?? null,
    [runs, activeRunId],
  )

  const handleSelectAgent = (id: string) => {
    setSelectedAgentId(id)
    setUnreadCounts((prev) => {
      if (!prev[id]) return prev
      const next = { ...prev }
      delete next[id]
      return next
    })
  }

  const handleSend = async (text: string) => {
    if (!selectedAgent) return
    setSending(true)
    setStreamingText('')
    setErrorBanner(null)
    const targetId = selectedAgent.id
    const tempUserMsg: ChatMessage = {
      id: `temp-${Date.now()}`,
      agentId: targetId,
      role: 'user',
      senderName: 'You',
      content: text,
      timestamp: new Date().toISOString(),
    }
    setThreads((prev) => ({
      ...prev,
      [targetId]: [...(prev[targetId] ?? []), tempUserMsg],
    }))

    try {
      const res = await api.streamMessage(targetId, text, (visible) => {
        setStreamingText(visible)
      })
      setStreamingText('')
      const boot = await api.chatState()
      applyBootstrap(boot)
      setIntake(res.intake)
      if (res.launchedRunId) {
        setActiveRunId(res.launchedRunId)
        setInspectorTab('waves')
        setInspectorOpen(true)
        await refreshRuns()
      }
    } catch (err) {
      setStreamingText('')
      setErrorBanner(err instanceof Error ? err.message : String(err))
      const boot = await api.chatState().catch(() => null)
      if (boot) applyBootstrap(boot)
    } finally {
      setSending(false)
    }
  }

  const handleApproveLaunch = async () => {
    setSending(true)
    setErrorBanner(null)
    try {
      const run = await api.createRun({ ephemeral, includeMaya })
      setActiveRunId(run.runId)
      setRuns((prev) => [run, ...prev])
      setInspectorTab('waves')
      setInspectorOpen(true)
      await api.startRun(run.runId)
      const boot = await api.chatState()
      applyBootstrap(boot)
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : String(err))
    } finally {
      setSending(false)
    }
  }

  // Clicking '+' saves current session in History & starts a fresh new simulation chat
  const handleNewSession = async () => {
    setErrorBanner(null)
    try {
      const boot = await api.createSession()
      applyBootstrap(boot)
      setAgentWorkStreams({})
      setUnreadCounts({})
      handleSelectAgent('tin')
      await refreshRuns()
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : String(err))
    }
  }

  // Clicking any saved session in History opens its full 11-agent chat & linked run so you can inspect or continue chatting
  const handleSelectSession = async (targetSessionId: string) => {
    setErrorBanner(null)
    try {
      const boot = await api.selectSession(targetSessionId)
      applyBootstrap(boot)
      setAgentWorkStreams({})
      setUnreadCounts({})
      handleSelectAgent('tin')
      await refreshRuns()
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : String(err))
    }
  }

  const handleRenameSession = async (targetSessionId: string, title: string) => {
    try {
      const boot = await api.renameSession(targetSessionId, title)
      applyBootstrap(boot)
      await refreshRuns()
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : String(err))
    }
  }

  // Deletes ONLY the targeted session & its linked run (preserves all other saved runs)
  const handleDeleteSession = async (targetSessionId: string) => {
    setErrorBanner(null)
    try {
      const boot = await api.deleteSession(targetSessionId)
      applyBootstrap(boot)
      setAgentWorkStreams({})
      setUnreadCounts({})
      await refreshRuns()
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : String(err))
    }
  }

  // Clear Chat on Tin deletes ONLY the currently selected run/session; on a specialist clears only that specialist's thread
  const handleClearAgentChat = async (agentId: string) => {
    if (agentId === 'tin') {
      const cur = sessions.find((s) => s.id === sessionId)
      if (
        cur &&
        (cur.activeRunId || cur.messageCount > 0) &&
        !window.confirm(`Delete "${cur.title}"? This permanently removes the selected chat and its simulation run while keeping your other saved runs intact.`)
      ) {
        return
      }
    }
    try {
      const boot = await api.clearChat(agentId)
      applyBootstrap(boot)
      setAgentWorkStreams({})
      setUnreadCounts({})
      await refreshRuns()
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : String(err))
    }
  }

  const handleToggleMaya = async (val: boolean) => {
    setIncludeMaya(val)
    const res = await api.updateSettings({ includeMaya: val })
    setIntake(res.intake)
  }

  const handleCancelRun = async (runId: string) => {
    try {
      await api.cancelRun(runId)
      const boot = await api.chatState()
      applyBootstrap(boot)
      setAgentWorkStreams({})
      await refreshRuns()
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : String(err))
    }
  }

  const handleResumeRun = async (runId: string) => {
    await api.resumeRun(runId)
    await refreshRuns()
  }

  const handleRetryTask = async (runId: string, taskId: string) => {
    await api.retryTask(runId, taskId)
    await refreshRuns()
  }

  const handlePurgeRun = async (runId: string) => {
    // If this run is linked to a saved session, delete that session cleanly too
    const owner = sessions.find((s) => s.activeRunId === runId)
    if (owner) {
      await handleDeleteSession(owner.id)
      return
    }
    await api.purgeRun(runId)
    await refreshRuns()
    if (activeRunId === runId) setActiveRunId(null)
  }

  const handleSelectRunInInspector = async (runId: string) => {
    const owner = sessions.find((s) => s.activeRunId === runId)
    if (owner && owner.id !== sessionId) {
      await handleSelectSession(owner.id)
      return
    }
    setActiveRunId(runId)
  }

  if (bootError) {
    return (
      <div className="flex h-screen items-center justify-center bg-[#0d0e11] p-6 text-center text-white">
        <div className="max-w-md rounded-2xl border border-rose-500/30 bg-[#15171c] p-6">
          <h1 className="text-base font-semibold text-rose-300">Backend Connection Needed</h1>
          <p className="mt-2 text-xs text-[#9aa3b2]">{bootError}</p>
          <p className="mt-3 text-xs text-[#7c8496]">
            Run <code className="rounded bg-[#22252e] px-1.5 py-0.5 text-emerald-300">npm run dev</code> to start both the Express API and Vite frontend.
          </p>
        </div>
      </div>
    )
  }

  if (!selectedAgent) {
    return (
      <div className="flex h-screen items-center justify-center bg-[#0d0e11] text-xs text-[#8d96a8]">
        Booting Crucible Multi-Agent Studio...
      </div>
    )
  }

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-[#0d0e11] text-[#eceef2]">
      <Sidebar
        agents={agents}
        selectedAgentId={selectedAgent.id}
        onSelectAgent={handleSelectAgent}
        threads={threads}
        unreadCounts={unreadCounts}
        activeRun={activeRun}
        includeMaya={includeMaya}
        health={health}
        sessions={sessions}
        activeSessionId={sessionId}
        onToggleMaya={handleToggleMaya}
        onNewRun={handleNewSession}
        onSelectSession={handleSelectSession}
        onRenameSession={handleRenameSession}
        onDeleteSession={handleDeleteSession}
      />

      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {errorBanner && (
          <div className="flex items-center justify-between border-b border-rose-500/30 bg-rose-500/10 px-5 py-2 text-xs text-rose-200">
            <span>{errorBanner}</span>
            <button
              type="button"
              onClick={() => setErrorBanner(null)}
              className="rounded px-2 py-0.5 text-[11px] hover:bg-rose-500/20"
            >
              Dismiss
            </button>
          </div>
        )}

        <ChatPanel
          sessionId={sessionId}
          agent={selectedAgent}
          allAgents={agents}
          messages={threads[selectedAgent.id] ?? []}
          intake={intake}
          intakeSections={intakeSections}
          activeRun={activeRun}
          agentWorkStreams={agentWorkStreams}
          health={health}
          sending={sending}
          streamingText={streamingText}
          inspectorOpen={inspectorOpen}
          onToggleInspector={() => setInspectorOpen((v) => !v)}
          onOpenTab={(tab) => {
            setInspectorTab(tab)
            setInspectorOpen(true)
          }}
          onOpenResultsWorkbench={(rId) => {
            setActiveRunId(rId)
            setWorkbenchRunId(rId)
          }}
          onSend={handleSend}
          onApproveLaunch={handleApproveLaunch}
          onClearChat={() => handleClearAgentChat(selectedAgent.id)}
          onCancelRun={handleCancelRun}
          onSelectAgent={handleSelectAgent}
        />
      </div>

      {workbenchRunId && (
        <ResultsWorkbench
          runId={workbenchRunId}
          onBackToChat={() => setWorkbenchRunId(null)}
        />
      )}

      {inspectorOpen && (
        <RightInspector
          agent={selectedAgent}
          tab={inspectorTab}
          onTabChange={setInspectorTab}
          activeRun={activeRun}
          allRuns={runs}
          health={health}
          onSelectRun={handleSelectRunInInspector}
          onCancelRun={handleCancelRun}
          onResumeRun={handleResumeRun}
          onRetryTask={handleRetryTask}
          onPurgeRun={handlePurgeRun}
        />
      )}
    </div>
  )
}
