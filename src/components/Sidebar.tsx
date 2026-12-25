import { useMemo, useState } from 'react'
import {
  Plus,
  Search,
  Cpu,
  ChevronDown,
  ChevronRight,
  Users,
  History,
  Trash2,
  Pencil,
  Check,
  X,
} from 'lucide-react'
import type {
  AgentProfile,
  ChatMessage,
  CrucibleRunState,
  HealthResponse,
  SavedSessionSummary,
} from '../types'

interface SidebarProps {
  agents: AgentProfile[]
  selectedAgentId: string
  onSelectAgent: (id: string) => void
  threads: Record<string, ChatMessage[]>
  unreadCounts: Record<string, number>
  activeRun: CrucibleRunState | null
  includeMaya: boolean
  health: HealthResponse | null
  sessions: SavedSessionSummary[]
  activeSessionId: string
  onToggleMaya: (val: boolean) => void
  onNewRun: () => void
  onSelectSession: (sessionId: string) => void
  onRenameSession: (sessionId: string, title: string) => void
  onDeleteSession: (sessionId: string) => void
}

function getAgentLiveStatus(agentId: string, activeRun: CrucibleRunState | null): 'idle' | 'running' | 'done' | 'failed' {
  if (!activeRun) return 'idle'
  const tasks = activeRun.tasks.filter((t) => t.agentId === agentId)
  if (tasks.some((t) => t.status === 'failed')) return 'failed'
  if (tasks.some((t) => t.status === 'running')) return 'running'
  if (tasks.length > 0 && tasks.every((t) => t.status === 'done')) return 'done'
  return 'idle'
}

const HISTORY_GROUPS = ['Today', 'Yesterday', 'Previous 7 days', 'Older'] as const
type HistoryGroup = (typeof HISTORY_GROUPS)[number]

function historyGroupFor(isoDate: string): HistoryGroup {
  const now = new Date()
  const dayUtc = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())
  const ageDays = (dayUtc(now) - dayUtc(new Date(isoDate))) / 86_400_000
  if (ageDays <= 0) return 'Today'
  if (ageDays === 1) return 'Yesterday'
  if (ageDays <= 7) return 'Previous 7 days'
  return 'Older'
}

export function Sidebar({
  agents,
  selectedAgentId,
  onSelectAgent,
  threads,
  unreadCounts,
  activeRun,
  includeMaya,
  health,
  sessions,
  activeSessionId,
  onToggleMaya,
  onNewRun,
  onSelectSession,
  onRenameSession,
  onDeleteSession,
}: SidebarProps) {
  const [sidebarView, setSidebarView] = useState<'team' | 'runs'>('team')
  const [query, setQuery] = useState('')
  const [showSearch, setShowSearch] = useState(false)
  const [teamExpanded, setTeamExpanded] = useState(true)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editingTitle, setEditingTitle] = useState('')

  const tin = useMemo(() => agents.find((a) => a.id === 'tin'), [agents])
  const coreTeam = useMemo(() => {
    const q = query.trim().toLowerCase()
    return agents
      .filter((a) => a.status === 'core')
      .filter((a) => !q || a.name.toLowerCase().includes(q) || a.role.toLowerCase().includes(q))
  }, [agents, query])
  const maya = useMemo(() => agents.find((a) => a.id === 'maya'), [agents])
  const runningSpecialists = useMemo(
    () => agents.filter((a) => a.id !== 'tin' && getAgentLiveStatus(a.id, activeRun) === 'running'),
    [agents, activeRun],
  )
  const activeOrUnreadSpecialists = useMemo(
    () =>
      agents.filter(
        (a) =>
          a.id !== 'tin' &&
          (getAgentLiveStatus(a.id, activeRun) === 'running' || (unreadCounts[a.id] ?? 0) > 0),
      ),
    [agents, activeRun, unreadCounts],
  )
  const totalUnreadSpecialists = useMemo(
    () => Object.entries(unreadCounts).filter(([k]) => k !== 'tin').reduce((s, [, v]) => s + v, 0),
    [unreadCounts],
  )
  const isRosterVisible = teamExpanded || showSearch || selectedAgentId !== 'tin'

  const filteredSessions = useMemo(() => {
    const q = query.trim().toLowerCase()
    return sessions.filter((s) => !q || s.title.toLowerCase().includes(q) || (s.verdict ?? '').toLowerCase().includes(q))
  }, [sessions, query])

  const groupedSessions = useMemo(() => {
    const map = new Map<HistoryGroup, SavedSessionSummary[]>()
    for (const s of filteredSessions) {
      const grp = historyGroupFor(s.updatedAt)
      if (!map.has(grp)) map.set(grp, [])
      map.get(grp)!.push(s)
    }
    return map
  }, [filteredSessions])

  const getSnippet = (agent: AgentProfile) => {
    const msgs = (threads[agent.id] ?? []).filter(Boolean)
    const last = msgs[msgs.length - 1]
    if (!last || typeof last.content !== 'string') return agent.role
    const clean = last.content.replace(/[#*`>_]/g, '').replace(/\s+/g, ' ').trim()
    return clean.slice(0, 44) + (clean.length > 44 ? '...' : '')
  }

  const renderStatusDot = (status: 'idle' | 'running' | 'done' | 'failed') => {
    if (status === 'running') {
      return <span className="h-2.5 w-2.5 rounded-full bg-amber-400 ring-2 ring-[#131417] animate-pulse" title="Running" />
    }
    if (status === 'done') {
      return <span className="h-2.5 w-2.5 rounded-full bg-emerald-400 ring-2 ring-[#131417]" title="Done" />
    }
    if (status === 'failed') {
      return <span className="h-2.5 w-2.5 rounded-full bg-rose-500 ring-2 ring-[#131417]" title="Failed" />
    }
    return null
  }

  const commitRename = () => {
    if (editingId && editingTitle.trim()) {
      onRenameSession(editingId, editingTitle.trim())
    }
    setEditingId(null)
    setEditingTitle('')
  }

  return (
    <aside className="flex h-full w-[272px] shrink-0 flex-col border-r border-[#23262e] bg-[#121316]">
      {/* Top Action Bar */}
      <div className="flex items-center justify-between px-3.5 py-3">
        <div className="flex items-center gap-2.5">
          <img
            src="/favicon.svg?v=4"
            alt="CrucibleFish"
            className="pixel-art h-7 w-7 object-contain"
          />
          <span className="text-[13px] font-semibold tracking-tight text-[#eceef2]">CrucibleFish</span>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setShowSearch((v) => !v)}
            className={`rounded-lg p-1.5 transition hover:bg-[#1e2128] hover:text-white ${
              showSearch ? 'bg-[#1e2128] text-white' : 'text-[#8c95a6]'
            }`}
            title={sidebarView === 'team' ? 'Search agents' : 'Search saved runs'}
          >
            <Search className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => {
              onNewRun()
              setSidebarView('team')
            }}
            className="rounded-lg p-1.5 text-[#8c95a6] transition hover:bg-[#1e2128] hover:text-white"
            title="New simulation chat (saves current run in History)"
          >
            <Plus className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Team vs Saved Runs Switcher */}
      <div className="px-3 pb-2.5">
        <div className="grid grid-cols-2 gap-1 rounded-xl border border-[#22252e] bg-[#17191e] p-1">
          <button
            type="button"
            onClick={() => setSidebarView('team')}
            className={`flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-[11px] font-medium transition ${
              sidebarView === 'team'
                ? 'bg-[#252933] text-white shadow-sm'
                : 'text-[#858e9f] hover:text-white'
            }`}
          >
            <Users className="h-3.5 w-3.5" />
            <span>Team</span>
          </button>
          <button
            type="button"
            onClick={() => setSidebarView('runs')}
            className={`flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-[11px] font-medium transition ${
              sidebarView === 'runs'
                ? 'bg-[#252933] text-white shadow-sm'
                : 'text-[#858e9f] hover:text-white'
            }`}
          >
            <History className="h-3.5 w-3.5" />
            <span>Runs</span>
            <span className="rounded-full bg-[#1b1e25] px-1.5 py-0.2 text-[10px] text-[#9aa3b2]">
              {sessions.length}
            </span>
          </button>
        </div>
      </div>

      {showSearch && (
        <div className="px-3 pb-2">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={sidebarView === 'team' ? 'Filter agents...' : 'Filter saved runs...'}
            className="w-full rounded-lg border border-[#2b2f38] bg-[#191b20] px-2.5 py-1.5 text-xs text-white placeholder-[#6f7787] outline-none focus:border-emerald-500/60"
            autoFocus
          />
        </div>
      )}

      {/* ================================================================= TEAM VIEW */}
      {sidebarView === 'team' ? (
        <div className="flex-1 overflow-y-auto px-2.5 pt-1.5 pb-3">
          {/* Chief of Staff: Tin (Pinned Top) */}
          {tin && (
            <div className="mb-2">
              <button
                type="button"
                onClick={() => onSelectAgent(tin.id)}
                className={`group flex w-full items-center gap-3 rounded-xl px-2.5 py-2.5 text-left transition ${
                  selectedAgentId === tin.id
                    ? 'bg-[#1d2824] ring-1 ring-emerald-500/40'
                    : 'hover:bg-[#1a1c21]'
                }`}
              >
                <div className="relative flex h-10 w-10 shrink-0 items-center justify-center">
                  <img
                    src={tin.avatar}
                    alt={tin.name}
                    className={`pixel-art h-full w-full object-contain ${
                      activeRun?.status === 'running' ? 'animate-bot-hop' : ''
                    }`}
                  />
                  <span className="absolute -right-0.5 -bottom-0.5">
                    {renderStatusDot(activeRun?.status === 'running' ? 'running' : getAgentLiveStatus(tin.id, activeRun))}
                  </span>
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-1">
                    <span className="truncate text-sm font-semibold text-white">{tin.name}</span>
                    <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300">
                      Lead
                    </span>
                  </div>
                  <p className="truncate text-xs text-[#858e9f]">{getSnippet(tin)}</p>
                </div>
              </button>
            </div>
          )}

          {/* Toggle Specialists Roster */}
          <div className="mb-2 px-1">
            <button
              type="button"
              onClick={() => setTeamExpanded((v) => !v)}
              className="flex w-full items-center justify-between rounded-xl border border-[#22252e] bg-[#16181d] px-2.5 py-2 text-left transition hover:border-[#313644] hover:bg-[#1b1e25]"
            >
              <div className="flex min-w-0 items-center gap-2">
                <Users className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-xs font-medium text-[#d8dce6]">
                    <span>{isRosterVisible ? 'Hide Specialists' : 'Show Specialists'}</span>
                    {!isRosterVisible && totalUnreadSpecialists > 0 && (
                      <span className="rounded-full bg-emerald-500 px-1.5 py-0.2 text-[10px] font-bold text-[#041d0f]">
                        {totalUnreadSpecialists}
                      </span>
                    )}
                  </div>
                  <div className="truncate text-[10px] text-[#7c8496]">
                    {runningSpecialists.length > 0
                      ? `${runningSpecialists.map((s) => s.name).join(', ')} active now`
                      : `9 core + 1 optional · 40 skills`}
                  </div>
                </div>
              </div>
              {isRosterVisible ? (
                <ChevronDown className="h-4 w-4 shrink-0 text-[#7c8496]" />
              ) : (
                <ChevronRight className="h-4 w-4 shrink-0 text-[#7c8496]" />
              )}
            </button>
          </div>

          {/* Live Team Activity Strip while Collapsed */}
          {!isRosterVisible && activeOrUnreadSpecialists.length > 0 && (
            <div className="mb-2 px-1">
              <div className="rounded-xl border border-emerald-500/20 bg-[#14181b] p-2">
                <div className="mb-1.5 flex items-center justify-between text-[10px] font-medium text-emerald-300/90">
                  <span>Live Team Activity</span>
                  <span>{activeOrUnreadSpecialists.length} active</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {activeOrUnreadSpecialists.map((bot) => {
                    const st = getAgentLiveStatus(bot.id, activeRun)
                    const unread = unreadCounts[bot.id] ?? 0
                    return (
                      <button
                        key={bot.id}
                        type="button"
                        onClick={() => onSelectAgent(bot.id)}
                        className="flex items-center gap-1.5 rounded-lg border border-[#262b36] bg-[#1a1d24] px-2 py-1 text-[11px] text-[#d9dde6] transition hover:border-emerald-500/40 hover:text-white"
                        title={`Open ${bot.name}'s live chat`}
                      >
                        <img
                          src={bot.avatar}
                          alt={bot.name}
                          className={`pixel-art h-4 w-4 object-contain ${st === 'running' ? 'animate-bot-hop' : ''}`}
                        />
                        <span className="font-medium">{bot.name}</span>
                        {st === 'running' ? (
                          <span className="h-1.5 w-1.5 rounded-full bg-amber-400 animate-ping" />
                        ) : unread > 0 ? (
                          <span className="rounded-full bg-emerald-500/25 px-1 text-[9px] font-bold text-emerald-300">
                            {unread}
                          </span>
                        ) : null}
                      </button>
                    )
                  })}
                </div>
              </div>
            </div>
          )}

          {/* Core Specialists (9) + Optional Maya */}
          {isRosterVisible && (
            <>
              <div className="mb-1.5 mt-1 flex items-center justify-between px-2.5 text-[11px] font-medium text-[#707889]">
                <span>Core Team</span>
                <span>{coreTeam.length} bots · 36 skills</span>
              </div>

              <div className="space-y-0.5">
                {coreTeam.map((agent) => {
                  const status = getAgentLiveStatus(agent.id, activeRun)
                  const unread = unreadCounts[agent.id] ?? 0
                  return (
                    <button
                      key={agent.id}
                      type="button"
                      onClick={() => onSelectAgent(agent.id)}
                      className={`group flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition ${
                        selectedAgentId === agent.id
                          ? 'bg-[#20232b] ring-1 ring-[#353a46]'
                          : 'hover:bg-[#191b20]'
                      }`}
                    >
                      <div className="relative flex h-9 w-9 shrink-0 items-center justify-center">
                        <img
                          src={agent.avatar}
                          alt={agent.name}
                          className={`pixel-art h-full w-full object-contain ${
                            status === 'running' ? 'animate-bot-hop' : ''
                          }`}
                        />
                        <span className="absolute -right-0.5 -bottom-0.5">{renderStatusDot(status)}</span>
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-1">
                          <span className="truncate text-[13px] font-medium text-[#eceef2]">
                            {agent.name}
                          </span>
                          <div className="flex items-center gap-1">
                            {unread > 0 && selectedAgentId !== agent.id && (
                              <span className="rounded-full bg-emerald-500 px-1.5 py-0.2 text-[9px] font-bold text-[#041d0f]">
                                {unread}
                              </span>
                            )}
                            <span className="truncate text-[10px] text-[#747c8e]">
                              {agent.role.replace(/^CrucibleFish\s+/i, '').split(' ')[0]}
                            </span>
                          </div>
                        </div>
                        <p className="truncate text-[11px] text-[#7e8799]">{getSnippet(agent)}</p>
                      </div>
                    </button>
                  )
                })}
              </div>

              {/* Optional GTM Agent: Maya */}
              {maya && (
                <div className="mt-4 border-t border-[#1e2129] pt-3">
                  <div className="mb-1.5 flex items-center justify-between px-2.5 text-[11px] font-medium text-[#707889]">
                    <span>Optional (GTM / Sales)</span>
                    <button
                      type="button"
                      onClick={() => onToggleMaya(!includeMaya)}
                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold transition ${
                        includeMaya
                          ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/40'
                          : 'bg-[#20232b] text-[#838b9d] hover:text-white'
                      }`}
                    >
                      {includeMaya ? 'On' : 'Off'}
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => onSelectAgent(maya.id)}
                    className={`flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition ${
                      selectedAgentId === maya.id
                        ? 'bg-[#20232b] ring-1 ring-[#353a46]'
                        : 'hover:bg-[#191b20]'
                    } ${includeMaya ? 'opacity-100' : 'opacity-60'}`}
                  >
                    <div className="relative flex h-9 w-9 shrink-0 items-center justify-center">
                      <img
                        src={maya.avatar}
                        alt={maya.name}
                        className={`pixel-art h-full w-full object-contain ${
                          getAgentLiveStatus(maya.id, activeRun) === 'running' ? 'animate-bot-hop' : ''
                        }`}
                      />
                      <span className="absolute -right-0.5 -bottom-0.5">
                        {renderStatusDot(getAgentLiveStatus(maya.id, activeRun))}
                      </span>
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1">
                        <span className="truncate text-[13px] font-medium text-[#eceef2]">{maya.name}</span>
                        <div className="flex items-center gap-1">
                          {(unreadCounts[maya.id] ?? 0) > 0 && selectedAgentId !== maya.id && (
                            <span className="rounded-full bg-emerald-500 px-1.5 py-0.2 text-[9px] font-bold text-[#041d0f]">
                              {unreadCounts[maya.id]}
                            </span>
                          )}
                          <span className="text-[10px] text-[#747c8e]">GTM</span>
                        </div>
                      </div>
                      <p className="truncate text-[11px] text-[#7e8799]">{getSnippet(maya)}</p>
                    </div>
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      ) : (
        /* ================================================================= SAVED RUNS HISTORY VIEW */
        <div className="flex-1 overflow-y-auto px-2.5 pt-1.5 pb-3">
          <button
            type="button"
            onClick={() => {
              onNewRun()
              setSidebarView('team')
            }}
            className="mb-3 flex w-full items-center justify-center gap-2 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3 py-2 text-xs font-semibold text-emerald-300 transition hover:bg-emerald-500/20"
          >
            <Plus className="h-3.5 w-3.5" />
            New Simulation Chat
          </button>

          {filteredSessions.length === 0 ? (
            <div className="rounded-xl border border-[#22252e] bg-[#16181d] px-3 py-5 text-center text-xs text-[#7c8496]">
              {query ? 'No matching saved runs.' : 'No saved runs yet.'}
            </div>
          ) : (
            <div className="space-y-3">
              {HISTORY_GROUPS.map((grp) => {
                const items = groupedSessions.get(grp)
                if (!items || items.length === 0) return null
                return (
                  <div key={grp}>
                    <div className="mb-1 px-2 text-[10px] font-semibold uppercase tracking-wider text-[#6f7889]">
                      {grp}
                    </div>
                    <div className="space-y-1">
                      {items.map((sess) => {
                        const isSelected = sess.id === activeSessionId
                        const isEditing = editingId === sess.id
                        return (
                          <div
                            key={sess.id}
                            className={`group flex items-center gap-1.5 rounded-xl px-2.5 py-2 transition ${
                              isSelected
                                ? 'bg-[#1d2824] ring-1 ring-emerald-500/40'
                                : 'bg-[#15171c] hover:bg-[#1b1e25]'
                            }`}
                          >
                            {isEditing ? (
                              <div className="flex min-w-0 flex-1 items-center gap-1">
                                <input
                                  value={editingTitle}
                                  onChange={(e) => setEditingTitle(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') commitRename()
                                    if (e.key === 'Escape') setEditingId(null)
                                  }}
                                  className="min-w-0 flex-1 rounded bg-[#0f1014] px-1.5 py-1 text-xs text-white outline-none ring-1 ring-emerald-500/50"
                                  autoFocus
                                />
                                <button
                                  type="button"
                                  onClick={commitRename}
                                  className="rounded p-1 text-emerald-400 hover:bg-[#252933]"
                                  title="Save name"
                                >
                                  <Check className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditingId(null)}
                                  className="rounded p-1 text-[#8d96a8] hover:bg-[#252933]"
                                  title="Cancel"
                                >
                                  <X className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    onSelectSession(sess.id)
                                    setSidebarView('team')
                                  }}
                                  className="min-w-0 flex-1 text-left"
                                  title={`Open & continue "${sess.title}"`}
                                >
                                  <div className="flex items-center gap-1.5">
                                    <span
                                      className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                                        sess.runStatus === 'completed'
                                          ? 'bg-emerald-400'
                                          : sess.runStatus === 'running'
                                            ? 'bg-amber-400 animate-ping'
                                            : sess.runStatus === 'failed'
                                              ? 'bg-rose-400'
                                              : 'bg-[#64748b]'
                                      }`}
                                    />
                                    <span className="truncate text-xs font-medium text-[#eceef2]">
                                      {sess.title}
                                    </span>
                                  </div>
                                  <div className="mt-0.5 flex items-center gap-1.5 truncate text-[10px] text-[#7c8496]">
                                    <span className="capitalize">{sess.runStatus}</span>
                                    {sess.verdict && (
                                      <>
                                        <span>·</span>
                                        <span className="text-emerald-300/90">
                                          {({ PROTOTYPE: 'GO — READY TO PILOT', 'WAIT BEFORE PIVOT': 'GAINING TRACTION', 'TEST FIRST': 'TOO UNCERTAIN', HOLD: 'STALLED — FIX FIRST', TRIM: 'WEAK — RETHINK' } as Record<string, string>)[sess.verdict] ?? sess.verdict}
                                        </span>
                                      </>
                                    )}
                                    <span>·</span>
                                    <span>
                                      {new Date(sess.updatedAt).toLocaleDateString(undefined, {
                                        month: 'short',
                                        day: 'numeric',
                                      })}
                                    </span>
                                  </div>
                                </button>
                                <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition group-hover:opacity-100">
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation()
                                      setEditingId(sess.id)
                                      setEditingTitle(sess.title)
                                    }}
                                    className="rounded p-1 text-[#8d96a8] hover:bg-[#252933] hover:text-white"
                                    title="Rename run"
                                  >
                                    <Pencil className="h-3 w-3" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation()
                                      if (window.confirm(`Delete "${sess.title}"? This permanently deletes this chat and its simulation artifacts.`)) {
                                        onDeleteSession(sess.id)
                                      }
                                    }}
                                    className="rounded p-1 text-[#8d96a8] hover:bg-rose-500/20 hover:text-rose-300"
                                    title="Delete this run & chat"
                                  >
                                    <Trash2 className="h-3 w-3" />
                                  </button>
                                </div>
                              </>
                            )}
                          </div>
                        )
                      })}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}

      {/* Footer: Minimal CrucibleFish Live Status */}
      <div className="border-t border-[#1e2129] p-3">
        <div className="flex items-center justify-between rounded-xl border border-[#22252e] bg-[#16181d] px-3 py-2 text-[11px]">
          <span className="flex items-center gap-2 font-medium text-[#d4d8e2]">
            <Cpu className="h-3.5 w-3.5 text-emerald-400" />
            CrucibleFish {health?.geminiConfigured ? 'Live' : 'Offline'}
          </span>
          <span
            className={`h-2 w-2 rounded-full ${
              health?.geminiConfigured
                ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.75)]'
                : 'bg-amber-400'
            }`}
            title={health?.geminiConfigured ? 'Connected to Gemini API' : 'Deterministic Engine Mode'}
          />
        </div>
      </div>
    </aside>
  )
}
