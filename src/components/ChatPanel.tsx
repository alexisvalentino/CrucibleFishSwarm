import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Trash2,
  Check,
  CheckCircle2,
  Copy,
  Loader2,
  Play,
  PanelRightOpen,
  PanelRightClose,
  Users,
  FileDown,
  LayoutGrid,
  Building2,
} from 'lucide-react'
import type {
  AgentProfile,
  AgentWorkStream,
  ChatMessage,
  CrucibleRunState,
  IntakeSectionDef,
  IntakeState,
} from '../types'
import { MarkdownView } from './MarkdownView'
import { ActionToast } from './ActionFeedback'
import type { ReportActionError } from '../actionFeedback'

interface ChatPanelProps {
  sessionId: string
  agent: AgentProfile
  allAgents: AgentProfile[]
  messages: ChatMessage[]
  intake: IntakeState | null
  intakeSections: IntakeSectionDef[]
  activeRun: CrucibleRunState | null
  agentWorkStreams: Record<string, AgentWorkStream>
  offlineMode: boolean
  sending: boolean
  streamingText?: string
  isSendingHere: boolean
  inspectorOpen: boolean
  onToggleInspector: () => void
  onSend: (text: string) => void
  onClearChat: () => void
  onError: ReportActionError
  onApproveLaunch: (reviewedId: string) => void
  onCancelRun: (runId: string) => void
  onSelectAgent: (id: string) => void
  onOpenTab: (tab: 'details' | 'waves' | 'rag' | 'artifacts' | 'logs') => void
  onOpenResultsWorkbench?: (runId: string) => void
  officeStatus: string
  onOpenOffice: () => void
  notification?: { text: string; warning?: boolean } | null
  onDismissNotification?: () => void
}

interface SlashCommandDef {
  cmd: string
  usage: string
  description: string
  category: 'Run' | 'Experiment' | 'Navigation'
  autoSend: boolean
  insertText?: string
  localAction?: 'workbench' | 'office'
}

const SLASH_COMMANDS: SlashCommandDef[] = [
  { cmd: '/help', usage: '/help', description: 'Show all CrucibleFish slash commands, scale options & tips', category: 'Navigation', autoSend: true },
  { cmd: '/office', usage: '/office', description: 'Watch the team or replay this run locally', category: 'Navigation', autoSend: false, localAction: 'office' },
  { cmd: '/status', usage: '/status', description: 'List saved simulation runs, wave progress, verdicts & QA', category: 'Navigation', autoSend: true },
  { cmd: '/offline', usage: '/offline', description: 'Use the local engine without a model provider in this session', category: 'Navigation', autoSend: true },
  { cmd: '/online', usage: '/online', description: 'Switch this session back to the selected live provider', category: 'Navigation', autoSend: true },
  { cmd: '/workbench', usage: '/workbench', description: 'Open the 9-tab Results Workbench modal for the active run', category: 'Navigation', autoSend: true, localAction: 'workbench' },
  { cmd: '/defaults', usage: '/defaults', description: 'Fill remaining intake sections with disclosed defaults & preview plan', category: 'Run', autoSend: true },
  { cmd: '/approve', usage: '/approve', description: 'Approve the Pre-Run Blueprint and launch Waves 0–6 immediately', category: 'Run', autoSend: true },
  { cmd: '/reset', usage: '/reset', description: 'Reset the 8-section intake checklist for a fresh simulation idea', category: 'Run', autoSend: true },
  { cmd: '/scale', usage: '/scale 25k simulated customers over 60 days', description: 'Set custom study cohort (up to 50,000) and horizon (7–180 days)', category: 'Experiment', autoSend: false, insertText: '/scale 25k simulated customers over 60 days' },
  { cmd: '/ab', usage: '/ab PHP 999 vs PHP 1500', description: 'Configure a paired CRN Variant A vs. B pricing, channel, or UX test', category: 'Experiment', autoSend: false, insertText: '/ab ' },
  { cmd: '/walk', usage: '/walk [url]', description: 'Opt into a quiet customer-eyes walkthrough clicking core buttons on a live prototype', category: 'Experiment', autoSend: false, insertText: '/walk ' },
  { cmd: '/nopricing', usage: '/nopricing', description: 'Exclude pricing, monetization & revenue modeling from this run', category: 'Experiment', autoSend: true },
  { cmd: '/interview', usage: '/interview #14 <question>', description: 'Interview any generated synthetic customer by ID from the active completed run', category: 'Experiment', autoSend: false, insertText: '/interview #1 ' },
  { cmd: '/audit', usage: '/audit <question>', description: 'Ask @Sage for an immediate red-team risk audit on this run', category: 'Experiment', autoSend: false, insertText: '/audit ' },
]

const TIN_STARTERS: Array<{ label: string; prompt: string; autoSend?: boolean }> = [
  {
    label: 'I want to simulate an idea and analyze customer behaviors',
    prompt: 'I want to simulate an idea and analyze customer behaviors',
  },
  {
    label: 'Analyze a product website URL and run a Crucible simulation',
    prompt: 'Analyze this product website URL and run a Crucible simulation: ',
  },
  {
    label: 'Stress-test my pricing model and switching friction',
    prompt: 'I want to stress-test my pricing model, trust hurdles, and switching friction for my idea',
  },
  {
    label: 'Run a 10,000-profile adaptive customer journey study',
    prompt: 'I want to run a 10,000-profile adaptive customer journey study and 100 written customer interactions for my idea',
  },
  {
    label: 'Benchmark my startup against historical launches & live peers',
    prompt: 'I want to benchmark my startup concept against curated historical launches and live web-verified industry analogs',
  },
  {
    label: 'Show Crucible commands',
    prompt: 'help',
    autoSend: true,
  },
]

function TypingMarkdown({
  content,
  animate,
  onProgress,
  onDone,
}: {
  content: string
  animate: boolean
  onProgress?: () => void
  onDone?: () => void
}) {
  const [shownLen, setShownLen] = useState(animate ? 0 : content.length)

  useEffect(() => {
    if (!animate) {
      setShownLen(content.length)
      return
    }
    setShownLen(0)
    // Adaptive chunk size so both short replies and long confirmation blueprints finish smoothly (~1.2s–3.2s)
    const step = Math.max(4, Math.ceil(content.length / 95))
    let cur = 0
    const timer = window.setInterval(() => {
      cur = Math.min(content.length, cur + step)
      setShownLen(cur)
      onProgress?.()
      if (cur >= content.length) {
        window.clearInterval(timer)
        onDone?.()
      }
    }, 18)
    return () => window.clearInterval(timer)
  }, [content, animate])

  const isTyping = animate && shownLen < content.length
  const visible = isTyping ? content.slice(0, shownLen) : content

  return (
    <div
      onClick={() => {
        if (isTyping) {
          setShownLen(content.length)
          onDone?.()
        }
      }}
      title={isTyping ? 'Click to show full message immediately' : undefined}
    >
      <MarkdownView content={visible} />
      {isTyping && <span className="typing-caret" aria-hidden="true" />}
    </div>
  )
}

export function ChatPanel({
  sessionId,
  agent,
  allAgents,
  messages,
  intake,
  activeRun,
  agentWorkStreams,
  offlineMode,
  sending,
  streamingText = '',
  isSendingHere,
  inspectorOpen,
  onToggleInspector,
  onSend,
  onClearChat,
  onError,
  onApproveLaunch,
  onCancelRun,
  onSelectAgent,
  onOpenTab,
  onOpenResultsWorkbench,
  officeStatus,
  onOpenOffice,
  notification = null,
  onDismissNotification,
}: ChatPanelProps) {
  const [input, setInput] = useState('')
  const [showDelegates, setShowDelegates] = useState(false)
  const [mentionIndex, setMentionIndex] = useState(0)
  const [mentionDismissed, setMentionDismissed] = useState(false)
  const [slashIndex, setSlashIndex] = useState(0)
  const [slashDismissed, setSlashDismissed] = useState(false)
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const [isAtBottom, setIsAtBottom] = useState(true)
  const [animatingMsgId, setAnimatingMsgId] = useState<string | null>(null)

  const scrollRef = useRef<HTMLDivElement | null>(null)
  const endRef = useRef<HTMLDivElement | null>(null)
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)
  const mentionStripRef = useRef<HTMLDivElement | null>(null)
  const dragStateRef = useRef({ active: false, startX: 0, startScrollLeft: 0, dragged: false })
  const [draggingMentions, setDraggingMentions] = useState(false)
  const seenMsgIdsRef = useRef<Set<string>>(new Set())
  const initializedAgentRef = useRef<string | null>(null)
  const hadLiveStreamRef = useRef(false)

  useEffect(() => {
    if (streamingText) hadLiveStreamRef.current = true
  }, [streamingText])

  // Track seen messages per session+agent switch so ONLY non-streamed new assistant messages use synthetic typing
  useEffect(() => {
    const scopeKey = `${sessionId}:${agent.id}`
    if (initializedAgentRef.current !== scopeKey) {
      initializedAgentRef.current = scopeKey
      setAnimatingMsgId(null)
      setShowDelegates(false)
      setIsAtBottom(true)
      hadLiveStreamRef.current = false
      for (const m of messages) seenMsgIdsRef.current.add(m.id)
      return
    }
    const unseenAssistant = [...messages]
      .reverse()
      .find((m) => m.role === 'assistant' && !seenMsgIdsRef.current.has(m.id))
    for (const m of messages) seenMsgIdsRef.current.add(m.id)
    if (unseenAssistant) {
      if (hadLiveStreamRef.current || unseenAssistant.confirmationGateReady) {
        hadLiveStreamRef.current = false
        setAnimatingMsgId(null)
      } else {
        setAnimatingMsgId(unseenAssistant.id)
      }
    }
  }, [messages, agent.id, sessionId])

  // True ChatGPT / Codex style auto-expanding textarea (24px -> 220px)
  useLayoutEffect(() => {
    const el = textareaRef.current
    if (!el) return
    el.style.height = '0px'
    const next = Math.min(220, Math.max(24, el.scrollHeight))
    el.style.height = `${next}px`
    el.style.overflowY = el.scrollHeight > 220 ? 'auto' : 'hidden'
  }, [input, agent.id, sessionId])

  const scrollToBottom = (behavior: ScrollBehavior = 'smooth') => {
    endRef.current?.scrollIntoView({ behavior })
  }

  useEffect(() => {
    if (isAtBottom) {
      scrollToBottom(streamingText ? 'auto' : 'smooth')
    }
  }, [messages.length, sending, streamingText, agent.id, sessionId, activeRun?.currentWave, activeRun?.updatedAt])

  const handleScroll = () => {
    const el = scrollRef.current
    if (!el) return
    const dist = el.scrollHeight - el.scrollTop - el.clientHeight
    setIsAtBottom(dist < 90)
  }

  const mentionTokenMatch = !mentionDismissed ? /(?:^|\s)@([a-zA-Z0-9_-]*)$/.exec(input) : null
  const mentionQuery = mentionTokenMatch ? mentionTokenMatch[1].toLowerCase() : null
  const availableMentionAgents = allAgents.filter((a) => {
    if (a.id === agent.id) return false
    if (mentionQuery === null) return true
    return a.name.toLowerCase().includes(mentionQuery) || a.id.toLowerCase().includes(mentionQuery) || a.role.toLowerCase().includes(mentionQuery)
  })
  const showMentionMenu = (showDelegates || mentionQuery !== null) && availableMentionAgents.length > 0 && !input.startsWith('/')

  useEffect(() => {
    setMentionIndex(0)
  }, [mentionQuery, showDelegates])

  const pickMentionAgent = (name: string) => {
    if (mentionTokenMatch) {
      const start = mentionTokenMatch.index + (mentionTokenMatch[0].startsWith(' ') ? 1 : 0)
      setInput((prev) => `${prev.slice(0, start)}@${name} `)
    } else {
      setInput((prev) => `${prev ? prev.trimEnd() + ' ' : ''}@${name} `)
    }
    setShowDelegates(false)
    setMentionDismissed(true)
    window.setTimeout(() => textareaRef.current?.focus(), 0)
  }

  const slashQuery = !slashDismissed && input.startsWith('/') && !input.includes('\n') ? input.split(/\s+/)[0].toLowerCase() : null
  const matchingSlashCommands = slashQuery
    ? SLASH_COMMANDS.filter((c) => {
        if (c.localAction === 'workbench' && (!activeRun || activeRun.status !== 'completed')) return false
        return c.cmd.startsWith(slashQuery) || c.description.toLowerCase().includes(slashQuery.slice(1))
      })
    : []
  const showSlashMenu = Boolean(slashQuery && matchingSlashCommands.length > 0 && !input.includes(' '))

  useEffect(() => {
    setSlashIndex(0)
  }, [slashQuery])

  const executeSlashCommand = (item: SlashCommandDef) => {
    setSlashDismissed(false)
    if (item.localAction === 'office') {
      setInput('')
      onOpenOffice()
      return
    }
    if (item.localAction === 'workbench') {
      setInput('')
      if (activeRun && onOpenResultsWorkbench) onOpenResultsWorkbench(activeRun.runId)
      return
    }
    if (item.autoSend) {
      setInput('')
      setIsAtBottom(true)
      onSend(item.cmd)
    } else {
      setInput(item.insertText ?? `${item.cmd} `)
      setSlashDismissed(true)
      window.setTimeout(() => textareaRef.current?.focus(), 0)
    }
  }

  const submit = () => {
    const trimmed = input.trim()
    if (/^\/office(?:\s|$)/i.test(trimmed)) {
      setInput('')
      onOpenOffice()
      return
    }
    if (!trimmed || sending) return
    if (trimmed.toLowerCase() === '/workbench' && activeRun?.status === 'completed' && onOpenResultsWorkbench) {
      setInput('')
      onOpenResultsWorkbench(activeRun.runId)
      return
    }
    setInput('')
    setSlashDismissed(false)
    setIsAtBottom(true)
    onSend(trimmed)
  }

  const insertMention = (name: string) => {
    setInput((prev) => `${prev ? prev + ' ' : ''}@${name} `)
    textareaRef.current?.focus()
  }

  const copyMessage = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setCopiedId(id)
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1600)
    } catch (error) {
      onError('copy message', error)
    }
  }

  const showQuickStarters = agent.id === 'tin' && messages.length === 1 && !sending

  return (
    <main className="studio-chat relative flex h-full min-w-0 flex-1 flex-col overflow-hidden bg-[#0d0e11]">
      {/* Top Minimal Floating Pill Header */}
      <header className="flex min-w-0 items-center justify-between gap-2 border-b border-[#1b1e25] px-4 py-3 sm:px-5">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex min-w-0 items-center gap-2 rounded-full border border-[#262a34] bg-[#16181d] px-3 py-1.5 shadow-sm">
            <img src={agent.avatar} alt={agent.name} className="pixel-art h-5 w-5 shrink-0 object-contain" />
            <span className="shrink-0 text-sm font-semibold text-white">{agent.name}</span>
            <span className="hidden truncate text-xs text-[#838b9d] sm:inline">· {agent.role}</span>
            {offlineMode && <span className="shrink-0 text-xs text-amber-200" title="This session uses the local engine. Type /online to switch back.">Offline</span>}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <button type="button" aria-haspopup="dialog" onClick={onOpenOffice}
            className="office-launch flex shrink-0 items-center gap-2 rounded-lg border border-emerald-400/25 bg-emerald-400/10 px-3 py-1.5 text-xs font-medium text-emerald-200 transition hover:bg-emerald-400/20 focus-visible:outline-2"
            aria-label="Agent Office" title="Open Agent Office (/office)">
            <Building2 className="size-4" aria-hidden="true" />
            <span>Agent Office</span>
          </button>
          {messages.length > 0 && (
            <button
              type="button"
              onClick={onClearChat}
              disabled={sending || (agent.id === 'tin' && activeRun?.status === 'running')}
              className="flex items-center gap-1.5 rounded-lg border border-[#252933] bg-[#15171c] px-2.5 py-1.5 text-xs text-[#9ca4b4] transition hover:border-rose-500/35 hover:bg-rose-500/10 hover:text-rose-200 disabled:opacity-50"
              title={
                agent.id === 'tin'
                  ? activeRun?.status === 'running' ? 'Stop the run before deleting it' : 'Delete run'
                  : `Clear ${agent.name}'s chat in this run`
              }
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">
                {agent.id === 'tin' ? 'Delete run' : 'Clear chat'}
              </span>
            </button>
          )}
          <button
            type="button"
            onClick={onToggleInspector}
            className="rounded-lg p-1.5 text-[#8c95a6] transition hover:bg-[#1c1f26] hover:text-white"
            title={inspectorOpen ? 'Hide right panel' : 'Show right panel'}
          >
            {inspectorOpen ? <PanelRightClose className="h-4 w-4" /> : <PanelRightOpen className="h-4 w-4" />}
          </button>
        </div>
      </header>

      {/* Scrollable Chat Transcript */}
      <div
        ref={scrollRef}
        onScroll={handleScroll}
        className="min-w-0 flex-1 overflow-y-auto overflow-x-hidden px-4 pt-6 pb-12 sm:px-6"
      >
        <div className="mx-auto w-full min-w-0 max-w-[780px] space-y-6">
          {/* Clean ChatGPT-Style Empty State when chat is cleared */}
          {messages.length === 0 && !sending && (
            <div className="flex flex-col items-center justify-center py-16 text-center">
              <div className="mb-4 flex h-20 w-20 items-center justify-center">
                <img src={agent.avatar} alt={agent.name} className="pixel-art h-full w-full object-contain" />
              </div>
              <h2 className="text-lg font-semibold text-white">{agent.name}</h2>
              <p className="mt-1 text-xs font-medium text-emerald-400">{agent.role}</p>
              <p className="mt-2.5 max-w-md text-xs leading-relaxed text-[#8d96a8]">
                {agent.summary}
              </p>
              {agent.id === 'tin' && (
                <div className="mt-6 grid w-full max-w-2xl grid-cols-1 gap-2 sm:grid-cols-2">
                  {TIN_STARTERS.map((starter) => (
                    <button
                      key={starter.label}
                      type="button"
                      onClick={() => {
                        if (starter.autoSend) {
                          onSend(starter.prompt)
                        } else {
                          setInput(starter.prompt)
                          textareaRef.current?.focus()
                        }
                      }}
                      className="rounded-xl border border-[#242832] bg-[#14161b] px-3.5 py-2.5 text-left text-xs text-[#b7bfce] transition hover:border-emerald-500/40 hover:bg-[#1a1d24] hover:text-white"
                    >
                      {starter.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {messages.filter(Boolean).map((msg) => {
            const isPeerChatter = Boolean(msg.badgeLabel && msg.kind)
            const isUser = msg.role === 'user' && !isPeerChatter
            const shouldAnimate = !isUser && !isPeerChatter && msg.id === animatingMsgId
            return (
              <div
                key={msg.id}
                className={`animate-msg-in group flex w-full min-w-0 gap-3.5 ${isUser ? 'justify-end' : 'justify-start'}`}
              >
                {!isUser && (
                  <div className="mt-0.5 h-8 w-8 shrink-0">
                    <img
                      src={msg.senderAvatar || agent.avatar}
                      alt={msg.senderName}
                      className="pixel-art h-full w-full object-contain"
                    />
                  </div>
                )}

                <div className={`min-w-0 ${isUser ? 'max-w-[78%]' : 'flex-1'}`}>
                  <div
                    className={
                      isUser
                        ? 'overflow-hidden break-words rounded-3xl bg-[#232732] px-4 py-2.5 text-[14.5px] leading-relaxed text-white shadow-sm'
                        : isPeerChatter && (msg.kind === 'dispatch' || msg.kind === 'handoff')
                          ? 'overflow-hidden break-words rounded-2xl border border-emerald-500/25 bg-[#12171b] px-4 py-3 text-[#e6e9f0]'
                          : 'overflow-hidden break-words rounded-2xl border border-[#20232b] bg-[#14161a] px-4 py-3.5 text-[#e6e9f0]'
                    }
                  >
                    {!isUser && (
                      <div className="mb-1.5 flex items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs font-semibold text-white">{msg.senderName}</span>
                          {msg.badgeLabel && (
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                                msg.kind === 'deliverable'
                                  ? 'bg-emerald-500/15 text-emerald-300'
                                  : 'bg-blue-500/15 text-blue-300'
                              }`}
                            >
                              {msg.badgeLabel}
                            </span>
                          )}
                          <span className="text-[10px] text-[#697183]">
                            {new Date(msg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => void copyMessage(msg.id, msg.content)}
                          className="flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] text-[#7c8496] opacity-0 transition group-hover:opacity-100 hover:bg-[#222630] hover:text-white"
                          title="Copy message"
                        >
                          {copiedId === msg.id ? (
                            <>
                              <Check className="h-3 w-3 text-emerald-400" />
                              Copied
                            </>
                          ) : (
                            <>
                              <Copy className="h-3 w-3" />
                              Copy
                            </>
                          )}
                        </button>
                      </div>
                    )}

                    {isUser ? (
                      <div className="whitespace-pre-wrap break-words">{msg.content}</div>
                    ) : (
                      <TypingMarkdown
                        content={msg.content}
                        animate={shouldAnimate}
                        onProgress={() => {
                          if (isAtBottom) scrollToBottom('auto')
                        }}
                        onDone={() => {
                          setAnimatingMsgId((cur) => (cur === msg.id ? null : cur))
                        }}
                      />
                    )}

                    {/* Confirmation Gate Launch Button */}
                    {msg.confirmationGateReady && msg.confirmationDraft && msg.id === messages[messages.length - 1]?.id && intake?.readyForConfirmation && (
                      <div className="mt-3.5 flex flex-wrap items-center gap-2 border-t border-[#242832] pt-3">
                        <button
                          type="button"
                          onClick={() => onApproveLaunch(msg.id)}
                          disabled={sending}
                          className="flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-semibold text-[#052010] shadow-sm transition hover:bg-emerald-400 disabled:opacity-50"
                        >
                          <Play className="h-3.5 w-3.5 fill-current" />
                          Approve & Launch Crucible Run (Waves 0–6)
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenTab('waves')}
                          className="rounded-xl border border-[#2d3240] bg-[#1c1f27] px-3 py-2 text-xs text-[#c7cdd9] transition hover:text-white"
                        >
                          Inspect Wave Plan
                        </button>
                      </div>
                    )}

                    {/* Inline Final Dual PDF Deliverable Card & Interactive Results Workbench CTA */}
                    {msg.pdfUrl && (
                      <div className="mt-3.5 space-y-3 border-t border-[#242832] pt-3">
                        <div className={`space-y-2.5 rounded-xl border p-3.5 ${msg.qaVerdict === 'REWORK REQUIRED' ? 'border-amber-500/35 bg-amber-500/10' : 'border-emerald-500/35 bg-emerald-500/10'}`}>
                          <div className="min-w-0">
                            <div className={`text-xs font-semibold ${msg.qaVerdict === 'REWORK REQUIRED' ? 'text-amber-300' : 'text-emerald-300'}`}>
                              {msg.qaVerdict === 'REWORK REQUIRED' ? 'Draft reports only. Review failed checks in Audit.' : 'Simulation reports'}
                            </div>
                            <div className="text-[11px] text-emerald-200/80">
                              {msg.briefPdfFilename ? `${msg.briefPdfFilename} · ` : ''}{msg.pdfFilename || 'Full_Simulation_Report.pdf'}
                            </div>
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            {msg.runId && onOpenResultsWorkbench && (
                              <button
                                type="button"
                                onClick={() => onOpenResultsWorkbench(msg.runId!)}
                                className="flex shrink-0 items-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-[#052010] transition hover:bg-emerald-400"
                              >
                                <LayoutGrid className="h-3.5 w-3.5" />
                                Open Results Workbench
                              </button>
                            )}
                            {msg.briefPdfUrl && (
                              <a
                                href={msg.briefPdfUrl}
                                target="_blank"
                                rel="noreferrer"
                                download={msg.briefPdfFilename || 'Brief_Report.pdf'}
                                title={msg.briefPdfFilename || 'Brief_Report.pdf'}
                                className="flex shrink-0 items-center gap-1.5 rounded-lg border border-emerald-400/50 bg-[#10261b] px-3 py-2 text-xs font-semibold text-emerald-200 transition hover:bg-[#173626]"
                              >
                                <FileDown className="h-3.5 w-3.5" />
                              Brief Report PDF
                              </a>
                            )}
                            <a
                              href={msg.pdfUrl}
                              target="_blank"
                              rel="noreferrer"
                              download={msg.pdfFilename || 'Full_Simulation_Report.pdf'}
                              title={msg.pdfFilename || 'Full_Simulation_Report.pdf'}
                              className="flex shrink-0 items-center gap-1.5 rounded-lg border border-[#31384a] bg-[#161a24] px-3 py-2 text-xs font-medium text-[#dce2ec] transition hover:border-emerald-400/50 hover:text-white"
                            >
                              <FileDown className="h-3.5 w-3.5" />
                              Full Simulation Report PDF
                            </a>
                          </div>
                        </div>

                        {msg.chartUrls && msg.chartUrls.length > 0 && (
                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                            {msg.chartUrls.slice(0, 4).map((url) => (
                              <a
                                key={url}
                                href={url}
                                target="_blank"
                                rel="noreferrer"
                                className="overflow-hidden rounded-xl border border-[#282c36] bg-[#101216] transition hover:border-emerald-500/50"
                              >
                                <img src={url} alt="Simulation chart" className="w-full object-cover" />
                              </a>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Run completed shortcuts */}
                    {msg.runId && (
                      <div className="mt-3 flex flex-wrap gap-2 border-t border-[#242832] pt-3">
                        <button
                          type="button"
                          onClick={() => onOpenTab('waves')}
                          className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-300 transition hover:bg-emerald-500/20"
                        >
                          View Wave Board
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenTab('artifacts')}
                          className="rounded-lg border border-[#2d3240] bg-[#1c1f27] px-3 py-1.5 text-xs font-medium text-[#d4d8e2] transition hover:text-white"
                        >
                          Browse All Artifacts
                        </button>
                      </div>
                    )}

                    {/* Live Inter-Agent Delegation Cards */}
                    {msg.delegations && msg.delegations.length > 0 && (
                      <div className="mt-3 space-y-2.5 border-t border-[#242832] pt-3">
                        <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#8c95a6]">
                          <Users className="h-3.5 w-3.5 text-emerald-400" />
                          Delegated Specialist Responses ({msg.delegations.length})
                        </div>
                        {msg.delegations.map((del, idx) => (
                          <div
                            key={`${del.toAgentId}-${idx}`}
                            className="rounded-xl border border-[#282c36] bg-[#101216] p-3"
                          >
                            <div className="mb-1.5 flex items-center justify-between gap-2">
                              <button
                                type="button"
                                onClick={() => onSelectAgent(del.toAgentId)}
                                className="flex items-center gap-2 text-left hover:underline"
                              >
                                <img
                                  src={del.toAgentAvatar}
                                  alt={del.toAgentName}
                                  className="pixel-art h-5 w-5 object-contain"
                                />
                                <span className="text-xs font-semibold text-white">{del.toAgentName}</span>
                                <span className="text-[11px] text-[#7c8496]">{del.toAgentRole}</span>
                              </button>
                              <span className="rounded bg-[#1e2128] px-1.5 py-0.5 text-[10px] text-[#8d96a8]">
                                Delegated
                              </span>
                            </div>
                            <MarkdownView content={del.reply} />
                          </div>
                        ))}
                      </div>
                    )}

                  </div>
                </div>
              </div>
            )
          })}

          {/* Starter Prompt Chips on Fresh Tin Session */}
          {showQuickStarters && (
            <div className="grid grid-cols-1 gap-2 pl-11 pt-1 sm:grid-cols-2">
              {TIN_STARTERS.map((starter) => (
                <button
                  key={starter.label}
                  type="button"
                  onClick={() => {
                    if (starter.autoSend) {
                      onSend(starter.prompt)
                    } else {
                      setInput(starter.prompt)
                      textareaRef.current?.focus()
                    }
                  }}
                  className="rounded-xl border border-[#242832] bg-[#14161b] px-3.5 py-2.5 text-left text-xs text-[#b7bfce] transition hover:border-emerald-500/40 hover:bg-[#1a1d24] hover:text-white"
                >
                  {starter.label}
                </button>
              ))}
            </div>
          )}

          {/* Tin's Live Team Progress & Animated Agent-to-Agent Handoff Feed directly inside chat */}
          {agent.id === 'tin' && activeRun && (activeRun.status === 'running' || activeRun.status === 'cancelled' || (activeRun.handoffs && activeRun.handoffs.length > 0)) && (
            <div className="animate-msg-in flex w-full min-w-0 gap-3.5">
              <div className="mt-0.5 h-8 w-8 shrink-0">
                <img
                  src={agent.avatar}
                  alt={agent.name}
                  className={`pixel-art h-full w-full object-contain ${activeRun.status === 'running' ? 'animate-bot-hop' : ''}`}
                />
              </div>
              <div className="min-w-0 flex-1 overflow-hidden rounded-2xl border border-emerald-500/30 bg-[#14171c] p-4">
                <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 flex-1 items-center gap-2 text-xs font-semibold text-white">
                    {activeRun.status === 'running' ? (
                      <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-emerald-400" />
                    ) : (
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                    )}
                    <span className="truncate">
                      {activeRun.status === 'running'
                        ? `Tin is orchestrating ${activeRun.title} · Wave ${activeRun.currentWave} of 6`
                        : activeRun.status === 'cancelled' ? `Run stopped · ${activeRun.title}`
                          : `Team Coordination Log · ${activeRun.title} (${activeRun.handoffs?.length ?? 0} handoffs)`}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
                      {activeRun.tasks.filter((t) => t.status === 'done').length}/{activeRun.tasks.length} steps
                    </span>
                    {activeRun.status === 'running' && (
                      <button
                        type="button"
                        onClick={() => onCancelRun(activeRun.runId)}
                        className="rounded-lg border border-rose-500/35 bg-rose-500/15 px-2.5 py-0.5 text-[10px] font-semibold text-rose-200 transition hover:bg-rose-500/30"
                        title="Stop the run and keep its checkpoint"
                      >
                        Stop run
                      </button>
                    )}
                  </div>
                </div>
                {activeRun.status === 'cancelled' && <p className="mb-2 text-xs text-[#a4adbd]">Your checkpoint is saved. Open <button type="button" className="text-emerald-300 underline hover:text-emerald-200" onClick={() => onOpenTab('waves')}>Waves</button> to resume.</p>}

                {/* Live Animated Specialist Handoff Chain (click any bot to inspect their live conversation!) */}
                {activeRun.handoffs && activeRun.handoffs.length > 0 && (
                  <div className="mb-3 min-w-0 space-y-1.5">
                    <div className="text-[10px] font-medium uppercase tracking-wider text-[#7d8699]">
                      Live Agent Interactions (click any specialist to open their chat)
                    </div>
                    <div className="max-h-56 space-y-1.5 overflow-y-auto overflow-x-hidden pr-1">
                      {activeRun.handoffs.map((h) => (
                        <div
                          key={h.id}
                          className="animate-msg-in flex w-full min-w-0 items-center gap-2 overflow-hidden rounded-xl border border-[#232732] bg-[#181b22] px-3 py-2 text-xs"
                        >
                          <button
                            type="button"
                            onClick={() => onSelectAgent(h.fromAgentId)}
                            className="flex shrink-0 items-center gap-1.5 rounded-lg px-1 py-0.5 hover:bg-[#232732]"
                            title={`Open ${h.fromName}'s chat`}
                          >
                            <img src={h.fromAvatar} alt={h.fromName} className="pixel-art h-5 w-5 shrink-0 object-contain" />
                            <span className="font-semibold text-white">{h.fromName}</span>
                          </button>
                          <ArrowRight className="animate-arrow-flow h-3.5 w-3.5 shrink-0 text-emerald-400" />
                          <button
                            type="button"
                            onClick={() => onSelectAgent(h.toAgentId)}
                            className="flex shrink-0 items-center gap-1.5 rounded-lg px-1 py-0.5 hover:bg-[#232732]"
                            title={`Open ${h.toName}'s chat`}
                          >
                            <img src={h.toAvatar} alt={h.toName} className="pixel-art h-5 w-5 shrink-0 object-contain" />
                            <span className="font-semibold text-emerald-300">{h.toName}</span>
                          </button>
                          <span className="shrink-0 rounded bg-[#252933] px-1.5 py-0.5 text-[10px] font-semibold text-[#b4bccb]">
                            W{h.wave}
                          </span>
                          <span className="min-w-0 flex-1 truncate text-[11px] text-[#9aa3b2]">
                            {h.summary.replace(/[*`]/g, '')}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {activeRun.status === 'running' && (
                  <div className="min-w-0 space-y-1.5">
                    {activeRun.tasks
                      .filter((t) => t.wave > 0 && t.status !== 'pending')
                      .map((t) => {
                        const bot = allAgents.find((a) => a.id === t.agentId)
                        const liveStream = agentWorkStreams[t.agentId]
                        return (
                          <button
                            key={t.id}
                            type="button"
                            onClick={() => onSelectAgent(t.agentId)}
                            className="flex w-full min-w-0 flex-col gap-1.5 overflow-hidden rounded-xl bg-[#1a1d24] px-3 py-2 text-left text-xs transition hover:bg-[#222630]"
                          >
                            <div className="flex w-full min-w-0 items-center justify-between gap-2">
                              <div className="flex min-w-0 flex-1 items-center gap-2">
                                {bot && (
                                  <img
                                    src={bot.avatar}
                                    alt={bot.name}
                                    className={`pixel-art h-5 w-5 shrink-0 object-contain ${t.status === 'running' ? 'animate-bot-hop' : ''}`}
                                  />
                                )}
                                <span className="shrink-0 rounded bg-[#252933] px-1.5 py-0.5 text-[10px] font-semibold text-[#b4bccb]">
                                  W{t.wave}
                                </span>
                                <span className="shrink-0 font-semibold text-white">{t.agentName}</span>
                                <span className="min-w-0 flex-1 truncate text-[#9aa3b2]">{t.label}</span>
                              </div>
                              {t.status === 'done' ? (
                                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                              ) : (
                                <Loader2 className="h-4 w-4 shrink-0 animate-spin text-amber-400" />
                              )}
                            </div>
                            {t.status === 'running' && liveStream && (
                              <div className="w-full min-w-0 overflow-hidden rounded-lg border border-amber-500/20 bg-[#12151b] px-2.5 py-1.5 text-[11px] text-amber-200/90">
                                <div className="flex min-w-0 items-center gap-1.5 font-medium">
                                  <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-400 animate-ping" />
                                  <span className="min-w-0 flex-1 truncate">{liveStream.stepLabel}</span>
                                </div>
                                {liveStream.streamText && (
                                  <div className="mt-1 line-clamp-2 break-words font-mono text-[10px] text-[#9aa3b2]">
                                    {liveStream.streamText.slice(-180)}
                                  </div>
                                )}
                              </div>
                            )}
                          </button>
                        )
                      })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Live Working / Chain-of-Thought Bubble inside ANY Specialist's Own Chat while Working */}
          {agentWorkStreams[agent.id]?.active && (
            <div className="animate-msg-in flex w-full min-w-0 gap-3.5">
              <div className="mt-0.5 h-8 w-8 shrink-0">
                <img src={agent.avatar} alt={agent.name} className="pixel-art animate-bot-hop h-full w-full object-contain" />
              </div>
              <div className="min-w-0 flex-1 overflow-hidden break-words rounded-2xl border border-amber-500/30 bg-[#14171d] px-4 py-3.5 text-[#e6e9f0]">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold text-white">{agent.name}</span>
                    <span className="flex items-center gap-1.5 rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
                      <Loader2 className="h-3 w-3 animate-spin" />
                      Wave {agentWorkStreams[agent.id].wave} · Working Live
                    </span>
                  </div>
                </div>

                {/* Live step-by-step reasoning / execution trace */}
                <div className="space-y-1 text-xs text-[#b7c0d0]">
                  {agentWorkStreams[agent.id].steps.map((st, idx) => {
                    const isLast = idx === agentWorkStreams[agent.id].steps.length - 1
                    return (
                      <div key={`${st}-${idx}`} className="flex min-w-0 items-start gap-2">
                        {isLast ? (
                          <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400 animate-pulse" />
                        ) : (
                          <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400/80" />
                        )}
                        <span className={`min-w-0 break-words ${isLast ? 'text-white' : 'text-[#8690a3]'}`}>{st}</span>
                      </div>
                    )
                  })}
                </div>

                {/* Live streamed draft output as the specialist writes */}
                {agentWorkStreams[agent.id].streamText && (
                  <div className="mt-3 min-w-0 overflow-hidden border-t border-[#232732] pt-3">
                    <MarkdownView content={agentWorkStreams[agent.id].streamText} />
                    <span className="typing-caret" aria-hidden="true" />
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Live Real-Time Streamed Response OR Thinking Dots */}
          {sending && isSendingHere && (
            streamingText ? (
              <div className="flex w-full min-w-0 gap-3.5">
                <div className="mt-0.5 h-8 w-8 shrink-0">
                  <img src={agent.avatar} alt={agent.name} className="pixel-art h-full w-full object-contain" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="overflow-hidden break-words rounded-2xl border border-[#20232b] bg-[#14161a] px-4 py-3.5 text-[#e6e9f0]">
                    <div className="mb-1.5 flex items-center gap-2">
                      <span className="text-xs font-semibold text-white">{agent.name}</span>
                      <span className="text-[10px] text-emerald-400">streaming...</span>
                    </div>
                    <MarkdownView content={streamingText} />
                    <span className="typing-caret" aria-hidden="true" />
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex items-center gap-3.5">
                <div className="h-8 w-8 shrink-0">
                  <img src={agent.avatar} alt={agent.name} className="pixel-art h-full w-full object-contain" />
                </div>
                <div className="flex items-center gap-2.5 rounded-2xl border border-[#20232b] bg-[#14161a] px-4 py-3 text-xs text-[#9aa3b2]">
                  <span className="flex items-center gap-1">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-bounce [animation-delay:-0.24s]" />
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-bounce [animation-delay:-0.12s]" />
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-bounce" />
                  </span>
                  <span>{agent.name} is thinking with CrucibleFish...</span>
                </div>
              </div>
            )
          )}

          <div ref={endRef} className="h-6" />
        </div>
      </div>

      {notification && onDismissNotification && (
        <ActionToast
          text={notification.text}
          warning={notification.warning}
          onDismiss={onDismissNotification}
          placement="chat"
        />
      )}

      {/* ChatGPT / Codex / Antigravity Auto-Expanding Floating Composer Dock */}
      <div data-chat-composer className="relative shrink-0 border-t border-[#171920] bg-[#0d0e11] px-4 pb-4 pt-2.5 sm:px-6">
        {/* Floating Scroll-to-Bottom Pill cleanly anchored above composer dock (never overlaps cards) */}
        {!isAtBottom && (
          <button
            type="button"
            onClick={() => {
              setIsAtBottom(true)
              scrollToBottom('smooth')
            }}
            className="absolute -top-11 left-1/2 z-10 flex h-8 w-8 -translate-x-1/2 items-center justify-center rounded-full border border-[#303543] bg-[#1b1e25]/95 text-[#d8dce6] shadow-lg backdrop-blur transition hover:border-emerald-500/50 hover:text-white"
            title="Scroll to latest message"
          >
            <ArrowDown className="h-4 w-4" />
          </button>
        )}
        <div className="relative mx-auto w-full min-w-0 max-w-[780px]">
          {/* Floating @ Specialist Popover (opens on "@" typing or clicking @ chip — zero layout jump) */}
          {showMentionMenu && (
            <div className="absolute bottom-full left-0 right-0 z-30 mb-2 overflow-hidden rounded-2xl border border-[#2b3140] bg-[#13161e]/95 shadow-2xl backdrop-blur-md">
              <div className="flex items-center justify-between border-b border-[#212532] px-3.5 py-2 text-[10px] font-medium uppercase tracking-wider text-[#747d90]">
                <span>Delegate to Specialist</span>
                <span>↑↓ · Enter · Esc</span>
              </div>
              <div
                ref={mentionStripRef}
                onPointerDown={(e) => {
                  const el = mentionStripRef.current
                  if (!el) return
                  dragStateRef.current = { active: true, startX: e.clientX, startScrollLeft: el.scrollLeft, dragged: false }
                  setDraggingMentions(true)
                }}
                onPointerMove={(e) => {
                  const el = mentionStripRef.current
                  const st = dragStateRef.current
                  if (!el || !st.active) return
                  const dx = e.clientX - st.startX
                  if (Math.abs(dx) > 5) st.dragged = true
                  el.scrollLeft = st.startScrollLeft - dx
                }}
                onPointerUp={() => { dragStateRef.current.active = false; setDraggingMentions(false) }}
                onPointerLeave={() => { dragStateRef.current.active = false; setDraggingMentions(false) }}
                className={`max-h-56 overflow-y-auto p-1.5 ${draggingMentions ? 'cursor-grabbing' : ''}`}
              >
                {availableMentionAgents.map((a, idx) => {
                  const active = idx === mentionIndex
                  return (
                    <button
                      key={a.id}
                      type="button"
                      draggable={false}
                      onMouseEnter={() => setMentionIndex(idx)}
                      onClick={() => pickMentionAgent(a.name)}
                      className={`flex w-full items-center justify-between gap-3 rounded-xl px-3 py-1.5 text-left transition ${
                        active ? 'bg-emerald-500/15 ring-1 ring-emerald-500/35' : 'hover:bg-[#1b1f2a]'
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <img src={a.avatar} alt={a.name} draggable={false} className="pixel-art h-5 w-5 shrink-0" />
                        <span className="font-mono text-xs font-semibold text-white">@{a.name}</span>
                        <span className="truncate text-[11px] text-[#8d96a8]">{a.role}</span>
                      </div>
                      <span className="shrink-0 text-[10px] text-[#6d7688]">Wave {a.waves.join(',')}</span>
                    </button>
                  )
                })}
              </div>
            </div>
          )}

          {/* Floating / Slash Command Popover (zero layout jump) */}
          {showSlashMenu && (
            <div className="absolute bottom-full left-0 right-0 z-30 mb-2 overflow-hidden rounded-2xl border border-[#2b3140] bg-[#13161e]/95 shadow-2xl backdrop-blur-md">
              <div className="flex items-center justify-between border-b border-[#212532] px-3.5 py-2 text-[10px] font-medium uppercase tracking-wider text-[#747d90]">
                <span>Commands</span>
                <span>↑↓ · Enter · Esc</span>
              </div>
              <div className="max-h-60 overflow-y-auto p-1.5">
                {matchingSlashCommands.map((item, idx) => {
                  const active = idx === slashIndex
                  return (
                    <button
                      key={item.cmd}
                      type="button"
                      onMouseEnter={() => setSlashIndex(idx)}
                      onClick={() => executeSlashCommand(item)}
                      className={`flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left transition ${
                        active ? 'bg-emerald-500/15 ring-1 ring-emerald-500/35' : 'hover:bg-[#1b1f2a]'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs font-semibold text-emerald-300">{item.cmd}</span>
                          {item.usage !== item.cmd && (
                            <span className="truncate font-mono text-[10px] text-[#7c8598]">{item.usage.slice(item.cmd.length).trim()}</span>
                          )}
                        </div>
                        <div className="mt-0.5 truncate text-[11px] text-[#aeb6c6]">{item.description}</div>
                      </div>
                      <span className="shrink-0 rounded-md bg-[#202533] px-1.5 py-0.5 text-[10px] font-medium text-[#8d96a8]">
                        {item.category}
                      </span>
                    </button>
                  )
                })}
              </div>
            </div>
          )}

          <div className="rounded-[24px] border border-[#2b303c] bg-[#17191f] px-4 pt-3 pb-2.5 shadow-xl shadow-black/30 transition focus-within:border-[#3e4657] focus-within:ring-1 focus-within:ring-emerald-500/25">
            <textarea
              ref={textareaRef}
              rows={1}
              value={input}
              onChange={(e) => {
                const v = e.target.value
                setInput(v)
                if (v.startsWith('/')) setSlashDismissed(false)
                if (/(?:^|\s)@[a-zA-Z0-9_-]*$/.test(v)) setMentionDismissed(false)
              }}
              onKeyDown={(e) => {
                if (showSlashMenu) {
                  if (e.key === 'ArrowDown') {
                    e.preventDefault()
                    setSlashIndex((i) => (i + 1) % matchingSlashCommands.length)
                    return
                  }
                  if (e.key === 'ArrowUp') {
                    e.preventDefault()
                    setSlashIndex((i) => (i - 1 + matchingSlashCommands.length) % matchingSlashCommands.length)
                    return
                  }
                  if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey)) {
                    e.preventDefault()
                    const picked = matchingSlashCommands[slashIndex] ?? matchingSlashCommands[0]
                    if (picked) executeSlashCommand(picked)
                    return
                  }
                  if (e.key === 'Escape') {
                    e.preventDefault()
                    setSlashDismissed(true)
                    return
                  }
                }
                if (showMentionMenu) {
                  if (e.key === 'ArrowDown') {
                    e.preventDefault()
                    setMentionIndex((i) => (i + 1) % availableMentionAgents.length)
                    return
                  }
                  if (e.key === 'ArrowUp') {
                    e.preventDefault()
                    setMentionIndex((i) => (i - 1 + availableMentionAgents.length) % availableMentionAgents.length)
                    return
                  }
                  if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey)) {
                    e.preventDefault()
                    const picked = availableMentionAgents[mentionIndex] ?? availableMentionAgents[0]
                    if (picked) pickMentionAgent(picked.name)
                    return
                  }
                  if (e.key === 'Escape') {
                    e.preventDefault()
                    setShowDelegates(false)
                    setMentionDismissed(true)
                    return
                  }
                }
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault()
                  submit()
                }
              }}
              placeholder={
                agent.id === 'tin'
                  ? 'Describe an idea, paste a URL, or type / for commands...'
                  : `Ask ${agent.name} (${agent.role})...`
              }
              className="block w-full resize-none bg-transparent text-[14.5px] leading-6 text-white placeholder-[#6d7688] outline-none"
            />

            <div className="mt-2 flex items-center justify-between gap-2 pt-0.5">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setSlashDismissed(true)
                    if (input === '/') setInput('')
                    setMentionDismissed(false)
                    setShowDelegates((v) => !v)
                  }}
                  className={`flex h-7 items-center gap-1 rounded-lg px-2 font-mono text-xs font-semibold transition ${
                    showMentionMenu
                      ? 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/35'
                      : 'text-[#8790a3] hover:bg-[#232732] hover:text-white'
                  }`}
                  title="Mention a specialist (@)"
                >
                  <span>@</span>
                  <span className="font-sans text-[11px] font-medium">Team</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowDelegates(false)
                    if (showSlashMenu) {
                      setSlashDismissed(true)
                      if (input === '/') setInput('')
                    } else {
                      setSlashDismissed(false)
                      setInput('/')
                      window.setTimeout(() => textareaRef.current?.focus(), 0)
                    }
                  }}
                  className={`flex h-7 w-7 items-center justify-center rounded-lg font-mono text-xs font-bold transition ${
                    showSlashMenu
                      ? 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/35'
                      : 'text-[#8790a3] hover:bg-[#232732] hover:text-white'
                  }`}
                  title="Slash commands (/)"
                >
                  /
                </button>
              </div>

              <button
                type="button"
                onClick={submit}
                disabled={!input.trim() || sending}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white text-[#0d0e11] transition hover:bg-emerald-400 hover:text-[#052010] disabled:bg-[#262a34] disabled:text-[#636b7c]"
                title="Send message (Enter)"
              >
                {sending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <ArrowUp className="h-4 w-4 stroke-[2.5]" />
                )}
              </button>
            </div>
          </div>
        </div>
      </div>
    </main>
  )
}
