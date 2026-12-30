import type {
  AgentProfile,
  ChatBootstrap,
  ChatMessage,
  CompatibleProviderMode,
  CrucibleRunState,
  HealthResponse,
  IntakeState,
  ProviderMode,
  ProviderReadiness,
  ProviderStatus,
  RagChunkResult,
} from './types'

// Older local backends may send provider failures as NDJSON error events.
// Keep those in chat; network/HTTP failures contacting the studio are operational.
export class ChatModelError extends Error {}

async function req<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    ...init,
  })
  if (!res.ok) {
    const txt = await res.text()
    let msg = txt
    try {
      msg = JSON.parse(txt).error || txt
    } catch {
      // plain text
    }
    throw new Error(msg || `HTTP ${res.status}`)
  }
  return res.json() as Promise<T>
}

let activeSessionId = sessionStorage.getItem('crucible.sessionId') || ''

type ProviderInput = { mode: ProviderMode; baseUrl: string; model: string; apiKey: string; fastModel?: string; fallbackModel?: string; searchEnabled?: boolean; searchApiKey?: string; nativeSearch?: import('./types').SavedProviderProfile['nativeSearch']; models?: { orchestrator: string; fast: string } }

export const api = {
  bindSession: (id: string) => {
    activeSessionId = id
    sessionStorage.setItem('crucible.sessionId', id)
  },
  health: () => req<HealthResponse>('/api/health'),
  testProvider: (settings: ProviderInput) =>
    req<{ ok: boolean; model: string }>('/api/provider/test', { method: 'POST', body: JSON.stringify(settings) }),
  checkProviderReadiness: (settings: ProviderInput) =>
    req<ProviderReadiness>('/api/provider/readiness', { method: 'POST', body: JSON.stringify(settings) }),
  testWebSearch: (settings: ProviderInput) =>
    req<{ ok: true; count: number }>('/api/provider/search-test', { method: 'POST', body: JSON.stringify(settings) }),
  saveProvider: (settings: Partial<ProviderInput> & { mode: ProviderMode; forgetProvider?: CompatibleProviderMode }) =>
    req<ProviderStatus>('/api/provider', { method: 'POST', body: JSON.stringify(settings) }),
  agents: () => req<{ agents: AgentProfile[] }>('/api/agents'),
  chatState: (sessionId = activeSessionId) => req<ChatBootstrap>(`/api/chat/state?sessionId=${encodeURIComponent(sessionId)}`),
  updateSettings: (patch: { ephemeral?: boolean; includeMaya?: boolean }) =>
    req<{ ephemeral: boolean; includeMaya: boolean; intake: IntakeState }>('/api/chat/settings', {
      method: 'POST',
      body: JSON.stringify({ ...patch, sessionId: activeSessionId }),
    }),
  resetIntake: () =>
    req<ChatBootstrap>('/api/chat/reset-intake', {
      method: 'POST',
      body: JSON.stringify({ sessionId: activeSessionId }),
    }),
  createSession: (opts?: { forceNew?: boolean }) =>
    req<ChatBootstrap>('/api/sessions', {
      method: 'POST',
      body: JSON.stringify({ sessionId: activeSessionId, ...(opts?.forceNew ? { forceNew: true } : {}) }),
    }),
  selectSession: (sessionId: string) =>
    req<ChatBootstrap>(`/api/sessions/${encodeURIComponent(sessionId)}/select`, { method: 'POST' }),
  renameSession: (sessionId: string, title: string) =>
    req<ChatBootstrap>(`/api/sessions/${encodeURIComponent(sessionId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ title, sessionId: activeSessionId }),
    }),
  deleteSession: (sessionId: string) =>
    req<ChatBootstrap>(`/api/sessions/${encodeURIComponent(sessionId)}?sessionId=${encodeURIComponent(activeSessionId)}`, {
      method: 'DELETE',
    }),
  clearChat: (agentId: string, sessionId = activeSessionId) =>
    req<ChatBootstrap>(`/api/chat/${encodeURIComponent(agentId)}/clear`, { method: 'POST', body: JSON.stringify({ sessionId }) }),
  loadDemo: () =>
    req<{ sessionId?: string; intake: IntakeState; assistantMessage: ChatMessage }>('/api/chat/load-demo', {
      method: 'POST',
      body: JSON.stringify({ sessionId: activeSessionId }),
    }),
  sendMessage: (agentId: string, message: string, confirmationId?: string) =>
    req<{
      userMessage: ChatMessage
      assistantMessage: ChatMessage
      intake: IntakeState
      sessionId?: string
      launchedRunId?: string
    }>(`/api/chat/${agentId}/message`, {
      method: 'POST',
      body: JSON.stringify({ message, sessionId: activeSessionId, confirmationId }),
    }),
  streamMessage: async (
    agentId: string,
    message: string,
    onChunk: (visibleText: string) => void,
    confirmationId?: string,
  ): Promise<{
    userMessage: ChatMessage
    assistantMessage: ChatMessage
    intake: IntakeState
    sessionId?: string
    launchedRunId?: string
  }> => {
    const res = await fetch(`/api/chat/${encodeURIComponent(agentId)}/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message, sessionId: activeSessionId, confirmationId }),
    })
    if (!res.ok || !res.body) {
      throw new Error(`Stream failed (HTTP ${res.status})`)
    }
    const reader = res.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''
    let finalPayload: {
      userMessage: ChatMessage
      assistantMessage: ChatMessage
      intake: IntakeState
      sessionId?: string
      launchedRunId?: string
    } | null = null

    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      let nl = buffer.indexOf('\n')
      while (nl !== -1) {
        const line = buffer.slice(0, nl).trim()
        buffer = buffer.slice(nl + 1)
        if (line) {
          const evt = JSON.parse(line)
          if (evt.type === 'chunk' && typeof evt.text === 'string') {
            onChunk(evt.text)
          } else if (evt.type === 'done') {
            finalPayload = evt.payload
          } else if (evt.type === 'error') {
            if (evt.source === 'studio') throw new Error('The studio couldn’t finish this chat turn.')
            throw new ChatModelError(typeof evt.error === 'string' ? evt.error : 'The model couldn’t finish this reply.')
          }
        }
        nl = buffer.indexOf('\n')
      }
    }
    if (!finalPayload) throw new Error('Stream ended without final response.')
    return finalPayload
  },
  listRuns: () => req<{ runs: CrucibleRunState[] }>('/api/runs'),
  createRun: (payload?: { ephemeral?: boolean; includeMaya?: boolean }) =>
    req<CrucibleRunState>('/api/runs', {
      method: 'POST',
      body: JSON.stringify({ ...payload, sessionId: activeSessionId }),
    }),
  getRun: (runId: string) => req<CrucibleRunState>(`/api/runs/${runId}`),
  getRunWorkspace: (runId: string) => req<Record<string, unknown>>(`/api/runs/${encodeURIComponent(runId)}/workspace`),
  startRun: (runId: string) =>
    req<{ started: boolean; runId: string }>(`/api/runs/${runId}/start`, { method: 'POST', body: JSON.stringify({ sessionId: activeSessionId }) }),
  resumeRun: (runId: string, sessionId = activeSessionId) =>
    req<{ resumed: boolean; runId: string }>(`/api/runs/${runId}/resume`, { method: 'POST', body: JSON.stringify({ sessionId }) }),
  cancelRun: (runId: string) =>
    req<{ cancelled: boolean; runId: string }>(`/api/runs/${runId}/cancel`, { method: 'POST', body: JSON.stringify({ sessionId: activeSessionId }) }),
  retryTask: (runId: string, taskId: string, sessionId = activeSessionId) =>
    req<{ retrying: boolean; taskId: string }>(`/api/runs/${runId}/tasks/${taskId}/retry`, {
      method: 'POST',
      body: JSON.stringify({ sessionId }),
    }),
  purgeRun: (runId: string) =>
    req<{ purged: boolean; runId: string }>(`/api/runs/${runId}`, { method: 'DELETE' }),
  queryRag: (q: string, tag?: string) => {
    const qs = new URLSearchParams({ q, topK: '8' })
    if (tag) qs.set('tag', tag)
    return req<{ query: string; results: RagChunkResult[] }>(`/api/rag/query?${qs.toString()}`)
  },
  artifactUrl: (runId: string, relPath: string) =>
    `/api/runs/${encodeURIComponent(runId)}/artifacts/${relPath.split('/').map(encodeURIComponent).join('/')}`,
  fetchArtifactText: async (runId: string, relPath: string) => {
    const res = await fetch(api.artifactUrl(runId, relPath))
    if (!res.ok) throw new Error(`Unable to load ${relPath}`)
    return res.text()
  },
}
