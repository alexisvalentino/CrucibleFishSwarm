import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { api, ChatModelError } from './api'
import type {
  AgentProfile,
  AgentHandoffLog,
  OfficeMilestone,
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
import { ResultsWorkbench, type WorkbenchTab } from './components/ResultsWorkbench'
import { addHandoff, officeStatus } from './officeStatus'
import { ActionToast, ConfirmActionDialog, type Confirmation } from './components/ActionFeedback'
import { actionFeedback, type StudioAction } from './actionFeedback'

const AgentOffice = lazy(() => import('./components/office/AgentOffice'))

export default function App() {
  const [health, setHealth] = useState<HealthResponse | null>(null)
  const [agents, setAgents] = useState<AgentProfile[]>([])
  const [selectedAgentId, setSelectedAgentId] = useState<string>('tin')
  const selectedAgentIdRef = useRef<string>('tin')
  selectedAgentIdRef.current = selectedAgentId

  const [sessionId, setSessionId] = useState<string>('')
  const selectedSessionRef = useRef({ id: '', revision: 0 })
  const [sessions, setSessions] = useState<SavedSessionSummary[]>([])
  const [threads, setThreads] = useState<Record<string, ChatMessage[]>>({})
  const [intake, setIntake] = useState<IntakeState | null>(null)
  const [intakeSections, setIntakeSections] = useState<IntakeSectionDef[]>([])
  const [ephemeral, setEphemeral] = useState(true)
  const [includeMaya, setIncludeMaya] = useState(false)
  const [updatingTeam, setUpdatingTeam] = useState(false)
  const teamRequest = useRef(false)

  const [runs, setRuns] = useState<CrucibleRunState[]>([])
  const [activeRunId, setActiveRunId] = useState<string | null>(null)
  const [unreadCounts, setUnreadCounts] = useState<Record<string, number>>({})
  const [agentWorkStreams, setAgentWorkStreams] = useState<Record<string, AgentWorkStream>>({})

  const [sending, setSending] = useState(false)
  const [sendingAgent, setSendingAgent] = useState<string | null>(null)
  const [streamingText, setStreamingText] = useState<string>('')
  const [inspectorOpen, setInspectorOpen] = useState(false)
  const [inspectorTab, setInspectorTab] = useState<'details' | 'waves' | 'rag' | 'artifacts' | 'logs'>('details')
  const [workbenchRunId, setWorkbenchRunId] = useState<string | null>(null)
  const [workbenchTab, setWorkbenchTab] = useState<WorkbenchTab>('overview')
  const [officeOpen, setOfficeOpen] = useState(false)
  const [reconnecting, setReconnecting] = useState(false)
  const [toast, setToast] = useState<string | null>(null)
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null)
  const [offlineMode, setOfflineMode] = useState(false)
  const [offlineWarningDismissed, setOfflineWarningDismissed] = useState(false)
  const needsProvider = Boolean(health && (health.providerMode === 'offline' || (!health.providerMode && !health.geminiConfigured)) && !offlineMode)
  useEffect(() => {
    if (!needsProvider) setOfflineWarningDismissed(false)
  }, [needsProvider])
  const offlineWarning = needsProvider && !offlineWarningDismissed
    ? `Using the offline engine. ${health?.providerSettings === 'desktop'
      ? 'Open Provider & Settings in the desktop menu to enable live AI.'
      : health?.providerSettings === 'web'
        ? 'Open Provider in the sidebar or configure Gemini on the server to enable live AI.'
        : 'Configure Gemini on the server to enable live AI.'}`
    : null
  const [bootError, setBootError] = useState<string | null>(null)

  const addModelErrorToChat = useCallback((error: unknown) => {
    const raw = error instanceof Error ? error.message : String(error ?? '')
    const text = /timed out|timeout/i.test(raw)
      ? 'The selected model timed out before it finished. Try again, choose a faster model, or switch to Gemini.'
      : /503|high demand|unavailable/i.test(raw)
        ? 'The selected model is temporarily unavailable or under high demand. Try again shortly or switch to Gemini.'
        : /401|403|api key|permission/i.test(raw)
          ? 'The selected model rejected the request. Check the API key, model ID, or endpoint permissions.'
          : 'The selected model could not complete this request. Check Provider settings and try again, or switch to Gemini.'
    const msg: ChatMessage = { id: `model-error-${Date.now()}`, agentId: 'tin', role: 'assistant', senderName: 'Tin', content: `### Model request failed\n\n${text}`, timestamp: new Date().toISOString() }
    setThreads(previous => ({ ...previous, tin: [...(previous.tin ?? []), msg] }))
  }, [])

  const showToast = useCallback((action: StudioAction, error?: unknown) => setToast(actionFeedback(action, error)), [])

  const applyBootstrap = useCallback((boot: ChatBootstrap) => {
    if (selectedSessionRef.current.id !== boot.sessionId) {
      selectedSessionRef.current = { id: boot.sessionId, revision: selectedSessionRef.current.revision + 1 }
      setStreamingText('')
      setSending(false)
    }
    api.bindSession(boot.sessionId)
    setSessionId(boot.sessionId)
    setSessions(boot.sessions ?? [])
    setThreads(boot.threads)
    setIntake(boot.intake)
    setIntakeSections(boot.intakeSections)
    setEphemeral(boot.ephemeral)
    setIncludeMaya(boot.includeMaya)
    setOfflineMode(boot.offlineMode)
    setActiveRunId(boot.activeRunId ?? null)
  }, [])

  const refreshRuns = useCallback(async () => {
    try { setRuns((await api.listRuns()).runs) } catch (error) { showToast('refresh runs', error) }
  }, [showToast])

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
        setBootError('CrucibleFish could not connect to the local backend. Start the backend, then reload this page.')
      }
    })()
    return () => {
      alive = false
    }
  }, [applyBootstrap])

  // Subscribe to SSE for activeRun (stable across agent switches using selectedAgentIdRef!)
  useEffect(() => {
    setReconnecting(false)
    setAgentWorkStreams({})
    if (!activeRunId) {
      return
    }
    const es = new EventSource(`/api/runs/${encodeURIComponent(activeRunId)}/events`)
    const owner = selectedSessionRef.current
    let closed = false
    let previousStatus: CrucibleRunState['status'] | undefined
    es.onerror = () => {
      if (closed || selectedSessionRef.current !== owner) return
      setReconnecting(true)
      setAgentWorkStreams({})
    }
    es.onmessage = (evt) => {
      if (closed || selectedSessionRef.current !== owner) return
      try {
        const parsed = JSON.parse(evt.data) as {
          type: string
          payload: CrucibleRunState | AgentWorkStream | AgentHandoffLog | { threadAgentId: string; message: ChatMessage }
            | { runId: string; index: number; item: OfficeMilestone }
        }
        if (parsed.type === 'state' && parsed.payload && 'runId' in parsed.payload && 'tasks' in parsed.payload) {
          const updated = parsed.payload as CrucibleRunState
          if (updated.runId !== activeRunId) return
          setReconnecting(false)
          if (updated.status === 'failed' && previousStatus && previousStatus !== 'failed') showToast('finish run')
          previousStatus = updated.status
          setRuns((prev) => {
            const exists = prev.some((r) => r.runId === updated.runId)
            return exists ? prev.map((r) => (r.runId === updated.runId ? updated : r)) : [updated, ...prev]
          })
          if (updated.status === 'completed' || updated.status === 'failed' || updated.status === 'cancelled') {
            setAgentWorkStreams({})
            void api.chatState(owner.id).then((b) => {
              if (closed || selectedSessionRef.current !== owner || b.sessionId !== owner.id) return
              setThreads(b.threads)
              setSessions(b.sessions ?? [])
            }).catch(error => { if (!closed && selectedSessionRef.current === owner) showToast('refresh chat', error) })
          }
        } else if (parsed.type === 'handoff' && parsed.payload && 'fromAgentId' in parsed.payload) {
          const entry = parsed.payload
          setRuns(prev => prev.map(r => r.runId === activeRunId ? addHandoff(r, entry) : r))
        } else if (parsed.type === 'milestone' && parsed.payload && 'item' in parsed.payload) {
          const { runId, item, index } = parsed.payload
          if (runId !== activeRunId) return
          setRuns(prev => prev.map(r => r.runId === runId && r.milestones?.length === index
            ? { ...r, milestones: [...r.milestones, item] } : r))
        } else if (parsed.type === 'agent_stream' && parsed.payload && 'agentId' in parsed.payload) {
          const streamEvt = parsed.payload as AgentWorkStream
          if (streamEvt.runId !== activeRunId) return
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
      closed = true
      es.close()
    }
  }, [activeRunId, sessionId, showToast])

  const selectedAgent = useMemo(
    () => agents.find((a) => a.id === selectedAgentId) ?? agents[0] ?? null,
    [agents, selectedAgentId],
  )
  const activeRun = useMemo(
    () => runs.find((r) => r.runId === activeRunId) ?? null,
    [runs, activeRunId],
  )
  const ready = Boolean(selectedAgent)
  const reviewPending = Boolean(intake?.readyForConfirmation && threads.tin?.at(-1)?.confirmationGateReady)
  const officeRun = reviewPending && activeRun?.status !== 'running' ? null : activeRun
  const disconnected = reconnecting && officeRun?.status === 'running'
  const studioNotification = officeOpen
    ? null
    : toast
      ? { text: toast }
      : !workbenchRunId && offlineWarning
        ? { text: offlineWarning, warning: true }
        : null
  useEffect(() => {
    if (!ready) return
    const composer = document.querySelector<HTMLElement>('[data-chat-composer]')
    const studio = composer?.closest<HTMLElement>('[data-studio]')
    if (!composer || !studio) return
    const reserve = () => studio.style.setProperty('--studio-toast-bottom', `${composer.offsetHeight + 12}px`)
    reserve()
    const observer = new ResizeObserver(reserve)
    observer.observe(composer)
    return () => observer.disconnect()
  }, [ready])

  const handleSelectAgent = (id: string) => {
    setSelectedAgentId(id)
    setUnreadCounts((prev) => {
      if (!prev[id]) return prev
      const next = { ...prev }
      delete next[id]
      return next
    })
  }

  const handleSend = async (text: string, reviewedId?: string) => {
    if (!selectedAgent || sending) return
    setSending(true)
    setSendingAgent(selectedAgent.id)
    setStreamingText('')
    setToast(null)
    const targetId = selectedAgent.id
    const latest = threads[targetId]?.at(-1)
    const confirmationId = reviewedId ?? (latest?.confirmationGateReady ? latest.id : undefined)
    const origin = selectedSessionRef.current
    const isCurrent = () => selectedSessionRef.current === origin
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
        if (isCurrent()) setStreamingText(visible)
      }, confirmationId).catch(async err => {
        if (!isCurrent()) return null
        const boot = await api.chatState(origin.id).catch(() => null)
        if (!isCurrent()) return null
        if (boot) applyBootstrap(boot)
        if (err instanceof ChatModelError) {
          addModelErrorToChat(err)
          handleSelectAgent('tin')
        } else {
          showToast('send message', err)
        }
        return null
      })
      if (!res) return
      if (!isCurrent()) return
      setStreamingText('')
      if (res.assistantMessage) {
        const reply = res.assistantMessage
        setThreads(previous => ({ ...previous, [reply.agentId]: [...(previous[reply.agentId] ?? []), reply] }))
        if (reply.agentId === 'tin' && targetId !== 'tin') handleSelectAgent('tin')
      }
      const boot = await api.chatState(res.sessionId || origin.id)
      if (!isCurrent()) return
      applyBootstrap(boot)
      if (res.launchedRunId) {
        setActiveRunId(res.launchedRunId)
        setInspectorTab('waves')
        setInspectorOpen(true)
        await refreshRuns()
      }
    } catch (err) {
      if (!isCurrent()) return
      setStreamingText('')
      showToast('refresh chat', err)
    } finally {
      if (isCurrent()) {
        setStreamingText('')
        setSending(false)
      }
    }
  }

  const handleApproveLaunch = (reviewedId: string) => handleSend('/approve', reviewedId)

  // Clicking '+' saves current session in History & starts a fresh new simulation chat
  const handleNewSession = async () => {
    setToast(null)
    try {
      const boot = await api.createSession()
      applyBootstrap(boot)
      setAgentWorkStreams({})
      setUnreadCounts({})
      handleSelectAgent('tin')
      await refreshRuns()
    } catch (err) {
      showToast('create chat', err)
    }
  }

  // Clicking any saved session in History opens its full 11-agent chat & linked run so you can inspect or continue chatting
  const handleSelectSession = async (targetSessionId: string) => {
    setToast(null)
    try {
      const boot = await api.selectSession(targetSessionId)
      applyBootstrap(boot)
      setAgentWorkStreams({})
      setUnreadCounts({})
      handleSelectAgent('tin')
      await refreshRuns()
    } catch (err) {
      showToast('open chat', err)
    }
  }

  const handleRenameSession = async (targetSessionId: string, title: string) => {
    try {
      const boot = await api.renameSession(targetSessionId, title)
      applyBootstrap(boot)
      await refreshRuns()
    } catch (err) {
      showToast('rename chat', err)
    }
  }

  // Deletes ONLY the targeted session & its linked run (preserves all other saved runs)
  const handleDeleteSession = (targetSessionId: string) => {
    const target = sessions.find(item => item.id === targetSessionId)
    if (!target) return showToast('delete run', 'Run not found')
    if (target.runStatus === 'running') return showToast('delete run', 'Stop the run before deleting it')
    setConfirmation({
      title: 'Delete run?',
      description: `“${target.title}” and its chat, simulation files, and reports will be permanently deleted. Other saved runs are kept.`,
      label: 'Delete run',
      pendingLabel: 'Deleting…',
      perform: () => deleteSession(targetSessionId),
    })
  }

  const deleteSession = async (targetSessionId: string) => {
    setToast(null)
    try {
      const boot = await api.deleteSession(targetSessionId)
      applyBootstrap(boot)
      setAgentWorkStreams({})
      setUnreadCounts({})
      await refreshRuns()
    } catch (err) {
      showToast('delete run', err)
    }
  }

  // Clear Chat on Tin deletes ONLY the currently selected run/session; on a specialist clears only that specialist's thread
  const handleClearAgentChat = (agentId: string) => {
    if (agentId === 'tin') {
      handleDeleteSession(sessionId)
      return
    }
    const name = agents.find(agent => agent.id === agentId)?.name ?? 'this specialist'
    setConfirmation({ title: `Clear ${name}’s chat?`, description: 'Only this specialist’s messages are removed. Your simulation and other conversations are kept.', label: 'Clear chat', pendingLabel: 'Clearing…', perform: () => clearAgentChat(agentId, sessionId) })
  }

  const clearAgentChat = async (agentId: string, targetSessionId: string) => {
    setToast(null)
    try {
      const boot = await api.clearChat(agentId, targetSessionId)
      applyBootstrap(boot)
      setAgentWorkStreams({})
      setUnreadCounts({})
      await refreshRuns()
    } catch (err) {
      showToast('clear chat', err)
    }
  }

  const handleToggleMaya = async (val: boolean) => {
    if (teamRequest.current) return
    teamRequest.current = true
    setUpdatingTeam(true)
    const owner = selectedSessionRef.current
    try {
      const res = await api.updateSettings({ includeMaya: val })
      if (selectedSessionRef.current === owner) {
        setIncludeMaya(res.includeMaya)
        setIntake(res.intake)
      }
    } catch (err) {
      showToast('update team', err)
    } finally {
      teamRequest.current = false
      setUpdatingTeam(false)
    }
  }

  const handleCancelRun = (runId: string) => {
    setConfirmation({ title: 'Stop this run?', description: 'The current work stops. Completed waves and the checkpoint are kept so you can resume later.', label: 'Stop run', pendingLabel: 'Stopping…', perform: () => stopRun(runId) })
  }

  const stopRun = async (runId: string) => {
    const owner = selectedSessionRef.current
    setToast(null)
    try {
      await api.cancelRun(runId)
      const boot = await api.chatState(owner.id)
      if (selectedSessionRef.current === owner) {
        applyBootstrap(boot)
        setAgentWorkStreams({})
      }
      await refreshRuns()
    } catch (err) {
      showToast('stop run', err)
    }
  }

  const handleResumeRun = async (runId: string) => {
    setToast(null)
    try {
      await api.resumeRun(runId, sessionId)
      await refreshRuns()
    } catch (err) {
      showToast('resume run', err)
    }
  }

  const handleRetryTask = async (runId: string, taskId: string) => {
    setToast(null)
    try {
      await api.retryTask(runId, taskId, sessionId)
      await refreshRuns()
    } catch (err) {
      showToast('retry task', err)
    }
  }

  const handlePurgeRun = (runId: string) => {
    const title = runs.find(run => run.runId === runId)?.title ?? 'this run'
    setConfirmation({ title: 'Delete this run?', description: `The checkpoint and reports for “${title}” will be permanently deleted. The chat is kept.`, label: 'Delete run', pendingLabel: 'Deleting…', perform: () => purgeRun(runId) })
  }

  const purgeRun = async (runId: string) => {
    setToast(null)
    const selection = selectedSessionRef.current
    const owner = sessions.find((s) => s.activeRunId === runId)
    try {
      await api.purgeRun(runId)
      const boot = await api.chatState(selection.id)
      if (selectedSessionRef.current === selection) {
        if (owner?.id === selection.id) applyBootstrap(boot)
        else {
          setSessions(boot.sessions ?? [])
          setActiveRunId(active => active === runId ? null : active)
        }
      }
      await refreshRuns()
    } catch (err) {
      showToast('delete run', err)
    }
  }

  const handleSelectRunInInspector = async (runId: string) => {
    const owner = sessions.find((s) => s.activeRunId === runId)
    if (owner && owner.id !== sessionId) {
      await handleSelectSession(owner.id)
      return
    }
    setActiveRunId(runId)
  }

  if (bootError !== null) {
    return (
      <div className="flex h-screen items-center justify-center bg-[#0d0e11] p-6 text-center text-white">
        <div className="max-w-md rounded-2xl border border-rose-500/30 bg-[#15171c] p-6">
          <h1 className="text-base font-semibold">Studio unavailable</h1>
          <p className="mt-2 text-sm text-[#a4adbd]">Running from source? Start the studio with <code>npm run dev</code>. In the desktop app, use <strong>Restart Local Engine</strong>.</p>
          <button type="button" onClick={() => window.location.reload()} className="mt-4 min-h-11 rounded-lg bg-emerald-400 px-4 text-sm font-semibold text-[#052010] focus-visible:outline-2">Try again</button>
        </div>
        {bootError && <ActionToast text={bootError} onDismiss={() => setBootError('')} />}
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
    <div data-studio className="flex h-screen w-screen overflow-hidden bg-[#0d0e11] text-[#eceef2]">
      <Sidebar
        agents={agents}
        selectedAgentId={selectedAgent.id}
        onSelectAgent={handleSelectAgent}
        threads={threads}
        unreadCounts={unreadCounts}
        activeRun={activeRun}
        includeMaya={includeMaya}
        updatingTeam={updatingTeam}
        health={health}
        offlineMode={offlineMode}
        onProviderChange={(status) => setHealth((previous) => previous && { ...previous, ...status })}
        sessions={sessions}
        activeSessionId={sessionId}
        onToggleMaya={handleToggleMaya}
        onNewRun={handleNewSession}
        onSelectSession={handleSelectSession}
        onRenameSession={handleRenameSession}
        onDeleteSession={handleDeleteSession}
      />

      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <ChatPanel
          sessionId={sessionId}
          agent={selectedAgent}
          allAgents={agents}
          messages={threads[selectedAgent.id] ?? []}
          intake={intake}
          intakeSections={intakeSections}
          activeRun={activeRun}
          agentWorkStreams={agentWorkStreams}
          offlineMode={offlineMode}
          sending={sending}
          streamingText={sendingAgent === selectedAgent.id ? streamingText : ''}
          isSendingHere={sendingAgent === selectedAgent.id}
          inspectorOpen={inspectorOpen}
          onToggleInspector={() => setInspectorOpen((v) => !v)}
          officeStatus={disconnected ? 'Reconnecting' : officeStatus(officeRun, reviewPending, agentWorkStreams.maya)}
          onOpenOffice={() => setOfficeOpen(true)}
          notification={studioNotification}
          onDismissNotification={() => {
            if (toast) setToast(null)
            else setOfflineWarningDismissed(true)
          }}
          onOpenTab={(tab) => {
            setInspectorTab(tab)
            setInspectorOpen(true)
          }}
          onOpenResultsWorkbench={(rId) => {
            setActiveRunId(rId)
            setWorkbenchTab('overview')
            setWorkbenchRunId(rId)
          }}
          onSend={handleSend}
          onApproveLaunch={handleApproveLaunch}
          onClearChat={() => handleClearAgentChat(selectedAgent.id)}
          onCancelRun={handleCancelRun}
          onSelectAgent={handleSelectAgent}
          onError={showToast}
        />
      </div>

      {officeOpen && (
        <Suspense fallback={<div role="status" className="fixed inset-0 z-50 grid place-items-center bg-black/70">Opening Agent Office…</div>}>
          <AgentOffice key={`${sessionId}:${officeRun?.runId ?? 'intake'}`} run={officeRun} agents={agents}
            streams={agentWorkStreams} approval={reviewPending} intake={intake} sections={intakeSections} includeMaya={includeMaya}
            offline={offlineMode || needsProvider} disconnected={disconnected} sendingAgent={sending ? sendingAgent : null}
            onClose={() => setOfficeOpen(false)}
            onChat={id => { setOfficeOpen(false); handleSelectAgent(id) }}
            onWaves={() => { setOfficeOpen(false); setInspectorTab('waves'); setInspectorOpen(true) }}
            onResults={tab => {
              if (!officeRun) return
              setOfficeOpen(false)
              setWorkbenchTab(tab)
              setWorkbenchRunId(officeRun.runId)
            }} />
        </Suspense>
      )}
      {workbenchRunId && (
        <ResultsWorkbench
          runId={workbenchRunId}
          initialTab={workbenchTab}
          onBackToChat={() => setWorkbenchRunId(null)}
          onError={showToast}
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
          onError={showToast}
        />
      )}
      {confirmation && <ConfirmActionDialog action={confirmation} onClose={() => setConfirmation(null)} />}
    </div>
  )
}
