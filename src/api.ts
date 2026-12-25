import type {
  AgentProfile,
  ChatBootstrap,
  ChatMessage,
  CrucibleRunState,
  HealthResponse,
  IntakeState,
  RagChunkResult,
} from './types'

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

export const api = {
  health: () => req<HealthResponse>('/api/health'),
  agents: () => req<{ agents: AgentProfile[] }>('/api/agents'),
  chatState: () => req<ChatBootstrap>('/api/chat/state'),
  updateSettings: (patch: { ephemeral?: boolean; includeMaya?: boolean }) =>
    req<{ ephemeral: boolean; includeMaya: boolean; intake: IntakeState }>('/api/chat/settings', {
      method: 'POST',
      body: JSON.stringify(patch),
    }),
  resetIntake: () =>
    req<ChatBootstrap>('/api/chat/reset-intake', { method: 'POST' }),
  createSession: () =>
    req<ChatBootstrap>('/api/sessions', { method: 'POST' }),
  selectSession: (sessionId: string) =>
    req<ChatBootstrap>(`/api/sessions/${encodeURIComponent(sessionId)}/select`, { method: 'POST' }),
  renameSession: (sessionId: string, title: string) =>
    req<ChatBootstrap>(`/api/sessions/${encodeURIComponent(sessionId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ title }),
    }),
  deleteSession: (sessionId: string) =>
    req<ChatBootstrap>(`/api/sessions/${encodeURIComponent(sessionId)}`, { method: 'DELETE' }),
  clearChat: (agentId: string) =>
    req<ChatBootstrap>(`/api/chat/${encodeURIComponent(agentId)}/clear`, { method: 'POST' }),
  loadDemo: () =>
    req<{ intake: IntakeState; assistantMessage: ChatMessage }>('/api/chat/load-demo', {
      method: 'POST',
    }),
  sendMessage: (agentId: string, message: string) =>
    req<{
      userMessage: ChatMessage
      assistantMessage: ChatMessage
      intake: IntakeState
      launchedRunId?: string
    }>(`/api/chat/${agentId}/message`, {
      method: 'POST',
      body: JSON.stringify({ message }),
    }),
  streamMessage: async (
    agentId: string,
    message: string,
    onChunk: (visibleText: string) => void,
  ): Promise<{
    userMessage: ChatMessage
    assistantMessage: ChatMessage
    intake: IntakeState
    launchedRunId?: string
  }> => {
    const res = await fetch(`/api/chat/${encodeURIComponent(agentId)}/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message }),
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
            throw new Error(evt.error || 'Streaming error')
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
      body: JSON.stringify(payload ?? {}),
    }),
  getRun: (runId: string) => req<CrucibleRunState>(`/api/runs/${runId}`),
  getRunWorkspace: (runId: string) => req<Record<string, unknown>>(`/api/runs/${encodeURIComponent(runId)}/workspace`),
  startRun: (runId: string) =>
    req<{ started: boolean; runId: string }>(`/api/runs/${runId}/start`, { method: 'POST' }),
  resumeRun: (runId: string) =>
    req<{ resumed: boolean; runId: string }>(`/api/runs/${runId}/resume`, { method: 'POST' }),
  cancelRun: (runId: string) =>
    req<{ cancelled: boolean; runId: string }>(`/api/runs/${runId}/cancel`, { method: 'POST' }),
  retryTask: (runId: string, taskId: string) =>
    req<{ retrying: boolean; taskId: string }>(`/api/runs/${runId}/tasks/${taskId}/retry`, {
      method: 'POST',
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
